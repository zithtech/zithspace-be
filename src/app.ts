import dotenv from "dotenv";
import path from "path";
// Load backend-local .env first (highest priority), then fall back to parent
// monorepo .env so a single root file works for both apps. dotenv.config()
// won't override variables that are already set, so order = priority.
dotenv.config();
dotenv.config({ path: path.resolve(__dirname, "../../.env") });

if (process.env.NODE_ENV !== "development") {
  require("module-alias/register");
}
import express, { Request, Response } from "express";
import cors from "cors";
import morgan from "morgan";
import { moduleEntitlementGate } from "@/modules/entitlements/entitlements.middleware";
import compression from "compression";
import cookieParser from "cookie-parser";
import rateLimit from "express-rate-limit";
import session from "express-session";
import bcrypt from "bcryptjs";

// Import configurations
import { connectDatabase, disconnectDatabase } from "@/config/database";
import gradeRoutes from "@/routes/gradeRoutes";
import testCaseRoutes from "./routes/testCaseRoutes";
import companyRoutes from "./routes/companyRoutes";

import authRoutes from "@/routes/auth";
import tenantRoutes from "@/routes/tenants";
import projectRoutes from "@/routes/projects";
import squadRoutes from "@/routes/squad";
import ticketRoutes from "@/routes/tickets";
import recruitmentRoutes from "./routes/jobRequisition.routes";
import attendanceRoutes from "@/routes/attendance";
import clientRoutes from "@/routes/clients";
import clientV2Routes from "@/routes/clientsV2";
import memberRoutes from "@/routes/members";
import shiftRoutes from "@/routes/shifts";
import transactionRoutes from "@/routes/transactions";
import transactionHistoryRoutes from "@/routes/transactionHistory";
import releasePlanRoutes from "@/routes/releasePlans";
import settingRoutes from "@/routes/settings";
import userRoutes from "@/routes/user";
import dailyUpdateRoutes from "@/routes/dailyUpdates";
import dashboardRoutes from "@/routes/dashboard";
import leaveRoutes from "@/routes/leaves";
import leaveTypeRoutes from "@/routes/leaveTypeRoutes";
import customerRoutes from "@/routes/customerRoutes";
import invoiceSettingRoutes from "@/routes/invoiceSettingsRoutes";
import invoice from "@/routes/invoice";
import invoiceTemplate from "@/routes/invoiceTemplate";
import categoryRoutes from "@/routes/categoryRoutes";
import bucketRoutes from "@/routes/buckets";
import trashRoutes from "@/routes/trash";
import bugListRoutes from "@/routes/bugList";
import sprintCompletionRoutes from "@/routes/sprintCompletion";
import sprintReportRoutes from "@/routes/sprintReport";
import sprintReportsRoutes from "@/routes/sprintReports";
import fixedHolidayRoutes from "@/routes/fixedHolidays";
import documentHubRoutes from "@/routes/documenthub";
import documentHubUploadRoutes from "@/routes/documentHubUploads";
import notionAuthRoutes from "@/routes/notionAuthRoutes";
import lettersRoutes from "@/routes/letters.routes";
import aiSettingsRoutes from "@/routes/aiSettings";
import channelRoutes from "@/routes/channels";
import messageRoutes from "@/routes/messages";
import shortcutRoutes from "@/routes/shortcut.routes";
import employeeWorkDetailRoutes from "@/routes/employeeWorkDetailes";
import employeeTimelineRoutes from "@/routes/employeeTimeline";
import skillExperienceRoutes from "@/routes/skillExperience.routes";
import escalationCategoryRoutes from "@/routes/escalationCategoryV2.routes";
import escalationStatusRoutes from "@/routes/escalationStatus.RoutesV2";
import escalationPriorityRoutes from "@/routes/escalationPriorities.Routes";

// main
import employeeOnboardingRoutes from "@/routes/onboardingRoutes";
import publicOnboardingRoutes from "@/routes/publicOnboarding.routes";
import newProfileRoutes from "@/routes/auth";
import publicTicketRoutes from "@/routes/publicTickets";
import publicDocumentRoutes from "@/routes/publicDocuments";
import publicPlaybookRoutes from "@/routes/publicPlaybooks";
import clientPortalRoutes from "@/routes/clientPortal";
import portalTicketStaffRoutes from "@/routes/portalTickets";
import momRoutes from "@/routes/moms";
import changeRequestRoutes from "@/routes/changeRequests";
import approvalRoutes from "@/routes/approvals";
import environmentRoutes from "@/routes/environments";
import deploymentRoutes from "@/routes/deployments";
import teamRoutes from "@/routes/team";
import milestoneRoutes from "@/routes/milestones";
import milestoneItemRoutes from "@/routes/milestoneItems";
import clientReleaseRoutes from "@/routes/clientReleases";
import employeeSettingsRoutes from "@/routes/employeeSettingsRoutes";
import implementationPartnerRoutes from "@/routes/implementationPartner";
import recruitmentClientRoutes from "@/routes/recruitmentClient";
import vendorRoutes from "@/routes/vendor";

