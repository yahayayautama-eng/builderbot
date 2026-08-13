import type { PrismaClient } from '@platform/database'

import { transitionIntake, type IntakeState } from './intake-state'

type HelpdeskPriority = 'LOW' | 'NORMAL' | 'HIGH' | 'URGENT' | 'CRITICAL'

export type HelpdeskIntakeInput = {
    organizationId: string
    contactId: string
    messageId: string
    text: string
}

export type HelpdeskIntakeResult = { ticketNumber: string; articleTitle?: string }
export type TicketIntakeInput = { organizationId: string; conversationId: string; contactId: string; messageId: string; text: string }
export type TicketIntakeReply = { text: string; ticketNumber?: string; handoff?: boolean }

export function classifyHelpdeskIssue(text: string): { categoryName: string; priority: HelpdeskPriority; title: string } | undefined {
    const normalized = text.trim().toLowerCase()
    const rules: Array<{ terms: string[]; categoryName: string; priority: HelpdeskPriority }> = [
        { terms: ['phishing', 'suspicious email', 'malware', 'ransomware', 'hacked', 'compromise'], categoryName: 'Phishing / Suspicious Email', priority: 'HIGH' },
        { terms: ['password', 'login', 'sign in', 'authentication'], categoryName: 'Password / Authentication', priority: 'HIGH' },
        { terms: ['wifi', 'wi-fi'], categoryName: 'Wi-Fi', priority: 'NORMAL' },
        { terms: ['vpn'], categoryName: 'VPN', priority: 'NORMAL' },
        { terms: ['network', 'internet', 'router'], categoryName: 'Network', priority: 'NORMAL' },
        { terms: ['outlook', 'email', 'mail'], categoryName: 'Email', priority: 'NORMAL' },
        { terms: ['microsoft 365', 'office 365', 'teams', 'onedrive', 'sharepoint'], categoryName: 'Microsoft 365', priority: 'NORMAL' },
        { terms: ['laptop', 'desktop', 'computer'], categoryName: 'Laptop/Desktop', priority: 'NORMAL' },
    ]
    const rule = rules.find(({ terms }) => terms.some((term) => normalized.includes(term)))
    if (!rule) return undefined
    const title = `ICT support: ${text.trim().replace(/\s+/g, ' ').slice(0, 160)}`
    return { categoryName: rule.categoryName, priority: rule.priority, title }
}

