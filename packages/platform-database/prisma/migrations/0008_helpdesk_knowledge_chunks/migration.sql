CREATE TABLE "HelpdeskKnowledgeChunk" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "articleId" UUID NOT NULL,
    "chunkIndex" INTEGER NOT NULL,
    "content" TEXT NOT NULL,
    "embedding" JSONB NOT NULL,
    "embeddingModel" TEXT NOT NULL,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "HelpdeskKnowledgeChunk_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "HelpdeskKnowledgeChunk_articleId_chunkIndex_key" ON "HelpdeskKnowledgeChunk"("articleId", "chunkIndex");
CREATE INDEX "HelpdeskKnowledgeChunk_organizationId_articleId_idx" ON "HelpdeskKnowledgeChunk"("organizationId", "articleId");

ALTER TABLE "HelpdeskKnowledgeChunk" ADD CONSTRAINT "HelpdeskKnowledgeChunk_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "HelpdeskKnowledgeChunk" ADD CONSTRAINT "HelpdeskKnowledgeChunk_articleId_fkey" FOREIGN KEY ("articleId") REFERENCES "HelpdeskKnowledgeArticle"("id") ON DELETE CASCADE ON UPDATE CASCADE;
