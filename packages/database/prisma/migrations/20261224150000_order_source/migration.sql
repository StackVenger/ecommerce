-- Where each order came from. Every existing order came through the website,
-- so the default fills them in.
CREATE TYPE "OrderSource" AS ENUM (
  'WEBSITE', 'FACEBOOK', 'INSTAGRAM', 'WHATSAPP', 'TIKTOK', 'TWITTER', 'YOUTUBE', 'PHONE', 'DIRECT', 'OTHER'
);

ALTER TABLE "orders" ADD COLUMN "source" "OrderSource" NOT NULL DEFAULT 'WEBSITE';