export async function createHelpdeskTicketFromInbound(database: PrismaClient, input: HelpdeskIntakeInput): Promise<HelpdeskIntakeResult | undefined> {
    const classification = classifyHelpdeskIssue(input.text)
    if (!classification) return undefined
    const existing = await database.helpdeskTicket.findUnique({ where: { organizationId_sourceMessageId: { organizationId: input.organizationId, sourceMessageId: input.messageId } }, select: { ticketNumber: true } })
    if (existing) return { ticketNumber: existing.ticketNumber }
    const contact = await database.contact.findFirst({ where: { id: input.contactId, organizationId: input.organizationId }, select: { verifiedUserId: true } })
    const [department, category] = await Promise.all([
        database.helpdeskDepartment.findFirst({ where: { organizationId: input.organizationId, code: 'ICT', isActive: true }, select: { id: true, code: true } }),
        database.helpdeskCategory.findFirst({ where: { organizationId: input.organizationId, name: classification.categoryName, isActive: true }, select: { id: true, departmentId: true } }),
    ])
    if (!department || !category || category.departmentId !== department.id) return undefined
    const policy = await database.helpdeskSlaPolicy.findFirst({ where: { organizationId: input.organizationId, priority: classification.priority, isActive: true } })
    const now = new Date()
    const ticket = await database.$transaction(async (transaction) => {
        const sequence = await transaction.helpdeskTicketSequence.upsert({
            where: { organizationId_departmentCode_year: { organizationId: input.organizationId, departmentCode: department.code, year: now.getUTCFullYear() } },
            update: { nextValue: { increment: 1 } },
            create: { organizationId: input.organizationId, departmentCode: department.code, year: now.getUTCFullYear(), nextValue: 2 },
        })
        const ticketNumber = `${department.code}-${now.getUTCFullYear()}-${String(sequence.nextValue - 1).padStart(6, '0')}`
        const created = await transaction.helpdeskTicket.create({
            data: { organizationId: input.organizationId, requesterContactId: input.contactId, requesterUserId: contact?.verifiedUserId ?? null, requesterVerified: Boolean(contact?.verifiedUserId), departmentId: department.id, categoryId: category.id, slaPolicyId: policy?.id ?? null, sourceMessageId: input.messageId, ticketNumber, title: classification.title, description: input.text.trim(), source: 'WHATSAPP', priority: classification.priority, firstResponseDueAt: policy ? new Date(now.getTime() + policy.firstResponseMinutes * 60_000) : null, resolutionDueAt: policy ? new Date(now.getTime() + policy.resolutionMinutes * 60_000) : null, metadata: { source: 'whatsapp', sourceMessageId: input.messageId, requesterVerified: Boolean(contact?.verifiedUserId) } },
            select: { id: true, ticketNumber: true },
        })
        await transaction.helpdeskTicketStatusHistory.create({ data: { organizationId: input.organizationId, ticketId: created.id, toStatus: 'NEW', reason: 'Created from WhatsApp intake' } })
        await transaction.auditLog.create({ data: { organizationId: input.organizationId, action: 'helpdesk.ticket.created_from_whatsapp', entityType: 'HelpdeskTicket', entityId: created.id, metadata: { sourceMessageId: input.messageId, category: classification.categoryName } } })
        return created
    }, { timeout: 15_000 })
    const article = await database.helpdeskKnowledgeArticle.findFirst({ where: { organizationId: input.organizationId, isPublished: true, OR: [{ categoryId: category.id, content: { contains: classification.categoryName, mode: 'insensitive' } }, { title: { contains: classification.categoryName, mode: 'insensitive' } }] }, select: { title: true } })
    return { ticketNumber: ticket.ticketNumber, articleTitle: article?.title }
}