import timesheetRoutes from "@/routes/timesheet";
import timeTrackingRoutes from "./routes/timeTracking";
import proxyRoutes from "@/routes/proxyRoutes";
import jiraRoutes from "@/modules/jira/jira.routes";

import companyGovernmentHolidayRouter from "@/routes/companyGovernmentHoliday.routes";
import leaveAdjustmentRoutes from "./routes/leaveAdjustmentRoutes";
import leaveAllocationRoutes from "@/routes/leaveAllocationRoutes";
import reimbursement from "@/routes/reimbursementCategory";
import employmentTypeRoutes from "@/routes/employmentTypeRoutes";
import repositoryRoutes from "@/routes/repositoryRoutes";
import departmentRoutes from "@/routes/departmentRoutes";
import subDepartmentRoutes from "@/routes/subDepartmentRoutes";
import positionRoutes from "@/routes/positionRoutes";
import calendarRoutes from "@/routes/calendar";
import linearRoutes from "@/routes/linearRoutes";
import mailRoutes from "@/routes/mail";
import notificationRoutes from "@/routes/notifications"; // Web push notification routes
import mailConfigurationRoutes from "@/routes/mailConfigurationRoutes";
import employeeExitRoutes from "@/routes/employeeExit.routes";
import leaveOriginRoutes from "@/routes/leaveOriginRoutes";
import emailHistoryRoutes from "@/routes/emailHistoryRoutes";
import leaveRequestRoutes from "@/routes/leaveRequestRoutes";
import leaveBalanceRoutes from "@/routes/leaveBalanceRoutes";
import leaveV2Routes from "@/modules/leave-v2/routes";
import performanceReportRoutes from "@/modules/performance-report/routes";
import payrollV2Routes from "@/modules/payroll/routes";
import reimbursementV2Routes from "@/modules/reimbursement-v2/routes";
import { metadataRoutes } from "@/modules/metadata";
import openingManagementV2Routes from "@/modules/opening-management/routes";
import hotspotRoutes from "@/modules/hotspot/routes";
import { pipelineRouter } from "@/modules/pipeline/routes";
import mailTemplateRoutes from "@/modules/mail-templates/routes";

import reimbursementConfigurationRoutes from "@/routes/reimbursementConfig";
import reimbursementsettingsRoutes from "@/routes/reimbursementsettingsRoutes";
import reimbursementRoutes from "@/routes/reimbursementcreateRoutes";
import rbacRoutes from "@/routes/rbac";
import candidateFormRoutes from "@/routes/candidateForm.routes";
import employeeAssetRoutes from "@/routes/employeeAssets.routes";
import noticePolicyRoutes from "@/routes/noticePolicy.routes";
import exitTypeRoutes from "@/routes/exitType.routes";
import reasonForExitRoutes from "@/routes/reasonForExit.routes";
import exitApprovalWorkflowRoutes from "@/routes/exitApprovalWorkflow.routes";

import recruitmentStatusRoutes from "@/routes/recruitmentStatus.routes";
import recruitmentActionRoutes from "@/routes/recruitmentAction.routes";
import candidateRoutes from "@/routes/candidateRoutes";
import companyDetailsRoutes from "@/modules/company-details/routes";
import yapiezRoutes from "@/modules/yapiez/routes";
import qaPlaybookRoutes from "@/modules/qa-playbooks/routes";
import qaScenarioRoutes from "@/modules/qa-scenarios/routes";
import projectAgreementRoutes from "@/modules/project-agreements/routes";
import openingManagementRoutes from "@/routes/openingManagementRoutes";
import { rabbitMQService } from "@/utils/RabbitMQService";
import { CalendarSyncWorker } from "@/workers/CalendarSyncWorker";
import { MailSyncWorker } from "@/workers/MailSyncWorker";
//import { CentralMailWorker } from "@/workers/CentralMailWorker";
import { MailController } from "@/controllers/MailController";


