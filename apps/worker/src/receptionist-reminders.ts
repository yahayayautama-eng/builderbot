import { createCapabilityCache, type PrismaClient } from '@platform/database'
import { isWithinWhatsAppServiceWindow } from '@platform/providers'

import { type MessagingResolver, templateRef } from './messaging'

export async function sendDueReceptionistReminders(
    database: PrismaClient,
    resolveMessaging: MessagingResolver,
    now = new Date()
): Promise<number> {
    const reminders = await database.receptionistReminder.findMany({
        where: { status: 'SCHEDULED', scheduledFor: { lte: now }, appointment: { status: 'CONFIRMED' } },
        take: 25,
        include: {
            appointment: {
                include: {
                    service: { select: { name: true } },
                    contact: { select: { externalId: true } },
                    conversation: { include: { channelAccount: true } },
                },
            },
        },
        orderBy: { scheduledFor: 'asc' },
    })
    const capability = createCapabilityCache(database, now)
    let sentCount = 0
    for (const reminder of reminders) {
        if (!(await capability(reminder.organizationId, 'receptionist'))) continue
        const claim = await database.receptionistReminder.updateMany({
            where: { id: reminder.id, status: 'SCHEDULED' },
            data: { status: 'PROCESSING', attempts: { increment: 1 } },
        })
        if (claim.count !== 1) continue
        try {
            const conversation = reminder.appointment.conversation
            const channel = conversation?.channelAccount
            if (!conversation || !channel) throw new Error('Appointment reminder has no active messaging conversation')
            const messaging = resolveMessaging(channel)
            const text = `Reminder: your ${reminder.appointment.service.name} appointment is ${formatAppointmentTime(reminder.appointment.startAt)}.`
            const sent = isWithinWhatsAppServiceWindow(conversation.lastInboundAt, now)
                ? await messaging.sendText({
                      accountExternalId: channel.externalId,
                      recipientExternalId: reminder.appointment.contact.externalId,
                      text,
                  })
                : await sendApprovedReminderTemplate(
                      database,
                      messaging,
                      reminder.organizationId,
                      channel.externalId,
                      reminder.appointment.contact.externalId,
                      text,
                      reminder.appointment.startAt,
                      reminder.appointment.service.name
                  )
            await database.$transaction([
                database.receptionistReminder.update({
                    where: { id: reminder.id },
                    data: { status: 'SENT', sentAt: now },
                }),
                database.message.upsert({
                    where: {
                        conversationId_externalId: {
                            conversationId: conversation.id,
                            externalId: sent.externalMessageId,
                        },
                    },
                    update: {},
                    create: {
                        organizationId: reminder.organizationId,
                        conversationId: conversation.id,
                        externalId: sent.externalMessageId,
                        direction: 'OUTBOUND',
                        status: 'SENT',
                        text,
                        metadata: { source: 'receptionist.reminder', reminderId: reminder.id },
                    },
                }),
                database.auditLog.create({
                    data: {
                        organizationId: reminder.organizationId,
                        action: 'appointment.reminder.sent',
                        entityType: 'ReceptionistReminder',
                        entityId: reminder.id,
                        metadata: { appointmentId: reminder.appointmentId, externalMessageId: sent.externalMessageId },
                    },
                }),
            ])
            sentCount += 1
        } catch (error) {
            await database.receptionistReminder
                .update({ where: { id: reminder.id }, data: { status: 'FAILED' } })
                .catch(() => undefined)
            await database.auditLog
                .create({
                    data: {
                        organizationId: reminder.organizationId,
                        action: 'appointment.reminder.failed',
                        entityType: 'ReceptionistReminder',
                        entityId: reminder.id,
                        metadata: { error: error instanceof Error ? error.message : 'Reminder delivery failed' },
                    },
                })
                .catch(() => undefined)
        }
    }
    return sentCount
}

async function sendApprovedReminderTemplate(
    database: PrismaClient,
    messaging: ReturnType<MessagingResolver>,
    organizationId: string,
    accountExternalId: string,
    recipientExternalId: string,
    text: string,
    startAt: Date,
    serviceName: string
) {
    const template = await database.messageTemplate.findFirst({
        where: { organizationId, friendlyName: 'appointment_reminder', language: 'en', status: 'APPROVED' },
        select: { contentSid: true, friendlyName: true, language: true },
    })
    if (!template)
        throw new Error('An approved appointment_reminder WhatsApp template is required outside the service window')
    return messaging.sendTemplate({
        accountExternalId,
        recipientExternalId,
        template: templateRef(template),
        variables: { '1': serviceName, '2': formatAppointmentTime(startAt), '3': text },
    })
}

function formatAppointmentTime(value: Date): string {
    return new Intl.DateTimeFormat('en-NG', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: 'Africa/Lagos',
    }).format(value)
}
