import { ImageResponse } from 'next/og'

export const size = { width: 1200, height: 630 }
export const contentType = 'image/png'

export default function OpengraphImage() {
    return new ImageResponse(
        <div
            style={{
                width: '100%',
                height: '100%',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                background: '#111',
                color: '#fff',
                fontFamily: 'system-ui, sans-serif',
            }}
        >
            <div style={{ fontSize: 64, fontWeight: 700 }}>Nuvrenta</div>
            <div style={{ fontSize: 32, marginTop: 16, color: '#ccc' }}>
                WhatsApp AI for helpdesk, CRM, bookings, and orders
            </div>
        </div>,
        size
    )
}
