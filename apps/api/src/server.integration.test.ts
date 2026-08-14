import { getDatabase } from '@platform/database'
import { createHmac, randomUUID } from 'node:crypto'
import { afterAll, describe, expect, it, vi } from 'vitest'

import { createApiApp } from './server'

// Direct user provisioning is disabled unless this is set, so these fixtures opt in.
const bootstrapToken = 'integration-suite-bootstrap-token'
process.env.PLATFORM_BOOTSTRAP_TOKEN = bootstrapToken
const bootstrapHeaders = { 'x-bootstrap-token': bootstrapToken }

const integrationEnabled = process.env.RUN_PLATFORM_DB_TESTS === '1' && Boolean(process.env.DATABASE_URL)
const integrationSuite = integrationEnabled ? describe : describe.skip

integrationSuite('API authentication and membership flow', () => {
    const database = getDatabase()
    const app = createApiApp(database)

    afterAll(async () => {
        await app.close()
        await database.$disconnect()
    })

    it('creates an organization, authenticates a session, and manages a membership', async () => {
        const password = 'correct horse battery staple'
        const ownerEmail = `owner-${randomUUID()}@example.test`
        const memberEmail = `member-${randomUUID()}@example.test`
        const outsiderEmail = `outsider-${randomUUID()}@example.test`
        let ownerId: string | undefined
        let memberId: string | undefined
        let outsiderId: string | undefined
        let organizationId: string | undefined
        let outsiderOrganizationId: string | undefined

        try {
            const ownerResponse = await app.inject({
                method: 'POST',
                url: '/api/v1/users',
                headers: bootstrapHeaders,
                payload: { email: ownerEmail, password },
            })
            expect(ownerResponse.statusCode).toBe(201)
            ownerId = JSON.parse(ownerResponse.body).id

            const loginResponse = await app.inject({
                method: 'POST',
                url: '/api/v1/auth/login',
                payload: { email: ownerEmail, password },
            })
            expect(loginResponse.statusCode).toBe(200)
            const cookieHeader = loginResponse.headers['set-cookie']
            const cookie = Array.isArray(cookieHeader) ? cookieHeader[0] : cookieHeader
            expect(cookie).toBeTruthy()

            const organizationResponse = await app.inject({
                method: 'POST',
                url: '/api/v1/organizations',
                headers: { cookie },
                payload: { name: 'API Integration Organization', slug: `api-integration-${randomUUID()}` },
            })
            expect(organizationResponse.statusCode).toBe(201)
            organizationId = JSON.parse(organizationResponse.body).id

            const rolesResponse = await app.inject({
                method: 'GET',
                url: `/api/v1/organizations/${organizationId}/roles`,
                headers: { cookie, 'x-organization-id': organizationId },
            })
            expect(rolesResponse.statusCode).toBe(200)
            const ownerRole = JSON.parse(rolesResponse.body)[0]

            const memberResponse = await app.inject({
                method: 'POST',
                url: '/api/v1/users',
                headers: bootstrapHeaders,
                payload: { email: memberEmail, password },
            })
            expect(memberResponse.statusCode).toBe(201)
            memberId = JSON.parse(memberResponse.body).id

            const invitationResponse = await app.inject({
                method: 'POST',
                url: `/api/v1/organizations/${organizationId}/memberships`,
                headers: { cookie, 'x-organization-id': organizationId },
                payload: { email: memberEmail, roleId: ownerRole.id },
            })
            expect(invitationResponse.statusCode).toBe(201)

            const membershipsResponse = await app.inject({
                method: 'GET',
                url: `/api/v1/organizations/${organizationId}/memberships`,
                headers: { cookie, 'x-organization-id': organizationId },
            })
            expect(membershipsResponse.statusCode).toBe(200)
            expect(JSON.parse(membershipsResponse.body)).toHaveLength(2)

            if (!organizationId) throw new Error('Organization was not created')
            const channelExternalId = `channel-integration-${randomUUID()}`
            await database.channelAccount.create({
                data: {
                    organizationId,
                    provider: 'twilio',
                    externalId: channelExternalId,
                    displayName: 'Integration WhatsApp',
                },
            })
            const webhookPayload = {
                MessageSid: `twilio-${randomUUID()}`,
                From: 'whatsapp:+2348000000000',
                To: `whatsapp:${channelExternalId}`,
                Body: 'Hello from WhatsApp',
            }
            const webhookUrl = 'http://localhost:4000/webhooks/twilio'
            const webhookSignature = process.env.TWILIO_AUTH_TOKEN
                ? createHmac('sha1', process.env.TWILIO_AUTH_TOKEN)
                      .update(
                          `${webhookUrl}Body${webhookPayload.Body}From${webhookPayload.From}MessageSid${webhookPayload.MessageSid}To${webhookPayload.To}`
                      )
                      .digest('base64')
                : undefined
            const webhookHeaders = {
                host: 'localhost:4000',
                ...(webhookSignature ? { 'x-twilio-signature': webhookSignature } : {}),
            }
            const webhookResponse = await app.inject({
                method: 'POST',
                url: '/webhooks/twilio',
                headers: webhookHeaders,
                payload: webhookPayload,
            })
            expect(webhookResponse.statusCode).toBe(202)
            expect(JSON.parse(webhookResponse.body).processed).toBe(1)
            const duplicateWebhookResponse = await app.inject({
                method: 'POST',
                url: '/webhooks/twilio',
                headers: webhookHeaders,
                payload: webhookPayload,
            })
            expect(duplicateWebhookResponse.statusCode).toBe(202)
            expect(JSON.parse(duplicateWebhookResponse.body).processed).toBe(0)
            const channelAccount = await database.channelAccount.findFirstOrThrow({
                where: { organizationId, externalId: channelExternalId },
            })
            const conversation = await database.conversation.findUnique({
                where: {
                    channelAccountId_externalId: { channelAccountId: channelAccount.id, externalId: '+2348000000000' },
                },
                include: { messages: true },
            })
            expect(conversation?.messages).toHaveLength(1)
            if (!conversation) throw new Error('Conversation was not created')
            await database.staffDirectoryEntry.create({
                data: { organizationId, userId: ownerId, identifier: 'owner', email: ownerEmail },
            })
            const verificationRequest = await app.inject({
                method: 'POST',
                url: `/api/v1/organizations/${organizationId}/contacts/${conversation.contactId}/verification/request`,
                headers: { cookie, 'x-organization-id': organizationId },
                payload: { staffIdentifier: 'owner' },
            })
            expect(verificationRequest.statusCode).toBe(200)
            const challenge = JSON.parse(verificationRequest.body)
            const verificationConfirm = await app.inject({
                method: 'POST',
                url: `/api/v1/organizations/${organizationId}/contacts/${conversation.contactId}/verification/confirm`,
                headers: { cookie, 'x-organization-id': organizationId },
                payload: { challengeId: challenge.challengeId, otp: challenge.otp },
            })
            expect(verificationConfirm.statusCode).toBe(200)
            await expect(
                database.contact.findUnique({
                    where: { id: conversation.contactId },
                    select: { verifiedUserId: true, verificationMethod: true },
                })
            ).resolves.toMatchObject({ verifiedUserId: ownerId, verificationMethod: 'EMAIL_OTP' })
            const inboxResponse = await app.inject({
                method: 'GET',
                url: `/api/v1/organizations/${organizationId}/conversations`,
                headers: { cookie, 'x-organization-id': organizationId },
            })
            expect(inboxResponse.statusCode).toBe(200)
            expect(JSON.parse(inboxResponse.body)[0].id).toBe(conversation?.id)
            if (!ownerId || !conversation) throw new Error('Conversation owner was not created')
            const handoffResponse = await app.inject({
                method: 'PATCH',
                url: `/api/v1/organizations/${organizationId}/conversations/${conversation.id}/handoff`,
                headers: { cookie, 'x-organization-id': organizationId },
                payload: { status: 'HANDED_OFF', assignedUserId: ownerId },
            })
            expect(handoffResponse.statusCode).toBe(200)
            expect(JSON.parse(handoffResponse.body).status).toBe('HANDED_OFF')

            const manualReplyExternalId = `twilio-manual-reply-${randomUUID()}`
            const fetchMock = vi.fn(
                async () =>
                    new Response(JSON.stringify({ sid: manualReplyExternalId }), {
                        status: 200,
                        headers: { 'content-type': 'application/json' },
                    })
            )
            vi.stubGlobal('fetch', fetchMock)
            try {
                const manualReplyResponse = await app.inject({
                    method: 'POST',
                    url: `/api/v1/organizations/${organizationId}/conversations/${conversation.id}/messages`,
                    headers: { cookie, 'x-organization-id': organizationId },
                    payload: { text: 'A human agent has taken over.' },
                })
                expect(manualReplyResponse.statusCode).toBe(201)
                expect(JSON.parse(manualReplyResponse.body)).toMatchObject({
                    direction: 'OUTBOUND',
                    status: 'SENT',
                    text: 'A human agent has taken over.',
                })
                expect(fetchMock).toHaveBeenCalledOnce()
            } finally {
                vi.unstubAllGlobals()
            }

            const statusPayload = {
                MessageSid: manualReplyExternalId,
                MessageStatus: 'delivered',
                To: `whatsapp:${channelExternalId}`,
            }
            const statusSignature = process.env.TWILIO_AUTH_TOKEN
                ? createHmac('sha1', process.env.TWILIO_AUTH_TOKEN)
                      .update(
                          `${webhookUrl}MessageSid${statusPayload.MessageSid}MessageStatus${statusPayload.MessageStatus}To${statusPayload.To}`
                      )
                      .digest('base64')
                : undefined
            const statusResponse = await app.inject({
                method: 'POST',
                url: '/webhooks/twilio',
                headers: {
                    host: 'localhost:4000',
                    ...(statusSignature ? { 'x-twilio-signature': statusSignature } : {}),
                },
                payload: statusPayload,
            })
            expect(statusResponse.statusCode).toBe(202)
            expect(JSON.parse(statusResponse.body).processed).toBe(1)
            await expect(
                database.message.findFirst({
                    where: { organizationId, externalId: manualReplyExternalId },
                    select: { status: true },
                })
            ).resolves.toMatchObject({ status: 'DELIVERED' })
            const duplicateStatusResponse = await app.inject({
                method: 'POST',
                url: '/webhooks/twilio',
                headers: {
                    host: 'localhost:4000',
                    ...(statusSignature ? { 'x-twilio-signature': statusSignature } : {}),
                },
                payload: statusPayload,
            })
            expect(JSON.parse(duplicateStatusResponse.body).processed).toBe(0)
            const lateFailurePayload = {
                ...statusPayload,
                MessageStatus: 'failed',
                ErrorCode: '63016',
                ErrorMessage: 'Late provider failure',
            }
            const lateFailureSignature = process.env.TWILIO_AUTH_TOKEN
                ? createHmac('sha1', process.env.TWILIO_AUTH_TOKEN)
                      .update(
                          `${webhookUrl}ErrorCode${lateFailurePayload.ErrorCode}ErrorMessage${lateFailurePayload.ErrorMessage}MessageSid${lateFailurePayload.MessageSid}MessageStatus${lateFailurePayload.MessageStatus}To${lateFailurePayload.To}`
                      )
                      .digest('base64')
                : undefined
            const lateFailureResponse = await app.inject({
                method: 'POST',
                url: '/webhooks/twilio',
                headers: {
                    host: 'localhost:4000',
                    ...(lateFailureSignature ? { 'x-twilio-signature': lateFailureSignature } : {}),
                },
                payload: lateFailurePayload,
            })
            expect(JSON.parse(lateFailureResponse.body).processed).toBe(0)
            await expect(
                database.message.findFirst({
                    where: { organizationId, externalId: manualReplyExternalId },
                    select: { status: true },
                })
            ).resolves.toMatchObject({ status: 'DELIVERED' })

            const resumeResponse = await app.inject({
                method: 'PATCH',
                url: `/api/v1/organizations/${organizationId}/conversations/${conversation.id}/handoff`,
                headers: { cookie, 'x-organization-id': organizationId },
                payload: { status: 'ACTIVE', assignedUserId: null },
            })
            expect(resumeResponse.statusCode).toBe(200)
            expect(JSON.parse(resumeResponse.body).status).toBe('ACTIVE')

            const outsiderResponse = await app.inject({
                method: 'POST',
                url: '/api/v1/users',
                headers: bootstrapHeaders,
                payload: { email: outsiderEmail, password },
            })
            expect(outsiderResponse.statusCode).toBe(201)
            outsiderId = JSON.parse(outsiderResponse.body).id
            const outsiderLogin = await app.inject({
                method: 'POST',
                url: '/api/v1/auth/login',
                payload: { email: outsiderEmail, password },
            })
            expect(outsiderLogin.statusCode).toBe(200)
            const outsiderCookieHeader = outsiderLogin.headers['set-cookie']
            const outsiderCookie = Array.isArray(outsiderCookieHeader) ? outsiderCookieHeader[0] : outsiderCookieHeader
            expect(outsiderCookie).toBeTruthy()
            const outsiderOrganization = await app.inject({
                method: 'POST',
                url: '/api/v1/organizations',
                headers: { cookie: outsiderCookie },
                payload: { name: 'Outside Organization', slug: `outside-${randomUUID()}` },
            })
            expect(outsiderOrganization.statusCode).toBe(201)
            outsiderOrganizationId = JSON.parse(outsiderOrganization.body).id

            const crossTenantResponse = await app.inject({
                method: 'GET',
                url: `/api/v1/organizations/${outsiderOrganizationId}/roles`,
                headers: { cookie, 'x-organization-id': outsiderOrganizationId },
            })
            expect(crossTenantResponse.statusCode).toBe(403)
            const crossTenantConversationResponse = await app.inject({
                method: 'GET',
                url: `/api/v1/organizations/${outsiderOrganizationId}/conversations/${conversation.id}`,
                headers: { cookie, 'x-organization-id': outsiderOrganizationId },
            })
            expect(crossTenantConversationResponse.statusCode).toBe(403)
        } finally {
            if (outsiderOrganizationId) await database.organization.delete({ where: { id: outsiderOrganizationId } })
            if (organizationId) await database.organization.delete({ where: { id: organizationId } })
            if (outsiderId) await database.user.delete({ where: { id: outsiderId } })
            if (memberId) await database.user.delete({ where: { id: memberId } })
            if (ownerId) await database.user.delete({ where: { id: ownerId } })
        }
    }, 120000)

    it('exports and deletes an organization, cascading its data', async () => {
        const email = `owner-${randomUUID()}@example.test`
        const password = 'correct horse battery staple'
        let userId: string | undefined
        let organizationId: string | undefined
        try {
            const userResponse = await app.inject({
                method: 'POST',
                url: '/api/v1/users',
                headers: bootstrapHeaders,
                payload: { email, password },
            })
            userId = JSON.parse(userResponse.body).id

            const loginResponse = await app.inject({
                method: 'POST',
                url: '/api/v1/auth/login',
                payload: { email, password },
            })
            const cookieHeader = loginResponse.headers['set-cookie']
            const cookie = Array.isArray(cookieHeader) ? cookieHeader[0] : cookieHeader

            const slug = `offboard-${randomUUID()}`
            const organizationResponse = await app.inject({
                method: 'POST',
                url: '/api/v1/organizations',
                headers: { cookie },
                payload: { name: 'Offboarding Organization', slug },
            })
            organizationId = JSON.parse(organizationResponse.body).id

            const exportResponse = await app.inject({
                method: 'GET',
                url: `/api/v1/organizations/${organizationId}/export`,
                headers: { cookie, 'x-organization-id': organizationId },
            })
            expect(exportResponse.statusCode).toBe(200)
            const exported = JSON.parse(exportResponse.body)
            expect(exported.organization.id).toBe(organizationId)
            expect(exported).toHaveProperty('contacts')
            expect(exported).toHaveProperty('messages')

            const wrongConfirm = await app.inject({
                method: 'DELETE',
                url: `/api/v1/organizations/${organizationId}`,
                headers: { cookie, 'x-organization-id': organizationId },
                payload: { confirmSlug: 'not-the-slug' },
            })
            expect(wrongConfirm.statusCode).toBe(400)
            expect(await database.organization.findUnique({ where: { id: organizationId } })).not.toBeNull()

            const deleteResponse = await app.inject({
                method: 'DELETE',
                url: `/api/v1/organizations/${organizationId}`,
                headers: { cookie, 'x-organization-id': organizationId },
                payload: { confirmSlug: slug },
            })
            expect(deleteResponse.statusCode).toBe(204)
            expect(await database.organization.findUnique({ where: { id: organizationId } })).toBeNull()
            organizationId = undefined
        } finally {
            if (organizationId) await database.organization.delete({ where: { id: organizationId } })
            if (userId) await database.user.delete({ where: { id: userId } })
        }
    }, 120000)

    it('restricts operations visibility to super admins', async () => {
        const superAdmin = await database.user.create({
            data: { email: `super-admin-${randomUUID()}@example.test`, passwordHash: 'test-only', isSuperAdmin: true },
        })
        const regularUser = await database.user.create({
            data: { email: `regular-${randomUUID()}@example.test`, passwordHash: 'test-only' },
        })
        try {
            const allowed = await app.inject({
                method: 'GET',
                url: '/api/v1/admin/observability',
                headers: { 'x-user-id': superAdmin.id },
            })
            expect(allowed.statusCode).toBe(200)
            expect(JSON.parse(allowed.body)).toHaveProperty('queues.inbound')
            const denied = await app.inject({
                method: 'GET',
                url: '/api/v1/admin/organizations',
                headers: { 'x-user-id': regularUser.id },
            })
            expect(denied.statusCode).toBe(403)
        } finally {
            await database.user.delete({ where: { id: regularUser.id } })
            await database.user.delete({ where: { id: superAdmin.id } })
        }
    }, 120000)
})
