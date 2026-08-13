'use client'

import { useRouter } from 'next/navigation'
import { useState, type FormEvent } from 'react'

import { apiFetch } from '../lib/api'

export function LoginForm() {
    const router = useRouter()
    const [email, setEmail] = useState('')
    const [password, setPassword] = useState('')
    const [error, setError] = useState('')
    const [message, setMessage] = useState('')
    const [resetMode, setResetMode] = useState(false)
    const [busy, setBusy] = useState(false)

    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        setBusy(true)
        setError('')
        setMessage('')
        try {
            if (resetMode) {
                await apiFetch('/api/v1/auth/password-reset/request', { method: 'POST', body: JSON.stringify({ email }) })
                setMessage('If that account exists, a reset link has been sent.')
            } else {
                await apiFetch('/api/v1/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) })
                router.replace('/')
            }
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : resetMode ? 'Unable to request a reset link' : 'Unable to sign in')
        } finally {
            setBusy(false)
        }
    }

    function toggleResetMode(): void {
        setResetMode(!resetMode)
        setError('')
        setMessage('')
    }

    return (
        <main className="auth-page">
            <form className="auth-card" onSubmit={submit}>
                <p className="eyebrow">NUVRENTA WORKSPACE</p>
                <h1>{resetMode ? 'Reset password' : 'Sign in'}</h1>
                <p className="auth-muted">{resetMode ? 'We will email a secure reset link.' : 'Access your organization workspace.'}</p>
                <label>Email<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} required autoComplete="email" /></label>
                {!resetMode && <label>Password<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} required autoComplete="current-password" /></label>}
                {error && <p className="auth-error" role="alert">{error}</p>}
                {message && <p className="auth-success" role="status">{message}</p>}
                <button className="auth-submit" disabled={busy}>{busy ? 'Working...' : resetMode ? 'Email reset link' : 'Sign in'}</button>
                <button type="button" className="auth-link" onClick={toggleResetMode}>{resetMode ? 'Back to sign in' : 'Forgot password?'}</button>
            </form>
        </main>
    )
}
