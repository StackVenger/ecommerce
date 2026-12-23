-- AlterTable
ALTER TABLE "customer_courier_histories"
  ADD COLUMN "cancellationRate" DECIMAL(5,2),
  ADD COLUMN "fraudCategories" JSONB;
