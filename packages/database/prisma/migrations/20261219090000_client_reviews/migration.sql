-- Client review photos for the home page slider (Admin > Content > Client reviews).
CREATE TABLE IF NOT EXISTS "client_reviews" (
    "id" TEXT NOT NULL,
    "imageUrl" TEXT NOT NULL,
    "caption" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "client_reviews_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "client_reviews_isActive_sortOrder_idx" ON "client_reviews"("isActive", "sortOrder");