export async function runTicketIntake(database: PrismaClient, input: TicketIntakeInput): Promise<TicketIntakeReply> {
    const completed = await database.helpdeskTicket.findUnique({ where: { organizationId_sourceMessageId: { organizationId: input.organizationId, sourceMessageId: input.messageId } }, select: { ticketNumber: true } })
    if (completed) return { text: `Your support ticket is ${completed.ticketNumber}. A support agent will follow up shortly.`, ticketNumber: completed.ticketNumber }
    const now = new Date()
    let intake = await database.ticketIntake.findUnique({ where: { conversationId: input.conversationId } })
    if (intake && intake.expiresAt <= now) {
        await database.ticketIntake.delete({ where: { id: intake.id } })
        intake = null
    }
    const departments = await database.helpdeskDepartment.findMany({ where: { organizationId: input.organizationId, isActive: true }, include: { categories: { where: { isActive: true }, orderBy: { name: 'asc' } } }, orderBy: { name: 'asc' } })
    if (!departments.length) return { text: 'Helpdesk is not configured yet. Please contact an administrator.', handoff: true }
    const state: IntakeState = intake ? { step: intake.step, departmentId: intake.departmentId ?? undefined, categoryId: intake.categoryId ?? undefined, description: intake.description ?? undefined, slotAttempts: (intake.slotAttempts as Record<string, number>) ?? {} } : { step: 'DEPARTMENT', slotAttempts: {} }
    const text = input.text.trim()
    let next = state
    if (!intake) {
        const departmentMatch = matchDepartment(departments, text)
        const department = departmentMatch ? departments.find(({ id }) => id === departmentMatch.id) : undefined
        const category = department ? matchCategory(department.categories, text) : matchCategory(departments.flatMap((item) => item.categories), text)
        next = transitionIntake(next, { type: 'department', value: department?.id ?? (category ? departments.find((item) => item.categories.some(({ id }) => id === category.id))?.id : undefined) })
        if (next.step === 'CATEGORY' && category) next = transitionIntake(next, { type: 'category', value: category.id })
        if (next.step === 'DESCRIPTION' && text.length >= 10) next = transitionIntake(next, { type: 'description', value: text })
    } else if (state.step === 'DEPARTMENT') {
        next = transitionIntake(state, { type: 'department', value: matchDepartment(departments, text)?.id })
    } else if (state.step === 'CATEGORY') {
        const department = departments.find(({ id }) => id === state.departmentId)
        next = transitionIntake(state, { type: 'category', value: matchCategory(department?.categories ?? [], text)?.id })
    } else if (state.step === 'DESCRIPTION') {
        next = transitionIntake(state, { type: 'description', value: text })
    } else if (state.step === 'CONFIRM') {
        next = transitionIntake(state, parseConfirmation(text))
    }
    const saved = intake
        ? await database.ticketIntake.update({ where: { id: intake.id }, data: { step: next.step, departmentId: next.departmentId ?? null, categoryId: next.categoryId ?? null, description: next.description ?? null, slotAttempts: next.slotAttempts } })
        : await database.ticketIntake.create({ data: { organizationId: input.organizationId, conversationId: input.conversationId, step: next.step, departmentId: next.departmentId ?? null, categoryId: next.categoryId ?? null, description: next.description ?? null, slotAttempts: next.slotAttempts, expiresAt: new Date(now.getTime() + 30 * 60_000) } })
    if (next.step === 'DONE' && next.departmentId && next.categoryId && next.description) {
        const ticket = await createHelpdeskTicketFromSlots(database, { organizationId: input.organizationId, contactId: input.contactId, messageId: input.messageId, departmentId: next.departmentId, categoryId: next.categoryId, description: next.description })
        await database.ticketIntake.delete({ where: { id: saved.id } })
        return { text: `Your support ticket is ${ticket.ticketNumber}. A support agent will follow up shortly.`, ticketNumber: ticket.ticketNumber }
    }
    if (next.step === 'HANDOFF') {
        await database.conversation.update({ where: { id: input.conversationId }, data: { status: 'HANDED_OFF' } })
        await database.auditLog.create({ data: { organizationId: input.organizationId, action: 'helpdesk.intake.handed_off', entityType: 'TicketIntake', entityId: saved.id, metadata: { reason: 'uncertain_or_requested_human' } } })
        return { text: 'I am connecting you to a human support agent. Your collected details have been preserved.', handoff: true }
    }
    return { text: intakePrompt(next, departments, input.text) }
}

function matchDepartment(departments: Array<{ id: string; code: string; name: string }>, text: string): { id: string } | undefined {
    const normalized = text.toLowerCase()
    return departments.find(({ code, name }) => normalized.includes(code.toLowerCase()) || normalized.includes(name.toLowerCase()))
}

function matchCategory(categories: Array<{ id: string; name: string }>, text: string): { id: string } | undefined {
    const normalized = text.toLowerCase()
    const compact = normalized.replace(/[^a-z0-9]+/g, '')
    return categories.find(({ name }) => compact.includes(name.toLowerCase().replace(/[^a-z0-9]+/g, '')) || name.toLowerCase().split(/[^a-z0-9]+/).filter((term) => term.length > 3).some((term) => normalized.includes(term)))
}

function parseConfirmation(text: string): { type: 'confirmation'; confirmed: boolean; correctionTarget?: 'DEPARTMENT' | 'CATEGORY' | 'DESCRIPTION' } {
    const normalized = text.toLowerCase()
    if (/\b(yes|confirm|correct|okay|ok|proceed|go ahead)\b/.test(normalized)) return { type: 'confirmation', confirmed: true }
    if (/\b(category|printer|password|email|network|vpn|software|hardware)\b/.test(normalized)) return { type: 'confirmation', confirmed: false, correctionTarget: 'CATEGORY' }
    if (/\b(department|team|ict|finance|hr|admin)\b/.test(normalized)) return { type: 'confirmation', confirmed: false, correctionTarget: 'DEPARTMENT' }
    if (/\b(description|issue|problem|actually)\b/.test(normalized)) return { type: 'confirmation', confirmed: false, correctionTarget: 'DESCRIPTION' }
    return { type: 'confirmation', confirmed: false }
}

