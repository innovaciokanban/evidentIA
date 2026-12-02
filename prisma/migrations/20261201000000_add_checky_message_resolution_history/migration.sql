-- CreateEnum
CREATE TYPE "CheckyResolutionDecision" AS ENUM ('CONFIRMED');

-- CreateTable
CREATE TABLE "CheckyMessageResolution" (
    "id" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "decision" "CheckyResolutionDecision" NOT NULL DEFAULT 'CONFIRMED',
    "note" TEXT,
    "reviewedReferences" JSONB NOT NULL,
    "actorId" TEXT NOT NULL,
    "actorName" TEXT NOT NULL,
    "actorEmail" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CheckyMessageResolution_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CheckyMessageResolution_messageId_createdAt_idx" ON "CheckyMessageResolution"("messageId", "createdAt");

-- CreateIndex
CREATE INDEX "CheckyMessageResolution_actorId_idx" ON "CheckyMessageResolution"("actorId");

-- AddForeignKey
ALTER TABLE "CheckyMessageResolution" ADD CONSTRAINT "CheckyMessageResolution_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "CheckyMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CheckyMessageResolution" ADD CONSTRAINT "CheckyMessageResolution_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
