import { ensureOrganizationBilling } from '@platform/billing'
import { getDatabase } from '@platform/database'
import { randomUUID } from 'node:crypto'
import { afterAll, describe, expect, it } from 'vitest'

import { createApiApp } from './server'

const integrationEnabled = process.env.RUN_PLATFORM_DB_TESTS === '1' && Boolean(process.env.DATABASE_URL)
const integrationSuite = integrationEnabled ? describe : describe.skip

integrationSuite('Receptionist tenant-safe booking API', () => {
    const database = getDatabase()
    const app = createApiApp(database)

    afterAll(async () => {
        await app.close()
        await database.$disconnect()
    })

    it('configures a service and staff, exposes real slots, and books idempotently', async () => {
        const user = await database.user.create({
            data: { email: `receptionist-${randomUUID()}@example.test`, passwordHash: 'test-only' },
        })
        const organization = await database.organization.create({
            data: { name: 'Receptionist API Test', slug: `receptionist-api-${randomUUID()}` },
        })
        await ensureOrganizationBilling(database, organization.id)
        const role = await database.role.create({
            data: { organizationId: organization.id, name: 'OWNER', isSystem: true },
        })
        await database.organizationMembership.create({
            data: { userId: user.id, organizationId: organization.id, roleId: role.id, status: 'ACTIVE' },
        })
        const headers = { 'x-user-id': user.id, 'x-organization-id': organization.id }
        try {
            const serviceResponse = await app.inject({
                method: 'POST',
                url: `/api/v1/organizations/${organization.id}/receptionist/services`,
                headers,
                payload: { name: 'Consultation', durationMinutes: 60 },
            })
            expect(serviceResponse.statusCode).toBe(201)
            const service = JSON.parse(serviceResponse.body)
            const staffResponse = await app.inject({
                method: 'POST',
                url: `/api/v1/organizations/${organization.id}/receptionist/staff`,
                headers,
                payload: { displayName: 'Dr. Ada', serviceIds: [service.id] },
            })
            expect(staffResponse.statusCode).toBe(201)
            const staff = JSON.parse(staffResponse.body)
            const scheduleResponse = await app.inject({
                method: 'POST',
                url: `/api/v1/organizations/${organization.id}/receptionist/staff/${staff.id}/schedules`,
                headers,
                payload: { dayOfWeek: 1, startMinute: 540, endMinute: 600 },
            })
            expect(scheduleResponse.statusCode).toBe(201)
            const availabilityResponse = await app.inject({
                method: 'GET',
                url: `/api/v1/organizations/${organization.id}/receptionist/availability?serviceId=${service.id}&date=2099-01-05`,
                headers,
            })
            expect(availabilityResponse.statusCode).toBe(200)
            const slots = JSON.parse(availabilityResponse.body)
            expect(slots[0]).toMatchObject({ staffId: staff.id, staffName: 'Dr. Ada' })
            const contact = await database.contact.create({
                data: { organizationId: organization.id, externalId: `contact-${randomUUID()}` },
            })
            const appointmentResponse = await app.inject({
                method: 'POST',
                url: `/api/v1/organizations/${organization.id}/receptionist/appointments`,
                headers: { ...headers, 'idempotency-key': 'api-booking-1' },
                payload: { contactId: contact.id, serviceId: service.id, startAt: slots[0].startAt },
            })
            expect(appointmentResponse.statusCode).toBe(201)
            const appointment = JSON.parse(appointmentResponse.body)
            const duplicateResponse = await app.inject({
                method: 'POST',
                url: `/api/v1/organizations/${organization.id}/receptionist/appointments`,
                headers: { ...headers, 'idempotency-key': 'api-booking-1' },
                payload: { contactId: contact.id, serviceId: service.id, startAt: slots[0].startAt },
            })
            expect(duplicateResponse.statusCode).toBe(201)
            expect(JSON.parse(duplicateResponse.body).id).toBe(appointment.id)
            expect(
                JSON.parse(
                    (
                        await app.inject({
                            method: 'GET',
                            url: `/api/v1/organizations/${organization.id}/receptionist/appointments?from=2099-01-01&to=2099-01-06`,
                            headers,
                        })
                    ).body
                )
            ).toHaveLength(1)
        } finally {
            await database.organization.delete({ where: { id: organization.id } })
            await database.user.delete({ where: { id: user.id } })
        }
    }, 120000)
})
