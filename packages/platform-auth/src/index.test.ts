import { describe, expect, it } from 'vitest'

import { hashPassword, verifyPassword } from './index'

describe('password hashing', () => {
    it('verifies the original password and rejects a different one', async () => {
        const storedHash = await hashPassword('correct horse battery staple')

        await expect(verifyPassword('correct horse battery staple', storedHash)).resolves.toBe(true)
        await expect(verifyPassword('wrong password', storedHash)).resolves.toBe(false)
    })
})
