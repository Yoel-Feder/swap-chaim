-- AlterTable
ALTER TABLE "card" ADD COLUMN "repeat" TEXT;
ALTER TABLE "card" ADD COLUMN "repeatDay" INTEGER;
ALTER TABLE "card" ADD COLUMN "repeatListId" TEXT REFERENCES "list" ("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- CreateIndex
CREATE INDEX "card_repeatListId_idx" ON "card"("repeatListId");