import leadRoutes from "@/routes/lead.routes";
import leadSettingsRoutes from "@/routes/leadSettings.routes";
import webInquiryRoutes from "@/routes/webInquiry.routes";
import generateRoutes from "@/routes/generate.routes";
import landingRoutes from "@/routes/landing";
// import escalationSettingsRoutes from "./routes/escalationSettingsRoutes";
// import escalationRoutes from "./routes/escalationRoutes";
import escalationRoutesV2 from "./routes/escalationRoutesV2";
import proposalRoutes from "@/routes/proposals";
import proposalSectionRoutes from "@/routes/proposalSections";
import proposalTemplateRoutes from "@/routes/proposalTemplates";
import projectOverviewRoutes from "./routes/projectOverviewRoutes";
import { socketService } from "@/services/socketService";
import { closeAttendancePool } from "@/db/attendancePool";
import testScopeRoutes from "@/routes/testScopeRoutes";
import qaSubmissionRoutes from "@/routes/qaSubmissionRoutes";
import qaAnalyticsRoutes from "@/routes/qaAnalyticsRoutes";
// Load environment
dotenv.config();
console.log("🚀 API Starting up...");
console.log("📅 Mounting calendar routes at /api/calendar");
console.log("🤖 DevBot deployment test — 2026-03-22");
// Create Express application
const app = express();
app.set('trust proxy', 1);


const allowedOrigins = [
  "http://localhost:3000", // Local development
  "http://localhost:3005", // Local development for internal app
  /^http:\/\/localhost:\d+$/, // Allow any localhost port (e.g. Vite 5173)
  // *.localhost subdomains (dev). MULTI-label on purpose: the dev host for a
  // tenant on the Testiez surface is {tenant}.testiez.localhost, which is two
  // labels before `.localhost`. A single-label pattern ([^.]+) matches
  // kabs.localhost but silently denies kabs.testiez.localhost.
  /^http:\/\/([a-z0-9-]+\.)+localhost(:\d+)?$/i,
  "https://zithmi.vercel.app", // Vercel production URL
  "https://www.zithtech.com",
  "https://zithspace.com",
  "https://zithmi.zithspace.com",
  /\.zithspace\.com$/,
  /\.zithtech\.com$/, // allow any subdomain like dinesh.zithtech.com
  "https://zukvo.com",
  /\.zukvo\.com$/, // allow any tenant subdomain like zithmi.zukvo.com
  // Testiez is the same app and the same API on a second brand domain, with the
  // same {tenant}.{domain} shape. See src/config/brand.ts.
  "https://testiez.com",
  /\.testiez\.com$/, // allow any tenant subdomain like zithmi.testiez.com
  /^chrome-extension:\/\/[a-z]{32}$/, // Allow Chrome extensions
];

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin) return callback(null, true); // allow server-to-server

      if (
        allowedOrigins.some(
          (o) =>
            (typeof o === "string" && o === origin) ||
            (o instanceof RegExp && o.test(origin)),
        )
      ) {
        return callback(null, true);
      }

      console.warn(`[CORS] Denied origin: ${origin}`);
      return callback(null, false);
    },
    credentials: true,
  }),
);

// Body parsing middleware
app.use(express.json({ limit: "30mb" }));
app.use(express.urlencoded({ extended: true, limit: "30mb" }));
app.use("/uploads", express.static(path.join(process.cwd(), "uploads")));

app.use(
  session({
    secret: process.env.SESSION_SECRET || "your-fallback-secret-key",
    resave: false,
    saveUninitialized: false,
    cookie: {
      secure: process.env.NODE_ENV === "production", // true in production
      httpOnly: true,
      maxAge: 24 * 60 * 60 * 1000, // 24 hours
    },
  }),
);

// Connect to PostgreSQL

// Cookie parsing middleware
app.use(cookieParser());

// Compression middleware
app.use(compression());

// Logging middleware
if (process.env.NODE_ENV === "development") {
  app.use(morgan("dev"));
} else {
  app.use(morgan("combined"));
}

// Global rate limiting
const limiter = rateLimit({
  windowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS || "900000"), // 15 minutes
  max: parseInt(process.env.RATE_LIMIT_MAX_REQUESTS || "100"), // 100 requests per window
  message: {
    success: false,
    error: "Too many requests from this IP, please try again later.",
  },
  standardHeaders: true,
  legacyHeaders: false,
});

// app.use(limiter);

// connectDatabase().catch(console.error);

// Health check endpoint (no tenant context required)
app.get("/health", (req, res) => {
  res.status(200).json({
    success: true,
    message: "Zithmi Backend V2 (Multi-Tenant) is running",
    timestamp: new Date().toISOString(),
    environment: process.env.NODE_ENV,
    version: "2.0.0",
  });
});

