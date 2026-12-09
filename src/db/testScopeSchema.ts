import pool from "../config/dbpool";

/**
 * Ensures `qa_test_scopes.project_id` exists, indexes it, and backfills
 * legacy rows so renaming a project never hides its test scopes.
 */
export async function ensureTestScopeSchema(): Promise<void> {
  await pool.query(`
    ALTER TABLE qa_test_scopes ADD COLUMN IF NOT EXISTS project_id TEXT;
  `);

  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_qa_test_scopes_tenant_project
      ON qa_test_scopes (tenant_id, project_id);
  `);

  // 1. Backfill project_id from current project names
  await pool.query(`
    UPDATE qa_test_scopes s
       SET project_id = p.id
      FROM projects p
     WHERE s.project_id IS NULL
       AND s.tenant_id::text = p.tenant_id::text
       AND COALESCE(NULLIF(TRIM(s.details->>'product'), ''), '') <> ''
       AND LOWER(TRIM(s.details->>'product')) = LOWER(TRIM(p.name));
  `);

  // 2. Recover scopes whose project was already renamed before this column existed,
  //    using the project rename audit trail in transaction_history.
  try {
    await pool.query(`
      WITH latest_rename AS (
        SELECT DISTINCT ON (s.id)
               s.id AS scope_id,
               p.id AS resolved_project_id,
               p.name AS current_project_name
          FROM qa_test_scopes s
          JOIN transaction_history th
            ON th.tenant_id::text = s.tenant_id::text
           AND LOWER(th.entity_type) = 'project'
           AND LOWER(TRIM(th.before_data->>'name')) = LOWER(TRIM(s.details->>'product'))
          JOIN projects p
            ON p.id = th.entity_id
           AND p.tenant_id::text = s.tenant_id::text
         WHERE s.project_id IS NULL
           AND COALESCE(NULLIF(TRIM(s.details->>'product'), ''), '') <> ''
         ORDER BY s.id, th.created_at DESC
      )
      UPDATE qa_test_scopes s
         SET project_id = lr.resolved_project_id,
             details = jsonb_set(COALESCE(s.details, '{}'::jsonb), '{product}', to_jsonb(lr.current_project_name::text))
        FROM latest_rename lr
       WHERE s.id = lr.scope_id;
    `);
  } catch (err) {
    // Non-fatal: transaction_history may not exist in fresh environments
    console.warn("Skipping transaction_history scope recovery:", (err as Error)?.message);
  }
}

/**
 * Keeps `qa_test_scopes.details->>'product'` and `project_id` in sync whenever
 * a project is renamed, so display labels, search, and legacy callers stay accurate.
 */
export async function syncTestScopeProjectName(
  tenantId: string,
  projectId: string,
  oldName: string | null | undefined,
  newName: string | null | undefined,
): Promise<void> {
  const trimmedNew = typeof newName === "string" ? newName.trim() : "";
  if (!tenantId || !projectId || !trimmedNew) return;
  const trimmedOld = typeof oldName === "string" ? oldName.trim() : "";
  if (trimmedOld && trimmedOld === trimmedNew) return;

  await pool.query(
    `UPDATE qa_test_scopes
        SET project_id = COALESCE(project_id, $2),
            details = jsonb_set(COALESCE(details, '{}'::jsonb), '{product}', to_jsonb($4::text)),
            updated_at = NOW()
      WHERE tenant_id::text = $1
        AND (
          project_id = $2
          OR (
            project_id IS NULL
            AND $3 <> ''
            AND LOWER(TRIM(details->>'product')) = LOWER(TRIM($3))
          )
        )`,
    [tenantId, projectId, trimmedOld, trimmedNew],
  );
}
