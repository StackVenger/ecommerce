-- Every add-to-cart, kept after checkout/removal, for admin analytics.
CREATE TABLE IF NOT EXISTS "cart_add_events" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "variantId" TEXT,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "userId" TEXT,
    "sessionId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "cart_add_events_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "cart_add_events_productId_idx" ON "cart_add_events"("productId");
CREATE INDEX IF NOT EXISTS "cart_add_events_createdAt_idx" ON "cart_add_events"("createdAt");
CREATE INDEX IF NOT EXISTS "cart_add_events_productId_createdAt_idx" ON "cart_add_events"("productId", "createdAt");
DO $$ BEGIN
  ALTER TABLE "cart_add_events" ADD CONSTRAINT "cart_add_events_productId_fkey"
    FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- History: what is in carts now, plus every ordered line (it was in a cart).
INSERT INTO "cart_add_events" ("id", "productId", "variantId", "quantity", "userId", "sessionId", "createdAt")
SELECT 'bf_ci_' || ci."id", ci."productId", ci."variantId", ci."quantity", c."userId", c."sessionId", ci."createdAt"
FROM "cart_items" ci JOIN "carts" c ON c."id" = ci."cartId"
ON CONFLICT ("id") DO NOTHING;
INSERT INTO "cart_add_events" ("id", "productId", "variantId", "quantity", "userId", "sessionId", "createdAt")
SELECT 'bf_oi_' || oi."id", oi."productId", oi."variantId", oi."quantity", o."userId", NULL, o."createdAt"
FROM "order_items" oi JOIN "orders" o ON o."id" = oi."orderId"
WHERE EXISTS (SELECT 1 FROM "products" p WHERE p."id" = oi."productId")
ON CONFLICT ("id") DO NOTHING;
