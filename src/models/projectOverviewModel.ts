import pool from "../config/dbpool";
import { syncTestScopeProjectName } from "../db/testScopeSchema";

export interface ProjectOverviewData {
  project: {
    id: string;
    name: string;
    status: string;
    startDate: Date;
    endDate: Date | null;
    description: string | null;
    progress: number;
    projectHead: string;
    teamCount: number;
    code: string | null;
    projectHeadAvatar: string | null
  };
  ticketSummary: {
    total: number;
    completed: number;
    inProgress: number;
    notStarted: number;
  };
  sprintSummary: {
    total: number;
    completed: number;
    inProgress: number;
    notStarted: number;
  };
  timeStats: {
    totalHours: number;
    daysWorked: number;
  };
  sprints: Array<{
    id: string;
    name: string;
    description: string | null;
    startDate: Date | null;
    endDate: Date | null;
    status: string;
    progress: number;
    ticketCount: number;
    completedCount: number;
    tickets: Array<{
      id: string;
      ticketNumber: string;
      title: string;
      status: string;
      priority: string | null;
      assigneeName: string | null;
      assigneeAvatar: string | null;
      startDate: Date | null;
      endDate: Date | null;
      dueDate: Date | null;
    }>;
  }>;
  team: Array<{
    id: string;
    name: string;
    avatarUrl: string | null;
    contribution: number;
    done: number;
    active: number;
    todo: number;
    totalHours: number;
  }>;
  activities: Array<{
    id: string;
    action: string;
    userName: string;
    ticketNumber: string;
    ticketTitle: string;
    timestamp: Date;
  }>;
  insights: string[];
}

export interface TimelineTicket {
  id: string;
  ticketNumber: string;
  title: string;
  status: string;
  priority: string | null;
  assigneeName: string | null;
  assigneeAvatar: string | null;
  startDate: Date | null;
  endDate: Date | null;
  dueDate: Date | null;
  sprintName: string | null;
  estimateHours: number;
  trackedSeconds: number;
}