// Middleware to strip tenant prefix from project codes in JSON responses
function stripTenantPrefix(obj: any, tenantId: string): any {
  if (typeof obj === "string") {
    const globalPrefix = new RegExp(`${tenantId}_`, "g");
    return obj.replace(globalPrefix, "");
  }
  if (Array.isArray(obj)) {
    return obj.map((item) => stripTenantPrefix(item, tenantId));
  }
  if (obj !== null && typeof obj === "object") {
    if (obj instanceof Date || obj instanceof RegExp) {
      return obj;
    }
    if (Buffer.isBuffer(obj)) {
      return obj;
    }
    const newObj: any = {};
    for (const key of Object.keys(obj)) {
      newObj[key] = stripTenantPrefix(obj[key], tenantId);
    }
    return newObj;
  }
  return obj;
}

app.use((req: any, res: any, next: any) => {
  const originalJson = res.json;
  res.json = function (body: any) {
    if (req.tenantId && body) {
      try {
        body = stripTenantPrefix(body, req.tenantId);
      } catch (err) {
        console.error("Error cleaning tenant prefix from response:", err);
      }
    }
    return originalJson.call(this, body);
  };
  next();
});

// Entitlement gate for whole modules a product may not include (HRMS, Finance,
// Recruitment, My Hub). Mounted ONCE here, ahead of every route, so no router
// can be missed — see MODULE_PREFIX_CAPABILITIES in the entitlements module for
// the prefix list and why it lives in one place.
app.use(moduleEntitlementGate);

// API routes
app.use("/api/leave-adjustments", leaveAdjustmentRoutes);
app.use("/api/company-government-holidays", companyGovernmentHolidayRouter);
app.use("/api/leave-origins", leaveOriginRoutes);
app.use("/api/fixed-holidays", fixedHolidayRoutes);
app.get("/api/direct-test", (req, res) => {
  res.json({ success: true, message: "Direct app.get works" });
});
app.get("/api/debug-ping-unique", (req, res) => res.json({ success: true, message: "Debug route is active" }));

// System/Metadata routes (must be before wildcard /api routers)
app.use("/api/system", metadataRoutes);

import { paymentRoutes } from "./modules/payments";

app.use("/api", proxyRoutes);
app.use("/api/auth", authRoutes);
app.use("/api/payments", paymentRoutes);
app.use("/api/generate", generateRoutes);
app.use("/api/projects", projectRoutes);
app.use("/api/tenants", tenantRoutes);
app.use("/api/landing", landingRoutes);
app.use("/api/calendar", calendarRoutes);
app.use("/api/integrations/linear", linearRoutes);
app.use("/api/squads", squadRoutes);
app.use("/api/public/tickets", publicTicketRoutes);
app.use("/api/public/document", publicDocumentRoutes);
app.use("/api/public/playbooks", publicPlaybookRoutes);
app.use("/api/public/onboarding", publicOnboardingRoutes);
app.use("/api/client-portal", clientPortalRoutes);
app.use("/api/portal-tickets", portalTicketStaffRoutes);
app.use("/api/moms", momRoutes);
app.use("/api/change-requests", changeRequestRoutes);
app.use("/api/approvals", approvalRoutes);
app.use("/api/environments", environmentRoutes);
app.use("/api/deployments", deploymentRoutes);
app.use("/api/team", teamRoutes);
app.use("/api/milestones", milestoneRoutes);
app.use("/api/milestone-items", milestoneItemRoutes);
app.use("/api/client-releases", clientReleaseRoutes);
app.use("/api/tickets", ticketRoutes);
app.use("/api/pipeline", pipelineRouter);
app.use("/api/recruitment", recruitmentRoutes);
app.use("/api/attendance", attendanceRoutes);
app.use("/api/clients", clientRoutes);
app.use("/api/clients-v2", clientV2Routes);
app.use("/api/members", memberRoutes);
app.use("/api/shifts", shiftRoutes);
app.use("/api/transactions", transactionRoutes);
app.use("/api/transaction-history", transactionHistoryRoutes);
app.use("/api/release-plans", releasePlanRoutes);
app.use("/api/settings", settingRoutes);
//app.use("/api/escalation-settings", escalationSettingsRoutes);
// app.use("/api/escalations", escalationRoutes);
app.use("/api/user", userRoutes);
app.use("/api/daily-updates", dailyUpdateRoutes);
app.use("/api/dashboard", dashboardRoutes);
app.use("/api/leaves", leaveRoutes);
// app.use("/api/reimbursement-category", reimbursement);
app.use("/api/reimbursement-categories", reimbursement); // plural form
app.use("/api/repositories", repositoryRoutes);
app.use("/api/leave-types", leaveTypeRoutes);
app.use("/api/customers", customerRoutes);
app.use("/api/invoicesetting", invoiceSettingRoutes);
app.use("/api/invoices", invoice);
app.use("/api/proposals", proposalRoutes);
app.use("/api/proposal-sections", proposalSectionRoutes);
app.use("/api/proposal-templates", proposalTemplateRoutes);
app.use("/api/invoice-templates", invoiceTemplate);
app.use("/api/categories", categoryRoutes);
//app.use("/api/invoice",invoicedownload)
app.use("/api/buckets", bucketRoutes);
app.use("/api/trash", trashRoutes);
app.use("/api/bug-list", bugListRoutes);
app.use("/api/sprint-completion", sprintCompletionRoutes);
app.use("/api/sprint-report", sprintReportRoutes);
app.use("/api/sprint-reports", sprintReportsRoutes);
app.use("/api/companies", companyRoutes);
app.use("/api/grades", gradeRoutes);
app.use("/api/company-details", companyDetailsRoutes);
app.use("/api/opening-management", openingManagementRoutes);
app.use("/api/leads", leadRoutes);
app.use("/api/lead-settings", leadSettingsRoutes);

