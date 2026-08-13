import { Prisma, type PrismaClient } from '@platform/database'
import { randomUUID } from 'node:crypto'

const orderInclude = {
    items: { include: { product: { select: { id: true, name: true, slug: true } } } },
    payments: true,
    delivery: true,
    statusEvents: { orderBy: { createdAt: 'asc' as const } },
    contact: { select: { id: true, name: true, externalId: true, phone: true } },
} as const

const cartInclude = {
    items: { include: { product: { include: { inventory: true, category: true } } }, orderBy: { id: 'asc' as const } },
} as const

const transitions: Record<string, readonly string[]> = {
    DRAFT: ['PENDING_PAYMENT', 'CONFIRMED', 'CANCELLED'],
    PENDING_PAYMENT: ['CONFIRMED', 'CANCELLED'],
    CONFIRMED: ['PREPARING', 'CANCELLED'],
    PREPARING: ['READY', 'CANCELLED'],
    READY: ['COMPLETED'],
    COMPLETED: [],
    CANCELLED: [],
}

export class RestaurantOrderError extends Error {
    public constructor(public readonly statusCode: number, message: string) {
        super(message)
        this.name = 'RestaurantOrderError'
    }
}

export type RestaurantModifierSelection = Record<string, unknown>
export type RestaurantOrderLineInput = { productId: string; quantity: number; modifiers?: RestaurantModifierSelection[] }

export type RestaurantOrderInput = {
    organizationId: string
    contactId?: string
    branchId?: string
    conversationId?: string
    paymentMethod: 'CASH' | 'PAYSTACK'
    deliveryAddress?: string
    deliveryFeeKobo?: number
    discountCode?: string
    notes?: string
    idempotencyKey?: string
    items: RestaurantOrderLineInput[]
}

export function calculateRestaurantModifierPrice(groups: unknown, selections: RestaurantModifierSelection[] = []): number {
    if (!selections.length) return 0
    const availableGroups = Array.isArray(groups) ? groups.filter(isModifierGroup) : []
    return selections.reduce((total, selection) => {
        const optionName = typeof selection.option === 'string' ? selection.option.trim().toLowerCase() : ''
        const groupName = typeof selection.group === 'string' ? selection.group.trim().toLowerCase() : ''
        const matches = availableGroups.flatMap((group) => {
            if (groupName && group.name.toLowerCase() !== groupName) return []
            return group.options.filter((option) => option.name.toLowerCase() === optionName).map((option) => option.priceKobo)
        })
        if (matches.length !== 1) throw new RestaurantOrderError(400, 'Invalid product modifier selection')
        return total + matches[0]
    }, 0)
}

export function calculateRestaurantTotals(items: Array<{ priceKobo: number; quantity: number }>, deliveryFeeKobo = 0, discountKobo = 0): { subtotalKobo: number; totalKobo: number } {
    const subtotalKobo = items.reduce((total, item) => total + item.priceKobo * item.quantity, 0)
    return { subtotalKobo, totalKobo: Math.max(0, subtotalKobo + deliveryFeeKobo - discountKobo) }
}

export function calculateRestaurantDiscountKobo(discount: { type: string; value: number; minimumSubtotalKobo: number }, subtotalKobo: number): number {
    if (subtotalKobo < discount.minimumSubtotalKobo) return 0
    if (discount.type === 'PERCENTAGE') return Math.min(subtotalKobo, Math.floor((subtotalKobo * discount.value) / 100))
    return Math.min(subtotalKobo, discount.value)
}

