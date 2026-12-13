-- A product sold in options has no stock of its own: its quantity is the
-- sum of its active options. Bring existing rows in line (BE-04).
UPDATE "products" AS p
SET "quantity" = v.total
FROM (
  SELECT "productId", SUM("quantity")::int AS total
  FROM "product_variants"
  WHERE "isActive" = true
  GROUP BY "productId"
) AS v
WHERE p."id" = v."productId" AND p."quantity" <> v.total;

-- Stock can never go below zero, whatever the code does (BE-13).
UPDATE "products" SET "quantity" = 0 WHERE "quantity" < 0;
UPDATE "product_variants" SET "quantity" = 0 WHERE "quantity" < 0;
ALTER TABLE "products" ADD CONSTRAINT "products_quantity_not_negative" CHECK ("quantity" >= 0);
ALTER TABLE "product_variants" ADD CONSTRAINT "product_variants_quantity_not_negative" CHECK ("quantity" >= 0);
