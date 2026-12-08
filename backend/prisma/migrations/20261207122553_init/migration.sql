-- CreateEnum
CREATE TYPE "RunStatus" AS ENUM ('QUEUED', 'RUNNING', 'COMPLETED', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "RunPhase" AS ENUM ('PREFLIGHT', 'DISCOVERY', 'TESTING', 'REPORTING', 'DONE');

-- CreateEnum
CREATE TYPE "PageStatus" AS ENUM ('PENDING', 'CRAWLED', 'FAILED', 'BLOCKED', 'SKIPPED');

-- CreateEnum
CREATE TYPE "PageClassification" AS ENUM ('homepage', 'landing', 'article', 'product', 'listing', 'contact', 'about', 'auth', 'checkout', 'dashboard', 'search', 'legal', 'error', 'form', 'other');

-- CreateEnum
CREATE TYPE "Severity" AS ENUM ('CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'INFO');

-- CreateEnum
CREATE TYPE "IssueCategory" AS ENUM ('LINKS', 'IMAGES', 'RUNTIME', 'ACCESSIBILITY', 'FORMS', 'LAYOUT', 'SEO', 'SECURITY', 'PERFORMANCE', 'CONTENT', 'CRAWL');

-- CreateEnum
CREATE TYPE "IssueStatus" AS ENUM ('OPEN', 'IGNORED', 'FIXED');

-- CreateEnum
CREATE TYPE "ArtifactKind" AS ENUM ('PAGE_SCREENSHOT', 'ISSUE_SCREENSHOT', 'DOM_SNAPSHOT', 'REPORT_HTML', 'REPORT_JSON', 'REPORT_CSV');

-- CreateEnum
CREATE TYPE "ReportFormat" AS ENUM ('html', 'json', 'csv');

-- CreateTable
CREATE TABLE "Workspace" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Workspace_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Project" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "baseUrl" TEXT NOT NULL,
    "config" JSONB NOT NULL,
    "authorizationConfirmedAt" TIMESTAMP(3) NOT NULL,
    "authorizationNote" TEXT,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Project_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TestRun" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "status" "RunStatus" NOT NULL DEFAULT 'QUEUED',
    "phase" "RunPhase" NOT NULL DEFAULT 'PREFLIGHT',
    "progress" INTEGER NOT NULL DEFAULT 0,
    "startUrl" TEXT NOT NULL,
    "config" JSONB NOT NULL,
    "pagesDiscovered" INTEGER NOT NULL DEFAULT 0,
    "pagesCrawled" INTEGER NOT NULL DEFAULT 0,
    "pagesFailed" INTEGER NOT NULL DEFAULT 0,
    "issuesTotal" INTEGER NOT NULL DEFAULT 0,
    "severityCritical" INTEGER NOT NULL DEFAULT 0,
    "severityHigh" INTEGER NOT NULL DEFAULT 0,
    "severityMedium" INTEGER NOT NULL DEFAULT 0,
    "severityLow" INTEGER NOT NULL DEFAULT 0,
    "severityInfo" INTEGER NOT NULL DEFAULT 0,
    "score" DOUBLE PRECISION,
    "error" TEXT,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TestRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Page" (
    "id" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "finalUrl" TEXT,
    "depth" INTEGER NOT NULL DEFAULT 0,
    "httpStatus" INTEGER,
    "title" TEXT,
    "classification" "PageClassification" NOT NULL DEFAULT 'other',
    "classificationConfidence" DOUBLE PRECISION,
    "status" "PageStatus" NOT NULL DEFAULT 'PENDING',
    "loadMs" INTEGER,
    "wordCount" INTEGER,
    "domNodes" INTEGER,
    "checkSummary" JSONB NOT NULL DEFAULT '[]',
    "screenshots" JSONB NOT NULL DEFAULT '[]',
    "domArtifactId" TEXT,
    "blockedReason" TEXT,
    "error" TEXT,
    "issueCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Page_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Issue" (
    "id" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "ruleId" TEXT NOT NULL,
    "category" "IssueCategory" NOT NULL,
    "severity" "Severity" NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "remediation" TEXT NOT NULL,
    "selector" TEXT,
    "status" "IssueStatus" NOT NULL DEFAULT 'OPEN',
    "evidence" JSONB NOT NULL,
    "pageId" TEXT,
    "pageUrl" TEXT,
    "occurrences" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Issue_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IssueOccurrence" (
    "id" TEXT NOT NULL,
    "issueId" TEXT NOT NULL,
    "pageId" TEXT NOT NULL,
    "selector" TEXT,
    "dedupeKey" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IssueOccurrence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Artifact" (
    "id" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "pageId" TEXT,
    "kind" "ArtifactKind" NOT NULL,
    "relativePath" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "bytes" INTEGER NOT NULL,
    "width" INTEGER,
    "height" INTEGER,
    "viewport" TEXT,
    "sha256" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Artifact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Report" (
    "id" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "format" "ReportFormat" NOT NULL,
    "artifactId" TEXT,
    "generatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Report_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Project_workspaceId_archivedAt_idx" ON "Project"("workspaceId", "archivedAt");

-- CreateIndex
CREATE INDEX "Project_name_idx" ON "Project"("name");

-- CreateIndex
CREATE INDEX "Project_createdAt_idx" ON "Project"("createdAt");

-- CreateIndex
CREATE INDEX "TestRun_projectId_createdAt_idx" ON "TestRun"("projectId", "createdAt");

-- CreateIndex
CREATE INDEX "TestRun_status_idx" ON "TestRun"("status");

-- CreateIndex
CREATE INDEX "TestRun_createdAt_idx" ON "TestRun"("createdAt");

-- CreateIndex
CREATE INDEX "Page_runId_status_idx" ON "Page"("runId", "status");

-- CreateIndex
CREATE INDEX "Page_runId_classification_idx" ON "Page"("runId", "classification");

-- CreateIndex
CREATE INDEX "Page_runId_createdAt_idx" ON "Page"("runId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Page_runId_url_key" ON "Page"("runId", "url");

-- CreateIndex
CREATE INDEX "Issue_runId_severity_idx" ON "Issue"("runId", "severity");

-- CreateIndex
CREATE INDEX "Issue_runId_category_idx" ON "Issue"("runId", "category");

-- CreateIndex
CREATE INDEX "Issue_runId_status_idx" ON "Issue"("runId", "status");

-- CreateIndex
CREATE INDEX "Issue_runId_createdAt_idx" ON "Issue"("runId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Issue_runId_fingerprint_key" ON "Issue"("runId", "fingerprint");

-- CreateIndex
CREATE INDEX "IssueOccurrence_issueId_idx" ON "IssueOccurrence"("issueId");

-- CreateIndex
CREATE INDEX "IssueOccurrence_pageId_idx" ON "IssueOccurrence"("pageId");

-- CreateIndex
CREATE UNIQUE INDEX "IssueOccurrence_issueId_dedupeKey_key" ON "IssueOccurrence"("issueId", "dedupeKey");

-- CreateIndex
CREATE INDEX "Artifact_runId_kind_idx" ON "Artifact"("runId", "kind");

-- CreateIndex
CREATE INDEX "Artifact_runId_createdAt_idx" ON "Artifact"("runId", "createdAt");

-- CreateIndex
CREATE INDEX "Artifact_pageId_idx" ON "Artifact"("pageId");

-- CreateIndex
CREATE INDEX "Report_runId_generatedAt_idx" ON "Report"("runId", "generatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "Report_runId_format_key" ON "Report"("runId", "format");

-- AddForeignKey
ALTER TABLE "Project" ADD CONSTRAINT "Project_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TestRun" ADD CONSTRAINT "TestRun_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Page" ADD CONSTRAINT "Page_runId_fkey" FOREIGN KEY ("runId") REFERENCES "TestRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Issue" ADD CONSTRAINT "Issue_runId_fkey" FOREIGN KEY ("runId") REFERENCES "TestRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Issue" ADD CONSTRAINT "Issue_pageId_fkey" FOREIGN KEY ("pageId") REFERENCES "Page"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IssueOccurrence" ADD CONSTRAINT "IssueOccurrence_issueId_fkey" FOREIGN KEY ("issueId") REFERENCES "Issue"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IssueOccurrence" ADD CONSTRAINT "IssueOccurrence_pageId_fkey" FOREIGN KEY ("pageId") REFERENCES "Page"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Artifact" ADD CONSTRAINT "Artifact_runId_fkey" FOREIGN KEY ("runId") REFERENCES "TestRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Artifact" ADD CONSTRAINT "Artifact_pageId_fkey" FOREIGN KEY ("pageId") REFERENCES "Page"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Report" ADD CONSTRAINT "Report_runId_fkey" FOREIGN KEY ("runId") REFERENCES "TestRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Report" ADD CONSTRAINT "Report_artifactId_fkey" FOREIGN KEY ("artifactId") REFERENCES "Artifact"("id") ON DELETE SET NULL ON UPDATE CASCADE;
