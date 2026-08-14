'use client'

import { useEffect, useState, type FormEvent } from 'react'

import { apiFetch, currentOrganizationId, setCurrentOrganizationId } from '../lib/api'

type Organization = { organization: { id: string; name: string }; status: string }
type Service = { id: string; name: string; durationMinutes: number; priceKobo: number; depositRequired: boolean }
type Staff = { id: string; displayName: string; services: { serviceId: string }[] }
type Slot = { startAt: string; endAt: string; staffId: string; staffName: string }
type Appointment = {
    id: string
    startAt: string
    endAt: string
    status: string
    depositStatus: string
    service: { name: string }
    staff: { displayName: string } | null
    contact: { name: string | null; externalId: string }
}

export function ReceptionistPanel() {
    const [organizationId, setOrganizationId] = useState('')
    const [organizations, setOrganizations] = useState<Organization[]>([])
    const [services, setServices] = useState<Service[]>([])
    const [staff, setStaff] = useState<Staff[]>([])
    const [slots, setSlots] = useState<Slot[]>([])
    const [appointments, setAppointments] = useState<Appointment[]>([])
    const [serviceName, setServiceName] = useState('Consultation')
    const [duration, setDuration] = useState('30')
    const [staffName, setStaffName] = useState('')
    const [scheduleStaffId, setScheduleStaffId] = useState('')
    const [startMinute, setStartMinute] = useState('540')
    const [endMinute, setEndMinute] = useState('1020')
    const [date, setDate] = useState(new Date().toISOString().slice(0, 10))
    const [serviceId, setServiceId] = useState('')
    const [error, setError] = useState('')

    async function load(id: string) {
        const [serviceItems, staffItems, appointmentItems] = await Promise.all([
            apiFetch<Service[]>(`/api/v1/organizations/${id}/receptionist/services`, {
                headers: { 'x-organization-id': id },
            }),
            apiFetch<Staff[]>(`/api/v1/organizations/${id}/receptionist/staff`, {
                headers: { 'x-organization-id': id },
            }),
            apiFetch<Appointment[]>(`/api/v1/organizations/${id}/receptionist/appointments`, {
                headers: { 'x-organization-id': id },
            }),
        ])
        setServices(serviceItems)
        setStaff(staffItems)
        setAppointments(appointmentItems)
        setServiceId((current) =>
            serviceItems.some((item) => item.id === current) ? current : (serviceItems[0]?.id ?? '')
        )
    }

    async function createService(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        try {
            await apiFetch(`/api/v1/organizations/${organizationId}/receptionist/services`, {
                method: 'POST',
                headers: { 'x-organization-id': organizationId },
                body: JSON.stringify({ name: serviceName, durationMinutes: Number(duration) }),
            })
            await load(organizationId)
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : 'Unable to create service')
        }
    }

    async function createStaff(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        try {
            await apiFetch(`/api/v1/organizations/${organizationId}/receptionist/staff`, {
                method: 'POST',
                headers: { 'x-organization-id': organizationId },
                body: JSON.stringify({ displayName: staffName, serviceIds: serviceId ? [serviceId] : [] }),
            })
            setStaffName('')
            await load(organizationId)
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : 'Unable to create staff member')
        }
    }

    async function createSchedule(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        try {
            await apiFetch(`/api/v1/organizations/${organizationId}/receptionist/staff/${scheduleStaffId}/schedules`, {
                method: 'POST',
                headers: { 'x-organization-id': organizationId },
                body: JSON.stringify({ dayOfWeek: 1, startMinute: Number(startMinute), endMinute: Number(endMinute) }),
            })
            await load(organizationId)
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : 'Unable to create schedule')
        }
    }

    async function checkAvailability() {
        if (!serviceId) return
        try {
            setSlots(
                await apiFetch<Slot[]>(
                    `/api/v1/organizations/${organizationId}/receptionist/availability?serviceId=${serviceId}&date=${date}`,
                    { headers: { 'x-organization-id': organizationId } }
                )
            )
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : 'Unable to load availability')
        }
    }

    useEffect(() => {
        apiFetch<Organization[]>('/api/v1/users/me/organizations')
            .then((items) => {
                const active = items.filter((item) => item.status === 'ACTIVE')
                setOrganizations(active)
                const id =
                    active.find((item) => item.organization.id === currentOrganizationId())?.organization.id ??
                    active[0]?.organization.id ??
                    ''
                if (id) {
                    setOrganizationId(id)
                    setCurrentOrganizationId(id)
                    void load(id)
                }
            })
            .catch((cause) => setError(cause instanceof Error ? cause.message : 'Unable to load Receptionist'))
    }, [])

    return (
        <>
            {organizations.length > 1 && (
                <label className="settings-org">
                    Organization
                    <select
                        value={organizationId}
                        onChange={(event) => {
                            const id = event.target.value
                            setOrganizationId(id)
                            setCurrentOrganizationId(id)
                            void load(id)
                        }}
                    >
                        {organizations.map((item) => (
                            <option key={item.organization.id} value={item.organization.id}>
                                {item.organization.name}
                            </option>
                        ))}
                    </select>
                </label>
            )}
            {error && (
                <p className="auth-error" role="alert">
                    {error}
                </p>
            )}
            <section className="receptionist-grid">
                <article className="helpdesk-create">
                    <h2>Services</h2>
                    <form className="receptionist-form" onSubmit={(event) => void createService(event)}>
                        <input
                            value={serviceName}
                            onChange={(event) => setServiceName(event.target.value)}
                            aria-label="Service name"
                        />
                        <input
                            value={duration}
                            onChange={(event) => setDuration(event.target.value)}
                            type="number"
                            min="5"
                            max="480"
                            aria-label="Duration in minutes"
                        />
                        <button type="submit">Add service</button>
                    </form>
                    <ul className="receptionist-list">
                        {services.map((item) => (
                            <li key={item.id}>
                                <b>{item.name}</b>
                                <span>{item.durationMinutes} min</span>
                            </li>
                        ))}
                    </ul>
                </article>
                <article className="helpdesk-create">
                    <h2>Staff &amp; schedules</h2>
                    <form className="receptionist-form" onSubmit={(event) => void createStaff(event)}>
                        <input
                            value={staffName}
                            onChange={(event) => setStaffName(event.target.value)}
                            placeholder="Staff name"
                            aria-label="Staff name"
                            required
                        />
                        <select
                            value={serviceId}
                            onChange={(event) => setServiceId(event.target.value)}
                            aria-label="Staff service"
                        >
                            {services.map((item) => (
                                <option key={item.id} value={item.id}>
                                    {item.name}
                                </option>
                            ))}
                        </select>
                        <button type="submit" disabled={!serviceId}>
                            Add staff
                        </button>
                    </form>
                    <form className="receptionist-form" onSubmit={(event) => void createSchedule(event)}>
                        <select
                            value={scheduleStaffId}
                            onChange={(event) => setScheduleStaffId(event.target.value)}
                            aria-label="Schedule staff"
                        >
                            <option value="">Select staff</option>
                            {staff.map((item) => (
                                <option key={item.id} value={item.id}>
                                    {item.displayName}
                                </option>
                            ))}
                        </select>
                        <input
                            value={startMinute}
                            onChange={(event) => setStartMinute(event.target.value)}
                            type="number"
                            min="0"
                            max="1439"
                            aria-label="Schedule start minute"
                        />
                        <input
                            value={endMinute}
                            onChange={(event) => setEndMinute(event.target.value)}
                            type="number"
                            min="1"
                            max="1440"
                            aria-label="Schedule end minute"
                        />
                        <button type="submit" disabled={!scheduleStaffId}>
                            Add Monday schedule
                        </button>
                    </form>
                    <ul className="receptionist-list">
                        {staff.map((item) => (
                            <li key={item.id}>
                                <b>{item.displayName}</b>
                                <span>{item.services.length} services</span>
                            </li>
                        ))}
                    </ul>
                </article>
            </section>
            <section className="helpdesk-create">
                <h2>Verified availability</h2>
                <div className="receptionist-form">
                    <select
                        value={serviceId}
                        onChange={(event) => setServiceId(event.target.value)}
                        aria-label="Availability service"
                    >
                        {services.map((item) => (
                            <option key={item.id} value={item.id}>
                                {item.name}
                            </option>
                        ))}
                    </select>
                    <input
                        value={date}
                        onChange={(event) => setDate(event.target.value)}
                        type="date"
                        aria-label="Availability date"
                    />
                    <button type="button" onClick={() => void checkAvailability()} disabled={!serviceId}>
                        Check slots
                    </button>
                </div>
                <ul className="receptionist-slots">
                    {slots.map((slot) => (
                        <li key={`${slot.staffId}-${slot.startAt}`}>
                            {new Date(slot.startAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} ·{' '}
                            {slot.staffName}
                        </li>
                    ))}
                    {!slots.length && <li className="auth-muted">No slots loaded for this date.</li>}
                </ul>
            </section>
            <section className="helpdesk-create">
                <h2>Appointment dashboard</h2>
                <ul className="receptionist-list">
                    {appointments.map((item) => (
                        <li key={item.id}>
                            <b>{new Date(item.startAt).toLocaleString()}</b>
                            <span>
                                {item.service.name} · {item.contact.name || item.contact.externalId} · {item.status}
                            </span>
                        </li>
                    ))}
                    {!appointments.length && <li className="auth-muted">No appointments yet.</li>}
                </ul>
            </section>
        </>
    )
}