// ── Public web-inquiry endpoint (no auth, any cross-origin website) ──────────
app.use("/api/public/web-inquiry", webInquiryRoutes);

app.use("/api", skillExperienceRoutes);

app.use("/api/departments", departmentRoutes);
app.use("/api/sub-departments", subDepartmentRoutes);
  app.use("/api/positions", positionRoutes);
  app.use("/api/employment-types", employmentTypeRoutes);
  app.use("/api/documenthub", documentHubRoutes);
  app.use("/api/v2/document-hubs", documentHubUploadRoutes);
  app.use("/api/v2/auth/notion", notionAuthRoutes);
  app.use("/api/v1/auth/notion", notionAuthRoutes); // Alias for v1
  app.use("/api/hrms/letters", lettersRoutes);
app.use("/api/ai", aiSettingsRoutes);
app.use("/api/channels", channelRoutes);
app.use("/api/channels/:channelId/messages", messageRoutes);
app.use("/api/email-history", emailHistoryRoutes);
app.use("/api/timesheets", timesheetRoutes);
app.use("/api/zoho", calendarRoutes);
app.get("/api/mail/attachments/download", MailController.downloadAttachment);
// Mounted BEFORE /api/mail so the templates module owns that sub-path; the
// generic mail router has a catch-all POST /:provider/disconnect underneath it.
app.use("/api/mail/templates", mailTemplateRoutes);
app.use("/api/mail", mailRoutes);
app.use("/api/notifications", notificationRoutes);
// app.use("/api/mail-configuration", mailConfigurationRoutes);
app.use("/api/leave-allocation", leaveAllocationRoutes);
app.use("/api/leave-request", leaveRequestRoutes);
app.use("/api/leave-balances", leaveBalanceRoutes);
app.use("/api/v2/leave", leaveV2Routes);
app.use("/api/v2/qa/test-scopes", testScopeRoutes);
// Must precede the /api/v2/qa mount below — testCaseRoutes claims "/:id",
// which would otherwise swallow /api/v2/qa/submissions as a test case id.
app.use("/api/v2/qa/submissions", qaSubmissionRoutes);
app.use("/api/v2/qa/analytics", qaAnalyticsRoutes);
// Same reason as the two mounts above: "/playbooks" would be read as a test
// case id by the "/:id" route inside testCaseRoutes.
app.use("/api/v2/qa/playbooks", qaPlaybookRoutes);
// Test Scenarios — the flow grouping inside a Module Test Cases page. Mounted
// above the catch-all for the same reason: "/scenarios" is not a test case id.
app.use("/api/v2/qa/scenarios", qaScenarioRoutes);
app.use("/api/v2/qa", testCaseRoutes); // Registers /api/v2/qa/modules, /api/v2/qa/, /api/v2/qa/suites, /api/v2/qa/runs
// Yapiez — the API definition + flow execution layer feeding QA Space.
// Mounted as its own module rather than under /api/v2/qa: it is a sibling of
// QA Space, not a page inside it, and testCaseRoutes claims "/:id" above.
app.use("/api/v2/yapiez", yapiezRoutes);
app.use("/api/v2/payroll", payrollV2Routes);
app.use("/api/v2/reimbursement", reimbursementV2Routes);
app.use("/api/v2/openings", openingManagementV2Routes);
app.use("/api/v2/hotspot", hotspotRoutes);
app.use("/api/performance-report", performanceReportRoutes);
// Project Agreements — agreement templates and the documents raised from them
// against a project (HRMS → Project Agreements).
app.use("/api/project-agreements", projectAgreementRoutes);

