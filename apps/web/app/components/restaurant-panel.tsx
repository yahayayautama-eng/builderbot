'use client'

import { useEffect, useState } from 'react'

import { apiFetch, currentOrganizationId, setCurrentOrganizationId } from '../lib/api'

type Organization = { organization: { id: string; name: string }; status: string }
type Category = { id: string; name: string }
type Product = {
    id: string
    name: string
    priceKobo: number
    category: Category | null
    inventory: { stockOnHand: number } | null
}
type Menu = { id: string; name: string; items: { id: string; product: Product; position: number }[] }
type Discount = {
    id: string
    code: string
    type: string
    value: number
    uses: number
    maxUses: number | null
    isActive: boolean
}
type Order = {
    id: string
    status: string
    totalKobo: number
    paymentMethod: string
    items: { productName: string; quantity: number }[]
    contact: { name: string | null; externalId: string } | null
    delivery: { status: string } | null
}
type Analytics = { orders: number; revenueKobo: number; byStatus: Record<string, number> }

const orderStatuses = ['CONFIRMED', 'PREPARING', 'READY', 'COMPLETED', 'CANCELLED']
const deliveryStatuses = ['NOT_REQUIRED', 'PENDING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED']

export function RestaurantPanel() {
    const [organizationId, setOrganizationId] = useState('')
    const [organizations, setOrganizations] = useState<Organization[]>([])
    const [categories, setCategories] = useState<Category[]>([])
    const [products, setProducts] = useState<Product[]>([])
    const [menus, setMenus] = useState<Menu[]>([])
    const [discounts, setDiscounts] = useState<Discount[]>([])
    const [orders, setOrders] = useState<Order[]>([])
    const [analytics, setAnalytics] = useState<Analytics | null>(null)
    const [categoryName, setCategoryName] = useState('Main menu')
    const [productName, setProductName] = useState('Jollof Rice')
    const [priceNaira, setPriceNaira] = useState('2500')
    const [stock, setStock] = useState('20')
    const [menuName, setMenuName] = useState('Lunch Menu')
    const [menuId, setMenuId] = useState('')
    const [menuProductId, setMenuProductId] = useState('')
    const [discountCode, setDiscountCode] = useState('WELCOME10')
    const [discountType, setDiscountType] = useState<'PERCENTAGE' | 'FIXED'>('PERCENTAGE')
    const [discountValue, setDiscountValue] = useState('10')
    const [error, setError] = useState('')

    async function load(id: string) {
        const headers = { 'x-organization-id': id }
        const [catalog, orderItems, metrics, discountItems] = await Promise.all([
            apiFetch<{ categories: Category[]; products: Product[]; menus: Menu[] }>(
                `/api/v1/organizations/${id}/restaurant/catalog`,
                { headers }
            ),
            apiFetch<Order[]>(`/api/v1/organizations/${id}/restaurant/orders`, { headers }),
            apiFetch<Analytics>(`/api/v1/organizations/${id}/restaurant/analytics`, { headers }),
            apiFetch<Discount[]>(`/api/v1/organizations/${id}/restaurant/discounts`, { headers }),
        ])
        setCategories(catalog.categories)
        setProducts(catalog.products)
        setMenus(catalog.menus)
        setDiscounts(discountItems)
        setOrders(orderItems)
        setAnalytics(metrics)
        setMenuId((current) => current || catalog.menus[0]?.id || '')
        setMenuProductId((current) => current || catalog.products[0]?.id || '')
    }

    async function createCategory() {
        await apiFetch(`/api/v1/organizations/${organizationId}/restaurant/categories`, {
            method: 'POST',
            headers: { 'x-organization-id': organizationId },
            body: JSON.stringify({ name: categoryName }),
        })
    }

    async function createProduct() {
        await apiFetch(`/api/v1/organizations/${organizationId}/restaurant/products`, {
            method: 'POST',
            headers: { 'x-organization-id': organizationId },
            body: JSON.stringify({
                name: productName,
                categoryId: categories[0]?.id,
                priceKobo: Math.round(Number(priceNaira) * 100),
                initialStock: Number(stock),
            }),
        })
    }

    async function createMenu() {
        await apiFetch(`/api/v1/organizations/${organizationId}/restaurant/menus`, {
            method: 'POST',
            headers: { 'x-organization-id': organizationId },
            body: JSON.stringify({ name: menuName }),
        })
    }

    async function publishMenuItem() {
        if (!menuId || !menuProductId) return
        await apiFetch(`/api/v1/organizations/${organizationId}/restaurant/menus/${menuId}/items`, {
            method: 'POST',
            headers: { 'x-organization-id': organizationId },
            body: JSON.stringify({
                productId: menuProductId,
                position: menus.find((menu) => menu.id === menuId)?.items.length ?? 0,
            }),
        })
    }

    async function createDiscount() {
        await apiFetch(`/api/v1/organizations/${organizationId}/restaurant/discounts`, {
            method: 'POST',
            headers: { 'x-organization-id': organizationId },
            body: JSON.stringify({ code: discountCode, type: discountType, value: Number(discountValue) }),
        })
    }

    async function updateStatus(orderId: string, status: string) {
        await apiFetch(`/api/v1/organizations/${organizationId}/restaurant/orders/${orderId}/status`, {
            method: 'PATCH',
            headers: { 'x-organization-id': organizationId },
            body: JSON.stringify({ status }),
        })
    }

    async function updateDelivery(orderId: string, status: string) {
        await apiFetch(`/api/v1/organizations/${organizationId}/restaurant/orders/${orderId}/delivery`, {
            method: 'PATCH',
            headers: { 'x-organization-id': organizationId },
            body: JSON.stringify({ status }),
        })
    }

    async function run(action: () => Promise<void>) {
        try {
            setError('')
            await action()
            await load(organizationId)
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : 'Restaurant operation failed')
        }
    }

    useEffect(() => {
        apiFetch<Organization[]>('/api/v1/users/me/organizations')
            .then((items) => {
                const active = items.filter((item) => item.status === 'ACTIVE')
                setOrganizations(active)
                const id =
                    active.find((item) => item.organization.id === currentOrganizationId())?.organization.id ??
                    active[0]?.organization.id ??
                    ''
                if (id) {
                    setOrganizationId(id)
                    setCurrentOrganizationId(id)
                    void load(id)
                }
            })
            .catch((cause) => setError(cause instanceof Error ? cause.message : 'Unable to load Restaurant Commerce'))
    }, [])

    return (
        <>
            {organizations.length > 1 && (
                <label className="settings-org">
                    Organization
                    <select
                        value={organizationId}
                        onChange={(event) => {
                            const id = event.target.value
                            setOrganizationId(id)
                            setCurrentOrganizationId(id)
                            void load(id)
                        }}
                    >
                        {organizations.map((item) => (
                            <option key={item.organization.id} value={item.organization.id}>
                                {item.organization.name}
                            </option>
                        ))}
                    </select>
                </label>
            )}
            {error && (
                <p className="auth-error" role="alert">
                    {error}
                </p>
            )}
            <section className="commerce-metrics">
                <article>
                    <span>Orders this month</span>
                    <b>{analytics?.orders ?? 0}</b>
                </article>
                <article>
                    <span>Revenue</span>
                    <b>₦{((analytics?.revenueKobo ?? 0) / 100).toLocaleString()}</b>
                </article>
                <article>
                    <span>Preparing</span>
                    <b>{analytics?.byStatus.PREPARING ?? 0}</b>
                </article>
                <article>
                    <span>Ready</span>
                    <b>{analytics?.byStatus.READY ?? 0}</b>
                </article>
            </section>
            <section className="commerce-grid">
                <article className="helpdesk-create">
                    <h2>Catalog</h2>
                    <div className="receptionist-form">
                        <input
                            value={categoryName}
                            onChange={(event) => setCategoryName(event.target.value)}
                            aria-label="Category name"
                        />
                        <button type="button" onClick={() => void run(createCategory)}>
                            Add category
                        </button>
                    </div>
                    <div className="receptionist-form">
                        <input
                            value={productName}
                            onChange={(event) => setProductName(event.target.value)}
                            aria-label="Product name"
                        />
                        <input
                            value={priceNaira}
                            onChange={(event) => setPriceNaira(event.target.value)}
                            type="number"
                            min="0"
                            aria-label="Price in naira"
                        />
                        <input
                            value={stock}
                            onChange={(event) => setStock(event.target.value)}
                            type="number"
                            min="0"
                            aria-label="Initial stock"
                        />
                        <button type="button" onClick={() => void run(createProduct)}>
                            Add product
                        </button>
                    </div>
                    <ul className="receptionist-list">
                        {products.map((product) => (
                            <li key={product.id}>
                                <b>{product.name}</b>
                                <span>
                                    ₦{(product.priceKobo / 100).toLocaleString()} · stock{' '}
                                    {product.inventory?.stockOnHand ?? '∞'}
                                </span>
                            </li>
                        ))}
                        {!products.length && <li className="auth-muted">Add the first menu product.</li>}
                    </ul>
                </article>
                <article className="helpdesk-create">
                    <h2>Menus</h2>
                    <div className="receptionist-form">
                        <input
                            value={menuName}
                            onChange={(event) => setMenuName(event.target.value)}
                            aria-label="Menu name"
                        />
                        <button type="button" onClick={() => void run(createMenu)}>
                            Create menu
                        </button>
                    </div>
                    <div className="receptionist-form">
                        <select
                            value={menuId}
                            onChange={(event) => setMenuId(event.target.value)}
                            aria-label="Menu to publish into"
                        >
                            <option value="">Select menu</option>
                            {menus.map((menu) => (
                                <option key={menu.id} value={menu.id}>
                                    {menu.name}
                                </option>
                            ))}
                        </select>
                        <select
                            value={menuProductId}
                            onChange={(event) => setMenuProductId(event.target.value)}
                            aria-label="Product to publish"
                        >
                            <option value="">Select product</option>
                            {products.map((product) => (
                                <option key={product.id} value={product.id}>
                                    {product.name}
                                </option>
                            ))}
                        </select>
                        <button
                            type="button"
                            onClick={() => void run(publishMenuItem)}
                            disabled={!menuId || !menuProductId}
                        >
                            Publish item
                        </button>
                    </div>
                    {menus.map((menu) => (
                        <div className="commerce-menu" key={menu.id}>
                            <b>{menu.name}</b>
                            <span>{menu.items.length} published items</span>
                        </div>
                    ))}
                    {!menus.length && <p className="auth-muted">Create a menu after adding products.</p>}
                </article>
            </section>
            <section className="commerce-grid">
                <article className="helpdesk-create">
                    <h2>Discount codes</h2>
                    <div className="receptionist-form">
                        <input
                            value={discountCode}
                            onChange={(event) => setDiscountCode(event.target.value)}
                            aria-label="Discount code"
                        />
                        <select
                            value={discountType}
                            onChange={(event) => setDiscountType(event.target.value as 'PERCENTAGE' | 'FIXED')}
                            aria-label="Discount type"
                        >
                            <option value="PERCENTAGE">Percentage</option>
                            <option value="FIXED">Fixed amount</option>
                        </select>
                        <input
                            value={discountValue}
                            onChange={(event) => setDiscountValue(event.target.value)}
                            type="number"
                            min="1"
                            aria-label="Discount value"
                        />
                        <button type="button" onClick={() => void run(createDiscount)}>
                            Create code
                        </button>
                    </div>
                    <ul className="receptionist-list">
                        {discounts.map((discount) => (
                            <li key={discount.id}>
                                <b>{discount.code}</b>
                                <span>
                                    {discount.type === 'PERCENTAGE'
                                        ? `${discount.value}%`
                                        : `₦${(discount.value / 100).toLocaleString()}`}{' '}
                                    · used {discount.uses}
                                    {discount.maxUses ? `/${discount.maxUses}` : ''}
                                </span>
                            </li>
                        ))}
                        {!discounts.length && <li className="auth-muted">No discount codes yet.</li>}
                    </ul>
                </article>
            </section>
            <section className="helpdesk-create">
                <h2>Kitchen queue</h2>
                <div className="commerce-orders">
                    {orders.map((order) => (
                        <article key={order.id}>
                            <div>
                                <b>{order.contact?.name || order.contact?.externalId || 'Walk-in customer'}</b>
                                <span>
                                    {order.items.reduce((total, item) => total + item.quantity, 0)} items · ₦
                                    {(order.totalKobo / 100).toLocaleString()} · {order.paymentMethod}
                                </span>
                            </div>
                            <select
                                value={order.status}
                                onChange={(event) => void run(() => updateStatus(order.id, event.target.value))}
                                aria-label={`Update order ${order.id}`}
                            >
                                {orderStatuses.map((status) => (
                                    <option key={status} value={status}>
                                        {status}
                                    </option>
                                ))}
                            </select>
                            <select
                                value={order.delivery?.status ?? 'NOT_REQUIRED'}
                                onChange={(event) => void run(() => updateDelivery(order.id, event.target.value))}
                                aria-label={`Update delivery ${order.id}`}
                            >
                                {deliveryStatuses.map((status) => (
                                    <option key={status} value={status}>
                                        {status}
                                    </option>
                                ))}
                            </select>
                        </article>
                    ))}
                    {!orders.length && <p className="auth-muted">Incoming restaurant orders will appear here.</p>}
                </div>
            </section>
        </>
    )
}
