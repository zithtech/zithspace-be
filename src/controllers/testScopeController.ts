import { Request, Response } from 'express';
import { registerModuleNames } from './qaModuleController';
import pool from '../config/dbpool';
import { recordTransaction, Section, Module, Page, Action, EntityType, diffShallow } from '../utils/transactionHistory';
import { SprintReportExportService } from '../services/sprintReportExportService';
import { RBACService } from '../modules/rbac/rbac.service';
import { Permissions } from '../types/permissions';
import { prisma } from '../config/database';

/** Resolves a project by ID or name within a tenant so scopes always bind to projects.id. */
async function resolveScopeProject(
  tenantId: string,
  projectId: any,
  productName: any,
): Promise<{ id: string; name: string } | null> {
  const id = String(projectId ?? '').trim();
  const name = String(productName ?? '').trim();
  if (!id && !name) return null;

  const { rows } = await pool.query(
    `SELECT id, name
       FROM projects
      WHERE tenant_id::text = $1::text
        AND (($2::text <> '' AND id = $2::text)
             OR ($3::text <> '' AND LOWER(TRIM(name)) = LOWER(TRIM($3::text))))
      LIMIT 1`,
    [tenantId, id, name],
  );
  return rows.length > 0 ? { id: rows[0].id, name: rows[0].name } : null;
}

/** Returns the project IDs and names the user does NOT have access to in this tenant. */
async function getInaccessibleProjects(
  tenantId: string,
  userId: string,
  userRole: string,
): Promise<{ ids: string[]; names: string[] }> {
  const hasManagePermission = await RBACService.hasPermission(userId, tenantId, Permissions.PROJECT_MANAGE, userRole);
  const userProjectsQuery: any = {
    tenantId,
    status: { notIn: ["ARCHIVED", "DELETED", "archived", "deleted"] },
  };
  if (!hasManagePermission) {
    userProjectsQuery.OR = [
      { projectManagerId: userId },
      { members: { some: { userId } } },
    ];
  }
  const [userProjects, allProjects] = await Promise.all([
    prisma.project.findMany({ where: userProjectsQuery, select: { id: true } }),
    prisma.project.findMany({ where: { tenantId }, select: { id: true, name: true } }),
  ]);
  const userProjectIds = new Set(userProjects.map((p: any) => p.id));
  const inaccessible = allProjects.filter((p: any) => !userProjectIds.has(p.id));
  return {
    ids: inaccessible.map((p: any) => p.id),
    names: inaccessible.map((p: any) => p.name).filter(Boolean),
  };
}

/** Keeps `details.product` aligned with the authoritative `projects.name` when joined. */
function normalizeScopeRow(row: any): any {
  if (!row) return row;
  if (row.project_name) {
    const detailsObj = typeof row.details === 'string'
      ? (() => { try { return JSON.parse(row.details); } catch { return {}; } })()
      : (row.details || {});
    if (detailsObj.product !== row.project_name) {
      row.details = { ...detailsObj, product: row.project_name };
    }
  }
  return row;
}

