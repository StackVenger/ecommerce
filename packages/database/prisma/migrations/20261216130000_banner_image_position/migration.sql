-- Focus point for banner images (CSS object-position, e.g. "50% 30%").
ALTER TABLE "banners" ADD COLUMN IF NOT EXISTS "imagePosition" TEXT;