//Escalation
app.use("/api/escalation-categories", escalationCategoryRoutes);
app.use("/api/escalation-statuses", escalationStatusRoutes);
app.use("/api/escalation-priorities", escalationPriorityRoutes);
app.use("/api/escalations-v2", escalationRoutesV2);

app.use("/api/time-tracking", timeTrackingRoutes);
app.use("/api/projects", projectOverviewRoutes);

app.use("/api/candidates", candidateRoutes);

app.use("/api/recruitment-statuses", recruitmentStatusRoutes);
app.use("/api/recruitment-actions", recruitmentActionRoutes);

app.use("/api/employee-work-details", employeeWorkDetailRoutes);
app.use("/api/employee-timelines", employeeTimelineRoutes);

app.use("/api/onboarding", employeeOnboardingRoutes);
app.use("/api/reimbursement-configurations", reimbursementConfigurationRoutes);
app.use("/api/integrations/jira", jiraRoutes);
app.use("/api/reimbursement-settings", reimbursementsettingsRoutes);
// Reimbursements (with file upload)
app.use("/api/reimbursements", reimbursementRoutes);
// app.use("/api/manager/reimbursements", managerReimbursementRoutes);
app.use("/api/profile/new", newProfileRoutes);
app.use("/api/employeesettings", employeeSettingsRoutes);

app.use("/api/exit/notice-policy", noticePolicyRoutes);
app.use("/api/exit/exit-type", exitTypeRoutes);
app.use("/api/exit/reason-for-exit", reasonForExitRoutes);
app.use("/api/exit/approval-workflow", exitApprovalWorkflowRoutes);
app.use("/api/exit/request", employeeExitRoutes);

// RBAC management API
app.use("/api/rbac", rbacRoutes);

// Candidate Form API
app.use("/api/candidate-form", candidateFormRoutes);
app.use("/api/employee-assets", employeeAssetRoutes);
app.use("/api/shortcuts", shortcutRoutes);

// Implementation Partner API
app.use("/api/implementation-partner", implementationPartnerRoutes);

// Recruitment Client API
app.use("/api/recruitment-client", recruitmentClientRoutes);
app.use("/api/vendor", vendorRoutes);

// app.use("/api/addresses", addressRoutes);
//app.use("/api/employee_address", addressRoutes);

app.get("/api/health", (req: any, res) => {
  res.status(200).json({
    success: true,
    message: "API is running with tenant context",
    tenantId: req.tenantId || "No tenant context",
    tenantName: req.tenant?.name || "No tenant context",
    timestamp: new Date().toISOString(),
  });
});

// Handle Socket.io requests (to prevent)
// app.all("/socket.io/*", (req, res) => {
//   res.status(200).json({
//     success: false,
//     message: "Socket.io not configured on this server",
//     note: "WebSocket connections are not required for this application",
//   });
// });

// 404 handler
app.use("*", (req, res) => {
  res.status(404).json({
    success: false,
    error: "Route not found",
    path: req.originalUrl,
    method: req.method,
    message: "The requested endpoint does not exist",
  });
});

// Global error handler
app.use((err: any, req: any, res: any, next: any): void => {
  console.error("Global error handler:", err);

  // Mongoose validation error (keeping for compatibility during migration)
  if (err.name === "ValidationError") {
    const errors = Object.values(err.errors).map((e: any) => e.message);
    res.status(400).json({
      success: false,
      error: "Validation Error",
      details: errors,
    });
    return;
  }

  // Prisma errors
  if (err.code === "P2002") {
    const field = err.meta?.target?.[0] || "field";
    res.status(409).json({
      success: false,
      error: `${field} already exists`,
      code: "DUPLICATE_ENTRY",
    });
    return;
  }

  if (err.code === "P2025") {
    res.status(404).json({
      success: false,
      error: "Record not found",
      code: "NOT_FOUND",
    });
    return;
  }

  // JWT errors
  if (err.name === "JsonWebTokenError") {
    res.status(401).json({
      success: false,
      error: "Invalid token",
      code: "INVALID_TOKEN",
    });
    return;
  }

  if (err.name === "TokenExpiredError") {
    res.status(401).json({
      success: false,
      error: "Token expired",
      code: "TOKEN_EXPIRED",
    });
    return;
  }

  // CORS errors
  if (err.message === "Not allowed by CORS") {
    res.status(403).json({
      success: false,
      error: "CORS policy violation",
      code: "CORS_ERROR",
    });
    return;
  }
  //comment added
  // Rate limit errors
  if (err.statusCode === 429) {
    res.status(429).json({
      success: false,
      error: "Too many requests",
      code: "RATE_LIMIT_EXCEEDED",
    });
    return;
  }

  // Default error
  const statusCode = err.statusCode || err.status || 500;
  const message =
    process.env.NODE_ENV === "development"
      ? err.message
      : "Internal server error";

  res.status(statusCode).json({
    success: false,
    error: message,
    code: err.code || "INTERNAL_ERROR",
    ...(process.env.NODE_ENV === "development" && {
      stack: err.stack,
      details: err,
    }),
  });
});

