ALTER TABLE "Job"
  ADD COLUMN IF NOT EXISTS "customQuestions" TEXT[] DEFAULT ARRAY[]::TEXT[];

UPDATE "Job"
SET "customQuestions" = ARRAY[]::TEXT[]
WHERE "customQuestions" IS NULL;

ALTER TABLE "Job"
  ALTER COLUMN "customQuestions" SET NOT NULL;
