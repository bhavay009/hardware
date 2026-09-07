-- AlterTable
ALTER TABLE "quotations" ADD COLUMN     "company" TEXT,
ADD COLUMN     "isBulkEnquiry" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "testimonials" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "quote" TEXT NOT NULL,
    "authorName" TEXT NOT NULL,
    "authorRole" TEXT,
    "authorCompany" TEXT,
    "isFeatured" BOOLEAN NOT NULL DEFAULT false,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "testimonials_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "delivery_areas" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "pincode" TEXT NOT NULL,
    "label" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "deliveryChargePaise" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "delivery_areas_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "testimonials_tenantId_isActive_sortOrder_idx" ON "testimonials"("tenantId", "isActive", "sortOrder");

-- CreateIndex
CREATE INDEX "delivery_areas_tenantId_isActive_idx" ON "delivery_areas"("tenantId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "delivery_areas_tenantId_pincode_key" ON "delivery_areas"("tenantId", "pincode");

-- AddForeignKey
ALTER TABLE "testimonials" ADD CONSTRAINT "testimonials_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "delivery_areas" ADD CONSTRAINT "delivery_areas_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
