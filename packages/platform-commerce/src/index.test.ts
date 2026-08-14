import { describe, expect, it } from 'vitest'

import { calculateRestaurantDiscountKobo, calculateRestaurantModifierPrice, calculateRestaurantTotals } from './index'

describe('restaurant commerce', () => {
    it('calculates subtotal and delivery totals in kobo', () => {
        expect(calculateRestaurantTotals([{ priceKobo: 1_500, quantity: 2 }, { priceKobo: 2_000, quantity: 1 }], 500)).toEqual({ subtotalKobo: 5_000, totalKobo: 5_500 })
    })

    it('prices valid modifiers and rejects invalid selections', () => {
        const groups = [{ name: 'Extras', options: [{ name: 'Chicken', priceKobo: 250 }] }]
        expect(calculateRestaurantModifierPrice(groups, [{ group: 'Extras', option: 'Chicken' }])).toBe(250)
        expect(() => calculateRestaurantModifierPrice(groups, [{ group: 'Extras', option: 'Unavailable' }])).toThrow('Invalid product modifier selection')
    })

    it('calculates percentage and fixed discounts without exceeding the subtotal', () => {
        expect(calculateRestaurantDiscountKobo({ type: 'PERCENTAGE', value: 10, minimumSubtotalKobo: 0 }, 2_500)).toBe(250)
        expect(calculateRestaurantDiscountKobo({ type: 'FIXED', value: 5_000, minimumSubtotalKobo: 0 }, 2_500)).toBe(2_500)
    })
})
