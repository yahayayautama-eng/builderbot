import { describe, expect, it } from 'vitest'

import { chooseRequesterNotificationChannel } from './server'

const base = { withinServiceWindow: false, hasApprovedTemplate: false, verifiedEmail: null, emailConfigured: false }

describe('requester notification channel selection', () => {
    it('uses a free-form reply inside the service window', () => {
        expect(chooseRequesterNotificationChannel({ ...base, withinServiceWindow: true })).toBe('whatsapp.freeform')
    })

    it('prefers a free-form reply over a template while the window is open', () => {
        expect(chooseRequesterNotificationChannel({ ...base, withinServiceWindow: true, hasApprovedTemplate: true })).toBe('whatsapp.freeform')
    })

    it('falls back to an approved template once the window has expired', () => {
        expect(chooseRequesterNotificationChannel({ ...base, hasApprovedTemplate: true })).toBe('whatsapp.template')
    })

    it('prefers the approved template over email', () => {
        expect(chooseRequesterNotificationChannel({ ...base, hasApprovedTemplate: true, verifiedEmail: 'ada@example.test', emailConfigured: true })).toBe('whatsapp.template')
    })

    it('falls back to email when no template is approved', () => {
        expect(chooseRequesterNotificationChannel({ ...base, verifiedEmail: 'ada@example.test', emailConfigured: true })).toBe('email')
    })

    it('skips rather than throwing when no channel is usable', () => {
        expect(chooseRequesterNotificationChannel(base)).toBe('skip')
        expect(chooseRequesterNotificationChannel({ ...base, verifiedEmail: 'ada@example.test' })).toBe('skip')
        expect(chooseRequesterNotificationChannel({ ...base, emailConfigured: true })).toBe('skip')
    })
})
