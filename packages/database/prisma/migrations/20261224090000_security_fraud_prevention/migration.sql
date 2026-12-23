-- CreateEnum
CREATE TYPE "SecurityRiskLevel" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');

-- CreateEnum
CREATE TYPE "SecurityReviewStatus" AS ENUM ('NOT_REQUIRED', 'PENDING', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "SecurityEventType" AS ENUM ('RATE_LIMIT', 'DUPLICATE_ORDER', 'CAPTCHA_FAILED', 'SUSPICIOUS_ORDER', 'TEMPORARY_RESTRICTION', 'BLACKLIST_BLOCK', 'BLACKLIST_CHANGE', 'SETTINGS_CHANGE', 'REVIEW_DECISION');

-- CreateEnum
CREATE TYPE "SecurityBlacklistType" AS ENUM ('PHONE', 'IP', 'DEVICE');

-- CreateEnum
CREATE TYPE "SecurityBlacklistAction" AS ENUM ('ADDED', 'UPDATED', 'REMOVED');

-- CreateTable
CREATE TABLE "security_settings" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "config" JSONB NOT NULL,
    "turnstileSecret" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "security_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_security_assessments" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "idempotencyKey" TEXT,
    "reservationId" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "contactPhone" TEXT,
    "email" TEXT,
    "ipAddress" TEXT,
    "deviceId" TEXT,
    "userAgent" TEXT,
    "productsHash" TEXT NOT NULL,
    "addressHash" TEXT,
    "score" INTEGER NOT NULL,
    "level" "SecurityRiskLevel" NOT NULL,
    "reasons" JSONB NOT NULL,
    "captchaPassed" BOOLEAN NOT NULL DEFAULT false,
    "reviewStatus" "SecurityReviewStatus" NOT NULL DEFAULT 'NOT_REQUIRED',
    "reviewNote" TEXT,
    "reviewedById" TEXT,
    "reviewedByName" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_security_assessments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "security_events" (
    "id" TEXT NOT NULL,
    "type" "SecurityEventType" NOT NULL,
    "reason" TEXT NOT NULL,
    "blocked" BOOLEAN NOT NULL DEFAULT false,
    "orderId" TEXT,
    "orderNumber" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "ipAddress" TEXT,
    "deviceId" TEXT,
    "userAgent" TEXT,
    "riskScore" INTEGER,
    "riskLevel" "SecurityRiskLevel",
    "actorId" TEXT,
    "actorName" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "security_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "security_blacklist_entries" (
    "id" TEXT NOT NULL,
    "type" "SecurityBlacklistType" NOT NULL,
    "value" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "automatic" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "expiresAt" TIMESTAMP(3),
    "createdByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "security_blacklist_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "security_blacklist_history" (
    "id" TEXT NOT NULL,
    "type" "SecurityBlacklistType" NOT NULL,
    "value" TEXT NOT NULL,
    "action" "SecurityBlacklistAction" NOT NULL,
    "reason" TEXT,
    "expiresAt" TIMESTAMP(3),
    "actorId" TEXT,
    "actorName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "security_blacklist_history_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "order_security_assessments_orderId_key" ON "order_security_assessments"("orderId");

-- CreateIndex
CREATE UNIQUE INDEX "order_security_assessments_idempotencyKey_key" ON "order_security_assessments"("idempotencyKey");

-- CreateIndex
CREATE INDEX "order_security_assessments_createdAt_idx" ON "order_security_assessments"("createdAt");

-- CreateIndex
CREATE INDEX "order_security_assessments_reservationId_idx" ON "order_security_assessments"("reservationId");

-- CreateIndex
CREATE INDEX "order_security_assessments_phone_createdAt_idx" ON "order_security_assessments"("phone", "createdAt");

-- CreateIndex
CREATE INDEX "order_security_assessments_contactPhone_createdAt_idx" ON "order_security_assessments"("contactPhone", "createdAt");

-- CreateIndex
CREATE INDEX "order_security_assessments_email_createdAt_idx" ON "order_security_assessments"("email", "createdAt");

-- CreateIndex
CREATE INDEX "order_security_assessments_ipAddress_createdAt_idx" ON "order_security_assessments"("ipAddress", "createdAt");

-- CreateIndex
CREATE INDEX "order_security_assessments_deviceId_createdAt_idx" ON "order_security_assessments"("deviceId", "createdAt");

-- CreateIndex
CREATE INDEX "order_security_assessments_addressHash_createdAt_idx" ON "order_security_assessments"("addressHash", "createdAt");

-- CreateIndex
CREATE INDEX "order_security_assessments_reviewStatus_idx" ON "order_security_assessments"("reviewStatus");

-- CreateIndex
CREATE INDEX "security_events_createdAt_idx" ON "security_events"("createdAt");

-- CreateIndex
CREATE INDEX "security_events_type_createdAt_idx" ON "security_events"("type", "createdAt");

-- CreateIndex
CREATE INDEX "security_events_phone_createdAt_idx" ON "security_events"("phone", "createdAt");

-- CreateIndex
CREATE INDEX "security_events_ipAddress_createdAt_idx" ON "security_events"("ipAddress", "createdAt");

-- CreateIndex
CREATE INDEX "security_events_deviceId_createdAt_idx" ON "security_events"("deviceId", "createdAt");

-- CreateIndex
CREATE INDEX "security_events_orderNumber_idx" ON "security_events"("orderNumber");

-- CreateIndex
CREATE INDEX "security_blacklist_entries_isActive_expiresAt_idx" ON "security_blacklist_entries"("isActive", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "security_blacklist_entries_type_value_key" ON "security_blacklist_entries"("type", "value");

-- CreateIndex
CREATE INDEX "security_blacklist_history_type_value_idx" ON "security_blacklist_history"("type", "value");

-- CreateIndex
CREATE INDEX "security_blacklist_history_createdAt_idx" ON "security_blacklist_history"("createdAt");

-- AddForeignKey
ALTER TABLE "order_security_assessments" ADD CONSTRAINT "order_security_assessments_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

