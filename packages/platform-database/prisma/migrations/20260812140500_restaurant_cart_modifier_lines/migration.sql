-- Keep separate cart lines when the same product has different modifier selections.
ALTER TABLE "RestaurantCartItem" ADD COLUMN "modifierKey" TEXT NOT NULL DEFAULT '';

DROP INDEX "RestaurantCartItem_cartId_productId_key";

CREATE UNIQUE INDEX "RestaurantCartItem_cartId_productId_modifierKey_key" ON "RestaurantCartItem"("cartId", "productId", "modifierKey");