export class ProjectOverviewModel {
  static async getOverviewData(projectId: string, tenantId: string): Promise<ProjectOverviewData> {
    const client = await pool.connect();
    try {
      // 1. Project Basic Info
      const projectRes = await client.query(
        `SELECT p.id, p.name, p.status, p.start_date, p.end_date, p.code, p.description, 
                u.name as project_head, u.avatar_url as project_head_avatar,
                (SELECT count(*) FROM project_members pm WHERE pm.project_id = p.id) as team_count
         FROM projects p
         LEFT JOIN users u ON p.project_manager_id = u.id
         WHERE p.id = $1 AND p.tenant_id = $2`,
        [projectId, tenantId]
      );
      if (projectRes.rows.length === 0) throw new Error("Project not found");
      const projectRow = projectRes.rows[0];

      // 2. Ticket Summary
      const ticketStatsRes = await client.query(
        `SELECT status, count(*) as count FROM tickets WHERE project_id = $1 AND tenant_id = $2 AND is_deleted = false GROUP BY status`,
        [projectId, tenantId]
      );
      const ticketSummary = { total: 0, completed: 0, inProgress: 0, notStarted: 0 };
      ticketStatsRes.rows.forEach(row => {
        const count = parseInt(row.count);
        const status = row.status?.toLowerCase() || '';
        ticketSummary.total += count;
        if (['completed', 'done', 'live', 'live (deployed)'].includes(status)) ticketSummary.completed += count;
        else if (['in_progress', 'in_testing', 'started', 'active'].includes(status)) ticketSummary.inProgress += count;
        else ticketSummary.notStarted += count;
      });

      // 3. Sprint Summary
      const sprintStatsRes = await client.query(
        `SELECT status, count(*) as count FROM release_plans WHERE project_id = $1 AND tenant_id = $2 AND type = 'sprint_plan' GROUP BY status`,
        [projectId, tenantId]
      );
      const sprintSummary = { total: 0, completed: 0, inProgress: 0, notStarted: 0 };
      sprintStatsRes.rows.forEach(row => {
        const count = parseInt(row.count);
        const status = row.status.toLowerCase();
        sprintSummary.total += count;
        if (status === 'completed' || status === 'done') sprintSummary.completed += count;
        else if (status === 'active' || status === 'in_progress') sprintSummary.inProgress += count;
        else sprintSummary.notStarted += count;
      });

      // 4. Time Stats
      const timeStatsRes = await client.query(
        `SELECT SUM(duration) as total_seconds FROM time_tracking_entries WHERE project_id = $1 AND tenant_id = $2`,
        [projectId, tenantId]
      );
      const totalSeconds = parseInt(timeStatsRes.rows[0].total_seconds || "0");
      const totalHours = parseFloat((totalSeconds / 3600).toFixed(1));
      const daysWorked = parseFloat((totalHours / 6).toFixed(1));

      // 5. Sprints List with Progress
      const sprintsRes = await client.query(
        `SELECT 
            rp.id, rp.version as name, rp.description, rp.start_date, rp.end_date, rp.status,
            (SELECT count(*) FROM tickets t WHERE t.release_plan_id = rp.id AND t.is_deleted = false) as ticket_count,
            (SELECT count(*) FROM tickets t WHERE t.release_plan_id = rp.id AND LOWER(t.status) IN ('completed', 'done', 'live', 'live (deployed)') AND t.is_deleted = false) as completed_count
         FROM release_plans rp
         WHERE rp.project_id = $1 AND rp.tenant_id = $2 AND rp.type = 'sprint_plan'
         ORDER BY rp.start_date ASC`,
        [projectId, tenantId]
      );
      const sprints = sprintsRes.rows.map(row => ({
        id: row.id,
        name: row.name,
        description: row.description,
        startDate: row.start_date,
        endDate: row.end_date,
        status: row.status.toLowerCase(),
        ticketCount: parseInt(row.ticket_count),
        completedCount: parseInt(row.completed_count),
        progress: row.ticket_count > 0 ? Math.round((row.completed_count / row.ticket_count) * 100) : 0,
        tickets: [] as ProjectOverviewData["sprints"][number]["tickets"]
      }));

      // 5b. Tickets nested under each sprint (for the sprint calendar + child table)
      if (sprints.length > 0) {
        const sprintIds = sprints.map(s => s.id);
        const sprintTicketsRes = await client.query(
          `SELECT t.id, t.ticket_number, t.title, t.status, t.priority, t.release_plan_id,
                  t.start_date, t.end_date, t.due_date,
                  u.name AS assignee_name, u.avatar_url AS assignee_avatar
           FROM tickets t
           LEFT JOIN users u ON t.assignee_id = u.id
           WHERE t.release_plan_id = ANY($1::text[]) AND t.tenant_id = $2 AND t.is_deleted = false
           ORDER BY t.ticket_number ASC`,
          [sprintIds, tenantId]
        );
        const ticketsBySprint = new Map<string, ProjectOverviewData["sprints"][number]["tickets"]>();
        sprintTicketsRes.rows.forEach(row => {
          const list = ticketsBySprint.get(row.release_plan_id) || [];
          list.push({
            id: row.id,
            ticketNumber: row.ticket_number,
            title: row.title,
            status: row.status,
            priority: row.priority,
            assigneeName: row.assignee_name,
            assigneeAvatar: row.assignee_avatar,
            startDate: row.start_date,
            endDate: row.end_date,
            dueDate: row.due_date
          });
          ticketsBySprint.set(row.release_plan_id, list);
        });
        sprints.forEach(s => {
          s.tickets = ticketsBySprint.get(s.id) || [];
        });
      }

      // 6. Team Progress
      const teamRes = await client.query(
        `SELECT 
            u.id, u.name, u.avatar_url,
            (SELECT count(*) FROM tickets t WHERE t.assignee_id = u.id AND t.project_id = $1 AND LOWER(t.status) IN ('completed', 'done', 'live', 'live (deployed)') AND t.is_deleted = false) as done_count,
            (SELECT count(*) FROM tickets t WHERE t.assignee_id = u.id AND t.project_id = $1 AND LOWER(t.status) IN ('in_progress', 'in_testing', 'started', 'active') AND t.is_deleted = false) as active_count,
            (SELECT count(*) FROM tickets t WHERE t.assignee_id = u.id AND t.project_id = $1 AND LOWER(t.status) IN ('not_started', 'todo', 'backlog') AND t.is_deleted = false) as todo_count,
            (SELECT SUM(duration) FROM time_tracking_entries tte WHERE tte.user_id = u.id AND tte.project_id = $1) as total_seconds
         FROM project_members pm
         JOIN users u ON pm.user_id = u.id
         WHERE pm.project_id = $1`,
        [projectId]
      );

      const team = teamRes.rows.map(row => {
        const done = parseInt(row.done_count);
        const active = parseInt(row.active_count);
        const todo = parseInt(row.todo_count);
        const assigned = done + active + todo;

        return {
          id: row.id,
          name: row.name,
          avatarUrl: row.avatar_url,
          done,
          active,
          todo,
          assigned,
          totalHours: Math.round((parseInt(row.total_seconds || "0") / 3600) * 10) / 10,
          contribution: ticketSummary.completed > 0 ? Math.round((done / ticketSummary.completed) * 100) : 0,
          totalProjectDone: ticketSummary.completed
        };
      });

      // Sort team by contribution (highest percentage first)
      team.sort((a, b) => b.contribution - a.contribution);

      // 7. Recent Activities
      const activitiesRes = await client.query(
        `SELECT al.id, al.action, al.timestamp, u.name as user_name, t.ticket_number, t.title as ticket_title
         FROM ticket_activity_log al
         JOIN users u ON al.performed_by_id = u.id
         JOIN tickets t ON al.ticket_id = t.id
         WHERE t.project_id = $1 AND al.tenant_id = $2
         ORDER BY al.timestamp DESC LIMIT 10`,
        [projectId, tenantId]
      );
      const activities = activitiesRes.rows.map(row => ({
        id: row.id,
        action: row.action,
        userName: row.user_name,
        ticketNumber: row.ticket_number,
        ticketTitle: row.ticket_title,
        timestamp: row.timestamp
      }));

      // 8. Generate Insights (Rule-based)
      const insights: string[] = [];
      if (ticketSummary.notStarted > (ticketSummary.total * 0.5)) {
        insights.push(`${ticketSummary.notStarted} tickets remain unstarted across the project.`);
      }
      sprints.forEach(s => {
        if (s.status === 'active' && s.endDate && new Date(s.endDate) < new Date() && s.progress < 100) {
          insights.push(`${s.name} is behind schedule - consider redistributing tickets.`);
        }
      });
      team.forEach(m => {
        if (m.todo > 10) {
          insights.push(`${m.name} has ${m.todo} unstarted tickets - potential workload imbalance.`);
        }
      });

      const projectProgress = ticketSummary.total > 0 ? Math.round((ticketSummary.completed / ticketSummary.total) * 100) : 0;

      return {
        project: {
          id: projectRow.id,
          code: projectRow.code,
          name: projectRow.name,
          description: projectRow.description,
          startDate: projectRow.start_date,
          endDate: projectRow.end_date,
          status: projectRow.status,
          progress: projectProgress,
          projectHead: projectRow.project_head || 'Not Assigned',
          projectHeadAvatar: projectRow.project_head_avatar,
          teamCount: parseInt(projectRow.team_count || "0")
        },
        ticketSummary,
        sprintSummary,
        timeStats: {
          totalHours,
          daysWorked
        },
        sprints,
        team,
        activities,
        insights
      };

    } finally {
      client.release();
    }
  }

