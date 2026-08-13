import { addRestaurantCartItem, calculateRestaurantModifierPrice, checkoutRestaurantCart, getRestaurantCart, removeRestaurantCartItem, RestaurantOrderError, updateRestaurantCart } from '@platform/commerce'
import type { PrismaClient } from '@platform/database'

type OrderingInput = { organizationId: string; conversationId: string; contactId: string; messageId: string; text: string }
type MenuProduct = { id: string; name: string; slug: string; priceKobo: number; modifierGroups: unknown; isAvailable: boolean }

export async function runRestaurantOrdering(database: PrismaClient, input: OrderingInput): Promise<{ text: string; orderId?: string }> {
    const text = input.text.trim()
    const normalized = text.toLowerCase()
    if (/^(menu|list|start|hi|hello|help)$/.test(normalized)) return { text: await formatMenu(database, input.organizationId) }
    if (/^(cart|order|view cart)$/.test(normalized)) return { text: await formatCart(database, input.organizationId, input.conversationId) }
    if (/^(clear|clear cart|cancel cart)$/.test(normalized)) {
        const cart = await getRestaurantCart(database, input.organizationId, input.conversationId)
        if (cart) await database.restaurantCart.delete({ where: { id: cart.id } })
        return { text: 'Your cart has been cleared. Reply MENU to browse again.' }
    }

    const addMatch = text.match(/^add(?:\s+(\d+))?\s+(.+)$/i)
    if (addMatch) {
        const quantity = Number(addMatch[1] ?? 1)
        const [productText, modifierText] = addMatch[2].split(/\s+with\s+/i)
        const product = await findProduct(database, input.organizationId, productText)
        if (!product) return { text: 'I could not find that menu item. Reply MENU to see what is available.' }
        try {
            const modifiers = parseModifiers(product.modifierGroups, modifierText)
            const cart = await addRestaurantCartItem(database, { organizationId: input.organizationId, contactId: input.contactId, conversationId: input.conversationId, productId: product.id, quantity, modifiers })
            return { text: `${product.name} added.\n\n${formatCartValue(cart)}` }
        } catch (error) {
            if (error instanceof RestaurantOrderError) return { text: error.message }
            throw error
        }
    }

    const removeMatch = text.match(/^remove\s+(.+)$/i)
    if (removeMatch) {
        const product = await findProduct(database, input.organizationId, removeMatch[1])
        if (!product) return { text: 'I could not find that menu item in the catalog.' }
        const cart = await removeRestaurantCartItem(database, input.organizationId, input.conversationId, product.id)
        return { text: cart ? formatCartValue(cart) : 'That item was removed. Your cart is now empty.' }
    }

    const deliveryMatch = text.match(/^delivery\s+(.+)$/i)
    if (deliveryMatch) {
        const cart = await updateRestaurantCart(database, input.organizationId, input.conversationId, { deliveryAddress: deliveryMatch[1].trim() })
        return { text: `Delivery address saved.\n\n${formatCartValue(cart)}` }
    }
    if (normalized === 'pickup') {
        const cart = await updateRestaurantCart(database, input.organizationId, input.conversationId, { deliveryAddress: null, deliveryFeeKobo: 0 })
        return { text: `Pickup selected.\n\n${formatCartValue(cart)}` }
    }

    const couponMatch = text.match(/^(?:coupon|discount)\s+([a-z0-9_-]+)$/i)
    if (couponMatch) {
        const cart = await updateRestaurantCart(database, input.organizationId, input.conversationId, { discountCode: couponMatch[1] })
        return { text: `Discount code ${couponMatch[1].toUpperCase()} saved. It will be checked at checkout.\n\n${formatCartValue(cart)}` }
    }

    if (/^(checkout|confirm|confirm order|place order)$/i.test(text)) {
        try {
            const order = await checkoutRestaurantCart(database, { organizationId: input.organizationId, contactId: input.contactId, conversationId: input.conversationId, paymentMethod: 'CASH', idempotencyKey: `wa-restaurant-${input.conversationId}-${input.messageId}` })
            return { orderId: order.id, text: `Order confirmed: ${order.id.slice(0, 8).toUpperCase()}\nTotal: ${formatNaira(order.totalKobo)}\nWe will update you as it moves through preparation.` }
        } catch (error) {
            if (error instanceof RestaurantOrderError) return { text: error.message }
            throw error
        }
    }

    return { text: 'Reply MENU to browse, ADD 2 Item Name to add items, CART to review, DELIVERY address, or CHECKOUT to place a cash order.' }
}