// Start server
let server: any;

const startServer = async () => {
  try {
    // Connect PostgreSQL
    await connectDatabase();

    // Initialize Metadata System Tables (raw-SQL module, idempotent)
    const { metadataRepository } = require("@/modules/metadata/metadata.repository");
    await metadataRepository.initializeTables();

    // Initialize Tables
    const { BidIQModel } = require("./models/BidIQ.model");
    await BidIQModel.initTable();
    const { WebPushSubscriptionModel } = require("./models/WebPushSubscription.model");
    await WebPushSubscriptionModel.initTable();

    // Employee onboarding invite table (raw-SQL module, idempotent)
    const { ensureOnboardingSchema } = require("@/db/onboardingSchema");
    await ensureOnboardingSchema();

    // Test Scopes project_id column + backfill (idempotent)
    const { ensureTestScopeSchema } = require("@/db/testScopeSchema");
    await ensureTestScopeSchema();

    // Performance Report tables (raw-SQL module, idempotent)
    const { ensurePerformanceReportSchema } = require("@/modules/performance-report/db/schema");
    await ensurePerformanceReportSchema();

    // Payroll 2.0 tables (raw-SQL module, forward-only migrations)
    const { runPayrollMigrations } = require("@/modules/payroll/db/migrate");
    await runPayrollMigrations();

    // Opening Management tables (raw-SQL module, forward-only migrations)
    const { runOpeningMigrations } = require("@/modules/opening-management/db/migrate");
    await runOpeningMigrations();

    // Hotspot tables (raw-SQL module, forward-only migrations)
    const { runHotspotMigrations } = require("@/modules/hotspot/db/migrate");
    await runHotspotMigrations();

    // Company Details tables (raw-SQL module, forward-only migrations)
    const { runCompanyDetailsMigrations } = require("@/modules/company-details/db/migrate");
    await runCompanyDetailsMigrations();

    // Yapiez tables (raw-SQL module, forward-only migrations)
    const { runYapiezMigrations } = require("@/modules/yapiez/db/migrate");
    await runYapiezMigrations();

    // QA Playbooks tables (raw-SQL module, forward-only migrations). Playbook
    // CONTENT is authored in the product and lives only in these tables — there
    // is no seed step here, by design: a deploy must never overwrite what
    // someone edited in the app.
    const { runPlaybookMigrations } = require("@/modules/qa-playbooks/db/migrate");
    await runPlaybookMigrations();

    // QA Test Scenario tables (raw-SQL module, forward-only migrations)
    const { runScenarioMigrations } = require("@/modules/qa-scenarios/db/migrate");
    await runScenarioMigrations();

    // Project Agreements tables (raw-SQL module, forward-only migrations)
    const { runProjectAgreementMigrations } = require("@/modules/project-agreements/db/migrate");
    await runProjectAgreementMigrations();

    // Mail Template tables (raw-SQL module, forward-only migrations)
    const { runMailTemplateMigrations } = require("@/modules/mail-templates/db/migrate");
    await runMailTemplateMigrations();

    // Close out any flow run left mid-execution by a previous process, so a
    // crashed run does not sit in 'Running' forever.
    try {
      const { reconcileStaleRuns } = require("@/modules/yapiez/services/flowRunner");
      const reconciled = await reconcileStaleRuns();
      if (reconciled > 0) console.log(`[yapiez] marked ${reconciled} stale run(s) as Aborted`);
    } catch (yapiezErr: any) {
      console.error("[yapiez] stale run reconciliation failed:", yapiezErr?.message);
    }

    // Connect RabbitMQ & Start Workers
    try {
      await rabbitMQService.connect();
      await CalendarSyncWorker.start(); 
      await MailSyncWorker.start();
      console.log("🚀 RabbitMQ connected, Calendar & Mail Sync Workers started");
    } catch (mqError: any) {
      console.error("❌ RabbitMQ initialization failed:", mqError.message);
      // In a SaaS environment, we log and continue,
      // as the app might still handle HTTP requests while MQ recovers.
    }

    // Initialize Jira Migration Worker (BullMQ / Redis)
    try {
      const { JiraMigrationWorkers } = require("@/modules/jira/jira.migration.workers");
      new JiraMigrationWorkers();
      console.log("🚀 Redis connected, Jira Migration BullMQ Workers started");
    } catch (bullmqError: any) {
      console.error("❌ Jira BullMQ initialization failed:", bullmqError.message);
    }

    // Initialize Linear Migration Worker (BullMQ / Redis)
    try {
      const { LinearMigrationWorkers } = require("@/modules/linear/linear.migration.workers");
      new LinearMigrationWorkers();
      console.log("🚀 Linear Migration BullMQ Workers started");
    } catch (bullmqError: any) {
      console.error("❌ Linear BullMQ initialization failed:", bullmqError.message);
    }

    // Leave 2.0 accrual scheduler + worker (no-op unless LEAVE_ACCRUAL_ENABLED=true)
    const { initLeaveAccrual } = require("@/modules/leave-v2/jobs");
    await initLeaveAccrual();

    // Payroll 2.0 async payslip worker (no-op unless PAYROLL_ASYNC_PAYSLIPS=true)
    if (process.env.PAYROLL_ASYNC_PAYSLIPS === "true") {
      try {
        const { startPayslipWorker } = require("@/modules/payroll/jobs/payslipWorker");
        startPayslipWorker();
        console.log("🧾 Payroll async payslip worker started");
      } catch (e: any) {
        console.error("❌ Payslip worker failed to start:", e?.message);
      }
    }
    const PORT = parseInt(process.env.PORT || "5000");

    server = app.listen(PORT, () => {
      // console.log(`Zithmi Backend running on port ${PORT}`);
      // console.log(`Environment: ${process.env.NODE_ENV}`);
      // console.log(`Health check: http://localhost:${PORT}/health`);
    });

    // Initialize Socket.io
    socketService.initialize(server);

    // Start trash auto-purge cron job
    const { startTrashAutoPurgeJob } = require("@/jobs/trashAutoPurge");
    startTrashAutoPurgeJob();

    // Start timer auto-pause cron job
    const { startTimerAutoPauseJob } = require("@/jobs/timerAutoPause");
    startTimerAutoPauseJob();

    // Start scheduled email sender cron job
    const { startMailScheduledSendJob } = require("@/jobs/mailScheduledSend");
    startMailScheduledSendJob();

    // Move openings from internal to external posting when the window elapses
    // (disable with OPENING_AUTO_MOVE_ENABLED=false)
    const { startPostingAutoMoveJob } = require("@/modules/opening-management/jobs/postingAutoMove");
    startPostingAutoMoveJob();

    // Start automated monthly performance report generation job
    // (disable with PERF_REPORT_AUTO_GENERATE_ENABLED=false)
    const { startPerformanceReportAutoGenerateJob } = require("@/modules/performance-report/jobs/performanceReportAutoGenerate");
    startPerformanceReportAutoGenerateJob();

  } catch (error) {
    console.error("Server startup failed:", error);
    process.exit(1);
  }
}

