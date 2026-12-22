-- Courier delivery history: API access, latest result per phone, lookup log.
-- CreateEnum
CREATE TYPE "CourierName" AS ENUM ('PATHAO', 'STEADFAST');

-- CreateEnum
CREATE TYPE "CourierConnectionStatus" AS ENUM ('NOT_TESTED', 'CONNECTED', 'FAILED');

-- CreateEnum
CREATE TYPE "CourierLookupStatus" AS ENUM ('SUCCESS', 'NO_HISTORY', 'FAILED');

-- CreateTable
CREATE TABLE "courier_configurations" (
    "id" TEXT NOT NULL,
    "courier" "CourierName" NOT NULL,
    "credentials" TEXT,
    "isEnabled" BOOLEAN NOT NULL DEFAULT false,
    "connectionStatus" "CourierConnectionStatus" NOT NULL DEFAULT 'NOT_TESTED',
    "connectionMessage" TEXT,
    "lastTestedAt" TIMESTAMP(3),
    "cacheHours" INTEGER NOT NULL DEFAULT 24,
    "cooldownUntil" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "courier_configurations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_courier_histories" (
    "id" TEXT NOT NULL,
    "customerPhone" TEXT NOT NULL,
    "courier" "CourierName" NOT NULL,
    "totalParcels" INTEGER,
    "deliveredParcels" INTEGER,
    "returnedParcels" INTEGER,
    "successRate" DECIMAL(5,2),
    "volumeRange" TEXT,
    "riskLevel" TEXT,
    "riskScore" DECIMAL(6,2),
    "customerRating" TEXT,
    "fraudReports" INTEGER,
    "lookupStatus" "CourierLookupStatus" NOT NULL,
    "lookupError" TEXT,
    "lastCheckedAt" TIMESTAMP(3),
    "lastAttemptAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "customer_courier_histories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "courier_lookup_logs" (
    "id" TEXT NOT NULL,
    "customerPhone" TEXT NOT NULL,
    "courier" "CourierName" NOT NULL,
    "orderId" TEXT,
    "requestStatus" "CourierLookupStatus" NOT NULL,
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "courier_lookup_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "courier_configurations_courier_key" ON "courier_configurations"("courier");

-- CreateIndex
CREATE INDEX "customer_courier_histories_courier_idx" ON "customer_courier_histories"("courier");

-- CreateIndex
CREATE UNIQUE INDEX "customer_courier_histories_customerPhone_courier_key" ON "customer_courier_histories"("customerPhone", "courier");

-- CreateIndex
CREATE INDEX "courier_lookup_logs_customerPhone_courier_idx" ON "courier_lookup_logs"("customerPhone", "courier");

-- CreateIndex
CREATE INDEX "courier_lookup_logs_courier_createdAt_idx" ON "courier_lookup_logs"("courier", "createdAt");

-- CreateIndex
CREATE INDEX "courier_lookup_logs_orderId_idx" ON "courier_lookup_logs"("orderId");

-- AddForeignKey
ALTER TABLE "courier_lookup_logs" ADD CONSTRAINT "courier_lookup_logs_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