async function formatMenu(database: PrismaClient, organizationId: string): Promise<string> {
    const menu = await database.restaurantMenu.findFirst({ where: { organizationId, isActive: true }, include: { items: { orderBy: { position: 'asc' }, include: { product: true } } } })
    const products = (menu?.items.map((item) => item.product) ?? await database.restaurantProduct.findMany({ where: { organizationId, isAvailable: true }, orderBy: { name: 'asc' } })).filter((product) => product.isAvailable)
    if (!products.length) return 'The restaurant menu is not configured yet. Please try again later.'
    return `Menu\n\n${products.map((product, index) => `${index + 1}. ${product.name} — ${formatNaira(product.priceKobo)}${formatModifierHint(product.modifierGroups)}`).join('\n')}\n\nReply ADD Item Name or ADD 2 Item Name. Use CART when ready.`
}

async function formatCart(database: PrismaClient, organizationId: string, conversationId: string): Promise<string> {
    const cart = await getRestaurantCart(database, organizationId, conversationId)
    return cart ? formatCartValue(cart) : 'Your cart is empty. Reply MENU to browse.'
}

function formatCartValue(cart: Awaited<ReturnType<typeof getRestaurantCart>>): string {
    if (!cart?.items.length) return 'Your cart is empty. Reply MENU to browse.'
    const subtotal = cart.items.reduce((total, item) => total + (item.product.priceKobo + calculateRestaurantModifierPrice(item.product.modifierGroups, asModifiers(item.modifiers))) * item.quantity, 0)
    const delivery = cart.deliveryFeeKobo
    return `Cart\n\n${cart.items.map((item) => `${item.quantity} × ${item.product.name} — ${formatNaira((item.product.priceKobo + calculateRestaurantModifierPrice(item.product.modifierGroups, asModifiers(item.modifiers))) * item.quantity)}`).join('\n')}\n\nSubtotal: ${formatNaira(subtotal)}\nDelivery: ${formatNaira(delivery)}\n${cart.discountCode ? `Discount: ${cart.discountCode} (checked at checkout)\n` : ''}Total before discount: ${formatNaira(subtotal + delivery)}\n\nReply CHECKOUT to place the order.`
}

async function findProduct(database: PrismaClient, organizationId: string, query: string): Promise<MenuProduct | null> {
    const products = await database.restaurantProduct.findMany({ where: { organizationId, isAvailable: true }, orderBy: { name: 'asc' } })
    const normalized = query.trim().toLowerCase()
    return products.find((product) => product.name.toLowerCase() === normalized || product.slug.toLowerCase() === normalized) ?? products.find((product) => product.name.toLowerCase().includes(normalized)) ?? null
}

function parseModifiers(groups: unknown, text?: string): Record<string, unknown>[] {
    if (!text?.trim()) return []
    const available = Array.isArray(groups) ? groups.filter((group): group is { name: string; options: Array<{ name: string }> } => Boolean(group && typeof group === 'object' && typeof (group as { name?: unknown }).name === 'string' && Array.isArray((group as { options?: unknown }).options))) : []
    return text.split(/,|\s+and\s+/i).map((value) => value.trim()).filter(Boolean).map((optionText) => {
        const matches = available.flatMap((group) => group.options.filter((option) => option.name.toLowerCase() === optionText.toLowerCase()).map((option) => ({ group: group.name, option: option.name })))
        if (matches.length !== 1) throw new RestaurantOrderError(400, `I could not match modifier "${optionText}". Reply MENU to see available options.`)
        return matches[0]
    })
}

function asModifiers(value: unknown): Record<string, unknown>[] {
    return Array.isArray(value) ? value.filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object')) : []
}

function formatModifierHint(groups: unknown): string {
    if (!Array.isArray(groups)) return ''
    const options = groups.flatMap((group) => group && typeof group === 'object' && Array.isArray((group as { options?: unknown }).options) ? (group as { options: Array<{ name?: unknown }> }).options.map((option) => option.name).filter((name): name is string => typeof name === 'string') : [])
    return options.length ? ` (options: ${options.join(', ')})` : ''
}

function formatNaira(kobo: number): string {
    return `₦${(kobo / 100).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}
