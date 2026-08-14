import type { PrismaClient } from '@platform/database'

import { findOrganizationChannel, type MessagingResolver, templateRef } from './messaging'

export async function syncMessageTemplateStatuses(database: PrismaClient, resolveMessaging: MessagingResolver): Promise<number> {
    const templates = await database.messageTemplate.findMany({
        where: { status: { in: ['SUBMITTED', 'APPROVED', 'PAUSED'] } },
        select: { id: true, organizationId: true, contentSid: true, friendlyName: true, language: true },
    })
    // Template approval lives with the provider account, so resolve once per organization.
    const providers = new Map<string, ReturnType<MessagingResolver> | null>()
    let synced = 0
    for (const template of templates) {
        try {
            if (!providers.has(template.organizationId)) {
                const channel = await findOrganizationChannel(database, template.organizationId)
                providers.set(template.organizationId, channel ? resolveMessaging(channel) : null)
            }
            const provider = providers.get(template.organizationId)
            if (!provider) continue
            const approval = await provider.fetchTemplateApproval(templateRef(template))
            await database.messageTemplate.update({ where: { id: template.id }, data: { status: mapTemplateStatus(approval.status), rejectionReason: approval.rejectionReason ?? null } })
            synced += 1
        } catch (error) {
            console.error(`Message template sync failed for ${template.id}`, error)
        }
    }
    return synced
}

function mapTemplateStatus(status: string): 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'REJECTED' | 'PAUSED' {
    switch (status.toLowerCase()) {
        case 'approved': return 'APPROVED'
        case 'rejected': return 'REJECTED'
        case 'paused': return 'PAUSED'
        case 'received':
        case 'pending': return 'SUBMITTED'
        default: return 'DRAFT'
    }
}
