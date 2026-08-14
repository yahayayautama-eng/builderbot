export const WHATSAPP_SERVICE_WINDOW_MS = 24 * 60 * 60 * 1000
export const WHATSAPP_TEMPLATE_REQUIRED = 'WHATSAPP_TEMPLATE_REQUIRED'

export function isWithinWhatsAppServiceWindow(lastInboundAt: Date | null | undefined, now = new Date()): boolean {
    return Boolean(lastInboundAt && now.getTime() - lastInboundAt.getTime() < WHATSAPP_SERVICE_WINDOW_MS)
}

export function assertWhatsAppFreeformAllowed(lastInboundAt: Date | null | undefined, now = new Date()): void {
    if (!isWithinWhatsAppServiceWindow(lastInboundAt, now)) {
        const error = new Error('An approved WhatsApp template is required outside the 24-hour service window')
        Object.assign(error, { code: WHATSAPP_TEMPLATE_REQUIRED })
        throw error
    }
}
