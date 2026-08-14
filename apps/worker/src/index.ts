import { captureError, flushObservability, initObservability, loadServerEnv } from '@platform/config'
import { getDatabase, type Prisma } from '@platform/database'
import { AIProviderRouter, NvidiaNimProvider } from '@platform/providers'
import { createOutboundMessageQueue } from '@platform/redis'
import {
    INBOUND_MESSAGE_QUEUE,
    SEND_MESSAGE_QUEUE,
    type InboundMessageJob,
    type PlatformEvent,
    type SendMessageJob,
} from '@platform/shared-types'
import { Worker } from 'bullmq'
import IORedis from 'ioredis'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { loadEnvFile } from 'node:process'

import { escalateOverdueHelpdeskTickets } from './helpdesk-escalation'
import { createMessagingResolver } from './messaging'
import { generateReplyForInboundMessage, sendGeneratedReply } from './pipeline'
import { sendDueReceptionistReminders } from './receptionist-reminders'
import { syncMessageTemplateStatuses } from './templates'

// Local convenience only. Hosted environments inject variables directly and have
// no .env file, and loadEnvFile throws when the file is missing.
const localEnvFile = resolve(__dirname, '../../../.env')
if (existsSync(localEnvFile)) loadEnvFile(localEnvFile)

async function start(): Promise<void> {
    const env = loadServerEnv()
    initObservability('worker', env)
    const database = getDatabase()
    const redis = env.NODE_ENV === 'test' ? undefined : new IORedis(env.REDIS_URL, { maxRetriesPerRequest: null })
    const outboundQueue = redis ? createOutboundMessageQueue(env.REDIS_URL) : undefined
    const ai = new AIProviderRouter([
        new NvidiaNimProvider({
            baseUrl: env.NVIDIA_NIM_BASE_URL,
            apiKey: env.NVIDIA_NIM_API_KEY ?? '',
            model: env.NVIDIA_NIM_MODEL,
        }),
    ])
    const resolveMessaging = createMessagingResolver(env)
    const emitEvent = async (event: PlatformEvent): Promise<void> => {
        await database.auditLog.create({
            data: {
                organizationId: event.organizationId,
                action: event.name,
                entityType: 'Conversation',
                entityId: event.aggregateId,
                metadata: (event.metadata ?? {}) as Prisma.InputJsonValue,
            },
        })
    }
    const pipeline = {
        database,
        ai,
        resolveMessaging,
        emitEvent,
        helpdeskPilotMode: env.HELPDESK_PILOT_MODE,
        receptionistPilotMode: env.RECEPTIONIST_PILOT_MODE,
        crmPilotMode: env.CRM_PILOT_MODE,
        restaurantPilotMode: env.RESTAURANT_PILOT_MODE,
    }
    // ponytail: concurrency 1 preserves per-conversation ordering by relying on queue FIFO
    // order. Ceiling is roughly one AI round-trip per job, so ~20-60 messages/minute. To
    // scale past that, shard by conversation id (BullMQ Pro groups, or one queue per shard);
    // do NOT simply raise concurrency, which reorders replies within a conversation.
    const inboundConsumer =
        redis && outboundQueue
            ? new Worker<InboundMessageJob>(
                  INBOUND_MESSAGE_QUEUE,
                  async (job) => {
                      const generated = await generateReplyForInboundMessage(job.data, pipeline)
                      if (generated)
                          await outboundQueue.queue.add('send-message', generated, {
                              jobId: `reply:${generated.sourceMessageId}`,
                              attempts: 3,
                              removeOnComplete: 100,
                              removeOnFail: 1000,
                          })
                  },
                  { connection: redis, concurrency: 1 }
              )
            : undefined
    const outboundConsumer = redis
        ? new Worker<SendMessageJob>(SEND_MESSAGE_QUEUE, (job) => sendGeneratedReply(job.data, pipeline), {
              connection: redis,
              concurrency: 1,
          })
        : undefined

    for (const consumer of [inboundConsumer, outboundConsumer])
        consumer?.on('failed', (job, error) => {
            console.error(`Job ${job?.name} ${job?.id} failed after ${job?.attemptsMade} attempt(s)`, error)
            captureError(error, {
                service: 'worker',
                queue: job?.queueName ?? 'unknown',
                jobId: job?.id ?? 'unknown',
                attemptsMade: String(job?.attemptsMade ?? 0),
            })
        })

    console.log(
        `Platform worker booted for ${env.NODE_ENV}; inbound consumer ${inboundConsumer ? 'ready' : 'disabled'}, outbound consumer ${outboundConsumer ? 'ready' : 'disabled'}, messaging resolved per channel account`
    )

    const runEscalation = (): void => {
        void escalateOverdueHelpdeskTickets(database).catch((error: unknown) => {
            console.error('Helpdesk SLA escalation failed', error)
            captureError(error, { service: 'worker', job: 'helpdesk-escalation' })
        })
    }
    let syncingTemplates = false
    // Credentials are per channel account, so these run regardless of platform-level
    // Twilio settings; a tenant without usable credentials fails on its own row.
    const runTemplateSync = (): void => {
        if (syncingTemplates) return
        syncingTemplates = true
        void syncMessageTemplateStatuses(database, resolveMessaging)
            .catch((error: unknown) => {
                console.error('Message template sync failed', error)
                captureError(error, { service: 'worker', job: 'template-sync' })
            })
            .finally(() => {
                syncingTemplates = false
            })
    }
    const runReceptionistReminders = (): void => {
        void sendDueReceptionistReminders(database, resolveMessaging).catch((error: unknown) => {
            console.error('Receptionist reminder delivery failed', error)
            captureError(error, { service: 'worker', job: 'receptionist-reminders' })
        })
    }
    runEscalation()
    runTemplateSync()
    runReceptionistReminders()
    const heartbeat = setInterval(runEscalation, 60_000)
    const templateHeartbeat = setInterval(runTemplateSync, 5 * 60_000)
    const reminderHeartbeat = setInterval(runReceptionistReminders, 60_000)

    function shutdown(): void {
        clearInterval(heartbeat)
        clearInterval(templateHeartbeat)
        clearInterval(reminderHeartbeat)
        void inboundConsumer?.close()
        void outboundConsumer?.close()
        void outboundQueue?.close()
        void redis?.quit()
        void database.$disconnect()
        void flushObservability()
    }

    process.once('SIGINT', shutdown)
    process.once('SIGTERM', shutdown)
}

start().catch(async (error: unknown) => {
    console.error(error)
    captureError(error, { service: 'worker', phase: 'startup' })
    await flushObservability()
    process.exitCode = 1
})
