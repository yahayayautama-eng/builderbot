import { describe, expect, it } from 'vitest'

import { buildKnowledgeChunks, KNOWLEDGE_RELEVANCE_FLOOR, knowledgeTerms, retrieveKnowledgeChunks } from './helpdesk-rag'

const article = {
    articleId: 'article-1',
    articleTitle: 'Resetting your VPN password',
    articleSlug: 'resetting-your-vpn-password',
}

function chunksFor(title: string, content: string) {
    return buildKnowledgeChunks(title, content).map((chunk) => ({ chunkIndex: chunk.chunkIndex, content: chunk.content, embedding: chunk.embedding }))
}

describe('knowledge retrieval confidence', () => {
    const chunks = chunksFor(article.articleTitle, 'To reset your VPN password open the self service portal, choose reset password, and follow the emailed link. Contact ICT if the link expires.')

    it('returns a citable chunk for a relevant question', () => {
        const [best] = retrieveKnowledgeChunks({ ...article, chunks }, 'how do I reset my VPN password', KNOWLEDGE_RELEVANCE_FLOOR)
        expect(best).toBeDefined()
        expect(best.score).toBeGreaterThanOrEqual(KNOWLEDGE_RELEVANCE_FLOOR)
        expect(best.matchedTerms).toContain('vpn')
    })

    it.each([
        'what is the cafeteria lunch menu today',
        'when is payday this month',
        'printer jam on floor 3',
        'how do I book annual leave',
        'the',
    ])('returns nothing rather than an unrelated article for %j', (query) => {
        expect(retrieveKnowledgeChunks({ ...article, chunks }, query, KNOWLEDGE_RELEVANCE_FLOOR)).toEqual([])
    })

    it('keeps a usable margin between relevant and unrelated queries', () => {
        const relevant = retrieveKnowledgeChunks({ ...article, chunks }, 'reset VPN password')[0].score
        const unrelated = retrieveKnowledgeChunks({ ...article, chunks }, 'cafeteria lunch menu')[0].score
        expect(unrelated).toBeLessThan(KNOWLEDGE_RELEVANCE_FLOOR)
        expect(relevant).toBeGreaterThan(KNOWLEDGE_RELEVANCE_FLOOR * 2)
    })

    it('ignores stop words when building terms', () => {
        expect(knowledgeTerms('what is the VPN password')).toEqual(['vpn', 'password'])
    })

    it('still returns ranked chunks when no floor is applied, for browsing', () => {
        expect(retrieveKnowledgeChunks({ ...article, chunks }, 'what is the cafeteria lunch menu today').length).toBeGreaterThan(0)
    })

    it('ranks the better-matching chunk first', () => {
        const multi = chunksFor('ICT services', `${'filler '.repeat(140)} vpn password reset instructions live here`)
        const results = retrieveKnowledgeChunks({ ...article, chunks: multi }, 'vpn password reset')
        expect(results.length).toBeGreaterThan(1)
        expect(results[0].score).toBeGreaterThanOrEqual(results[1].score)
    })
})