export const getTestScopes = async (req: Request, res: Response) => {
  try {
    const tenantId = (req as any).user?.tenantId;
    const userName = (req as any).user?.name;
    const userId = (req as any).user?.id;
    const userRole = (req as any).user?.role;
    if (!tenantId) {
      return res.status(401).json({ success: false, error: 'Unauthorized: No tenant found' });
    }

    const {
      page = '1',
      pageSize = '10',
      search,
      status,
      priority,
      qa_owner,
      product,
      project_id,
      projectId,
      allowed_products,
      allowed_project_ids,
      sortBy = 'created_at',
      sortOrder = 'desc',
      isApproval,
      summary
    } = req.query;

    const limit = parseInt(pageSize as string) || 10;
    const offset = (parseInt(page as string) - 1) * limit;

    const { ids: inaccessibleProjectIds, names: inaccessibleProjectNames } = await getInaccessibleProjects(
      tenantId,
      userId,
      userRole,
    );

    const selectColumns = summary === 'true'
      ? 's.id, s.tenant_id, s.name, s.type, s.priority, s.status, s.qa_owner, s.start_date, s.end_date, s.project_id, p.name AS project_name, s.created_at, s.updated_at'
      : 's.*, p.name AS project_name';

    const joinClause = `LEFT JOIN projects p ON p.id = s.project_id AND p.tenant_id::text = s.tenant_id::text`;
    let query = `SELECT ${selectColumns} FROM qa_test_scopes s ${joinClause} WHERE s.tenant_id = $1`;
    let countQuery = `SELECT COUNT(*) FROM qa_test_scopes s ${joinClause} WHERE s.tenant_id = $1`;
    const params: any[] = [tenantId];
    let paramIndex = 2;

    if (inaccessibleProjectIds.length > 0) {
      query += ` AND ((s.project_id IS NOT NULL AND s.project_id != ALL($${paramIndex}::text[])) OR (s.project_id IS NULL AND (s.details->>'product' IS NULL OR s.details->>'product' != ALL($${paramIndex + 1}::text[]))))`;
      countQuery += ` AND ((s.project_id IS NOT NULL AND s.project_id != ALL($${paramIndex}::text[])) OR (s.project_id IS NULL AND (s.details->>'product' IS NULL OR s.details->>'product' != ALL($${paramIndex + 1}::text[]))))`;
      params.push(inaccessibleProjectIds, inaccessibleProjectNames);
      paramIndex += 2;
    }

    if (isApproval === 'true') {
      query += ` AND s.details->'approvalWorkflow'->>'user' = $${paramIndex} AND s.status != 'Draft'`;
      countQuery += ` AND s.details->'approvalWorkflow'->>'user' = $${paramIndex} AND s.status != 'Draft'`;
      params.push(userId);
      paramIndex++;
    }

    if (status) {
      const statusArr = (Array.isArray(status) ? status : String(status).split(','))
        .map(s => String(s).trim())
        .filter(Boolean);
      if (statusArr.length === 1) {
        query += ` AND LOWER(REPLACE(s.status, ' ', '_')) = LOWER(REPLACE($${paramIndex}, ' ', '_'))`;
        countQuery += ` AND LOWER(REPLACE(s.status, ' ', '_')) = LOWER(REPLACE($${paramIndex}, ' ', '_'))`;
        params.push(statusArr[0]);
        paramIndex++;
      } else if (statusArr.length > 1) {
        const placeholders = statusArr.map(() => `LOWER(REPLACE($${paramIndex++}, ' ', '_'))`).join(',');
        query += ` AND LOWER(REPLACE(s.status, ' ', '_')) IN (${placeholders})`;
        countQuery += ` AND LOWER(REPLACE(s.status, ' ', '_')) IN (${placeholders})`;
        params.push(...statusArr);
      }
    }

    if (priority) {
      const priorityArr = (Array.isArray(priority) ? priority : String(priority).split(','))
        .map(p => String(p).trim())
        .filter(Boolean);
      if (priorityArr.length === 1) {
        query += ` AND LOWER(REPLACE(s.priority, ' ', '_')) = LOWER(REPLACE($${paramIndex}, ' ', '_'))`;
        countQuery += ` AND LOWER(REPLACE(s.priority, ' ', '_')) = LOWER(REPLACE($${paramIndex}, ' ', '_'))`;
        params.push(priorityArr[0]);
        paramIndex++;
      } else if (priorityArr.length > 1) {
        const placeholders = priorityArr.map(() => `LOWER(REPLACE($${paramIndex++}, ' ', '_'))`).join(',');
        query += ` AND LOWER(REPLACE(s.priority, ' ', '_')) IN (${placeholders})`;
        countQuery += ` AND LOWER(REPLACE(s.priority, ' ', '_')) IN (${placeholders})`;
        params.push(...priorityArr);
      }
    }

    if (qa_owner) {
      const ownerArr = (Array.isArray(qa_owner) ? qa_owner : String(qa_owner).split(','))
        .map(o => String(o).trim())
        .filter(Boolean);
      if (ownerArr.length === 1) {
        query += ` AND s.qa_owner = $${paramIndex}`;
        countQuery += ` AND s.qa_owner = $${paramIndex}`;
        params.push(ownerArr[0]);
        paramIndex++;
      } else if (ownerArr.length > 1) {
        const placeholders = ownerArr.map(() => `$${paramIndex++}`).join(',');
        query += ` AND s.qa_owner IN (${placeholders})`;
        countQuery += ` AND s.qa_owner IN (${placeholders})`;
        params.push(...ownerArr);
      }
    }

    const timeline = req.query.timeline;
    if (timeline) {
      const timelineArr = (Array.isArray(timeline) ? timeline : String(timeline).split(','))
        .map(t => String(t).trim().toLowerCase())
        .filter(Boolean);
      if (timelineArr.length > 0) {
        const conditions: string[] = [];
        timelineArr.forEach(t => {
          if (t === 'overdue') {
            conditions.push(`(s.end_date IS NOT NULL AND s.end_date < CURRENT_DATE)`);
          } else if (t === 'soon') {
            conditions.push(`(s.end_date >= CURRENT_DATE AND s.end_date <= CURRENT_DATE + INTERVAL '7 days')`);
          } else if (t === 'upcoming') {
            conditions.push(`(s.start_date > CURRENT_DATE)`);
          } else if (t === 'active') {
            conditions.push(`(s.start_date <= CURRENT_DATE AND (s.end_date IS NULL OR s.end_date >= CURRENT_DATE))`);
          } else if (t === 'undated') {
            conditions.push(`(s.start_date IS NULL AND s.end_date IS NULL)`);
          }
        });
        if (conditions.length > 0) {
          const combined = ` AND (${conditions.join(' OR ')})`;
          query += combined;
          countQuery += combined;
        }
      }
    }

    // Restrict visibility to scopes belonging to the user's accessible projects.
    // Supports both project IDs (preferred, immutable) and project names (legacy).
    if ((allowed_products || allowed_project_ids) && isApproval !== 'true') {
      const allowedIds = allowed_project_ids
        ? String(allowed_project_ids).split(',').map(id => id.trim()).filter(Boolean)
        : [];
      const names = allowed_products
        ? String(allowed_products).split(',').map(n => n.trim().toLowerCase()).filter(Boolean)
        : [];

      if (allowedIds.length > 0 || names.length > 0) {
        const matchBranches: string[] = [
          `(s.project_id IS NULL AND (s.details->>'product' IS NULL OR s.details->>'product' = ''))`,
        ];
        if (allowedIds.length > 0) {
          matchBranches.push(`s.project_id = ANY($${paramIndex}::text[])`);
          params.push(allowedIds);
          paramIndex++;
        }
        if (names.length > 0) {
          const placeholders = names.map(() => `$${paramIndex++}`).join(',');
          matchBranches.push(`LOWER(COALESCE(p.name, s.details->>'product')) IN (${placeholders})`);
          params.push(...names);
        }
        matchBranches.push(`s.details->'approvalWorkflow'->>'user' = $${paramIndex}`);
        matchBranches.push(`LOWER(s.qa_owner) = LOWER($${paramIndex + 1})`);
        params.push(userId, userName);
        paramIndex += 2;

        const clause = ` AND (${matchBranches.join(' OR ')})`;
        query += clause;
        countQuery += clause;
      }
    }

    const requestedProjectId = String(project_id ?? projectId ?? '').trim();
    if (requestedProjectId) {
      const resolvedProj = await resolveScopeProject(tenantId, requestedProjectId, product);
      const fallbackName = String(product || resolvedProj?.name || '').trim();
      const orphanFallback = `(s.project_id IS NULL AND COALESCE(NULLIF(TRIM(s.details->>'product'), ''), '') <> '' AND NOT EXISTS (SELECT 1 FROM projects p2 WHERE p2.tenant_id::text = s.tenant_id::text AND LOWER(TRIM(p2.name)) = LOWER(TRIM(s.details->>'product'))))`;
      if (fallbackName) {
        query += ` AND (s.project_id = $${paramIndex} OR (s.project_id IS NULL AND LOWER(s.details->>'product') = LOWER($${paramIndex + 1})) OR ${orphanFallback})`;
        countQuery += ` AND (s.project_id = $${paramIndex} OR (s.project_id IS NULL AND LOWER(s.details->>'product') = LOWER($${paramIndex + 1})) OR ${orphanFallback})`;
        params.push(requestedProjectId, fallbackName);
        paramIndex += 2;
      } else {
        query += ` AND (s.project_id = $${paramIndex} OR ${orphanFallback})`;
        countQuery += ` AND (s.project_id = $${paramIndex} OR ${orphanFallback})`;
        params.push(requestedProjectId);
        paramIndex++;
      }
    } else if (product) {
      query += ` AND LOWER(COALESCE(p.name, s.details->>'product')) = LOWER($${paramIndex})`;
      countQuery += ` AND LOWER(COALESCE(p.name, s.details->>'product')) = LOWER($${paramIndex})`;
      params.push(product);
      paramIndex++;
    }

    if (search) {
      const searchStr = `%${search}%`;
      query += ` AND (s.name ILIKE $${paramIndex} OR s.type ILIKE $${paramIndex} OR COALESCE(p.name, s.details->>'product') ILIKE $${paramIndex})`;
      countQuery += ` AND (s.name ILIKE $${paramIndex} OR s.type ILIKE $${paramIndex} OR COALESCE(p.name, s.details->>'product') ILIKE $${paramIndex})`;
      params.push(searchStr);
      paramIndex++;
    }

    const validSortCols: Record<string, string> = {
      name: 's.name',
      created_at: 's.created_at',
      end_date: 's.end_date',
    };
    const orderCol = validSortCols[sortBy as string] || 's.created_at';
    const orderDir = sortOrder === 'asc' ? 'ASC' : 'DESC';
    const nullsOrder = 'NULLS LAST';

    query += ` ORDER BY ${orderCol} ${orderDir} ${nullsOrder} LIMIT $${paramIndex} OFFSET $${paramIndex + 1}`;

    const queryParams = [...params, limit, offset];

    const { rows } = await pool.query(query, queryParams);
    const { rows: countRows } = await pool.query(countQuery, params);
    const total = parseInt(countRows[0].count);

    res.status(200).json({
      success: true,
      data: rows.map(normalizeScopeRow),
      pagination: {
        total,
        page: parseInt(page as string),
        pageSize: limit,
        totalPages: Math.ceil(total / limit)
      }
    });
  } catch (error) {
    console.error('Error fetching test scopes:', error);
    res.status(500).json({ success: false, error: 'Internal Server Error' });
  }
};

