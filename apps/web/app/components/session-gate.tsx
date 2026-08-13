'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useState, type ReactNode } from 'react'

import { apiFetch } from '../lib/api'

export function SessionGate({ children }: { children: ReactNode }) {
    const router = useRouter()
    const [state, setState] = useState<'checking' | 'ready' | 'error'>('checking')

    useEffect(() => {
        apiFetch('/api/v1/users/me/organizations')
            .then(() => setState('ready'))
            .catch(() => {
                router.replace('/login')
                setState('error')
            })
    }, [router])

    if (state === 'checking') return <main className="auth-state">Loading workspace…</main>
    if (state === 'error') return null
    return children
}
