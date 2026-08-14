import { hashPassword } from '@platform/auth'
import { ensureOrganizationBilling } from '@platform/billing'
import { getDatabase } from '@platform/database'

const prisma = getDatabase()

function slug(value: string): string {
    return value
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '')
}

async function main(): Promise<void> {
    const email = process.env.ADMIN_EMAIL?.toLowerCase()
    const password = process.env.ADMIN_PASSWORD
    const orgName = process.env.ADMIN_ORG_NAME ?? 'Nuvrenta'
    if (!email || !password) throw new Error('Set ADMIN_EMAIL and ADMIN_PASSWORD')

    const passwordHash = await hashPassword(password)
    const user = await prisma.user.upsert({
        where: { email },
        update: { passwordHash },
        create: { email, passwordHash, name: 'Admin' },
    })

    const orgSlug = slug(orgName)
    const organization = await prisma.organization.upsert({
        where: { slug: orgSlug },
        update: {},
        create: { name: orgName, slug: orgSlug },
    })

    const role = await prisma.role.upsert({
        where: { organizationId_name: { organizationId: organization.id, name: 'OWNER' } },
        update: {},
        create: { organizationId: organization.id, name: 'OWNER', isSystem: true },
    })

    const permissions = await prisma.permission.findMany({ select: { id: true } })
    await prisma.rolePermission.createMany({
        data: permissions.map((permission) => ({ roleId: role.id, permissionId: permission.id })),
        skipDuplicates: true,
    })

    await prisma.organizationMembership.upsert({
        where: { userId_organizationId: { userId: user.id, organizationId: organization.id } },
        update: { status: 'ACTIVE', roleId: role.id },
        create: { userId: user.id, organizationId: organization.id, roleId: role.id, status: 'ACTIVE' },
    })

    // Subscription, onboarding state, and the entitlements the capability gate reads.
    // Without this the organization exists but every feature route answers 403.
    await ensureOrganizationBilling(prisma, organization.id)

    const entitlements = await prisma.entitlement.findMany({
        where: { organizationId: organization.id, enabled: true },
        select: { key: true },
        orderBy: { key: 'asc' },
    })
    console.log(`admin ready: ${email} / org "${organization.name}" (${organization.slug})`)
    console.log(`entitlements: ${entitlements.map((entitlement) => entitlement.key).join(', ') || 'none'}`)
}

main()
    .catch((error) => {
        console.error(error)
        process.exitCode = 1
    })
    .finally(() => prisma.$disconnect())
