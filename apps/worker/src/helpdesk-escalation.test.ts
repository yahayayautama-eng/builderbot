import type { PrismaClient } from '@platform/database'
import { describe, expect, it } from 'vitest'

import { escalateOverdueHelpdeskTickets } from './helpdesk-escalation'

describe('Helpdesk SLA escalation', () => {
    it('escalates overdue tickets once and writes the history/audit records', async () => {
        const history: unknown[] = []
        const audits: unknown[] = []
        const database = {
            helpdeskTicket: {
                findMany: async () => [{ id: 'ticket-1', organizationId: 'org-1', status: 'IN_PROGRESS' }],
            },
            entitlement: { findUnique: async () => ({ enabled: true, expiresAt: null }) },
            featureFlag: { findMany: async () => [] },
            $transaction: async (callback: (transaction: unknown) => Promise<boolean>) =>
                callback({
                    helpdeskTicket: { updateMany: async () => ({ count: 1 }) },
                    helpdeskTicketStatusHistory: {
                        create: async (input: unknown) => {
                            history.push(input)
                        },
                    },
                    auditLog: {
                        create: async (input: unknown) => {
                            audits.push(input)
                        },
                    },
                }),
        } as unknown as PrismaClient

        await expect(escalateOverdueHelpdeskTickets(database, new Date('2026-08-11T00:00:00.000Z'))).resolves.toBe(1)
        expect(history).toHaveLength(1)
        expect(audits).toHaveLength(1)
    })
})