function intakePrompt(state: IntakeState, departments: Array<{ id: string; code: string; name: string; categories: Array<{ id: string; name: string }> }>, originalText: string): string {
    if (state.step === 'DEPARTMENT') return 'Which department should handle this issue? Reply with ICT, HR, Administration, Finance, or another available department.'
    if (state.step === 'CATEGORY') {
        const department = departments.find(({ id }) => id === state.departmentId)
        return `Which category best describes the issue? ${department?.categories.slice(0, 8).map(({ name }) => name).join(', ') ?? 'Please describe the issue category.'}`
    }
    if (state.step === 'DESCRIPTION') return 'Please describe the issue in a little more detail so the support agent can help.'
    if (state.step === 'CONFIRM') return `Please confirm: ${originalText.trim() || state.description}. Reply Yes to create the ticket, or tell me what should be corrected.`
    return 'I am connecting you to a human support agent.'
}

async function createHelpdeskTicketFromSlots(database: PrismaClient, input: { organizationId: string; contactId: string; messageId: string; departmentId: string; categoryId: string; description: string }): Promise<HelpdeskIntakeResult> {
    const existing = await database.helpdeskTicket.findUnique({ where: { organizationId_sourceMessageId: { organizationId: input.organizationId, sourceMessageId: input.messageId } }, select: { ticketNumber: true } })
    if (existing) return { ticketNumber: existing.ticketNumber }
    const [department, category, contact] = await Promise.all([
        database.helpdeskDepartment.findFirst({ where: { id: input.departmentId, organizationId: input.organizationId, isActive: true }, select: { id: true, code: true } }),
        database.helpdeskCategory.findFirst({ where: { id: input.categoryId, organizationId: input.organizationId, departmentId: input.departmentId, isActive: true }, select: { id: true } }),
        database.contact.findFirst({ where: { id: input.contactId, organizationId: input.organizationId }, select: { verifiedUserId: true } }),
    ])
    if (!department || !category) throw new Error('The selected Helpdesk category is invalid')
    const policy = await database.helpdeskSlaPolicy.findFirst({ where: { organizationId: input.organizationId, priority: 'NORMAL', isActive: true } })
    const now = new Date()
    const ticket = await database.$transaction(async (transaction) => {
        const sequence = await transaction.helpdeskTicketSequence.upsert({ where: { organizationId_departmentCode_year: { organizationId: input.organizationId, departmentCode: department.code, year: now.getUTCFullYear() } }, update: { nextValue: { increment: 1 } }, create: { organizationId: input.organizationId, departmentCode: department.code, year: now.getUTCFullYear(), nextValue: 2 } })
        const ticketNumber = `${department.code}-${now.getUTCFullYear()}-${String(sequence.nextValue - 1).padStart(6, '0')}`
        const created = await transaction.helpdeskTicket.create({ data: { organizationId: input.organizationId, requesterContactId: input.contactId, requesterUserId: contact?.verifiedUserId ?? null, requesterVerified: Boolean(contact?.verifiedUserId), departmentId: department.id, categoryId: category.id, slaPolicyId: policy?.id ?? null, sourceMessageId: input.messageId, ticketNumber, title: `ICT support: ${input.description.slice(0, 160)}`, description: input.description, source: 'WHATSAPP', priority: 'NORMAL', firstResponseDueAt: policy ? new Date(now.getTime() + policy.firstResponseMinutes * 60_000) : null, resolutionDueAt: policy ? new Date(now.getTime() + policy.resolutionMinutes * 60_000) : null, metadata: { source: 'whatsapp', sourceMessageId: input.messageId, intake: true } }, select: { id: true, ticketNumber: true } })
        await transaction.helpdeskTicketStatusHistory.create({ data: { organizationId: input.organizationId, ticketId: created.id, toStatus: 'NEW', reason: 'Created from conversational WhatsApp intake' } })
        await transaction.auditLog.create({ data: { organizationId: input.organizationId, action: 'helpdesk.ticket.created_from_intake', entityType: 'HelpdeskTicket', entityId: created.id, metadata: { sourceMessageId: input.messageId } } })
        return created
    }, { timeout: 15_000 })
    return { ticketNumber: ticket.ticketNumber }
}