export const getTestScope = async (req: Request, res: Response) => {
  try {
    const tenantId = (req as any).user?.tenantId;
    if (!tenantId) {
      return res.status(401).json({ success: false, error: 'Unauthorized: No tenant found' });
    }
    const { id } = req.params;
    const { rows } = await pool.query(
      `SELECT s.*, p.name AS project_name
         FROM qa_test_scopes s
         LEFT JOIN projects p ON p.id = s.project_id AND p.tenant_id::text = s.tenant_id::text
        WHERE s.id = $1 AND s.tenant_id = $2`,
      [id, tenantId]
    );

    if (rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Test Scope not found' });
    }

    res.status(200).json({ success: true, data: normalizeScopeRow(rows[0]) });
  } catch (error) {
    console.error('Error fetching test scope:', error);
    res.status(500).json({ success: false, error: 'Internal Server Error' });
  }
};

export const createTestScope = async (req: Request, res: Response) => {
  try {
    const tenantId = (req as any).user?.tenantId;
    if (!tenantId) {
      return res.status(401).json({ success: false, error: 'Unauthorized' });
    }

    const { name, type, priority, status, qa_owner, start_date, end_date, details, project_id, projectId } = req.body || {};

    const trimmedName = typeof name === 'string' ? name.trim() : '';
    if (!trimmedName) {
      return res.status(400).json({ success: false, error: 'Test Scope name is required' });
    }
    if (trimmedName.length > 255) {
      return res.status(400).json({ success: false, error: 'Test Scope name cannot exceed 255 characters' });
    }

    const detailsObj = details && typeof details === 'object' ? details : {};
    const resolvedProject = await resolveScopeProject(
      tenantId,
      project_id ?? projectId ?? detailsObj.projectId,
      detailsObj.product,
    );
    const normalizedDetails = resolvedProject
      ? { ...detailsObj, product: resolvedProject.name }
      : detailsObj;

    const { rows } = await pool.query(
      `INSERT INTO qa_test_scopes (tenant_id, name, type, priority, status, qa_owner, start_date, end_date, details, project_id) 
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING *`,
      [tenantId, trimmedName, type, priority, status, qa_owner, start_date || null, end_date || null, normalizedDetails, resolvedProject?.id || null]
    );

    // The modules named on a scope are the workspace's module list — keep the
    // two in step rather than making someone add them twice. They are filed
    // under the scope's own product, since a module belongs to a project.
    await registerModuleNames(tenantId, normalizedDetails.modules, normalizedDetails.product).catch(err =>
      console.error('Failed to register scope modules:', err));

    recordTransaction({
      req: req as any,
      section: Section.WORK,
      module: Module.QA_WORKSPACE,
      page: Page.QA_SCOPE_LIST,
      action: Action.CREATE,
      actionLabel: "Test Scope created",
      entityType: EntityType.QA_SCOPE,
      entityId: rows[0].id,
      entityLabel: trimmedName,
      afterData: rows[0],
    });

    res.status(201).json({ success: true, data: rows[0] });
  } catch (error) {
    console.error('Error creating test scope:', error);
    res.status(500).json({ success: false, error: 'Internal Server Error' });
  }
};

