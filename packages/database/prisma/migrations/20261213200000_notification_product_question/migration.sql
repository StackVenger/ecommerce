-- Admin notifications for new product questions (Admin > top bar bell).
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'PRODUCT_QUESTION';

-- Each admin's notification list is read newest first.
CREATE INDEX IF NOT EXISTS "notifications_userId_createdAt_idx" ON "notifications"("userId", "createdAt");