export async function createRestaurantOrder(database: PrismaClient, input: RestaurantOrderInput) {
    if (!input.items.length) throw new RestaurantOrderError(400, 'At least one menu item is required')
    if (input.items.some((item) => !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 50)) throw new RestaurantOrderError(400, 'Each item quantity must be between 1 and 50')
    if (input.deliveryFeeKobo !== undefined && (!Number.isInteger(input.deliveryFeeKobo) || input.deliveryFeeKobo < 0)) throw new RestaurantOrderError(400, 'Delivery fee must be a non-negative integer')

    if (input.idempotencyKey) {
        const existing = await database.restaurantOrder.findFirst({ where: { organizationId: input.organizationId, idempotencyKey: input.idempotencyKey }, include: orderInclude })
        if (existing) return existing
    }

    const productIds = [...new Set(input.items.map((item) => item.productId))]
    const [products, contact, branch, conversation] = await Promise.all([
        database.restaurantProduct.findMany({ where: { organizationId: input.organizationId, id: { in: productIds }, isAvailable: true }, include: { inventory: true } }),
        input.contactId ? database.contact.findFirst({ where: { id: input.contactId, organizationId: input.organizationId }, select: { id: true } }) : null,
        input.branchId ? database.branch.findFirst({ where: { id: input.branchId, organizationId: input.organizationId }, select: { id: true } }) : null,
        input.conversationId ? database.conversation.findFirst({ where: { id: input.conversationId, organizationId: input.organizationId }, select: { id: true } }) : null,
    ])
    if (products.length !== productIds.length) throw new RestaurantOrderError(404, 'One or more menu items are unavailable')
    if (input.contactId && !contact) throw new RestaurantOrderError(404, 'Contact not found for this organization')
    if (input.branchId && !branch) throw new RestaurantOrderError(404, 'Branch not found for this organization')
    if (input.conversationId && !conversation) throw new RestaurantOrderError(404, 'Conversation not found for this organization')

    const productById = new Map(products.map((product) => [product.id, product]))
    const lines = input.items.map((item) => {
        const product = productById.get(item.productId)!
        const modifiers = item.modifiers ?? []
        const modifierPrice = calculateRestaurantModifierPrice(product.modifierGroups, modifiers)
        if (product.inventory && product.inventory.stockOnHand < item.quantity) throw new RestaurantOrderError(409, `${product.name} does not have enough stock`)
        const unitPriceKobo = product.priceKobo + modifierPrice
        return { productId: product.id, productName: product.name, unitPriceKobo, quantity: item.quantity, lineTotalKobo: unitPriceKobo * item.quantity, modifiers }
    })
    const subtotalKobo = lines.reduce((total, line) => total + line.lineTotalKobo, 0)
    const discount = input.discountCode ? await database.restaurantDiscount.findFirst({ where: { organizationId: input.organizationId, code: input.discountCode.trim().toUpperCase() } }) : null
    if (input.discountCode && (!discount || !discount.isActive)) throw new RestaurantOrderError(400, 'Discount code is invalid or inactive')
    if (discount && ((discount.startsAt && discount.startsAt > new Date()) || (discount.endsAt && discount.endsAt < new Date()))) throw new RestaurantOrderError(400, 'Discount code is not currently valid')
    const discountKobo = discount ? calculateRestaurantDiscountKobo(discount, subtotalKobo) : 0
    if (discount && subtotalKobo < discount.minimumSubtotalKobo) throw new RestaurantOrderError(400, 'Order subtotal does not meet the discount minimum')
    const totals = calculateRestaurantTotals(lines.map((line) => ({ priceKobo: line.unitPriceKobo, quantity: line.quantity })), input.deliveryFeeKobo ?? 0, discountKobo)
    const status = input.paymentMethod === 'CASH' ? 'CONFIRMED' : 'PENDING_PAYMENT'

    return database.$transaction(async (transaction) => {
        if (input.idempotencyKey) {
            const existing = await transaction.restaurantOrder.findFirst({ where: { organizationId: input.organizationId, idempotencyKey: input.idempotencyKey }, include: orderInclude })
            if (existing) return existing
        }
        for (const line of lines) {
            const inventory = productById.get(line.productId)?.inventory
            if (inventory) {
                const updated = await transaction.restaurantInventoryItem.updateMany({ where: { id: inventory.id, organizationId: input.organizationId, stockOnHand: { gte: line.quantity } }, data: { stockOnHand: { decrement: line.quantity } } })
                if (!updated.count) throw new RestaurantOrderError(409, `${line.productName} sold out while this order was being created`)
            }
        }
        if (discount) {
            const updated = await transaction.restaurantDiscount.updateMany({ where: { id: discount.id, organizationId: input.organizationId, ...(discount.maxUses === null ? {} : { uses: { lt: discount.maxUses } }) }, data: { uses: { increment: 1 } } })
            if (!updated.count) throw new RestaurantOrderError(409, 'Discount code has reached its usage limit')
        }
        const paymentReference = input.paymentMethod === 'PAYSTACK' ? `nuvrenta-order-${Date.now()}-${orderReference()}` : undefined
        const order = await transaction.restaurantOrder.create({
            data: {
                organizationId: input.organizationId,
                contactId: input.contactId,
                branchId: input.branchId,
                conversationId: input.conversationId,
                status,
                paymentMethod: input.paymentMethod,
                subtotalKobo: totals.subtotalKobo,
                deliveryFeeKobo: input.deliveryFeeKobo ?? 0,
                discountKobo,
                discountCode: discount?.code,
                totalKobo: totals.totalKobo,
                notes: input.notes,
                idempotencyKey: input.idempotencyKey,
                items: { create: lines.map((line) => ({ ...line, modifiers: line.modifiers as Prisma.InputJsonValue })) },
                statusEvents: { create: { organizationId: input.organizationId, toStatus: status } },
                ...(input.deliveryAddress ? { delivery: { create: { organizationId: input.organizationId, status: 'PENDING', address: input.deliveryAddress } } } : {}),
                ...(paymentReference ? { payments: { create: { organizationId: input.organizationId, provider: 'paystack', reference: paymentReference, amountKobo: totals.totalKobo, metadata: { status: 'awaiting_checkout' } } } } : {}),
            },
            include: orderInclude,
        })
        await transaction.auditLog.create({ data: { organizationId: input.organizationId, action: 'restaurant.order.created', entityType: 'RestaurantOrder', entityId: order.id, metadata: { totalKobo: order.totalKobo, paymentMethod: input.paymentMethod, discountCode: discount?.code ?? null } } })
        return order
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable })
}