export const updateTestScope = async (req: Request, res: Response) => {
  try {
    const tenantId = (req as any).user?.tenantId;
    const { id } = req.params;

    if (!tenantId) return res.status(401).json({ success: false, error: 'Unauthorized' });

    console.log('UpdateTestScope called with id:', id, 'body:', req.body);
    const { name, type, priority, status, qa_owner, start_date, end_date, details, project_id, projectId } = req.body || {};

    let trimmedName: string | undefined = undefined;
    if (name !== undefined) {
      trimmedName = typeof name === 'string' ? name.trim() : '';
      if (!trimmedName) {
        return res.status(400).json({ success: false, error: 'Test Scope name cannot be empty' });
      }
      if (trimmedName.length > 255) {
        return res.status(400).json({ success: false, error: 'Test Scope name cannot exceed 255 characters' });
      }
    }

    // Check approve/reject permissions
    if (status === 'Approved' || status === 'Rejected') {
      const allowed = await RBACService.hasAnyPermission(
        (req as any).user.id,
        tenantId,
        [Permissions.QA_SCOPE_APPROVE, Permissions.QA_MANAGE],
        (req as any).user.role
      );
      if (!allowed) {
        return res.status(403).json({ success: false, error: 'You do not have permission to approve or reject test scopes' });
      }
    }

    const { rows: oldRows } = await pool.query(`SELECT * FROM qa_test_scopes WHERE id = $1 AND tenant_id = $2`, [id, tenantId]);
    if (oldRows.length === 0) {
      return res.status(404).json({ success: false, error: 'Test Scope not found' });
    }
    const oldScope = oldRows[0];

    const detailsObj = details && typeof details === 'object' ? details : {};
    const requestedProjId = project_id ?? projectId ?? detailsObj.projectId;
    const resolvedProject = await resolveScopeProject(
      tenantId,
      requestedProjId ?? (detailsObj.product === undefined || detailsObj.product === oldScope.details?.product ? oldScope.project_id : null),
      detailsObj.product,
    );
    const normalizedDetails = resolvedProject
      ? { ...detailsObj, product: resolvedProject.name }
      : detailsObj;

    const query = `UPDATE qa_test_scopes 
       SET name = $1, type = $2, priority = $3, status = $4, qa_owner = $5, start_date = $6, end_date = $7, details = $8, project_id = $9, updated_at = NOW()
       WHERE id = $10 AND tenant_id = $11 RETURNING *`;

    const params = [
      trimmedName !== undefined ? trimmedName : (name || null),
      type || null,
      priority || null,
      status || null,
      qa_owner || null,
      start_date || null,
      end_date || null,
      normalizedDetails,
      resolvedProject?.id ?? null,
      id,
      tenantId
    ];
    console.log('Executing query with params:', params);

    const { rows } = await pool.query(query, params);
    console.log('Update result rows:', rows.length);

    if (rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Test Scope not found' });
    }

    const updatedScope = rows[0];
    const diff = diffShallow(oldScope, updatedScope);
    if (diff.changedFields.length > 0) {
      let action = Action.UPDATE as string;
      if (status === 'Approved') action = Action.APPROVE;
      else if (status === 'Rejected') action = Action.REJECT;

      recordTransaction({
        req: req as any,
        section: Section.WORK,
        module: Module.QA_WORKSPACE,
        page: Page.QA_SCOPE_DETAIL,
        action,
        actionLabel: "Test Scope updated",
        entityType: EntityType.QA_SCOPE,
        entityId: updatedScope.id,
        entityLabel: updatedScope.name,
        beforeData: diff.before,
        afterData: diff.after,
        changedFields: diff.changedFields,
      });
    }

    // Modules added while editing join the workspace's module list too.
    await registerModuleNames(tenantId, normalizedDetails.modules, normalizedDetails.product).catch(err =>
      console.error('Failed to register scope modules:', err));

    res.status(200).json({ success: true, data: updatedScope });
  } catch (error) {
    console.error('Error updating test scope:', error);
    res.status(500).json({ success: false, error: 'Internal Server Error' });
  }
};

