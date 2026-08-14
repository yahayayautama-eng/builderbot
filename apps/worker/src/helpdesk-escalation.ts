import { createCapabilityCache, type PrismaClient } from '@platform/database'

const ESCALATABLE_STATUSES = [
    'NEW',
    'OPEN',
    'ASSIGNED',
    'IN_PROGRESS',
    'WAITING_REQUESTER',
    'WAITING_INTERNAL',
] as const

export async function escalateOverdueHelpdeskTickets(database: PrismaClient, now = new Date()): Promise<number> {
    const tickets = await database.helpdeskTicket.findMany({
        where: { status: { in: [...ESCALATABLE_STATUSES] }, resolutionDueAt: { lt: now } },
        select: { id: true, organizationId: true, status: true },
        take: 100,
    })
    const capability = createCapabilityCache(database, now)
    let escalated = 0
    for (const ticket of tickets) {
        if (!(await capability(ticket.organizationId, 'helpdesk'))) continue
        const changed = await database.$transaction(async (transaction) => {
            const updated = await transaction.helpdeskTicket.updateMany({
                where: { id: ticket.id, status: ticket.status },
                data: { status: 'ESCALATED', escalationLevel: { increment: 1 } },
            })
            if (updated.count === 0) return false
            await transaction.helpdeskTicketStatusHistory.create({
                data: {
                    organizationId: ticket.organizationId,
                    ticketId: ticket.id,
                    fromStatus: ticket.status,
                    toStatus: 'ESCALATED',
                    reason: 'Resolution SLA exceeded',
                },
            })
            await transaction.auditLog.create({
                data: {
                    organizationId: ticket.organizationId,
                    action: 'helpdesk.ticket.sla_escalated',
                    entityType: 'HelpdeskTicket',
                    entityId: ticket.id,
                    metadata: { resolutionDueAt: now.toISOString() },
                },
            })
            return true
        })
        if (changed) escalated += 1
    }
    return escalated
}
