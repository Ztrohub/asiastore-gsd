-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "alternate_names" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "harga_beli" INTEGER,
ADD COLUMN     "harga_beli_unit_besar" INTEGER;

-- CreateTable
CREATE TABLE "Supplier" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "client_updated_at" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Supplier_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockReceipt" (
    "id" TEXT NOT NULL,
    "supplier_id" TEXT NOT NULL,
    "supplier_name" TEXT NOT NULL,
    "received_date" TEXT NOT NULL,
    "note" TEXT,
    "payment_status" TEXT NOT NULL DEFAULT 'UNPAID',
    "paid_at" TIMESTAMP(3),
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "created_by_user_id" TEXT NOT NULL,
    "created_by_username" TEXT NOT NULL,
    "edited_by_username" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL,
    "content_updated_at" TIMESTAMP(3) NOT NULL,
    "finance_updated_at" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StockReceipt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockReceiptItem" (
    "id" TEXT NOT NULL,
    "receipt_id" TEXT NOT NULL,
    "id_produk" TEXT NOT NULL,
    "nama_produk" TEXT NOT NULL,
    "unit" "InventoryMutationUnit" NOT NULL,
    "unit_label" TEXT NOT NULL,
    "qty" DOUBLE PRECISION NOT NULL,
    "correction" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "harga_beli" INTEGER,
    "position" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "StockReceiptItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Supplier_name_idx" ON "Supplier"("name");

-- CreateIndex
CREATE INDEX "StockReceipt_supplier_id_received_date_idx" ON "StockReceipt"("supplier_id", "received_date");

-- CreateIndex
CREATE INDEX "StockReceipt_updatedAt_idx" ON "StockReceipt"("updatedAt");

-- CreateIndex
CREATE INDEX "StockReceiptItem_receipt_id_idx" ON "StockReceiptItem"("receipt_id");

-- CreateIndex
CREATE INDEX "StockReceiptItem_id_produk_idx" ON "StockReceiptItem"("id_produk");

-- AddForeignKey
ALTER TABLE "StockReceiptItem" ADD CONSTRAINT "StockReceiptItem_receipt_id_fkey" FOREIGN KEY ("receipt_id") REFERENCES "StockReceipt"("id") ON DELETE CASCADE ON UPDATE CASCADE;