  /**
   * All project tickets for the timeline view. Loaded on demand (separate from
   * the overview payload) so the heavier per-ticket query only runs when the
   * Timeline tab is opened.
   */
  static async getTimelineTickets(projectId: string, tenantId: string): Promise<TimelineTicket[]> {
    const res = await pool.query(
      `SELECT t.id, t.ticket_number, t.title, t.status, t.priority,
              t.start_date, t.end_date, t.due_date, t.estimate_hours,
              u.name AS assignee_name, u.avatar_url AS assignee_avatar,
              rp.version AS sprint_name,
              COALESCE((SELECT SUM(tte.duration) FROM time_tracking_entries tte WHERE tte.ticket_id = t.id), 0) AS tracked_seconds
       FROM tickets t
       LEFT JOIN users u ON t.assignee_id = u.id
       LEFT JOIN release_plans rp ON t.release_plan_id = rp.id
       WHERE t.project_id = $1 AND t.tenant_id = $2 AND t.is_deleted = false
       ORDER BY t.start_date ASC NULLS LAST, t.ticket_number ASC`,
      [projectId, tenantId]
    );
    return res.rows.map(row => ({
      id: row.id,
      ticketNumber: row.ticket_number,
      title: row.title,
      status: row.status,
      priority: row.priority,
      assigneeName: row.assignee_name,
      assigneeAvatar: row.assignee_avatar,
      startDate: row.start_date,
      endDate: row.end_date,
      dueDate: row.due_date,
      sprintName: row.sprint_name,
      estimateHours: parseFloat(row.estimate_hours) || 0,
      trackedSeconds: parseInt(row.tracked_seconds) || 0
    }));
  }

