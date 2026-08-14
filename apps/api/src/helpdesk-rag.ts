import { createHash } from 'node:crypto'

export const KNOWLEDGE_EMBEDDING_MODEL = 'local-hash-v1'
const EMBEDDING_DIMENSIONS = 96
const CHUNK_WORDS = 120
const CHUNK_OVERLAP = 20

export type KnowledgeChunkDraft = {
    chunkIndex: number
    content: string
    embedding: number[]
    embeddingModel: string
}

export type KnowledgeRetrievedChunk = {
    chunkId?: string
    articleId: string
    articleTitle: string
    articleSlug: string
    chunkIndex: number
    content: string
    score: number
    matchedTerms: string[]
}

export function buildKnowledgeChunks(title: string, content: string): KnowledgeChunkDraft[] {
    const words = content.trim().split(/\s+/).filter(Boolean)
    if (!words.length) return []
    const chunks: KnowledgeChunkDraft[] = []
    const step = Math.max(1, CHUNK_WORDS - CHUNK_OVERLAP)
    for (let start = 0, chunkIndex = 0; start < words.length; start += step, chunkIndex += 1) {
        const chunkContent = words.slice(start, start + CHUNK_WORDS).join(' ')
        chunks.push({ chunkIndex, content: chunkContent, embedding: embedText(`${title}\n${chunkContent}`), embeddingModel: KNOWLEDGE_EMBEDDING_MODEL })
    }
    return chunks
}

/**
 * Minimum blended score for a chunk to be treated as an answer. Below this the
 * retrieval is not confident enough to cite, and callers must fall back rather
 * than present an unrelated article as authoritative.
 */
export const KNOWLEDGE_RELEVANCE_FLOOR = 0.15

export function retrieveKnowledgeChunks(input: {
    articleId: string
    articleTitle: string
    articleSlug: string
    chunks: Array<{ id?: string; chunkIndex: number; content: string; embedding: unknown }>
}, query: string, minScore = 0): KnowledgeRetrievedChunk[] {
    const queryTerms = knowledgeTerms(query)
    const queryEmbedding = embedText(query)
    return input.chunks.map((chunk) => {
        const matchedTerms = queryTerms.filter((term) => chunk.content.toLowerCase().includes(term) || input.articleTitle.toLowerCase().includes(term))
        const lexicalScore = queryTerms.length ? matchedTerms.length / queryTerms.length : 0
        const semanticScore = cosineSimilarity(queryEmbedding, asEmbedding(chunk.embedding))
        return {
            chunkId: chunk.id,
            articleId: input.articleId,
            articleTitle: input.articleTitle,
            articleSlug: input.articleSlug,
            chunkIndex: chunk.chunkIndex,
            content: chunk.content,
            score: semanticScore * 0.7 + lexicalScore * 0.3,
            matchedTerms,
        }
    }).filter((chunk) => chunk.score >= minScore).sort((left, right) => right.score - left.score)
}

/**
 * Common words carry no retrieval signal but inflate the lexical score, which
 * previously let an unrelated article clear the confidence floor on "the" alone.
 */
const STOP_WORDS = new Set([
    'a', 'about', 'all', 'am', 'an', 'and', 'any', 'are', 'as', 'at', 'be', 'been', 'but', 'by', 'can', 'do', 'does',
    'for', 'from', 'get', 'had', 'has', 'have', 'how', 'i', 'if', 'in', 'is', 'it', 'its', 'me', 'my', 'no', 'not',
    'of', 'on', 'or', 'our', 'out', 'please', 'so', 'that', 'the', 'their', 'them', 'then', 'there', 'these', 'they',
    'this', 'to', 'up', 'us', 'was', 'we', 'were', 'what', 'when', 'where', 'which', 'who', 'why', 'will', 'with',
    'would', 'you', 'your',
])

export function knowledgeTerms(value: string): string[] {
    return [...new Set(value.toLowerCase().split(/[^a-z0-9]+/).filter((term) => term.length > 1 && !STOP_WORDS.has(term)))]
}

function embedText(value: string): number[] {
    // ponytail: deterministic local embedding fallback; use provider-generated vectors when credentials are configured.
    const vector = Array.from({ length: EMBEDDING_DIMENSIONS }, () => 0)
    for (const term of knowledgeTerms(value)) {
        const digest = createHash('sha256').update(term).digest()
        const index = digest.readUInt32BE(0) % EMBEDDING_DIMENSIONS
        vector[index] += digest[4] % 2 === 0 ? 1 : -1
    }
    const magnitude = Math.sqrt(vector.reduce((total, value) => total + value * value, 0)) || 1
    return vector.map((value) => value / magnitude)
}

function asEmbedding(value: unknown): number[] {
    return Array.isArray(value) && value.every((item) => typeof item === 'number') ? value : []
}

function cosineSimilarity(left: number[], right: number[]): number {
    if (left.length !== right.length || !left.length) return 0
    return Math.max(0, left.reduce((total, value, index) => total + value * right[index], 0))
}
