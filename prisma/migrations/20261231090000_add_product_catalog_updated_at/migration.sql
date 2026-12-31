-- Time of the last edit to the product data itself. last_synced_at also moves with stock.
ALTER TABLE "Product" ADD COLUMN "catalog_updated_at" TIMESTAMP(3);