export const deleteTestScope = async (req: Request, res: Response) => {
  try {
    const tenantId = (req as any).user?.tenantId;
    const { id } = req.params;

    if (!tenantId) return res.status(401).json({ success: false, error: 'Unauthorized' });

    const { rows: oldRows } = await pool.query(`SELECT * FROM qa_test_scopes WHERE id = $1 AND tenant_id = $2`, [id, tenantId]);
    if (oldRows.length === 0) {
      return res.status(404).json({ success: false, error: 'Test Scope not found' });
    }
    const oldScope = oldRows[0];

    const { rows } = await pool.query(
      `DELETE FROM qa_test_scopes WHERE id = $1 AND tenant_id = $2 RETURNING *`,
      [id, tenantId]
    );

    recordTransaction({
      req: req as any,
      section: Section.WORK,
      module: Module.QA_WORKSPACE,
      page: Page.QA_SCOPE_LIST,
      action: Action.DELETE,
      actionLabel: "Test Scope deleted",
      entityType: EntityType.QA_SCOPE,
      entityId: id,
      entityLabel: oldScope.name,
      beforeData: oldScope,
    });

    res.status(200).json({ success: true, message: 'Test scope deleted successfully' });
  } catch (error) {
    console.error('Error deleting test scope:', error);
    res.status(500).json({ success: false, error: 'Internal Server Error' });
  }
};

import { getAIProviderForTenant } from '../services/ai/resolver';
import { rewriteSelection } from '../services/aiDocumentService';

/**
 * Documents from the Document Hub, for the PRD reference picker.
 *
 * A PRD is nearly always already written in the hub, so pointing at it beats
 * pasting a URL: the reference can't rot, and Zai can read the document when
 * drafting the scope.
 */
export const getHubDocuments = async (req: Request, res: Response) => {
  try {
    const tenantId = (req as any).user?.tenantId;
    if (!tenantId) return res.status(401).json({ success: false, error: 'Unauthorized' });

    const search = String(req.query.search ?? '').trim();
    const params: any[] = [tenantId];
    let where = `d."tenantId" = $1 AND COALESCE(d.is_deleted, false) = false`;
    if (search) {
      params.push(`%${search}%`);
      where += ` AND d.title ILIKE $${params.length}`;
    }

    // Prisma maps these models to snake-case tables but leaves tenantId /
    // documentHubId / updatedAt camel-cased, so those need quoting.
    const { rows } = await pool.query(
      `SELECT d.id, d.title, d."updatedAt" AS updated_at, dh.name AS hub_name
         FROM documents d
         LEFT JOIN document_hub dh ON dh.id = d."documentHubId"
        WHERE ${where}
        ORDER BY d."updatedAt" DESC
        LIMIT 200`,
      params,
    );

    res.status(200).json({ success: true, data: rows });
  } catch (error) {
    console.error('Error fetching hub documents:', error);
    res.status(500).json({ success: false, error: 'Internal Server Error' });
  }
};

/**
 * Flattens a Document Hub document (BlockNote JSON) to plain text.
 *
 * Walks for any `text` field rather than assuming a block shape, so a document
 * using tables, lists or nested blocks still contributes its wording instead of
 * silently arriving empty.
 */
const documentToText = (content: any, out: string[] = [], depth = 0): string => {
  if (depth > 12 || out.length > 4000) return out.join(' ');
  if (Array.isArray(content)) {
    for (const c of content) documentToText(c, out, depth + 1);
  } else if (content && typeof content === 'object') {
    if (typeof content.text === 'string' && content.text.trim()) out.push(content.text.trim());
    for (const key of ['content', 'children', 'rows', 'cells']) {
      if (content[key]) documentToText(content[key], out, depth + 1);
    }
  }
  return out.join(' ');
};

