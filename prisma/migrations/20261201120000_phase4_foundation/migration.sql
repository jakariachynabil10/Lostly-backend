ALTER TYPE "ReportStatus" ADD VALUE 'REJECTED';

CREATE TYPE "MatchStatus" AS ENUM ('ACTIVE', 'DISMISSED');
ALTER TABLE "Match"
ADD COLUMN "status" "MatchStatus" NOT NULL DEFAULT 'ACTIVE';

ALTER TABLE "Category"
ADD COLUMN "isActive" BOOLEAN NOT NULL DEFAULT true;

CREATE TYPE "StaffNoteTargetType" AS ENUM ('USER', 'CLAIM', 'REPORT', 'ACTIVITY');
CREATE TABLE "StaffNote" (
    "id" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "targetType" "StaffNoteTargetType" NOT NULL,
    "targetId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "StaffNote_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "StaffNote_targetType_targetId_createdAt_idx"
ON "StaffNote"("targetType", "targetId", "createdAt");
CREATE INDEX "StaffNote_authorId_idx" ON "StaffNote"("authorId");
ALTER TABLE "StaffNote"
ADD CONSTRAINT "StaffNote_authorId_fkey"
FOREIGN KEY ("authorId") REFERENCES "User"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "SystemSetting" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updatedBy" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "SystemSetting_pkey" PRIMARY KEY ("key")
);

CREATE TABLE "PasswordResetToken" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PasswordResetToken_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PasswordResetToken_tokenHash_key"
ON "PasswordResetToken"("tokenHash");
CREATE INDEX "PasswordResetToken_userId_createdAt_idx"
ON "PasswordResetToken"("userId", "createdAt");
ALTER TABLE "PasswordResetToken"
ADD CONSTRAINT "PasswordResetToken_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
