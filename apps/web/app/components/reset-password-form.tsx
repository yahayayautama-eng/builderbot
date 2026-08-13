'use client'

import Link from 'next/link'
import { useEffect, useState, type FormEvent } from 'react'

import { apiFetch } from '../lib/api'

export function ResetPasswordForm() {
    const [token, setToken] = useState('')
    const [password, setPassword] = useState('')
    const [message, setMessage] = useState('')
    const [error, setError] = useState('')
    const [busy, setBusy] = useState(false)

    useEffect(() => setToken(new URLSearchParams(window.location.search).get('token') ?? ''), [])

    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        setBusy(true)
        setError('')
        setMessage('')
        try {
            await apiFetch('/api/v1/auth/password-reset/confirm', { method: 'POST', body: JSON.stringify({ token, password }) })
            setMessage('Password updated. You can now sign in.')
            setPassword('')
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : 'Unable to reset password')
        } finally {
            setBusy(false)
        }
    }

    return (
        <main className="auth-page">
            <form className="auth-card" onSubmit={submit}>
                <p className="eyebrow">NUVRENTA WORKSPACE</p>
                <h1>Reset password</h1>
                <p className="auth-muted">Choose a new password for your account.</p>
                <label>Password<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} required minLength={12} autoComplete="new-password" /></label>
                {!token && <p className="auth-error" role="alert">This reset link is missing its token.</p>}
                {error && <p className="auth-error" role="alert">{error}</p>}
                {message && <p className="auth-success" role="status">{message}</p>}
                <button className="auth-submit" disabled={busy || !token}>{busy ? 'Updating…' : 'Update password'}</button>
                <Link className="auth-link" href="/login">Back to sign in</Link>
            </form>
        </main>
    )
}
