-- API addresses an admin can change. NULL = the address built into the code.
ALTER TABLE "courier_configurations" ADD COLUMN "baseUrl" TEXT;
ALTER TABLE "courier_configurations" ADD COLUMN "historyBaseUrl" TEXT;
