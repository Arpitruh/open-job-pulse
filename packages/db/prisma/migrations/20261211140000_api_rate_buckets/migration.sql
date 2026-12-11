-- CreateTable
CREATE TABLE "api_rate_buckets" (
    "key" TEXT NOT NULL,
    "count" INTEGER NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "api_rate_buckets_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE INDEX "api_rate_buckets_expiresAt_idx" ON "api_rate_buckets"("expiresAt");

