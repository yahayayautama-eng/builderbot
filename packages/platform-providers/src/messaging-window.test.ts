import { describe, expect, it } from 'vitest'

import { assertWhatsAppFreeformAllowed, isWithinWhatsAppServiceWindow, WHATSAPP_TEMPLATE_REQUIRED } from './messaging-window'

describe('WhatsApp service window', () => {
    const now = new Date('2026-08-12T12:00:00.000Z')

    it('allows free-form messages for 24 hours after inbound contact', () => {
        const lastInboundAt = new Date('2026-08-11T12:00:00.001Z')

        expect(isWithinWhatsAppServiceWindow(lastInboundAt, now)).toBe(true)
        expect(() => assertWhatsAppFreeformAllowed(lastInboundAt, now)).not.toThrow()
    })

    it('requires an approved template after the service window closes', () => {
        const lastInboundAt = new Date('2026-08-11T11:59:59.999Z')

        expect(isWithinWhatsAppServiceWindow(lastInboundAt, now)).toBe(false)
        expect(() => assertWhatsAppFreeformAllowed(lastInboundAt, now)).toThrow(expect.objectContaining({ code: WHATSAPP_TEMPLATE_REQUIRED }))
    })
})
