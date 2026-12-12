-- CreateEnum
CREATE TYPE "MediaKind" AS ENUM ('LIVE', 'UPLOAD');

-- CreateEnum
CREATE TYPE "MediaOrigin" AS ENUM ('QR_SCAN', 'DIRECT');

-- CreateEnum
CREATE TYPE "MediaStatus" AS ENUM ('LIVE', 'RECEIVING', 'READY', 'REVIEWED', 'DISMISSED');

-- CreateTable
CREATE TABLE "citizen_media" (
    "id" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "kind" "MediaKind" NOT NULL,
    "origin" "MediaOrigin" NOT NULL,
    "status" "MediaStatus" NOT NULL,
    "category" TEXT NOT NULL,
    "note" TEXT,
    "busId" TEXT,
    "reporterId" TEXT,
    "anonymous" BOOLEAN NOT NULL DEFAULT false,
    "city" TEXT,
    "latitude" DOUBLE PRECISION,
    "longitude" DOUBLE PRECISION,
    "mimeType" TEXT NOT NULL,
    "fileName" TEXT,
    "sizeBytes" INTEGER NOT NULL DEFAULT 0,
    "expectedSize" INTEGER,
    "chunkCount" INTEGER NOT NULL DEFAULT 0,
    "publishHash" TEXT NOT NULL,
    "reviewNote" TEXT,
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "citizen_media_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "citizen_media_reference_key" ON "citizen_media"("reference");

-- CreateIndex
CREATE INDEX "citizen_media_status_idx" ON "citizen_media"("status");

-- CreateIndex
CREATE INDEX "citizen_media_city_idx" ON "citizen_media"("city");

-- CreateIndex
CREATE INDEX "citizen_media_busId_idx" ON "citizen_media"("busId");

-- CreateIndex
CREATE INDEX "citizen_media_reporterId_idx" ON "citizen_media"("reporterId");

-- CreateIndex
CREATE INDEX "citizen_media_createdAt_idx" ON "citizen_media"("createdAt");

-- AddForeignKey
ALTER TABLE "citizen_media" ADD CONSTRAINT "citizen_media_busId_fkey" FOREIGN KEY ("busId") REFERENCES "buses"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "citizen_media" ADD CONSTRAINT "citizen_media_reporterId_fkey" FOREIGN KEY ("reporterId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
