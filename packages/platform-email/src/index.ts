import { loadServerEnv } from '@platform/config'
import nodemailer from 'nodemailer'

export type PasswordResetEmail = { to: string; token: string }
export type ContactVerificationEmail = { to: string; code: string }
export type HelpdeskTicketEmail = { to: string; ticketNumber: string; message: string }

export function isEmailConfigured(): boolean {
    const env = loadServerEnv()
    return Boolean(env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASSWORD)
}

async function sendEmail(purpose: string, message: { to: string; subject: string; text: string; html: string }): Promise<void> {
    const env = loadServerEnv()
    if (!env.SMTP_HOST || !env.SMTP_USER || !env.SMTP_PASSWORD) throw new Error(`SMTP ${purpose} delivery is not configured`)
    const transporter = nodemailer.createTransport({
        host: env.SMTP_HOST,
        port: env.SMTP_PORT,
        secure: env.SMTP_SECURE,
        auth: { user: env.SMTP_USER, pass: env.SMTP_PASSWORD },
    })
    try {
        await transporter.sendMail({ from: env.EMAIL_FROM ?? env.SMTP_USER, ...message })
    } finally {
        transporter.close()
    }
}

export async function sendPasswordResetEmail({ to, token }: PasswordResetEmail): Promise<void> {
    const env = loadServerEnv()
    const resetUrl = `${env.PASSWORD_RESET_URL}?token=${encodeURIComponent(token)}`
    await sendEmail('password-reset', {
        to,
        subject: 'Reset your Nuvrenta password',
        text: `Reset your password with this link: ${resetUrl}`,
        html: `<p>Reset your Nuvrenta password:</p><p><a href="${resetUrl}">Reset password</a></p>`,
    })
}

export async function sendContactVerificationOtp({ to, code }: ContactVerificationEmail): Promise<void> {
    await sendEmail('contact verification', {
        to,
        subject: 'Verify your Nuvrenta contact identity',
        text: `Your Nuvrenta verification code is ${code}. It expires in 10 minutes.`,
        html: `<p>Your Nuvrenta verification code is <strong>${code}</strong>.</p><p>It expires in 10 minutes.</p>`,
    })
}

/** Fallback channel when a ticket update falls outside the WhatsApp service window. */
export async function sendHelpdeskTicketEmail({ to, ticketNumber, message }: HelpdeskTicketEmail): Promise<void> {
    await sendEmail('helpdesk notification', {
        to,
        subject: `Support ticket ${ticketNumber}`,
        text: message,
        html: `<p>${message}</p><p>Ticket reference: <strong>${ticketNumber}</strong></p>`,
    })
}