  /**
   * Get paginated project sprints with nested tickets
   */
  static async getProjectSprintsPaginated(
    projectId: string,
    tenantId: string,
    options: {
      page?: number;
      limit?: number;
      search?: string;
      status?: string;
    } = {}
  ): Promise<{
    data: ProjectOverviewData["sprints"];
    pagination: {
      total: number;
      page: number;
      limit: number;
      pageSize: number;
      totalPages: number;
      pages: number;
    };
  }> {
    const page = Math.max(1, Number(options.page) || 1);
    const limit = Math.max(1, Number(options.limit) || 15);
    const offset = (page - 1) * limit;

    const conditions: string[] = [
      "rp.project_id = $1",
      "rp.tenant_id = $2",
      "rp.type = 'sprint_plan'",
    ];
    const values: any[] = [projectId, tenantId];

    if (options.status && options.status !== "all") {
      values.push(options.status.toLowerCase());
      conditions.push(`LOWER(rp.status) = $${values.length}`);
    }

    if (options.search && options.search.trim()) {
      values.push(`%${options.search.trim()}%`);
      const idx = values.length;
      conditions.push(`(rp.version ILIKE $${idx} OR rp.description ILIKE $${idx})`);
    }

    const whereClause = conditions.join(" AND ");

    // Total count
    const countRes = await pool.query(
      `SELECT count(*)::int AS total FROM release_plans rp WHERE ${whereClause};`,
      values
    );
    const total = countRes.rows[0]?.total || 0;

    // Sprints page
    const sprintsRes = await pool.query(
      `SELECT 
          rp.id, rp.version as name, rp.description, rp.start_date, rp.end_date, rp.status,
          (SELECT count(*) FROM tickets t WHERE t.release_plan_id = rp.id AND t.is_deleted = false) as ticket_count,
          (SELECT count(*) FROM tickets t WHERE t.release_plan_id = rp.id AND LOWER(t.status) IN ('completed', 'done', 'live', 'live (deployed)') AND t.is_deleted = false) as completed_count
       FROM release_plans rp
       WHERE ${whereClause}
       ORDER BY rp.start_date ASC, rp.created_at DESC
       LIMIT $${values.length + 1} OFFSET $${values.length + 2};`,
      [...values, limit, offset]
    );

    const sprints = sprintsRes.rows.map((row) => ({
      id: row.id,
      name: row.name,
      description: row.description,
      startDate: row.start_date,
      endDate: row.end_date,
      status: row.status.toLowerCase(),
      ticketCount: parseInt(row.ticket_count),
      completedCount: parseInt(row.completed_count),
      progress: row.ticket_count > 0 ? Math.round((row.completed_count / row.ticket_count) * 100) : 0,
      tickets: [] as ProjectOverviewData["sprints"][number]["tickets"],
    }));

    if (sprints.length > 0) {
      const sprintIds = sprints.map((s) => s.id);
      const sprintTicketsRes = await pool.query(
        `SELECT t.id, t.ticket_number, t.title, t.status, t.priority, t.release_plan_id,
                t.start_date, t.end_date, t.due_date,
                u.name AS assignee_name, u.avatar_url AS assignee_avatar
         FROM tickets t
         LEFT JOIN users u ON t.assignee_id = u.id
         WHERE t.release_plan_id = ANY($1::text[]) AND t.tenant_id = $2 AND t.is_deleted = false
         ORDER BY t.ticket_number ASC;`,
        [sprintIds, tenantId]
      );
      const ticketsBySprint = new Map<string, ProjectOverviewData["sprints"][number]["tickets"]>();
      sprintTicketsRes.rows.forEach((row) => {
        const list = ticketsBySprint.get(row.release_plan_id) || [];
        list.push({
          id: row.id,
          ticketNumber: row.ticket_number,
          title: row.title,
          status: row.status,
          priority: row.priority,
          assigneeName: row.assignee_name,
          assigneeAvatar: row.assignee_avatar,
          startDate: row.start_date,
          endDate: row.end_date,
          dueDate: row.due_date,
        });
        ticketsBySprint.set(row.release_plan_id, list);
      });
      sprints.forEach((s) => {
        s.tickets = ticketsBySprint.get(s.id) || [];
      });
    }

    const totalPages = Math.ceil(total / limit) || 1;

    return {
      data: sprints,
      pagination: {
        total,
        page,
        limit,
        pageSize: limit,
        totalPages,
        pages: totalPages,
      },
    };
  }

