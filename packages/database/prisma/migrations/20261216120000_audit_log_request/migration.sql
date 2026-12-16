-- Audit log: which API call made each change (Admin > Audit Logs).
ALTER TABLE "audit_logs" ADD COLUMN IF NOT EXISTS "method" TEXT;
ALTER TABLE "audit_logs" ADD COLUMN IF NOT EXISTS "path" TEXT;