startServer();


// Graceful shutdown
const gracefulShutdown = async (signal: string) => {
  console.log(`\n${signal} received. Shutting down gracefully...`);

  server.close(async () => {
    console.log("HTTP server closed");

    try {
      await disconnectDatabase();
      await rabbitMQService.close();
      await closeAttendancePool();
      const { closeCompanyDetailsPool } = require("@/modules/company-details/db/pool");
      await closeCompanyDetailsPool();
      const { closeYapiezPool } = require("@/modules/yapiez/db/pool");
      await closeYapiezPool();
      const { closePlaybookPool } = require("@/modules/qa-playbooks/db/pool");
      await closePlaybookPool();
      const { closeScenarioPool } = require("@/modules/qa-scenarios/db/pool");
      await closeScenarioPool();
      const { closeAgreementPool } = require("@/modules/project-agreements/db/pool");
      await closeAgreementPool();
      const { closePdfBrowser } = require("@/modules/project-agreements/services/pdf.service");
      await closePdfBrowser();
      console.log("Database and RabbitMQ connections closed");
    } catch (error) {
      console.error("Error closing connections:", error);
    }

    console.log("Process terminated");
    process.exit(0);
  });

  // Force close after 30 seconds
  setTimeout(() => {
    console.error(
      "Could not close connections in time, forcefully shutting down",
    );
    process.exit(1);
  }, 30000);
};

// Handle shutdown signals
process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
process.on("SIGINT", () => gracefulShutdown("SIGINT"));

// Handle unhandled promise rejections
process.on("unhandledRejection", (err: any) => {
  console.error("Unhandled Promise Rejection:", err);
  gracefulShutdown("Unhandled Promise Rejection");
});

// Handle uncaught exceptions
process.on("uncaughtException", (err: any) => {
  console.error("Uncaught Exception:", err);
  process.exit(1);
});

export default app;
