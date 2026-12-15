import type { PoolClient } from "pg";

export interface GenerateTicketNumberOptions {
  tenantId: string;
  projectId: string;
  rawProjectCode?: string | null;
  defaultPrefix?: string;
  stripTenantPrefix?: boolean;
}

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
}

/**
 * Atomically generates the next unique ticket number for a tenant/project prefix
 * using a transaction-scoped PostgreSQL advisory lock (`pg_advisory_xact_lock`).
 *
 * Must be called inside an open transaction (`BEGIN` ... `COMMIT`/`ROLLBACK`)
 * that also performs the subsequent `INSERT INTO tickets`, so the lock is held
 * until the new ticket row is committed (or rolled back).
 */
export async function generateNextTicketNumber(
  client: PoolClient,
  options: GenerateTicketNumberOptions
): Promise<string> {
  const {
    tenantId,
    projectId,
    rawProjectCode,
    defaultPrefix = "TKT",
    stripTenantPrefix = false,
  } = options;

  const rawPrefix = rawProjectCode || defaultPrefix;
  const tenantPrefix = `${tenantId}_`;
  const cleanPrefix = rawPrefix.startsWith(tenantPrefix)
    ? rawPrefix.slice(tenantPrefix.length)
    : rawPrefix;
  const outputPrefix = stripTenantPrefix ? cleanPrefix : rawPrefix;

  // Serialize concurrent ticket creation for the same (tenantId, cleanPrefix)
  // across normal, bug-conversion, and recurring ticket flows.
  await client.query(
    `SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))`,
    [tenantId, cleanPrefix]
  );

  const pattern1 = `${escapeLikePattern(rawPrefix)}-%`;
  const pattern2 = `${escapeLikePattern(cleanPrefix)}-%`;

  // Unique constraint `tickets_tenant_id_ticket_number_key` is scoped to (tenant_id, ticket_number),
  // so we must check all matching prefix tickets across the entire tenant, not only project_id.
  const seqRes = await client.query<{ next_seq: number }>(
    `SELECT COALESCE(
              MAX((regexp_match(ticket_number, '-(\\d+)$'))[1]::int),
              0
            ) + 1 AS next_seq
       FROM tickets
      WHERE tenant_id = $1
        AND (
          project_id = $2
          OR ticket_number LIKE $3 ESCAPE '\\'
          OR ticket_number LIKE $4 ESCAPE '\\'
        )
        AND ticket_number ~ '-\\d+$'`,
    [tenantId, projectId, pattern1, pattern2]
  );

  const nextSeq = Number(seqRes.rows[0]?.next_seq ?? 1);
  return `${outputPrefix}-${String(nextSeq).padStart(4, "0")}`;
}