export async function getRestaurantCart(database: PrismaClient, organizationId: string, conversationId: string) {
    return database.restaurantCart.findFirst({ where: { organizationId, conversationId }, include: cartInclude })
}

export async function addRestaurantCartItem(database: PrismaClient, input: { organizationId: string; contactId: string; conversationId: string; productId: string; quantity: number; modifiers?: RestaurantModifierSelection[] }) {
    if (!Number.isInteger(input.quantity) || input.quantity < 1 || input.quantity > 50) throw new RestaurantOrderError(400, 'Cart quantity must be between 1 and 50')
    const [conversation, product] = await Promise.all([
        database.conversation.findFirst({ where: { id: input.conversationId, organizationId: input.organizationId, contactId: input.contactId }, select: { id: true } }),
        database.restaurantProduct.findFirst({ where: { id: input.productId, organizationId: input.organizationId, isAvailable: true }, include: { inventory: true } }),
    ])
    if (!conversation) throw new RestaurantOrderError(404, 'Conversation not found for this organization')
    if (!product) throw new RestaurantOrderError(404, 'Menu item is unavailable')
    const modifiers = input.modifiers ?? []
    calculateRestaurantModifierPrice(product.modifierGroups, modifiers)
    const modifierKey = JSON.stringify(modifiers.map((modifier) => ({ group: modifier.group ?? '', option: modifier.option ?? '' })).sort((left, right) => `${left.group}:${left.option}`.localeCompare(`${right.group}:${right.option}`)))
    const cart = await database.restaurantCart.upsert({ where: { conversationId: input.conversationId }, update: {}, create: { organizationId: input.organizationId, contactId: input.contactId, conversationId: input.conversationId } })
    const existing = await database.restaurantCartItem.findUnique({ where: { cartId_productId_modifierKey: { cartId: cart.id, productId: product.id, modifierKey } } })
    const quantity = (existing?.quantity ?? 0) + input.quantity
    if (product.inventory && product.inventory.stockOnHand - product.inventory.reserved < quantity) throw new RestaurantOrderError(409, `${product.name} does not have enough stock`)
    await database.restaurantCartItem.upsert({ where: { cartId_productId_modifierKey: { cartId: cart.id, productId: product.id, modifierKey } }, update: { quantity, modifiers: modifiers as Prisma.InputJsonValue }, create: { cartId: cart.id, productId: product.id, modifierKey, quantity: input.quantity, modifiers: modifiers as Prisma.InputJsonValue } })
    return getRestaurantCart(database, input.organizationId, input.conversationId)
}

export async function removeRestaurantCartItem(database: PrismaClient, organizationId: string, conversationId: string, productId: string) {
    const cart = await getRestaurantCart(database, organizationId, conversationId)
    if (!cart) throw new RestaurantOrderError(404, 'Cart not found')
    await database.restaurantCartItem.deleteMany({ where: { cartId: cart.id, productId } })
    return getRestaurantCart(database, organizationId, conversationId)
}

export async function updateRestaurantCart(database: PrismaClient, organizationId: string, conversationId: string, input: { deliveryAddress?: string | null; deliveryFeeKobo?: number; discountCode?: string | null }) {
    if (input.deliveryFeeKobo !== undefined && (!Number.isInteger(input.deliveryFeeKobo) || input.deliveryFeeKobo < 0)) throw new RestaurantOrderError(400, 'Delivery fee must be a non-negative integer')
    const cart = await getRestaurantCart(database, organizationId, conversationId)
    if (!cart) throw new RestaurantOrderError(404, 'Cart not found')
    await database.restaurantCart.update({ where: { id: cart.id }, data: { deliveryAddress: input.deliveryAddress, deliveryFeeKobo: input.deliveryFeeKobo, discountCode: input.discountCode?.trim().toUpperCase() ?? null } })
    return getRestaurantCart(database, organizationId, conversationId)
}

