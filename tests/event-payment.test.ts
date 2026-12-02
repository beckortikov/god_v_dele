import { describe, expect, it } from 'vitest'
import { addPayment } from '@/lib/event-payment'

describe('addPayment: one more payment for an event', () => {
  it('first payment is taken as is', () => {
    expect(addPayment({ payment_received: 0 }, 1000, 'TJS', 10)).toEqual({ payment_received: 100, original_amount: 1000, currency: 'TJS', exchange_rate: 10 })
  })
  it('same currency adds up', () => {
    expect(addPayment({ payment_received: 500, original_amount: 500, currency: 'USD', exchange_rate: 1 }, 300, 'USD', 1)).toEqual({ payment_received: 800, original_amount: 800, currency: 'USD', exchange_rate: 1 })
    expect(addPayment({ payment_received: 100, original_amount: 1000, currency: 'TJS', exchange_rate: 10 }, 1100, 'TJS', 11)).toEqual({ payment_received: 200, original_amount: 2100, currency: 'TJS', exchange_rate: 10.5 })
  })
  it('different currencies are kept in USD', () => {
    expect(addPayment({ payment_received: 100, original_amount: 1000, currency: 'TJS', exchange_rate: 10 }, 50, 'USD', 1)).toEqual({ payment_received: 150, original_amount: 150, currency: 'USD', exchange_rate: 1 })
  })
})
