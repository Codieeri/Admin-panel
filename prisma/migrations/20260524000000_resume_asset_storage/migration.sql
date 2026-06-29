-- Add backward-compatible resume metadata columns.
ALTER TABLE "Application"
  ADD COLUMN IF NOT EXISTS "resumeFileUrl" TEXT,
  ADD COLUMN IF NOT EXISTS "resumeFileKey" TEXT,
  ADD COLUMN IF NOT EXISTS "resumeFileName" TEXT,
  ADD COLUMN IF NOT EXISTS "resumeMimeType" TEXT;

-- Create binary resume storage table.
CREATE TABLE IF NOT EXISTS "ResumeAsset" (
  "id" TEXT NOT NULL,
  "applicationId" TEXT NOT NULL,
  "fileName" TEXT NOT NULL,
  "contentType" TEXT NOT NULL,
  "data" BYTEA NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ResumeAsset_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "ResumeAsset_applicationId_key" ON "ResumeAsset"("applicationId");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'ResumeAsset_applicationId_fkey'
  ) THEN
    ALTER TABLE "ResumeAsset"
      ADD CONSTRAINT "ResumeAsset_applicationId_fkey"
      FOREIGN KEY ("applicationId") REFERENCES "Application"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END$$;
