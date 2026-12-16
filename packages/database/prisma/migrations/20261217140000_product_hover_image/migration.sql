-- The photo product cards cross-fade to on hover, chosen in the admin.
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "hoverImageUrl" TEXT;