/** Loads a PRD's wording so the generator can work from it, or '' if unusable. */
const loadPrdText = async (documentId: string, tenantId: string): Promise<{ title: string; text: string } | null> => {
  try {
    const { rows } = await pool.query(
      `SELECT title, content FROM documents
        WHERE id = $1 AND "tenantId" = $2 AND COALESCE(is_deleted, false) = false`,
      [documentId, tenantId],
    );
    if (!rows.length) return null;
    const text = documentToText(rows[0].content).slice(0, 12000);
    return { title: rows[0].title, text };
  } catch (e) {
    console.error('Failed to read PRD document:', e);
    return null;
  }
};

export const generateScopeContentAI = async (req: Request, res: Response) => {
  try {
    console.log('generateScopeContentAI hit. User:', (req as any).user);
    const tenantId = (req as any).user?.tenantId;
    if (!tenantId) {
      console.log('No tenant found in req.user');
      return res.status(401).json({ success: false, error: 'Unauthorized: No tenant found' });
    }

    const { field, projectOverview, modules, testingTypes, userPrompt, scopeName, existingContent, action, prdDocumentId } = req.body;

    const provider = await getAIProviderForTenant(tenantId);
    if (!provider || !provider.isConfigured()) {
      return res.status(400).json({ success: false, error: 'AI provider is not configured. Please add an API key in .env or Tenant AI settings.' });
    }

    const isDescription = field === 'description';
    const fieldLabel = isDescription
      ? 'Description'
      : field === 'outScope' ? 'Out of Scope' : 'In Scope';

    let prompt = `You are a senior QA engineer writing a Test Scope document.\n`;

    if (action === 'optimize' && existingContent) {
      prompt += `Please optimize the existing "${fieldLabel}" section based on the following project context to make it more professional, structured, and clear.`;
    } else if (action === 'enhance' && existingContent) {
      prompt += `Please enhance and enrich the existing "${fieldLabel}" section based on the following project context, adding relevant details, expanding on key concepts, and ensuring comprehensiveness.`;
    } else {
      prompt += `Generate the "${fieldLabel}" section based on the following project context.`;
    }

    prompt += `

Test Scope Name: ${scopeName || 'N/A'}
Project Overview: ${projectOverview || 'N/A'}
Modules: ${modules && modules.length > 0 ? modules.join(', ') : 'N/A'}
Testing Types: ${testingTypes && testingTypes.length > 0 ? testingTypes.join(', ') : 'N/A'}
`;

    // The PRD is the strongest signal available, so it goes in ahead of the
    // thin context fields and the model is told to prefer it.
    if (prdDocumentId) {
      const prd = await loadPrdText(String(prdDocumentId), tenantId);
      if (prd?.text) {
        prompt += `
Source PRD — "${prd.title}". Base the section on this document. Only describe behaviour it actually specifies; do not invent features it does not mention.
---
${prd.text}
---
`;
      }
    }

    if (existingContent) {
      prompt += `\nExisting ${fieldLabel}:\n${existingContent}\n`;
    }

    if (userPrompt) {
      prompt += `\nAdditional user instructions: ${userPrompt}\n`;
    }

    prompt += isDescription
      ? `
Write a concise summary (2-4 sentences) a reviewer can read in one pass: what is being
tested and why it matters. Return ONLY plain text — no markdown, no HTML, no preamble.
`
      : `
Return ONLY a valid HTML snippet containing the content. Do not include any markdown fences (like \`\`\`html) or preamble.
Format it nicely using HTML tags like <p>, <ul>, <li>, <strong>.
`;

    const result = await provider.generateText(prompt, {
      temperature: 0.7,
      maxOutputTokens: 2048,
    });

    const cleaned = (result?.text || '')
      .replace(/^```[a-zA-Z]*\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();

    res.json({ success: true, data: isDescription ? cleaned.replace(/<[^>]*>/g, '') : cleaned });
  } catch (err: any) {
    console.error('Failed to generate scope content', err);
    res.status(500).json({ success: false, error: 'Failed to generate content' });
  }
};

/**
 * Light-touch copy edit for a free-text field (currently the scope Description).
 * Fixes grammar/spelling only — never rewrites or expands the author's text.
 */
export const enhanceScopeText = async (req: Request, res: Response) => {
  try {
    const tenantId = (req as any).user?.tenantId;
    if (!tenantId) {
      return res.status(401).json({ success: false, error: 'Unauthorized: No tenant found' });
    }

    const { text } = req.body || {};
    if (typeof text !== 'string' || !text.trim()) {
      return res.status(400).json({ success: false, error: 'text is required' });
    }
    if (text.length > 8000) {
      return res.status(400).json({ success: false, error: 'text is too long' });
    }

    const provider = await getAIProviderForTenant(tenantId);
    if (!provider || !provider.isConfigured()) {
      return res.status(400).json({ success: false, error: 'AI provider is not configured. Please add an API key in .env or Tenant AI settings.' });
    }

    const input = text.trim();
    const prompt = `
You are a light-touch copy editor. Make ONLY minimal changes to the text below:
- Fix spelling, grammar, punctuation, capitalisation, and obvious typos.
- Preserve the author's voice, tone, structure, line breaks, and technical terms.
- Do NOT rewrite, summarise, expand, translate, or add anything new.
- Do NOT wrap in quotes or markdown. Do NOT add a preamble or explanation.
Return ONLY the corrected text as plain text.

Text:
${input}
`.trim();

    const out = ((await provider.generateText(prompt, { temperature: 0.2, maxOutputTokens: 2048 }))?.text || '').trim();
    const corrected = out
      .replace(/^```[a-zA-Z]*\n?/, '')
      .replace(/```$/, '')
      .trim() || input;

    res.json({ success: true, data: { text: corrected } });
  } catch (err: any) {
    console.error('Failed to enhance scope text', err);
    res.status(500).json({ success: false, error: 'Grammar enhancement failed' });
  }
};

/**
 * Rewrite a selected excerpt of the scope editor per a user instruction.
 * Mirrors POST /api/documenthub/ai-rewrite so the inline Zai menu works for
 * QA users, who hold scope permissions rather than DOCUMENT_UPDATE.
 */
export const aiRewriteScopeSelection = async (req: Request, res: Response) => {
  try {
    const tenantId = (req as any).user?.tenantId;
    if (!tenantId) {
      return res.status(401).json({ success: false, error: 'Unauthorized: No tenant found' });
    }

    const { text, instruction } = req.body as { text?: string; instruction?: string };
    const cleanText = (text || '').trim();
    const cleanInstruction = (instruction || '').trim();

    if (!cleanText || cleanText.length < 2) {
      return res.status(400).json({ success: false, error: 'Selected text is required (min 2 characters)' });
    }
    if (cleanText.length > 8000) {
      return res.status(400).json({ success: false, error: 'Selected text is too long (max 8000 characters)' });
    }
    if (!cleanInstruction || cleanInstruction.length < 2) {
      return res.status(400).json({ success: false, error: 'Instruction is required' });
    }
    if (cleanInstruction.length > 500) {
      return res.status(400).json({ success: false, error: 'Instruction is too long (max 500 characters)' });
    }

    const result = await rewriteSelection(cleanText, cleanInstruction, tenantId);
    res.status(200).json({ success: true, data: result, message: 'Selection rewritten' });
  } catch (err: any) {
    console.error('AI rewrite scope selection error:', err);
    res.status(500).json({ success: false, error: 'Failed to rewrite selection' });
  }
};

export const exportPdf = async (req: Request, res: Response) => {
  try {
    const tenantId = (req as any).user?.tenantId;
    if (!tenantId) {
      return res.status(400).json({
        success: false,
        error: "Tenant context and authentication required",
      });
    }

    const { id } = req.params;
    const { htmlPayload } = req.body;

    if (!htmlPayload) {
      return res.status(400).json({
        success: false,
        error: "htmlPayload is required",
      });
    }

    // Generate the PDF buffer directly in memory
    const pdfBuffer = await SprintReportExportService.generatePDFBuffer(htmlPayload);

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="Test-Scope-${id}.pdf"`
    );

    res.send(pdfBuffer);
  } catch (error) {
    console.error("Error generating Test Scope PDF:", error);
    res.status(500).json({
      success: false,
      error: "Failed to generate PDF",
    });
  }
};

