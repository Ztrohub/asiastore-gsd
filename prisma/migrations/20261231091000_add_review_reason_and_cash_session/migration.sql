-- AlterTable
ALTER TABLE "PosTransaction" ADD COLUMN "review_reason" TEXT;

-- CreateTable
CREATE TABLE "CashSession" (
    "id" TEXT NOT NULL,
    "opened_at" TIMESTAMP(3) NOT NULL,
    "opened_by_user_id" TEXT NOT NULL,
    "opened_by_username" TEXT NOT NULL,
    "opening_cash" INTEGER NOT NULL,
    "closed_at" TIMESTAMP(3),
    "closed_by_user_id" TEXT,
    "closed_by_username" TEXT,
    "counted_cash" INTEGER,
    "expected_cash" INTEGER,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CashSession_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CashSession_opened_at_idx" ON "CashSession"("opened_at");
