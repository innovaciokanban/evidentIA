-- Documentos de soporte para competencias del banco de auditores. Migracion aditiva y no destructiva.

CREATE TABLE "AuditorCompetencyDocument" (
    "id" TEXT NOT NULL,
    "competencyId" TEXT NOT NULL,
    "filename" TEXT NOT NULL,
    "storedName" TEXT NOT NULL,
    "storageProvider" "EvidenceStorageProvider" NOT NULL DEFAULT 'LOCAL',
    "mimeType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "uploadedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditorCompetencyDocument_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AuditorCompetencyDocument_storedName_key" ON "AuditorCompetencyDocument"("storedName");
CREATE INDEX "AuditorCompetencyDocument_competencyId_createdAt_idx" ON "AuditorCompetencyDocument"("competencyId", "createdAt");
CREATE INDEX "AuditorCompetencyDocument_uploadedById_idx" ON "AuditorCompetencyDocument"("uploadedById");

ALTER TABLE "AuditorCompetencyDocument" ADD CONSTRAINT "AuditorCompetencyDocument_competencyId_fkey" FOREIGN KEY ("competencyId") REFERENCES "AuditorCompetency"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AuditorCompetencyDocument" ADD CONSTRAINT "AuditorCompetencyDocument_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