export const getTestScopesStats = async (req: Request, res: Response) => {
  try {
    const tenantId = (req as any).user?.tenantId;
    const userName = (req as any).user?.name;
    const userId = (req as any).user?.id;
    const userRole = (req as any).user?.role;

    if (!tenantId) {
      return res.status(401).json({ success: false, error: 'Unauthorized' });
    }

    const { ids: inaccessibleProjectIds, names: inaccessibleProjectNames } = await getInaccessibleProjects(
      tenantId,
      userId,
      userRole,
    );

    const statsJoinClause = `LEFT JOIN projects p ON p.id = s.project_id AND p.tenant_id::text = s.tenant_id::text`;
    let whereClause = `WHERE s.tenant_id = $1`;
    const baseParams: any[] = [tenantId];
    let paramIndex = 2;

    if (inaccessibleProjectIds.length > 0) {
      whereClause += ` AND ((s.project_id IS NOT NULL AND s.project_id != ALL($${paramIndex}::text[])) OR (s.project_id IS NULL AND (s.details->>'product' IS NULL OR s.details->>'product' != ALL($${paramIndex + 1}::text[]))))`;
      baseParams.push(inaccessibleProjectIds, inaccessibleProjectNames);
      paramIndex += 2;
    }

    // QA Space reads one project at a time, so the tiles have to count that
    // project's scopes rather than the whole tenant's.
    const requestedProjectId = String(req.query.project_id ?? req.query.projectId ?? '').trim();
    const product = String(req.query.product ?? '').trim();
    if (requestedProjectId) {
      const resolvedProj = await resolveScopeProject(tenantId, requestedProjectId, product);
      const fallbackName = String(product || resolvedProj?.name || '').trim();
      const orphanFallback = `(s.project_id IS NULL AND COALESCE(NULLIF(TRIM(s.details->>'product'), ''), '') <> '' AND NOT EXISTS (SELECT 1 FROM projects p2 WHERE p2.tenant_id::text = s.tenant_id::text AND LOWER(TRIM(p2.name)) = LOWER(TRIM(s.details->>'product'))))`;
      if (fallbackName) {
        whereClause += ` AND (s.project_id = $${paramIndex} OR (s.project_id IS NULL AND LOWER(s.details->>'product') = LOWER($${paramIndex + 1})) OR ${orphanFallback})`;
        baseParams.push(requestedProjectId, fallbackName);
        paramIndex += 2;
      } else {
        whereClause += ` AND (s.project_id = $${paramIndex} OR ${orphanFallback})`;
        baseParams.push(requestedProjectId);
        paramIndex++;
      }
    } else if (product) {
      whereClause += ` AND LOWER(COALESCE(p.name, s.details->>'product')) = LOWER($${paramIndex})`;
      baseParams.push(product);
      paramIndex++;
    }

    const qa_owner = req.query.qa_owner;
    if (qa_owner) {
      const ownerArr = (Array.isArray(qa_owner) ? qa_owner : String(qa_owner).split(','))
        .map(o => String(o).trim())
        .filter(Boolean);
      if (ownerArr.length === 1) {
        whereClause += ` AND s.qa_owner = $${paramIndex}`;
        baseParams.push(ownerArr[0]);
        paramIndex++;
      } else if (ownerArr.length > 1) {
        const placeholders = ownerArr.map(() => `$${paramIndex++}`).join(',');
        whereClause += ` AND s.qa_owner IN (${placeholders})`;
        baseParams.push(...ownerArr);
      }
    }

    const statsParams = [...baseParams];
    const userParamIdx = paramIndex;
    statsParams.push(userId || '');
    const userNameParamIdx = paramIndex + 1;
    statsParams.push(userName || '');

    const statsQuery = `
      SELECT 
        COUNT(*)::int AS "totalScopes",
        COUNT(CASE WHEN s.status = 'Approved' THEN 1 END)::int AS "approved",
        COUNT(CASE WHEN s.status = 'In Review' THEN 1 END)::int AS "inReview",
        COUNT(CASE WHEN s.status = 'Draft' THEN 1 END)::int AS "inDraft",
        COUNT(CASE WHEN s.status = 'Rejected' THEN 1 END)::int AS "rejected",
        COUNT(CASE WHEN s.details->'approvalWorkflow'->>'user' = $${userParamIdx} AND s.status != 'Draft' THEN 1 END)::int AS "pendingApprovals",
        COUNT(CASE WHEN s.status = 'In Review' THEN 1 END)::int AS "routedForApproval",
        COUNT(CASE WHEN s.status = 'Draft' AND s.end_date IS NULL THEN 1 END)::int AS "draftNoDueDate",
        COUNT(CASE WHEN s.end_date IS NOT NULL AND s.end_date < CURRENT_DATE THEN 1 END)::int AS "overdueCount",
        COUNT(CASE WHEN LOWER(s.qa_owner) = LOWER($${userNameParamIdx}) THEN 1 END)::int AS "mineScopes"
      FROM qa_test_scopes s
      ${statsJoinClause}
      ${whereClause}
    `;

    const currentYear = new Date().getFullYear();
    const yearlyParams = [...baseParams, currentYear];
    const yearlyYearIdx = baseParams.length + 1;
    const yearlyQuery = `
      SELECT 
        EXTRACT(MONTH FROM s.created_at)::int AS month_num,
        COUNT(*)::int AS count
      FROM qa_test_scopes s
      ${statsJoinClause}
      ${whereClause}
        AND s.created_at IS NOT NULL
        AND EXTRACT(YEAR FROM s.created_at) = $${yearlyYearIdx}
      GROUP BY EXTRACT(MONTH FROM s.created_at)
    `;

    const [statsResult, yearlyResult] = await Promise.all([
      pool.query(statsQuery, statsParams),
      pool.query(yearlyQuery, yearlyParams)
    ]);

    const row = statsResult.rows[0] || {};
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const yearlyScopesMap: Record<number, number> = {};
    yearlyResult.rows.forEach((r: any) => {
      yearlyScopesMap[r.month_num] = r.count;
    });

    const stats: any = {
      totalScopes: row.totalScopes || 0,
      approved: row.approved || 0,
      inReview: row.inReview || 0,
      inDraft: row.inDraft || 0,
      rejected: row.rejected || 0,
      pendingApprovals: row.pendingApprovals || 0,
      routedForApproval: row.routedForApproval || 0,
      draftNoDueDate: row.draftNoDueDate || 0,
      overdueCount: row.overdueCount || 0,
      mineScopes: row.mineScopes || 0,
      yearlyScopesData: months.map((month, idx) => ({
        month,
        scopes: yearlyScopesMap[idx + 1] || 0
      }))
    };

    res.status(200).json({ success: true, data: stats });
  } catch (error) {
    console.error('Error fetching test scopes stats:', error);
    res.status(500).json({ success: false, error: 'Internal Server Error' });
  }
};