export async function checkoutRestaurantCart(database: PrismaClient, input: { organizationId: string; contactId: string; conversationId: string; paymentMethod: 'CASH' | 'PAYSTACK'; idempotencyKey?: string; notes?: string }) {
    if (input.idempotencyKey) {
        const existing = await database.restaurantOrder.findFirst({ where: { organizationId: input.organizationId, idempotencyKey: input.idempotencyKey }, include: orderInclude })
        if (existing) return existing
    }
    const cart = await getRestaurantCart(database, input.organizationId, input.conversationId)
    if (!cart || cart.contactId !== input.contactId || !cart.items.length) throw new RestaurantOrderError(400, 'Cart is empty')
    const order = await createRestaurantOrder(database, { organizationId: input.organizationId, contactId: input.contactId, conversationId: input.conversationId, paymentMethod: input.paymentMethod, deliveryAddress: cart.deliveryAddress ?? undefined, deliveryFeeKobo: cart.deliveryFeeKobo, discountCode: cart.discountCode ?? undefined, idempotencyKey: input.idempotencyKey, notes: input.notes, items: cart.items.map((item) => ({ productId: item.productId, quantity: item.quantity, modifiers: Array.isArray(item.modifiers) ? item.modifiers as RestaurantModifierSelection[] : [] })) })
    await database.restaurantCart.delete({ where: { id: cart.id } })
    return order
}

export async function updateRestaurantDelivery(database: PrismaClient, organizationId: string, orderId: string, input: { status: 'NOT_REQUIRED' | 'PENDING' | 'OUT_FOR_DELIVERY' | 'DELIVERED' | 'CANCELLED'; address?: string | null; provider?: string | null; trackingCode?: string | null }) {
    const order = await database.restaurantOrder.findFirst({ where: { id: orderId, organizationId }, select: { id: true } })
    if (!order) throw new RestaurantOrderError(404, 'Restaurant order not found')
    return database.restaurantDelivery.upsert({ where: { orderId }, update: input, create: { organizationId, orderId, ...input } })
}

export async function updateRestaurantOrderStatus(database: PrismaClient, organizationId: string, orderId: string, status: 'PENDING_PAYMENT' | 'CONFIRMED' | 'PREPARING' | 'READY' | 'COMPLETED' | 'CANCELLED', note?: string) {
    const order = await database.restaurantOrder.findFirst({ where: { id: orderId, organizationId }, include: { items: true } })
    if (!order) throw new RestaurantOrderError(404, 'Restaurant order not found')
    if (order.status === status) return database.restaurantOrder.findUniqueOrThrow({ where: { id: order.id }, include: orderInclude })
    if (!transitions[order.status]?.includes(status)) throw new RestaurantOrderError(409, `Order cannot move from ${order.status} to ${status}`)
    return database.$transaction(async (transaction) => {
        if (status === 'CANCELLED') for (const item of order.items) if (item.productId) await transaction.restaurantInventoryItem.updateMany({ where: { organizationId, productId: item.productId }, data: { stockOnHand: { increment: item.quantity } } })
        const updated = await transaction.restaurantOrder.update({ where: { id: order.id }, data: { status }, include: orderInclude })
        await transaction.restaurantOrderStatusEvent.create({ data: { organizationId, orderId: order.id, fromStatus: order.status, toStatus: status, note } })
        await transaction.auditLog.create({ data: { organizationId, action: 'restaurant.order.status.updated', entityType: 'RestaurantOrder', entityId: order.id, metadata: { fromStatus: order.status, toStatus: status, note: note ?? null } } })
        return updated
    })
}

export async function getRestaurantAnalytics(database: PrismaClient, organizationId: string) {
    const monthStart = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1))
    const [orders, revenue, byStatus] = await Promise.all([
        database.restaurantOrder.count({ where: { organizationId, createdAt: { gte: monthStart } } }),
        database.restaurantOrder.aggregate({ where: { organizationId, createdAt: { gte: monthStart }, status: { not: 'CANCELLED' } }, _sum: { totalKobo: true } }),
        database.restaurantOrder.groupBy({ by: ['status'], where: { organizationId, createdAt: { gte: monthStart } }, _count: { _all: true } }),
    ])
    return { orders, revenueKobo: revenue._sum.totalKobo ?? 0, byStatus: Object.fromEntries(byStatus.map((item) => [item.status, item._count._all])) }
}

function isModifierGroup(value: unknown): value is { name: string; options: Array<{ name: string; priceKobo: number }> } {
    if (!value || typeof value !== 'object') return false
    const group = value as { name?: unknown; options?: unknown }
    return typeof group.name === 'string' && Array.isArray(group.options) && group.options.every((option) => option && typeof option === 'object' && typeof (option as { name?: unknown }).name === 'string' && Number.isInteger((option as { priceKobo?: unknown }).priceKobo) && (option as { priceKobo: number }).priceKobo >= 0)
}

function orderReference(): string {
    return randomUUID().slice(0, 8)
}
