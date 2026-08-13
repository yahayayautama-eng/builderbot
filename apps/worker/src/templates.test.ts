import type { PrismaClient } from '@platform/database'
import { describe, expect, it, vi } from 'vitest'

import { syncMessageTemplateStatuses } from './templates'

describe('message template status sync', () => {
    it('updates active templates from Twilio approval status', async () => {
        const update = vi.fn()
        const database = { messageTemplate: { findMany: vi.fn().mockResolvedValue([{ id: 'template-1', organizationId: 'org-1', contentSid: 'HX123', friendlyName: 'ticket_update', language: 'en' }]), update }, channelAccount: { findFirst: vi.fn().mockResolvedValue({ id: 'ca-1', provider: 'twilio', externalId: 'whatsapp:+1', credentials: {} }) } } as unknown as PrismaClient
        const provider = { fetchTemplateApproval: vi.fn().mockResolvedValue({ status: 'approved' }) }

        await expect(syncMessageTemplateStatuses(database, () => provider as never)).resolves.toBe(1)
        expect(update).toHaveBeenCalledWith({ where: { id: 'template-1' }, data: { status: 'APPROVED', rejectionReason: null } })
    })
})
