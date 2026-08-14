-- CreateEnum
CREATE TYPE "RestaurantDiscountType" AS ENUM ('PERCENTAGE', 'FIXED');

-- AlterTable
ALTER TABLE "RestaurantOrder" ADD COLUMN     "discountCode" TEXT,
ADD COLUMN     "discountKobo" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "RestaurantProduct" ADD COLUMN     "modifierGroups" JSONB NOT NULL DEFAULT '[]';

-- CreateTable
CREATE TABLE "RestaurantCart" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "contactId" UUID NOT NULL,
    "conversationId" UUID NOT NULL,
    "deliveryAddress" TEXT,
    "deliveryFeeKobo" INTEGER NOT NULL DEFAULT 0,
    "discountCode" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RestaurantCart_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RestaurantCartItem" (
    "id" UUID NOT NULL,
    "cartId" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "modifiers" JSONB NOT NULL DEFAULT '[]',

    CONSTRAINT "RestaurantCartItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RestaurantDiscount" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "type" "RestaurantDiscountType" NOT NULL DEFAULT 'PERCENTAGE',
    "value" INTEGER NOT NULL,
    "minimumSubtotalKobo" INTEGER NOT NULL DEFAULT 0,
    "maxUses" INTEGER,
    "uses" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "startsAt" TIMESTAMP(3),
    "endsAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RestaurantDiscount_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "RestaurantCart_conversationId_key" ON "RestaurantCart"("conversationId");

-- CreateIndex
CREATE INDEX "RestaurantCart_organizationId_updatedAt_idx" ON "RestaurantCart"("organizationId", "updatedAt");

-- CreateIndex
CREATE INDEX "RestaurantCart_contactId_idx" ON "RestaurantCart"("contactId");

-- CreateIndex
CREATE INDEX "RestaurantCartItem_productId_idx" ON "RestaurantCartItem"("productId");

-- CreateIndex
CREATE UNIQUE INDEX "RestaurantCartItem_cartId_productId_key" ON "RestaurantCartItem"("cartId", "productId");

-- CreateIndex
CREATE INDEX "RestaurantDiscount_organizationId_isActive_startsAt_endsAt_idx" ON "RestaurantDiscount"("organizationId", "isActive", "startsAt", "endsAt");

-- CreateIndex
CREATE UNIQUE INDEX "RestaurantDiscount_organizationId_code_key" ON "RestaurantDiscount"("organizationId", "code");

-- AddForeignKey
ALTER TABLE "RestaurantCart" ADD CONSTRAINT "RestaurantCart_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RestaurantCart" ADD CONSTRAINT "RestaurantCart_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RestaurantCart" ADD CONSTRAINT "RestaurantCart_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RestaurantCartItem" ADD CONSTRAINT "RestaurantCartItem_cartId_fkey" FOREIGN KEY ("cartId") REFERENCES "RestaurantCart"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RestaurantCartItem" ADD CONSTRAINT "RestaurantCartItem_productId_fkey" FOREIGN KEY ("productId") REFERENCES "RestaurantProduct"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RestaurantDiscount" ADD CONSTRAINT "RestaurantDiscount_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
