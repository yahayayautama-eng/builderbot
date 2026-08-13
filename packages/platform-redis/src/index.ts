import { loadServerEnv } from '@platform/config'
import {
    INBOUND_MESSAGE_QUEUE,
    SEND_MESSAGE_QUEUE,
    type InboundMessageJob,
    type SendMessageJob,
} from '@platform/shared-types'
import { Queue } from 'bullmq'
import IORedis from 'ioredis'
import type { RedisClientType } from 'redis'

let client: RedisClientType | undefined
let connectPromise: Promise<RedisClientType> | undefined
const testBuckets = new Map<string, { count: number; expiresAt: number }>()

async function getRedis(): Promise<RedisClientType> {
    const { createClient } = await import('redis')
    client ??= createClient({ url: loadServerEnv().REDIS_URL })
    if (client.isOpen) return client
    connectPromise ??= client.connect().then(() => client as RedisClientType)
    return connectPromise
}

export async function allowRateLimit(
    key: string,
    limit: number,
    windowSeconds: number,
    // A Redis outage should not turn into a full API outage for ordinary traffic (fail
    // open), but brute-force-sensitive endpoints like login must stay fail-closed.
    failClosed = false
): Promise<boolean> {
    if (process.env.NODE_ENV === 'test') {
        const now = Date.now()
        const bucket = testBuckets.get(key)
        if (!bucket || bucket.expiresAt <= now) {
            testBuckets.set(key, { count: 1, expiresAt: now + windowSeconds * 1000 })
            return true
        }
        bucket.count += 1
        return bucket.count <= limit
    }
    try {
        const redis = await getRedis()
        const count = await redis.incr(key)
        if (count === 1) await redis.expire(key, windowSeconds)
        return count <= limit
    } catch {
        return !failClosed
    }
}

export async function closeRedis(): Promise<void> {
    if (client?.isOpen) await client.quit()
    client = undefined
    connectPromise = undefined
    testBuckets.clear()
}

export type InboundMessageQueue = {
    queue: Queue<InboundMessageJob>
    close: () => Promise<void>
}

export function createInboundMessageQueue(redisUrl = loadServerEnv().REDIS_URL): InboundMessageQueue {
    const connection = new IORedis(redisUrl, { maxRetriesPerRequest: null })
    const queue = new Queue<InboundMessageJob>(INBOUND_MESSAGE_QUEUE, { connection })
    return {
        queue,
        close: async () => {
            await queue.close()
            await connection.quit()
        },
    }
}

export type OutboundMessageQueue = {
    queue: Queue<SendMessageJob>
    close: () => Promise<void>
}

export function createOutboundMessageQueue(redisUrl = loadServerEnv().REDIS_URL): OutboundMessageQueue {
    const connection = new IORedis(redisUrl, { maxRetriesPerRequest: null })
    const queue = new Queue<SendMessageJob>(SEND_MESSAGE_QUEUE, { connection })
    return {
        queue,
        close: async () => {
            await queue.close()
            await connection.quit()
        },
    }
}
