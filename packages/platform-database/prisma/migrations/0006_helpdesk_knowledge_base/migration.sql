CREATE TABLE "HelpdeskKnowledgeArticle" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "departmentId" UUID,
    "categoryId" UUID,
    "title" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "isPublished" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "HelpdeskKnowledgeArticle_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "HelpdeskKnowledgeArticle_organizationId_slug_key" ON "HelpdeskKnowledgeArticle"("organizationId", "slug");
CREATE INDEX "HelpdeskKnowledgeArticle_organizationId_isPublished_updatedAt_idx" ON "HelpdeskKnowledgeArticle"("organizationId", "isPublished", "updatedAt");
CREATE INDEX "HelpdeskKnowledgeArticle_departmentId_idx" ON "HelpdeskKnowledgeArticle"("departmentId");
CREATE INDEX "HelpdeskKnowledgeArticle_categoryId_idx" ON "HelpdeskKnowledgeArticle"("categoryId");

ALTER TABLE "HelpdeskKnowledgeArticle" ADD CONSTRAINT "HelpdeskKnowledgeArticle_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "HelpdeskKnowledgeArticle" ADD CONSTRAINT "HelpdeskKnowledgeArticle_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "HelpdeskDepartment"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "HelpdeskKnowledgeArticle" ADD CONSTRAINT "HelpdeskKnowledgeArticle_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "HelpdeskCategory"("id") ON DELETE SET NULL ON UPDATE CASCADE;
