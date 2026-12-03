-- Services no longer belong to a department.
-- Services of an inactive department were hidden from booking; keep them hidden.
UPDATE "Service" SET "isActive" = false
WHERE "departmentId" IN (SELECT "id" FROM "Department" WHERE "isActive" = false);

ALTER TABLE "Service" DROP CONSTRAINT IF EXISTS "Service_departmentId_fkey";
DROP INDEX IF EXISTS "Service_departmentId_idx";
ALTER TABLE "Service" DROP COLUMN "departmentId";
DROP TABLE "Department";
