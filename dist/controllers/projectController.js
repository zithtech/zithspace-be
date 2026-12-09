"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ProjectController = void 0;
const database_1 = require("@/config/database");
const dbpool_1 = __importDefault(require("@/config/dbpool"));
const EntitlementService_1 = require("@/services/EntitlementService");
const types_1 = require("@/types");
const rbac_service_1 = require("@/modules/rbac/rbac.service");
const permissions_1 = require("@/types/permissions");
const transactionHistory_1 = require("@/utils/transactionHistory");
const crypto_1 = require("crypto");
const testScopeSchema_1 = require("@/db/testScopeSchema");
class ProjectController {
    /**
     * Get all projects with filtering and pagination (tenant-aware)
     */
    static async getProjects(req, res) {
        var _a;
        try {
            if (!req.tenantId || !req.user) {
                res.status(400).json({
                    success: false,
                    error: "Tenant context and authentication required",
                });
                return;
            }
            const { page = 1, limit = 20, search, status, projectManagerId, userId, sortBy = "createdAt", sortOrder = "desc", } = req.query;
            // Build filter query
            const where = {
                tenantId: req.tenantId,
            };
            if (search) {
                where.OR = [
                    { name: { contains: search, mode: "insensitive" } },
                    { description: { contains: search, mode: "insensitive" } },
                    { code: { contains: search, mode: "insensitive" } },
                ];
            }
            if (status) {
                where.status = { equals: status, mode: "insensitive" };
            }
            else {
                where.status = { not: "DELETED" };
            }
            if (projectManagerId)
                where.projectManagerId = projectManagerId;
            if (userId) {
                const userFilter = [
                    { projectManagerId: userId },
                    { members: { some: { userId: userId } } }
                ];
                if (where.OR) {
                    where.AND = [
                        { OR: where.OR },
                        { OR: userFilter }
                    ];
                    delete where.OR;
                }
                else {
                    where.OR = userFilter;
                }
            }
            // Build sort object
            const orderBy = {};
            orderBy[sortBy] = sortOrder === "desc" ? "desc" : "asc";
            // Execute query with pagination
            const skip = (Number(page) - 1) * Number(limit);
            const [projects, total] = await Promise.all([
                await database_1.prisma.project.findMany({
                    where,
                    include: {
                        projectManager: {
                            select: { id: true, name: true, workEmail: true, position: true, avatarUrl: true },
                        },
                        members: {
                            select: {
                                user: {
                                    select: {
                                        id: true,
                                        name: true,
                                        workEmail: true,
                                        position: true,
                                        avatarUrl: true,
                                    },
                                },
                            },
                        },
                        createdBy: {
                            select: { id: true, name: true, workEmail: true, avatarUrl: true },
                        },
                    },
                    orderBy,
                    skip,
                    take: Number(limit),
                }),
                await database_1.prisma.project.count({ where }),
            ]);
            const totalPages = Math.ceil(total / Number(limit));
            // Batch-fetch linked clients for all projects on this page via raw
            // psql (avoids adding a Prisma include — per project rule new code
            // should stay raw-SQL on the client_projects table). A project can be
            // linked to multiple clients, so we return an array per project.
            const projectIds = projects.map((p) => p.id);
            let clientsByProject = {};
            if (projectIds.length > 0) {
                const clientRows = await dbpool_1.default.query(`SELECT cp.project_id, c.id, c.company_name, c.client_code
             FROM client_projects cp
             JOIN clients_v2 c ON c.id = cp.client_id
            WHERE cp.tenant_id = $1
              AND cp.project_id = ANY($2::text[])
            ORDER BY c.company_name ASC`, [req.tenantId, projectIds]);
                for (const row of clientRows.rows) {
                    (clientsByProject[_a = row.project_id] || (clientsByProject[_a] = [])).push({
                        id: row.id,
                        companyName: row.company_name,
                        clientCode: row.client_code,
                    });
                }
            }
            const enriched = projects.map((p) => ({
                ...p,
                clients: clientsByProject[p.id] || [],
            }));
            res.status(200).json({
                success: true,
                data: enriched,
                pagination: {
                    page: Number(page),
                    limit: Number(limit),
                    total,
                    pages: totalPages,
                    hasNext: Number(page) < totalPages,
                    hasPrev: Number(page) > 1,
                },
            });
        }
        catch (error) {
            console.error("Get projects error:", error);
            res.status(500).json({
                success: false,
                error: "Failed to fetch projects",
            });
        }
    }
    /**
     * Get project by ID (tenant-aware)
     */
    static async getProjectById(req, res) {
        try {
            if (!req.tenantId || !req.user) {
                res.status(400).json({
                    success: false,
                    error: "Tenant context and authentication required",
                });
                return;
            }
            const { id } = req.params;
            const project = await database_1.prisma.project.findFirst({
                where: {
                    id,
                    tenantId: req.tenantId,
                },
                include: {
                    projectManager: {
                        select: {
                            id: true,
                            name: true,
                            workEmail: true,
                            position: true,
                            avatarUrl: true,
                        },
                    },
                    members: {
                        select: {
                            user: {
                                select: {
                                    id: true,
                                    name: true,
                                    workEmail: true,
                                    position: true,
                                    avatarUrl: true,
                                },
                            },
                        },
                    },
                    createdBy: {
                        select: {
                            id: true,
                            name: true,
                            workEmail: true,
                            position: true,
                            avatarUrl: true,
                        },
                    },
                },
            });
            if (!project) {
                res.status(404).json({
                    success: false,
                    error: "Project not found",
                });
                return;
            }
            res.status(200).json({
                success: true,
                data: project,
            });
        }
        catch (error) {
            console.error("Get project by ID error:", error);
            res.status(500).json({
                success: false,
                error: "Failed to fetch project",
            });
        }
    }
    /**
     * Get next project code (tenant-aware)
     */
    static async getNextCode(req, res) {
        try {
            if (!req.tenantId || !req.user) {
                res.status(400).json({
                    success: false,
                    error: "Tenant context and authentication required",
                });
                return;
            }
            const projects = await database_1.prisma.project.findMany({
                where: { tenantId: req.tenantId },
                select: { code: true }
            });
            let maxNum = 0;
            for (const p of projects) {
                if (p.code) {
                    const displayCode = p.code.replace(`${req.tenantId}_`, '');
                    if (/^\d{3}$/.test(displayCode)) {
                        const num = parseInt(displayCode, 10);
                        if (num > maxNum)
                            maxNum = num;
                    }
                }
            }
            const nextCode = String(maxNum + 1).padStart(3, '0');
            res.status(200).json({
                success: true,
                data: nextCode,
            });
        }
        catch (error) {
            console.error("Get next code error:", error);
            res.status(500).json({
                success: false,
                error: "Failed to fetch next project code",
            });
        }
    }
    /**
     * Create a new project (tenant-aware)
     */
    static async createProject(req, res) {
        try {
            if (!req.tenantId || !req.user) {
                res.status(400).json({
                    success: false,
                    error: "Tenant context and authentication required",
                });
                return;
            }
            try {
                await EntitlementService_1.entitlementService.checkLimit(req.tenantId, 'projects');
            }
            catch (err) {
                if (err instanceof EntitlementService_1.EntitlementError) {
                    res.status(403).json({ success: false, error: err.message, details: { current: err.current, allowed: err.allowed } });
                    return;
                }
                throw err;
            }
            const { name, code, description, status = "ACTIVE", startDate, endDate, projectManagerId, teamMemberIds = [], repositories = [], workflowTemplate = [], defaultPriority = "MEDIUM", } = req.body;
            // Validate required fields
            if (!name || !description || !startDate || !projectManagerId) {
                res.status(400).json({
                    success: false,
                    error: "Missing required fields: name, description, startDate, projectManagerId",
                });
                return;
            }
            // Auto-generate code if not provided
            let projectCode = code;
            if (!projectCode) {
                const existingProjects = await database_1.prisma.project.findMany({
                    where: { tenantId: req.tenantId },
                    select: { code: true }
                });
                let maxNum = 0;
                for (const p of existingProjects) {
                    if (p.code) {
                        const displayCode = p.code.replace(`${req.tenantId}_`, '');
                        if (/^\d{3}$/.test(displayCode)) {
                            const num = parseInt(displayCode, 10);
                            if (num > maxNum)
                                maxNum = num;
                        }
                    }
                }
                projectCode = String(maxNum + 1).padStart(3, '0');
            }
            const dbProjectCode = `${req.tenantId}_${projectCode.toUpperCase()}`;
            // Validate project manager exists and belongs to tenant
            const manager = await database_1.prisma.user.findFirst({
                where: {
                    id: projectManagerId,
                    tenantId: req.tenantId,
                    isActive: true,
                },
            });
            if (!manager) {
                throw new types_1.ValidationError("Project manager not found in this tenant");
            }
            // Validate team members exist and belong to tenant
            if (teamMemberIds.length > 0) {
                const members = await database_1.prisma.user.findMany({
                    where: {
                        id: { in: teamMemberIds },
                        tenantId: req.tenantId,
                        isActive: true,
                    },
                });
                if (members.length !== teamMemberIds.length) {
                    throw new types_1.ValidationError("One or more team members not found in this tenant");
                }
            }
            // Check if project code already exists within tenant
            if (projectCode) {
                const existingProject = await database_1.prisma.project.findFirst({
                    where: {
                        code: dbProjectCode,
                        tenantId: req.tenantId,
                    },
                });
                if (existingProject) {
                    throw new types_1.ValidationError("Project code already exists in this tenant");
                }
            }
            // Create project with members
            const project = await database_1.prisma.project.create({
                data: {
                    tenantId: req.tenantId,
                    name,
                    code: dbProjectCode,
                    description,
                    status,
                    startDate: new Date(startDate),
                    endDate: endDate ? new Date(endDate) : null,
                    projectManagerId,
                    repositories: repositories,
                    workflowTemplate,
                    defaultPriority,
                    createdById: req.user.id,
                    members: {
                        create: teamMemberIds.map((userId) => ({
                            userId,
                            role: "member",
                        })),
                    },
                },
                include: {
                    projectManager: {
                        select: { id: true, name: true, workEmail: true, position: true },
                    },
                    members: {
                        select: {
                            user: {
                                select: {
                                    id: true,
                                    name: true,
                                    workEmail: true,
                                    position: true,
                                },
                            },
                        },
                    },
                    createdBy: {
                        select: { id: true, name: true, workEmail: true },
                    },
                },
            });
            (0, transactionHistory_1.recordTransaction)({
                req,
                section: transactionHistory_1.Section.WORK,
                module: transactionHistory_1.Module.PROJECTS,
                page: transactionHistory_1.Page.PROJECT_LIST,
                action: transactionHistory_1.Action.CREATE,
                actionLabel: "Project created",
                entityType: transactionHistory_1.EntityType.PROJECT,
                entityId: project.id,
                entityLabel: `${project.code ?? ""}${project.code ? " — " : ""}${project.name}`,
                afterData: {
                    name: project.name,
                    code: project.code,
                    status: project.status,
                    startDate: project.startDate,
                    endDate: project.endDate,
                    projectManagerId: project.projectManagerId,
                    defaultPriority: project.defaultPriority,
                    teamMemberCount: teamMemberIds.length,
                },
                statusCode: 201,
            });
            res.status(201).json({
                success: true,
                data: project,
                message: "Project created successfully",
            });
        }
        catch (error) {
            console.error("Create project error:", error);
            if (error instanceof types_1.ValidationError) {
                res.status(400).json({
                    success: false,
                    error: error.message,
                });
                return;
            }
            if (error.code === "P2002") {
                res.status(409).json({
                    success: false,
                    error: "Project with this code or name already exists",
                });
                return;
            }
            res.status(500).json({
                success: false,
                error: "Failed to create project",
            });
        }
    }
    /**
     * Update project (tenant-aware)
     */
    static async updateProject(req, res) {
        try {
            if (!req.tenantId || !req.user) {
                res.status(400).json({
                    success: false,
                    error: "Tenant context and authentication required",
                });
                return;
            }
            const { id } = req.params;
            const updates = req.body;
            // Remove fields that shouldn't be updated directly
            delete updates.createdById;
            delete updates.createdAt;
            delete updates.tenantId;
            // Check if project exists and belongs to tenant.
            // Include members so the audit log can show team-change details below.
            const existingProject = await database_1.prisma.project.findFirst({
                where: {
                    id,
                    tenantId: req.tenantId,
                },
                include: {
                    members: {
                        select: {
                            userId: true,
                            user: { select: { id: true, name: true, workEmail: true } },
                        },
                    },
                },
            });
            if (!existingProject) {
                throw new types_1.NotFoundError("Project not found in this tenant");
            }
            // Validate project manager if provided
            if (updates.projectManagerId) {
                const manager = await database_1.prisma.user.findFirst({
                    where: {
                        id: updates.projectManagerId,
                        tenantId: req.tenantId,
                        isActive: true,
                    },
                });
                if (!manager) {
                    throw new types_1.ValidationError("Project manager not found in this tenant");
                }
            }
            // Check if project code already exists (if code is being updated)
            if (updates.code) {
                const dbProjectCode = `${req.tenantId}_${updates.code.toUpperCase()}`;
                const existingCleanCode = existingProject.code ? existingProject.code.replace(`${req.tenantId}_`, '') : '';
                if (updates.code.toUpperCase() !== existingCleanCode.toUpperCase()) {
                    const duplicateProject = await database_1.prisma.project.findFirst({
                        where: {
                            code: dbProjectCode,
                            tenantId: req.tenantId,
                            id: { not: id },
                        },
                    });
                    if (duplicateProject) {
                        throw new types_1.ValidationError("Project code already exists in this tenant");
                    }
                    updates.code = dbProjectCode;
                }
                else {
                    updates.code = existingProject.code;
                }
            }
            // Convert date strings to Date objects
            if (updates.startDate)
                updates.startDate = new Date(updates.startDate);
            if (updates.endDate)
                updates.endDate = new Date(updates.endDate);
            // Handle team members update
            let updateData = {
                ...updates,
                updatedAt: new Date(),
            };
            // If teamMemberIds is provided, handle the relationship update
            if (updates.teamMemberIds !== undefined) {
                // First remove all current team members
                await database_1.prisma.projectMember.deleteMany({
                    where: { projectId: id },
                });
                // Then add the new team members if any
                if (updates.teamMemberIds.length > 0) {
                    // Validate team members exist and belong to tenant
                    const members = await database_1.prisma.user.findMany({
                        where: {
                            id: { in: updates.teamMemberIds },
                            tenantId: req.tenantId,
                            isActive: true,
                        },
                    });
                    if (members.length !== updates.teamMemberIds.length) {
                        throw new types_1.ValidationError("One or more team members not found in this tenant");
                    }
                    // Create new project member records
                    await database_1.prisma.projectMember.createMany({
                        data: updates.teamMemberIds.map((userId) => ({
                            projectId: id,
                            userId,
                            role: "member",
                        })),
                    });
                }
                delete updateData.teamMemberIds; // Remove this as it's not a direct field
            }
            const project = await database_1.prisma.project.update({
                where: { id },
                data: updateData,
                include: {
                    projectManager: {
                        select: { id: true, name: true, workEmail: true, position: true },
                    },
                    members: {
                        select: {
                            user: {
                                select: {
                                    id: true,
                                    name: true,
                                    workEmail: true,
                                    position: true,
                                },
                            },
                        },
                    },
                    createdBy: {
                        select: { id: true, name: true, workEmail: true },
                    },
                },
            });
            if (updates.name && updates.name !== existingProject.name) {
                await (0, testScopeSchema_1.syncTestScopeProjectName)(req.tenantId, id, existingProject.name, project.name).catch((err) => console.error("Failed to sync test scope project name:", err));
            }
            {
                const trackedKeys = [
                    "name",
                    "code",
                    "description",
                    "status",
                    "startDate",
                    "endDate",
                    "projectManagerId",
                    "defaultPriority",
                ];
                const beforeSnap = {};
                const afterSnap = {};
                for (const k of trackedKeys) {
                    if (updates[k] !== undefined) {
                        beforeSnap[k] = existingProject[k];
                        afterSnap[k] = project[k];
                    }
                }
                // Team-member changes — compute who was added / removed but DO NOT
                // include the full list as a tracked field. The added/removed names go
                // into the action label + metadata; the row reads "Members +Charlie"
                // rather than echoing the entire roster before and after.
                let addedNames = [];
                let removedNames = [];
                if (updates.teamMemberIds !== undefined) {
                    const oldMembers = existingProject.members ?? [];
                    const oldIds = new Set(oldMembers.map((m) => m.userId));
                    const oldNameById = new Map(oldMembers.map((m) => [
                        m.userId,
                        m.user?.name ?? m.user?.workEmail ?? m.userId,
                    ]));
                    const newMembers = project.members ?? [];
                    const newIds = new Set(newMembers.map((m) => m.user.id));
                    const newNameById = new Map(newMembers.map((m) => [
                        m.user.id,
                        m.user.name ?? m.user.workEmail ?? m.user.id,
                    ]));
                    for (const uid of newIds)
                        if (!oldIds.has(uid))
                            addedNames.push(newNameById.get(uid));
                    for (const uid of oldIds)
                        if (!newIds.has(uid))
                            removedNames.push(oldNameById.get(uid));
                }
                const { changedFields, before, after } = (0, transactionHistory_1.diffShallow)(beforeSnap, afterSnap);
                const membersChanged = addedNames.length > 0 || removedNames.length > 0;
                if (changedFields.length > 0 || membersChanged) {
                    const labelParts = ["Project updated"];
                    if (changedFields.length > 0)
                        labelParts.push(`(${changedFields.join(", ")})`);
                    if (membersChanged) {
                        const memberParts = [];
                        if (addedNames.length > 0)
                            memberParts.push(`+${addedNames.join(", ")}`);
                        if (removedNames.length > 0)
                            memberParts.push(`-${removedNames.join(", ")}`);
                        labelParts.push(`· Members ${memberParts.join(" ")}`);
                    }
                    (0, transactionHistory_1.recordTransaction)({
                        req,
                        section: transactionHistory_1.Section.WORK,
                        module: transactionHistory_1.Module.PROJECTS,
                        page: transactionHistory_1.Page.PROJECT_DETAIL,
                        action: transactionHistory_1.Action.UPDATE,
                        actionLabel: labelParts.join(" "),
                        entityType: transactionHistory_1.EntityType.PROJECT,
                        entityId: id,
                        entityLabel: `${existingProject.code ?? ""}${existingProject.code ? " — " : ""}${existingProject.name}`,
                        beforeData: before,
                        afterData: after,
                        changedFields,
                        statusCode: 200,
                        metadata: membersChanged ? { added: addedNames, removed: removedNames } : null,
                    });
                }
            }
            res.status(200).json({
                success: true,
                data: project,
                message: "Project updated successfully",
            });
        }
        catch (error) {
            console.error("Update project error:", error);
            if (error instanceof types_1.NotFoundError) {
                res.status(404).json({
                    success: false,
                    error: error.message,
                });
                return;
            }
            if (error instanceof types_1.ValidationError) {
                res.status(400).json({
                    success: false,
                    error: error.message,
                });
                return;
            }
            res.status(500).json({
                success: false,
                error: "Failed to update project",
            });
        }
    }
    /**
     * Soft delete project (tenant-aware)
     */
    static async deleteProject(req, res) {
        try {
            if (!req.tenantId || !req.user) {
                res.status(400).json({
                    success: false,
                    error: "Tenant context and authentication required",
                });
                return;
            }
            const { id } = req.params;
            const project = await database_1.prisma.project.findFirst({
                where: {
                    id,
                    tenantId: req.tenantId,
                },
            });
            if (!project) {
                throw new types_1.NotFoundError("Project not found in this tenant");
            }
            // Instead of hard delete, set status to DELETED
            await database_1.prisma.project.update({
                where: { id },
                data: {
                    status: "DELETED",
                    updatedAt: new Date()
                },
            });
            (0, transactionHistory_1.recordTransaction)({
                req,
                section: transactionHistory_1.Section.WORK,
                module: transactionHistory_1.Module.PROJECTS,
                page: transactionHistory_1.Page.PROJECT_LIST,
                action: transactionHistory_1.Action.DELETE,
                actionLabel: "Project moved to trash",
                entityType: transactionHistory_1.EntityType.PROJECT,
                entityId: id,
                entityLabel: `${project.code ?? ""}${project.code ? " — " : ""}${project.name}`,
                beforeData: { status: project.status },
                afterData: { status: "DELETED" },
                changedFields: ["status"],
                statusCode: 200,
                metadata: { softDelete: true },
            });
            res.status(200).json({
                success: true,
                message: "Project moved to trash",
            });
        }
        catch (error) {
            console.error("Delete project error:", error);
            if (error instanceof types_1.NotFoundError || error instanceof types_1.ValidationError) {
                res.status(error instanceof types_1.NotFoundError ? 404 : 400).json({
                    success: false,
                    error: error.message,
                });
                return;
            }
            res.status(500).json({
                success: false,
                error: "Failed to move project to trash",
            });
        }
    }
    /**
     * Restore project from trash (tenant-aware)
     */
    static async restoreProject(req, res) {
        try {
            if (!req.tenantId || !req.user) {
                res.status(400).json({
                    success: false,
                    error: "Tenant context and authentication required",
                });
                return;
            }
            const { id } = req.params;
            const project = await database_1.prisma.project.findFirst({
                where: {
                    id,
                    tenantId: req.tenantId,
                    status: "DELETED"
                },
            });
            if (!project) {
                throw new types_1.NotFoundError("Project not found in trash");
            }
            await database_1.prisma.project.update({
                where: { id },
                data: {
                    status: "ACTIVE",
                    updatedAt: new Date()
                },
            });
            (0, transactionHistory_1.recordTransaction)({
                req,
                section: transactionHistory_1.Section.WORK,
                module: transactionHistory_1.Module.PROJECTS,
                page: transactionHistory_1.Page.PROJECT_TRASH,
                action: transactionHistory_1.Action.RESTORE,
                actionLabel: "Project restored",
                entityType: transactionHistory_1.EntityType.PROJECT,
                entityId: id,
                entityLabel: `${project.code ?? ""}${project.code ? " — " : ""}${project.name}`,
                beforeData: { status: "DELETED" },
                afterData: { status: "ACTIVE" },
                changedFields: ["status"],
                statusCode: 200,
            });
            res.status(200).json({
                success: true,
                message: "Project restored successfully",
            });
        }
        catch (error) {
            console.error("Restore project error:", error);
            res.status(500).json({
                success: false,
                error: "Failed to restore project",
            });
        }
    }
    /**
     * Permanently delete project (tenant-aware)
     */
    static async permanentDeleteProject(req, res) {
        try {
            if (!req.tenantId || !req.user) {
                res.status(400).json({
                    success: false,
                    error: "Tenant context and authentication required",
                });
                return;
            }
            const { id } = req.params;
            const project = await database_1.prisma.project.findFirst({
                where: {
                    id,
                    tenantId: req.tenantId,
                    status: "DELETED"
                },
            });
            if (!project) {
                throw new types_1.NotFoundError("Project not found in trash");
            }
            // Here we do the actual hard delete
            await database_1.prisma.project.delete({
                where: { id },
            });
            (0, transactionHistory_1.recordTransaction)({
                req,
                section: transactionHistory_1.Section.WORK,
                module: transactionHistory_1.Module.PROJECTS,
                page: transactionHistory_1.Page.PROJECT_TRASH,
                action: transactionHistory_1.Action.PERMANENT_DELETE,
                actionLabel: "Project permanently deleted",
                entityType: transactionHistory_1.EntityType.PROJECT,
                entityId: id,
                entityLabel: `${project.code ?? ""}${project.code ? " — " : ""}${project.name}`,
                statusCode: 200,
            });
            res.status(200).json({
                success: true,
                message: "Project permanently deleted",
            });
        }
        catch (error) {
            console.error("Permanent delete project error:", error);
            res.status(500).json({
                success: false,
                error: "Failed to delete project permanently",
            });
        }
    }
    /**
     * Empty trash (Permanently delete all DELETED projects for tenant)
     */
    static async emptyTrash(req, res) {
        try {
            if (!req.tenantId || !req.user) {
                res.status(400).json({
                    success: false,
                    error: "Tenant context and authentication required",
                });
                return;
            }
            const { count } = await database_1.prisma.project.deleteMany({
                where: {
                    tenantId: req.tenantId,
                    status: "DELETED"
                },
            });
            (0, transactionHistory_1.recordTransaction)({
                req,
                section: transactionHistory_1.Section.WORK,
                module: transactionHistory_1.Module.PROJECTS,
                page: transactionHistory_1.Page.PROJECT_TRASH,
                action: transactionHistory_1.Action.BULK_PERMANENT_DELETE,
                actionLabel: `Trash emptied (${count} projects)`,
                entityType: transactionHistory_1.EntityType.PROJECT,
                correlationId: (0, crypto_1.randomUUID)(),
                metadata: { deleted: count, source: "empty_trash" },
                statusCode: 200,
            });
            res.status(200).json({
                success: true,
                message: `Trash emptied: ${count} projects permanently deleted`,
                data: { deletedCount: count }
            });
        }
        catch (error) {
            console.error("Empty trash error:", error);
            res.status(500).json({
                success: false,
                error: "Failed to empty trash",
            });
        }
    }
    /**
     * Bulk restore projects from trash
     */
    static async bulkRestoreProjects(req, res) {
        try {
            if (!req.tenantId || !req.user) {
                res.status(400).json({
                    success: false,
                    error: "Tenant context and authentication required",
                });
                return;
            }
            const { ids } = req.body;
            if (!ids || !Array.isArray(ids)) {
                res.status(400).json({
                    success: false,
                    error: "Project IDs array required",
                });
                return;
            }
            const { count } = await database_1.prisma.project.updateMany({
                where: {
                    id: { in: ids },
                    tenantId: req.tenantId,
                    status: "DELETED"
                },
                data: {
                    status: "ACTIVE",
                    updatedAt: new Date()
                },
            });
            (0, transactionHistory_1.recordTransaction)({
                req,
                section: transactionHistory_1.Section.WORK,
                module: transactionHistory_1.Module.PROJECTS,
                page: transactionHistory_1.Page.PROJECT_TRASH,
                action: transactionHistory_1.Action.BULK_RESTORE,
                actionLabel: `Projects restored (${count})`,
                entityType: transactionHistory_1.EntityType.PROJECT,
                afterData: { status: "ACTIVE" },
                changedFields: ["status"],
                correlationId: (0, crypto_1.randomUUID)(),
                metadata: { targetIds: ids, requested: ids.length, restored: count },
                statusCode: 200,
            });
            res.status(200).json({
                success: true,
                message: `${count} projects restored successfully`,
                data: { restoredCount: count }
            });
        }
        catch (error) {
            console.error("Bulk restore error:", error);
            res.status(500).json({
                success: false,
                error: "Failed to restore projects",
            });
        }
    }
    /**
     * Bulk permanently delete projects
     */
    static async bulkPermanentDeleteProjects(req, res) {
        try {
            if (!req.tenantId || !req.user) {
                res.status(400).json({
                    success: false,
                    error: "Tenant context and authentication required",
                });
                return;
            }
            const { ids } = req.body;
            if (!ids || !Array.isArray(ids)) {
                res.status(400).json({
                    success: false,
                    error: "Project IDs array required",
                });
                return;
            }
            const { count } = await database_1.prisma.project.deleteMany({
                where: {
                    id: { in: ids },
                    tenantId: req.tenantId,
                    status: "DELETED"
                },
            });
            (0, transactionHistory_1.recordTransaction)({
                req,
                section: transactionHistory_1.Section.WORK,
                module: transactionHistory_1.Module.PROJECTS,
                page: transactionHistory_1.Page.PROJECT_TRASH,
                action: transactionHistory_1.Action.BULK_PERMANENT_DELETE,
                actionLabel: `Projects permanently deleted (${count})`,
                entityType: transactionHistory_1.EntityType.PROJECT,
                correlationId: (0, crypto_1.randomUUID)(),
                metadata: { targetIds: ids, requested: ids.length, deleted: count },
                statusCode: 200,
            });
            res.status(200).json({
                success: true,
                message: `${count} projects permanently deleted`,
                data: { deletedCount: count }
            });
        }
        catch (error) {
            console.error("Bulk permanent delete error:", error);
            res.status(500).json({
                success: false,
                error: "Failed to delete projects permanently",
            });
        }
    }
    /**
     * Get all projects in trash (tenant-aware)
     */
    static async getTrashProjects(req, res) {
        try {
            if (!req.tenantId || !req.user) {
                res.status(400).json({
                    success: false,
                    error: "Tenant context and authentication required",
                });
                return;
            }
            const { page, limit, search } = req.query;
            const where = {
                tenantId: req.tenantId,
                status: "DELETED",
            };
            if (search) {
                const q = String(search).trim();
                where.OR = [
                    { name: { contains: q, mode: "insensitive" } },
                    { code: { contains: q, mode: "insensitive" } },
                ];
            }
            if (page && limit) {
                const p = Number(page);
                const l = Number(limit);
                const skip = (p - 1) * l;
                const [projects, total] = await Promise.all([
                    database_1.prisma.project.findMany({
                        where,
                        include: {
                            projectManager: {
                                select: { id: true, name: true, avatarUrl: true },
                            },
                        },
                        orderBy: { updatedAt: "desc" },
                        skip,
                        take: l,
                    }),
                    database_1.prisma.project.count({ where }),
                ]);
                res.status(200).json({
                    success: true,
                    data: projects,
                    pagination: {
                        total,
                        page: p,
                        limit: l,
                        pages: Math.ceil(total / l),
                    }
                });
                return;
            }
            // Fallback for non-paginated requests
            const projects = await database_1.prisma.project.findMany({
                where,
                include: {
                    projectManager: {
                        select: { id: true, name: true, avatarUrl: true },
                    },
                },
                orderBy: { updatedAt: "desc" }
            });
            res.status(200).json({
                success: true,
                data: projects,
            });
        }
        catch (error) {
            console.error("Get trash projects error:", error);
            res.status(500).json({
                success: false,
                error: "Failed to fetch trashed projects",
            });
        }
    }
    /**
     * Get project statistics (tenant-aware)
     */
    static async getProjectStats(req, res) {
        try {
            if (!req.tenantId || !req.user) {
                res.status(400).json({
                    success: false,
                    error: "Tenant context and authentication required",
                });
                return;
            }
            const { id } = req.params;
            const project = await database_1.prisma.project.findFirst({
                where: {
                    id,
                    tenantId: req.tenantId,
                },
                select: {
                    id: true,
                    name: true,
                    code: true,
                    status: true,
                },
            });
            if (!project) {
                throw new types_1.NotFoundError("Project not found in this tenant");
            }
            // Get detailed ticket statistics
            const ticketStats = await database_1.prisma.ticket.groupBy({
                by: ["status", "priority"],
                where: {
                    projectId: id,
                    tenantId: req.tenantId,
                },
                _count: true,
            });
            // Get recent tickets
            const recentTickets = await database_1.prisma.ticket.findMany({
                where: {
                    projectId: id,
                    tenantId: req.tenantId,
                },
                include: {
                    assignee: { select: { name: true, workEmail: true } },
                    createdBy: { select: { name: true, workEmail: true } },
                },
                orderBy: { createdAt: "desc" },
                take: 10,
            });
            // Calculate totals
            const totalTickets = await database_1.prisma.ticket.count({
                where: { projectId: id, tenantId: req.tenantId },
            });
            const completedTickets = await database_1.prisma.ticket.count({
                where: {
                    projectId: id,
                    tenantId: req.tenantId,
                    status: "COMPLETED",
                },
            });
            const inProgressTickets = await database_1.prisma.ticket.count({
                where: {
                    projectId: id,
                    tenantId: req.tenantId,
                    status: "IN_PROGRESS",
                },
            });
            const stats = {
                project: {
                    ...project,
                    totalTickets,
                    completedTickets,
                    inProgressTickets,
                },
                ticketStats,
                recentTickets,
            };
            res.status(200).json({
                success: true,
                data: stats,
            });
        }
        catch (error) {
            console.error("Get project stats error:", error);
            if (error instanceof types_1.NotFoundError) {
                res.status(404).json({
                    success: false,
                    error: error.message,
                });
                return;
            }
            res.status(500).json({
                success: false,
                error: "Failed to fetch project statistics",
            });
        }
    }
    /**
     * Get projects for dropdown/select (tenant-aware)
     */
    static async getProjectsForSelect(req, res) {
        try {
            if (!req.tenantId || !req.user) {
                res.status(400).json({
                    success: false,
                    error: "Tenant context and authentication required",
                });
                return;
            }
            const { customerId } = req.query;
            const where = {
                tenantId: req.tenantId,
                status: { not: "DELETED" },
            };
            if (customerId) {
                let projectIds = [];
                const customerRes = await dbpool_1.default.query(`SELECT client_id FROM customers WHERE tenant_id = $1 AND id = $2`, [req.tenantId, customerId]);
                const clientId = customerRes.rows[0]?.client_id;
                if (clientId) {
                    const clientProjectRes = await dbpool_1.default.query(`SELECT project_id FROM client_projects WHERE tenant_id = $1 AND client_id = $2`, [req.tenantId, clientId]);
                    projectIds.push(...clientProjectRes.rows.map((row) => row.project_id));
                }
                // Also check direct project links in customer_projects
                try {
                    const custProjectRes = await dbpool_1.default.query(`SELECT project_id FROM customer_projects WHERE tenant_id = $1 AND customer_id = $2`, [req.tenantId, customerId]);
                    projectIds.push(...custProjectRes.rows.map((row) => row.project_id));
                }
                catch (e) {
                    // in case customer_projects table not yet queried
                }
                projectIds = Array.from(new Set(projectIds));
                if (projectIds.length > 0) {
                    where.id = { in: projectIds };
                }
                else {
                    where.id = { in: [] };
                }
            }
            const projects = await database_1.prisma.project.findMany({
                where,
                select: {
                    id: true,
                    name: true,
                    code: true,
                },
                orderBy: { name: "asc" },
            });
            console.log(`[ProjectSelect] Found ${projects.length} projects for tenant ${req.tenantId} (customerId: ${customerId || 'none'})`);
            const formattedProjects = projects.map(p => ({
                value: p.id,
                label: p.name,
                code: p.code
            }));
            res.status(200).json({
                success: true,
                data: formattedProjects,
            });
        }
        catch (error) {
            console.error("Get projects for select error:", error);
            res.status(500).json({
                success: false,
                error: "Failed to fetch projects for selection",
            });
        }
    }
    /**
     * Get rich project data for selection screen (tenant-aware + role-based)
     */
    static async getSelectionProjects(req, res) {
        try {
            if (!req.tenantId || !req.user) {
                res.status(400).json({
                    success: false,
                    error: "Tenant and Auth required",
                });
                return;
            }
            const userId = req.user.id;
            const tenantId = req.tenantId;
            const userRole = req.user.role;
            const cacheKey = `projects:selection:${userId}`;
            // 1. Try Cache
            /*
            // Commented out until cacheService is imported/available in context or we decide to enable it
            const cached = await cacheService.get(cacheKey);
            if (cached) {
               res.status(200).json({ success: true, data: cached } as ApiResponse);
               return;
            }
            */
            // 2. Determine Project Scope based on Role
            let whereClause = {
                tenantId,
                status: { notIn: ["ARCHIVED", "DELETED"] }, // Exclude archived and deleted
            };
            // STRICT LOGIC: Always restrict to projects the user is explicitly part of for selection
            whereClause.OR = [
                { projectManagerId: userId },
                { members: { some: { userId } } },
            ];
            // 3. Fetch Projects
            const projects = await database_1.prisma.project.findMany({
                where: whereClause,
                select: {
                    id: true,
                    name: true,
                    code: true,
                    description: true,
                    status: true,
                    projectManagerId: true,
                    projectManager: {
                        select: { name: true, id: true },
                    },
                    members: {
                        take: 5, // Limit mostly members for UI
                        select: {
                            user: { select: { id: true, name: true, position: true } },
                        },
                    },
                    _count: {
                        select: { members: true },
                    },
                },
                orderBy: { updatedAt: "desc" },
            });
            // 4. Aggregate Ticket Stats (Real Data)
            // We do this in parallel for performance, or use a complex groupBy
            // For generic Prisma, iterating is safest for complex counts unless we use raw query
            const enrichedProjects = await Promise.all(projects.map(async (p) => {
                const ticketStats = await database_1.prisma.ticket.groupBy({
                    by: ["status"],
                    where: {
                        projectId: p.id,
                        tenantId,
                    },
                    _count: { _all: true },
                });
                let total = 0;
                let done = 0;
                let inProgress = 0;
                ticketStats.forEach((stat) => {
                    const count = stat._count._all;
                    const status = stat.status?.toLowerCase() || "";
                    total += count;
                    // broader check for done states
                    if (["completed", "done", "closed", "resolved"].includes(status)) {
                        done += count;
                    }
                    // broader check for in-progress states
                    if ([
                        "in_progress",
                        "in progress",
                        "active",
                        "in_review",
                        "testing",
                        "qa",
                        "dev",
                        "development",
                    ].includes(status)) {
                        inProgress += count;
                    }
                });
                return {
                    ...p,
                    totalTickets: total,
                    completedTickets: done,
                    inProgressTickets: inProgress,
                    memberCount: p._count.members,
                };
            }));
            // 5. Cache Result (TTL 5 mins)
            // await cacheService.set(cacheKey, enrichedProjects, 300);
            res.status(200).json({
                success: true,
                data: enrichedProjects,
            });
        }
        catch (error) {
            console.error("Get selection projects error:", error);
            res.status(500).json({
                success: false,
                error: "Failed to fetch selection projects",
            });
        }
    }
    /**
     * Get projects where user is a member (tenant-aware) (LEGACY / SIMPLE)
     */
    static async getUserProjects(req, res) {
        try {
            if (!req.tenantId || !req.user) {
                res.status(400).json({
                    success: false,
                    error: "Tenant context and authentication required",
                });
                return;
            }
            const userId = req.user.id;
            const userRole = req.user.role;
            const tenantId = req.tenantId;
            const explicitOnly = req.query.explicitOnly === 'true';
            const hasManagePermission = await rbac_service_1.RBACService.hasPermission(userId, tenantId, permissions_1.Permissions.PROJECT_MANAGE, userRole);
            const whereClause = {
                tenantId,
                status: { notIn: ["ARCHIVED", "DELETED", "archived", "deleted"] },
            };
            if (explicitOnly || !hasManagePermission) {
                whereClause.OR = [
                    { projectManagerId: userId },
                    { members: { some: { userId } } },
                ];
            }
            const projects = await database_1.prisma.project.findMany({
                where: whereClause,
                select: {
                    id: true,
                    name: true,
                    code: true,
                    description: true,
                },
                orderBy: { name: "asc" },
            });
            const projectOptions = projects.map((project) => ({
                value: project.id,
                label: project.name,
                code: project.code,
                description: project.description,
            }));
            res.status(200).json({
                success: true,
                data: projectOptions,
            });
        }
        catch (error) {
            console.error("Get user projects error:", error);
            res.status(500).json({
                success: false,
                error: "Failed to fetch user projects",
            });
        }
    }
    /**
     * Get projects where user is a member or project manager (for ticket creation)
     */
    static async getUserProjectsForTickets(req, res) {
        try {
            if (!req.tenantId || !req.user) {
                res.status(400).json({
                    success: false,
                    error: "Tenant context and authentication required",
                });
                return;
            }
            const userId = req.user.id;
            const userRole = req.user.role;
            const tenantId = req.tenantId;
            const hasManagePermission = await rbac_service_1.RBACService.hasPermission(userId, tenantId, permissions_1.Permissions.PROJECT_MANAGE, userRole);
            const whereClause = {
                tenantId,
                status: { notIn: ["ARCHIVED", "DELETED", "archived", "deleted"] },
            };
            if (!hasManagePermission) {
                whereClause.OR = [
                    { projectManagerId: userId },
                    { members: { some: { userId } } },
                ];
            }
            const projects = await database_1.prisma.project.findMany({
                where: whereClause,
                select: {
                    id: true,
                    name: true,
                    code: true,
                    description: true,
                },
                orderBy: { name: "asc" },
            });
            const projectOptions = projects.map((project) => ({
                value: project.id,
                label: project.name,
                code: project.code,
                description: project.description,
            }));
            res.status(200).json({
                success: true,
                data: projectOptions,
            });
        }
        catch (error) {
            console.error("Get user projects for tickets error:", error);
            res.status(500).json({
                success: false,
                error: "Failed to fetch user projects for tickets",
            });
        }
    }
    /**
     * Add team member to project (tenant-aware)
     */
    static async addTeamMember(req, res) {
        try {
            if (!req.tenantId || !req.user) {
                res.status(400).json({
                    success: false,
                    error: "Tenant context and authentication required",
                });
                return;
            }
            const { id } = req.params;
            const { userId } = req.body;
            if (!userId) {
                res.status(400).json({
                    success: false,
                    error: "User ID is required",
                });
                return;
            }
            const [project, user] = await Promise.all([
                database_1.prisma.project.findFirst({
                    where: { id, tenantId: req.tenantId },
                    include: { members: true },
                }),
                database_1.prisma.user.findFirst({
                    where: { id: userId, tenantId: req.tenantId, isActive: true },
                }),
            ]);
            if (!project) {
                throw new types_1.NotFoundError("Project not found in this tenant");
            }
            if (!user) {
                throw new types_1.NotFoundError("User not found in this tenant");
            }
            // Check if user is already a team member
            const isAlreadyMember = project.members.some((member) => member.userId === userId);
            if (isAlreadyMember) {
                throw new types_1.ValidationError("User is already a team member");
            }
            // Add the team member
            await database_1.prisma.projectMember.create({
                data: {
                    projectId: id,
                    userId,
                    role: "member",
                },
            });
            // Get updated project
            const updatedProject = await database_1.prisma.project.findFirst({
                where: { id },
                include: {
                    members: {
                        select: {
                            user: {
                                select: {
                                    id: true,
                                    name: true,
                                    workEmail: true,
                                    position: true,
                                },
                            },
                        },
                    },
                },
            });
            (0, transactionHistory_1.recordTransaction)({
                req,
                section: transactionHistory_1.Section.WORK,
                module: transactionHistory_1.Module.PROJECTS,
                page: transactionHistory_1.Page.PROJECT_DETAIL,
                action: transactionHistory_1.Action.CREATE,
                actionLabel: "Team member added",
                entityType: transactionHistory_1.EntityType.PROJECT_MEMBER,
                entityId: userId,
                entityLabel: user.name ?? user.workEmail ?? userId,
                parentEntityType: transactionHistory_1.EntityType.PROJECT,
                parentEntityId: id,
                afterData: { userId, role: "member" },
                statusCode: 200,
            });
            res.status(200).json({
                success: true,
                data: updatedProject,
                message: "Team member added successfully",
            });
        }
        catch (error) {
            console.error("Add team member error:", error);
            if (error instanceof types_1.NotFoundError || error instanceof types_1.ValidationError) {
                res.status(error instanceof types_1.NotFoundError ? 404 : 400).json({
                    success: false,
                    error: error.message,
                });
                return;
            }
            res.status(500).json({
                success: false,
                error: "Failed to add team member",
            });
        }
    }
    /**
     * Get project members for dropdown/select (tenant-aware)
     */
    static async getProjectMembers(req, res) {
        try {
            if (!req.tenantId || !req.user) {
                res.status(400).json({
                    success: false,
                    error: "Tenant context and authentication required",
                });
                return;
            }
            const { id } = req.params;
            const project = await database_1.prisma.project.findFirst({
                where: {
                    id,
                    tenantId: req.tenantId,
                },
                include: {
                    projectManager: {
                        select: {
                            id: true,
                            name: true,
                            workEmail: true,
                            position: true,
                            avatarUrl: true,
                        },
                    },
                    members: {
                        select: {
                            user: {
                                select: {
                                    id: true,
                                    name: true,
                                    workEmail: true,
                                    position: true,
                                    avatarUrl: true,
                                },
                            },
                        },
                    },
                },
            });
            if (!project) {
                throw new types_1.NotFoundError("Project not found in this tenant");
            }
            // Combine project manager and team members
            const allMembers = [
                {
                    value: project.projectManager.id,
                    label: project.projectManager.name,
                    position: project.projectManager.position?.title || "N/A",
                    workEmail: project.projectManager.workEmail,
                    avatarUrl: project.projectManager.avatarUrl,
                    isProjectManager: true,
                },
                ...project.members.map((member) => ({
                    value: member.user.id,
                    label: member.user.name,
                    position: member.user.position?.title || "N/A",
                    workEmail: member.user.workEmail,
                    avatarUrl: member.user.avatarUrl,
                    isProjectManager: false,
                })),
            ];
            // Remove duplicates (in case project manager is also in members list)
            const uniqueMembers = allMembers.filter((member, index, self) => index === self.findIndex((m) => m.value === member.value));
            const members = uniqueMembers;
            res.status(200).json({
                success: true,
                data: members,
            });
        }
        catch (error) {
            console.error("Get project members error:", error);
            if (error instanceof types_1.NotFoundError) {
                res.status(404).json({
                    success: false,
                    error: error.message,
                });
                return;
            }
            res.status(500).json({
                success: false,
                error: "Failed to fetch project members",
            });
        }
    }
    /**
     * Get tickets assigned to current user in a project (for daily updates)
     */
    static async getMyTicketsByProject(req, res) {
        try {
            if (!req.tenantId || !req.user) {
                res.status(400).json({
                    success: false,
                    error: "Tenant context and authentication required",
                });
                return;
            }
            const { id } = req.params; // project ID
            // Verify project exists and user has access
            const project = await database_1.prisma.project.findFirst({
                where: {
                    id,
                    tenantId: req.tenantId,
                },
            });
            if (!project) {
                throw new types_1.NotFoundError("Project not found in this tenant");
            }
            // Get tickets assigned to current user in this project
            const tickets = await database_1.prisma.ticket.findMany({
                where: {
                    projectId: id,
                    tenantId: req.tenantId,
                    assigneeId: req.user.id,
                    isDeleted: false,
                },
                select: {
                    id: true,
                    ticketNumber: true,
                    title: true,
                    status: true,
                    priority: true,
                },
                orderBy: { ticketNumber: "desc" },
            });
            res.status(200).json({
                success: true,
                data: tickets,
            });
        }
        catch (error) {
            console.error("Get my tickets by project error:", error);
            if (error instanceof types_1.NotFoundError) {
                res.status(404).json({
                    success: false,
                    error: error.message,
                });
                return;
            }
            res.status(500).json({
                success: false,
                error: "Failed to fetch tickets for this project",
            });
        }
    }
    /**
     * Get all tickets for a project that user has access to (for daily updates)
     */
    static async getProjectTickets(req, res) {
        try {
            if (!req.tenantId || !req.user) {
                res.status(400).json({
                    success: false,
                    error: "Tenant context and authentication required",
                });
                return;
            }
            const { id } = req.params; // project ID
            // Verify project exists and user has access
            const project = await database_1.prisma.project.findFirst({
                where: {
                    id,
                    tenantId: req.tenantId,
                },
                include: {
                    members: {
                        where: { userId: req.user.id },
                    },
                },
            });
            if (!project) {
                throw new types_1.NotFoundError("Project not found in this tenant");
            }
            // Check if user is project manager or member
            const isProjectManager = project.projectManagerId === req.user.id;
            const isMember = project.members.length > 0;
            if (!isProjectManager && !isMember) {
                throw new types_1.AuthorizationError("You do not have access to this project");
            }
            // Get all tickets in this project
            const tickets = await database_1.prisma.ticket.findMany({
                where: {
                    projectId: id,
                    tenantId: req.tenantId,
                    isDeleted: false,
                },
                select: {
                    id: true,
                    ticketNumber: true,
                    title: true,
                    status: true,
                    priority: true,
                },
                orderBy: { ticketNumber: "desc" },
            });
            res.status(200).json({
                success: true,
                data: tickets,
            });
        }
        catch (error) {
            console.error("Get project tickets error:", error);
            if (error instanceof types_1.NotFoundError) {
                res.status(404).json({
                    success: false,
                    error: error.message,
                });
                return;
            }
            if (error instanceof types_1.AuthorizationError) {
                res.status(403).json({
                    success: false,
                    error: error.message,
                });
                return;
            }
            res.status(500).json({
                success: false,
                error: "Failed to fetch project tickets",
            });
        }
    }
    /**
     * Remove team member from project (tenant-aware)
     */
    static async removeTeamMember(req, res) {
        try {
            if (!req.tenantId || !req.user) {
                res.status(400).json({
                    success: false,
                    error: "Tenant context and authentication required",
                });
                return;
            }
            const { id, userId } = req.params;
            const project = await database_1.prisma.project.findFirst({
                where: { id, tenantId: req.tenantId },
                include: { members: true },
            });
            if (!project) {
                throw new types_1.NotFoundError("Project not found in this tenant");
            }
            // Check if user is actually a team member
            const isMember = project.members.some((member) => member.userId === userId);
            if (!isMember) {
                throw new types_1.ValidationError("User is not a team member of this project");
            }
            // Remove the team member
            await database_1.prisma.projectMember.deleteMany({
                where: {
                    projectId: id,
                    userId: userId,
                },
            });
            // Get updated project
            const updatedProject = await database_1.prisma.project.findFirst({
                where: { id },
                include: {
                    members: {
                        select: {
                            user: {
                                select: {
                                    id: true,
                                    name: true,
                                    workEmail: true,
                                    position: true,
                                },
                            },
                        },
                    },
                },
            });
            (0, transactionHistory_1.recordTransaction)({
                req,
                section: transactionHistory_1.Section.WORK,
                module: transactionHistory_1.Module.PROJECTS,
                page: transactionHistory_1.Page.PROJECT_DETAIL,
                action: transactionHistory_1.Action.DELETE,
                actionLabel: "Team member removed",
                entityType: transactionHistory_1.EntityType.PROJECT_MEMBER,
                entityId: userId,
                parentEntityType: transactionHistory_1.EntityType.PROJECT,
                parentEntityId: id,
                beforeData: { userId, role: "member" },
                statusCode: 200,
            });
            res.status(200).json({
                success: true,
                data: updatedProject,
                message: "Team member removed successfully",
            });
        }
        catch (error) {
            console.error("Remove team member error:", error);
            if (error instanceof types_1.NotFoundError || error instanceof types_1.ValidationError) {
                res.status(error instanceof types_1.NotFoundError ? 404 : 400).json({
                    success: false,
                    error: error.message,
                });
                return;
            }
            res.status(500).json({
                success: false,
                error: "Failed to remove team member",
            });
        }
    }
}
exports.ProjectController = ProjectController;
exports.default = ProjectController;
//# sourceMappingURL=projectController.js.map