  /**
   * Get paginated project team progress
   */
  static async getProjectTeamPaginated(
    projectId: string,
    tenantId: string,
    options: {
      page?: number;
      limit?: number;
      search?: string;
      sortBy?: string;
    } = {}
  ): Promise<{
    data: ProjectOverviewData["team"];
    pagination: {
      total: number;
      page: number;
      limit: number;
      pageSize: number;
      totalPages: number;
      pages: number;
    };
  }> {
    const page = Math.max(1, Number(options.page) || 1);
    const limit = Math.max(1, Number(options.limit) || 15);
    const offset = (page - 1) * limit;

    const conditions: string[] = ["pm.project_id = $1"];
    const values: any[] = [projectId];

    if (options.search && options.search.trim()) {
      values.push(`%${options.search.trim()}%`);
      conditions.push(`u.name ILIKE $${values.length}`);
    }

    const whereClause = conditions.join(" AND ");

    // Total count
    const countRes = await pool.query(
      `SELECT count(*)::int AS total FROM project_members pm JOIN users u ON pm.user_id = u.id WHERE ${whereClause};`,
      values
    );
    const total = countRes.rows[0]?.total || 0;

    // Total completed tickets count for contribution %
    const projTicketsRes = await pool.query(
      `SELECT count(*)::int AS total_completed FROM tickets WHERE project_id = $1 AND tenant_id = $2 AND LOWER(status) IN ('completed', 'done', 'live', 'live (deployed)') AND is_deleted = false;`,
      [projectId, tenantId]
    );
    const totalCompleted = projTicketsRes.rows[0]?.total_completed || 0;

    // Fetch team members with stats
    const teamRes = await pool.query(
      `SELECT 
          u.id, u.name, u.avatar_url,
          (SELECT count(*) FROM tickets t WHERE t.assignee_id = u.id AND t.project_id = $1 AND LOWER(t.status) IN ('completed', 'done', 'live', 'live (deployed)') AND t.is_deleted = false) as done_count,
          (SELECT count(*) FROM tickets t WHERE t.assignee_id = u.id AND t.project_id = $1 AND LOWER(t.status) IN ('in_progress', 'in_testing', 'started', 'active') AND t.is_deleted = false) as active_count,
          (SELECT count(*) FROM tickets t WHERE t.assignee_id = u.id AND t.project_id = $1 AND LOWER(t.status) IN ('not_started', 'todo', 'backlog') AND t.is_deleted = false) as todo_count,
          (SELECT SUM(duration) FROM time_tracking_entries tte WHERE tte.user_id = u.id AND tte.project_id = $1) as total_seconds
       FROM project_members pm
       JOIN users u ON pm.user_id = u.id
       WHERE ${whereClause}`,
      values
    );

    const team = teamRes.rows.map(row => {
      const done = parseInt(row.done_count || "0");
      const active = parseInt(row.active_count || "0");
      const todo = parseInt(row.todo_count || "0");
      const assigned = done + active + todo;

      return {
        id: row.id,
        name: row.name,
        avatarUrl: row.avatar_url,
        done,
        active,
        todo,
        assigned,
        totalHours: Math.round((parseInt(row.total_seconds || "0") / 3600) * 10) / 10,
        contribution: totalCompleted > 0 ? Math.round((done / totalCompleted) * 100) : 0,
        totalProjectDone: totalCompleted
      };
    });

    if (options.sortBy === "Hours") {
      team.sort((a, b) => b.totalHours - a.totalHours);
    } else {
      team.sort((a, b) => b.contribution - a.contribution);
    }

    const pagedTeam = team.slice(offset, offset + limit);
    const totalPages = Math.ceil(total / limit) || 1;

    return {
      data: pagedTeam,
      pagination: {
        total,
        page,
        limit,
        pageSize: limit,
        totalPages,
        pages: totalPages,
      },
    };
  }

  static async update(id: string, tenantId: string, data: any): Promise<any> {
    const fields: string[] = [];
    const values: any[] = [id, tenantId];
    let idx = 3;

    if (data.name) { fields.push(`name = $${idx++}`); values.push(data.name); }
    if (data.description) { fields.push(`description = $${idx++}`); values.push(data.description); }
    if (data.status) { fields.push(`status = $${idx++}`); values.push(data.status); }

    if (fields.length === 0) return null;

    let oldName: string | null = null;
    if (data.name) {
      const prev = await pool.query(`SELECT name FROM projects WHERE id = $1 AND tenant_id = $2`, [id, tenantId]);
      oldName = prev.rows[0]?.name ?? null;
    }

    const query = `UPDATE projects SET ${fields.join(', ')}, updated_at = NOW() WHERE id = $1 AND tenant_id = $2 RETURNING *`;
    const res = await pool.query(query, values);
    const updated = res.rows[0];
    if (data.name && updated) {
      await syncTestScopeProjectName(tenantId, id, oldName, updated.name).catch((err) =>
        console.error("Failed to sync test scope project name:", err)
      );
    }
    return updated;
  }

  static async delete(id: string, tenantId: string): Promise<boolean> {
    const res = await pool.query(`DELETE FROM projects WHERE id = $1 AND tenant_id = $2`, [id, tenantId]);
    return (res.rowCount ?? 0) > 0;
  }
}
