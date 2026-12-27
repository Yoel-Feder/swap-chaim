-- CreateTable
CREATE TABLE "chat_message" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "text" TEXT NOT NULL,
    "boardId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "chat_message_boardId_fkey" FOREIGN KEY ("boardId") REFERENCES "board" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "chat_message_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "user" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "chat_read" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "boardId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "readAt" DATETIME NOT NULL,
    CONSTRAINT "chat_read_boardId_fkey" FOREIGN KEY ("boardId") REFERENCES "board" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "chat_read_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- AlterTable
ALTER TABLE "notification" ADD COLUMN "messageId" TEXT REFERENCES "chat_message" ("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateIndex
CREATE INDEX "chat_message_boardId_createdAt_idx" ON "chat_message"("boardId", "createdAt");

-- CreateIndex
CREATE INDEX "chat_message_authorId_idx" ON "chat_message"("authorId");

-- CreateIndex
CREATE INDEX "chat_read_userId_idx" ON "chat_read"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "chat_read_boardId_userId_key" ON "chat_read"("boardId", "userId");

-- CreateIndex
CREATE INDEX "notification_messageId_idx" ON "notification"("messageId");
