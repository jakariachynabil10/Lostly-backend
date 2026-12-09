CREATE INDEX IF NOT EXISTS "ItemReport_type_status_createdAt_idx" ON "ItemReport"("type", "status", "createdAt");
CREATE INDEX IF NOT EXISTS "ItemReport_userId_createdAt_idx" ON "ItemReport"("userId", "createdAt");
CREATE INDEX IF NOT EXISTS "Notification_userId_createdAt_idx" ON "Notification"("userId", "createdAt");
CREATE INDEX IF NOT EXISTS "Claim_claimantId_createdAt_idx" ON "Claim"("claimantId", "createdAt");
CREATE INDEX IF NOT EXISTS "Claim_finderId_createdAt_idx" ON "Claim"("finderId", "createdAt");
CREATE INDEX IF NOT EXISTS "Match_status_similarityScore_idx" ON "Match"("status", "similarityScore");
CREATE INDEX IF NOT EXISTS "SuspiciousActivity_status_createdAt_idx" ON "SuspiciousActivity"("status", "createdAt");
