import { describe, expect, it, vi } from 'vitest'

import { AI_SPEND_CAP_REACHED, AISafetyError, generateWithSafety, redactText } from './index'

describe('AI safety envelope', () => {
    it('redacts sensitive identifiers before generation', async () => {
        const database = {
            organization: { findUnique: vi.fn().mockResolvedValue({ aiMonthlyCapNgn: 100, aiRedactionRelaxed: false }) },
            aiUsage: { aggregate: vi.fn().mockResolvedValue({ _sum: { costNgn: 0 } }), create: vi.fn() },
            auditLog: { create: vi.fn() },
        } as any
        const provider = { name: 'test', generateReply: vi.fn().mockResolvedValue({ provider: 'test', model: 'test-model', text: 'safe' }) }
        await generateWithSafety(database, provider, { organizationId: 'org-1', turns: [{ role: 'user', content: 'Email staff-ABC123 at person@example.com, account 1234567890' }] })
        expect(provider.generateReply.mock.calls[0][0].turns[0].content).toContain('[REDACTED_EMAIL]')
        expect(provider.generateReply.mock.calls[0][0].turns[0].content).toContain('[REDACTED_NUMBER]')
        expect(database.aiUsage.create).toHaveBeenCalledOnce()
    })

    it('blocks generation after the monthly cap', async () => {
        const database = { organization: { findUnique: vi.fn().mockResolvedValue({ aiMonthlyCapNgn: 10, aiRedactionRelaxed: false }) }, aiUsage: { aggregate: vi.fn().mockResolvedValue({ _sum: { costNgn: 10 } }), create: vi.fn() } } as any
        const provider = { name: 'test', generateReply: vi.fn() }
        await expect(generateWithSafety(database, provider, { organizationId: 'org-1', turns: [] })).rejects.toMatchObject({ code: AI_SPEND_CAP_REACHED })
        expect(provider.generateReply).not.toHaveBeenCalled()
    })

    it('enforces the lower subscribed-plan cap', async () => {
        const database = { organization: { findUnique: vi.fn().mockResolvedValue({ aiMonthlyCapNgn: 100, aiRedactionRelaxed: false }) }, organizationSubscription: { findUnique: vi.fn().mockResolvedValue({ plan: { limits: { aiMonthlyCapNgn: 10 } } }) }, aiUsage: { aggregate: vi.fn().mockResolvedValue({ _sum: { costNgn: 10 } }), create: vi.fn() } } as any
        const provider = { name: 'test', generateReply: vi.fn() }
        await expect(generateWithSafety(database, provider, { organizationId: 'org-1', turns: [] })).rejects.toMatchObject({ code: AI_SPEND_CAP_REACHED })
        expect(provider.generateReply).not.toHaveBeenCalled()
    })

    it('redacts independently as a pure function', () => {
        expect(redactText('employee: ZX-1234 and user@example.com 123456789012')).toBe('employee: [REDACTED_STAFF_ID] and [REDACTED_EMAIL] [REDACTED_NUMBER]')
    })
})
