-- Banner image zoom around the focus point (1 = none), desktop and phone.
ALTER TABLE "banners" ADD COLUMN IF NOT EXISTS "imageZoom" DOUBLE PRECISION;
ALTER TABLE "banners" ADD COLUMN IF NOT EXISTS "mobileImageZoom" DOUBLE PRECISION;
