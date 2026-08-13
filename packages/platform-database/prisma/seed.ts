import { PLAN_DEFINITIONS } from '@platform/shared-types'

import { getDatabase } from '../src/index'

const prisma = getDatabase()

const departments = [
    ['ICT', 'ICT'],
    ['HR', 'Human Resources'],
    ['ADMIN', 'Administration'],
    ['FIN', 'Finance'],
    ['PROC', 'Procurement'],
    ['FAC', 'Facilities'],
    ['GEN', 'General Enquiries'],
] as const

const ictCategories = [
    'Microsoft 365',
    'Password / Authentication',
    'Email',
    'Network',
    'Wi-Fi',
    'Internet',
    'Hardware',
    'Laptop/Desktop',
    'Printer',
    'Software Installation',
    'Application Support',
    'Cybersecurity',
    'Phishing / Suspicious Email',
    'Malware',
    'Account Access',
    'File Sharing',
    'OneDrive / SharePoint',
    'Teams',
    'VPN',
    'Other',
]

const slaPolicies = [
    ['LOW', 'Low priority', 1_440, 7_200],
    ['NORMAL', 'Normal priority', 240, 2_880],
    ['HIGH', 'High priority', 30, 480],
    ['URGENT', 'Urgent priority', 15, 240],
    ['CRITICAL', 'Critical priority', 15, 240],
] as const

function slug(value: string): string {
    return value
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '')
}

async function seed(): Promise<void> {
    if (process.env.SUPER_ADMIN_EMAIL)
        await prisma.user.updateMany({
            where: { email: process.env.SUPER_ADMIN_EMAIL.toLowerCase() },
            data: { isSuperAdmin: true },
        })
    for (const key of [
        'organizations.read',
        'organizations.manage',
        'organizations.manage',
        'memberships.read',
        'memberships.manage',
        'roles.read',
        'roles.manage',
        'audit_logs.read',
        'conversations.read',
        'conversations.manage',
        'messages.read',
        'messages.send',
        'channels.manage',
        'ai.run',
        'helpdesk.read',
        'helpdesk.manage',
        'helpdesk.assign',
        'helpdesk.comment',
        'helpdesk.configure',
        'helpdesk.confidential',
        'receptionist.booking.use',
        'crm.read',
        'crm.manage',
        'billing.read',
        'billing.manage',
        'restaurant.read',
        'restaurant.manage',
        'restaurant.orders.manage',
    ]) {
        await prisma.permission.upsert({ where: { key }, update: {}, create: { key } })
    }

    for (const plan of PLAN_DEFINITIONS)
        await prisma.billingPlan.upsert({ where: { key: plan.key }, update: plan, create: plan })

    for (const organization of await prisma.organization.findMany({ select: { id: true } })) {
        const plan = await prisma.billingPlan.findUniqueOrThrow({ where: { key: 'platform-pilot' } })
        const now = new Date()
        const trialEndsAt = new Date(now.getTime() + plan.trialDays * 86_400_000)
        await prisma.organizationSubscription.upsert({
            where: { organizationId: organization.id },
            update: {},
            create: {
                organizationId: organization.id,
                planId: plan.id,
                status: 'TRIALING',
                currentPeriodStart: now,
                currentPeriodEnd: trialEndsAt,
                trialEndsAt,
            },
        })
        await prisma.onboardingState.upsert({
            where: { organizationId: organization.id },
            update: {},
            create: { organizationId: organization.id },
        })
        await prisma.entitlement.createMany({
            data: ['core.platform', 'helpdesk', 'crm', 'receptionist', 'restaurant'].map((key) => ({
                organizationId: organization.id,
                key,
                enabled: true,
            })),
            skipDuplicates: true,
        })
        const departmentIds = new Map<string, string>()
        for (const [code, name] of departments) {
            const department = await prisma.helpdeskDepartment.upsert({
                where: { organizationId_code: { organizationId: organization.id, code } },
                update: { name, slug: slug(name), isActive: true },
                create: { organizationId: organization.id, code, name, slug: slug(name) },
            })
            departmentIds.set(code, department.id)
        }
        const ictId = departmentIds.get('ICT')
        if (ictId)
            for (const name of ictCategories) {
                await prisma.helpdeskCategory.upsert({
                    where: { departmentId_name: { departmentId: ictId, name } },
                    update: { organizationId: organization.id, slug: slug(name), isActive: true },
                    create: { organizationId: organization.id, departmentId: ictId, name, slug: slug(name) },
                })
            }
        for (const [priority, name, firstResponseMinutes, resolutionMinutes] of slaPolicies) {
            await prisma.helpdeskSlaPolicy.upsert({
                where: { organizationId_priority: { organizationId: organization.id, priority } },
                update: { name, firstResponseMinutes, resolutionMinutes, isActive: true },
                create: { organizationId: organization.id, name, priority, firstResponseMinutes, resolutionMinutes },
            })
        }
        const pipeline = await prisma.crmPipeline.upsert({
            where: { organizationId_slug: { organizationId: organization.id, slug: 'sales' } },
            update: { name: 'Sales', isActive: true },
            create: { organizationId: organization.id, name: 'Sales', slug: 'sales' },
        })
        for (const [position, name] of ['New', 'Qualified', 'Proposal', 'Negotiation', 'Won', 'Lost'].entries()) {
            await prisma.crmPipelineStage.upsert({
                where: { pipelineId_slug: { pipelineId: pipeline.id, slug: slug(name) } },
                update: { name, position },
                create: { pipelineId: pipeline.id, name, slug: slug(name), position },
            })
        }
    }
}

seed().finally(() => prisma.$disconnect())
