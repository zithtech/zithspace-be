-- Link qa_test_scopes to projects by project_id instead of relying solely
-- on the mutable project name stored in details->>'product'.

ALTER TABLE qa_test_scopes ADD COLUMN IF NOT EXISTS project_id TEXT;

CREATE INDEX IF NOT EXISTS idx_qa_test_scopes_tenant_project
  ON qa_test_scopes (tenant_id, project_id);

-- Backfill project_id for existing scopes whose details->>'product' matches a current project name.
UPDATE qa_test_scopes s
   SET project_id = p.id
  FROM projects p
 WHERE s.project_id IS NULL
   AND s.tenant_id::text = p.tenant_id::text
   AND COALESCE(NULLIF(TRIM(s.details->>'product'), ''), '') <> ''
   AND LOWER(TRIM(s.details->>'product')) = LOWER(TRIM(p.name));
