
CREATE TYPE "SuspiciousActivityRisk" AS ENUM ('LOW', 'MEDIUM', 'HIGH');
CREATE TYPE "SuspiciousActivityStatus" AS ENUM ('OPEN', 'UNDER_REVIEW', 'CLEARED', 'ESCALATED', 'CONFIRMED', 'DISMISSED');
CREATE TYPE "SuspiciousActivityType" AS ENUM ('CLAIM_BURST', 'REPEATED_REJECTIONS', 'REPEATED_FAILED_VERIFICATION', 'NEW_ACCOUNT_CLAIMS', 'MULTIPLE_CLAIMS_ON_ITEM', 'USER_REPORTED', 'CLAIM_FLAGGED', 'SCORE_THRESHOLD');
ALTER TYPE "NotificationType" ADD VALUE 'STAFF_REVIEW_NEEDED';
ALTER TYPE "NotificationType" ADD VALUE 'TRUST_REVIEW_RESOLVED';

CREATE TABLE "UserTrustHistory" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "previousStatus" "TrustStatus" NOT NULL,
  "newStatus" "TrustStatus" NOT NULL,
  "previousScore" INTEGER NOT NULL,
  "newScore" INTEGER NOT NULL,
  "reason" TEXT NOT NULL,
  "changedBy" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "UserTrustHistory_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SuspiciousActivity" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "reportId" TEXT,
  "type" "SuspiciousActivityType" NOT NULL,
  "riskLevel" "SuspiciousActivityRisk" NOT NULL,
  "description" TEXT NOT NULL,
  "evidence" JSONB NOT NULL,
  "status" "SuspiciousActivityStatus" NOT NULL DEFAULT 'OPEN',
  "reviewedBy" TEXT,
  "reviewNotes" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SuspiciousActivity_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "UserReport" (
  "id" TEXT NOT NULL,
  "reporterId" TEXT NOT NULL,
  "reportedUserId" TEXT NOT NULL,
  "claimId" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "details" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "UserReport_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "FailedVerificationAttempt" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "claimId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FailedVerificationAttempt_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "UserTrustHistory_userId_createdAt_idx" ON "UserTrustHistory"("userId", "createdAt");
CREATE INDEX "SuspiciousActivity_userId_status_idx" ON "SuspiciousActivity"("userId", "status");
CREATE INDEX "SuspiciousActivity_status_riskLevel_idx" ON "SuspiciousActivity"("status", "riskLevel");
CREATE UNIQUE INDEX "UserReport_reporterId_reportedUserId_claimId_key" ON "UserReport"("reporterId", "reportedUserId", "claimId");
CREATE INDEX "UserReport_reportedUserId_createdAt_idx" ON "UserReport"("reportedUserId", "createdAt");
CREATE INDEX "FailedVerificationAttempt_userId_createdAt_idx" ON "FailedVerificationAttempt"("userId", "createdAt");

ALTER TABLE "UserTrustHistory" ADD CONSTRAINT "UserTrustHistory_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SuspiciousActivity" ADD CONSTRAINT "SuspiciousActivity_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "UserReport" ADD CONSTRAINT "UserReport_reporterId_fkey" FOREIGN KEY ("reporterId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "UserReport" ADD CONSTRAINT "UserReport_reportedUserId_fkey" FOREIGN KEY ("reportedUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FailedVerificationAttempt" ADD CONSTRAINT "FailedVerificationAttempt_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FailedVerificationAttempt" ADD CONSTRAINT "FailedVerificationAttempt_claimId_fkey" FOREIGN KEY ("claimId") REFERENCES "Claim"("id") ON DELETE CASCADE ON UPDATE CASCADE;
