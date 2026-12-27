-- CreateTable
CREATE TABLE "chat_reaction" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "emoji" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "chat_reaction_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "chat_message" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "chat_reaction_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "chat_reaction_userId_idx" ON "chat_reaction"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "chat_reaction_messageId_userId_emoji_key" ON "chat_reaction"("messageId", "userId", "emoji");
