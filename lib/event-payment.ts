/**
 * One more payment on top of what the person already paid for an event.
 * The attendee keeps one running total: in USD (payment_received) and in the currency it was paid in.
 * Paid twice in the same currency: the totals add up and the average rate is kept.
 * Paid in different currencies: the total is kept in USD only.
 */
export interface PaidSoFar {
  payment_received?: number | null
  original_amount?: number | null
  currency?: string | null
  exchange_rate?: number | null
}

export interface PaymentFields {
  payment_received: number
  original_amount: number
  currency: 'USD' | 'TJS'
  exchange_rate: number
}

const round2 = (v: number) => Math.round(v * 100) / 100

export function addPayment(before: PaidSoFar, amount: number, currency: 'USD' | 'TJS', rate: number): PaymentFields {
  const r = currency === 'TJS' ? rate : 1
  const usd = amount / r
  const paidUsd = Number(before.payment_received) || 0
  if (paidUsd <= 0) return { payment_received: round2(usd), original_amount: amount, currency, exchange_rate: r }

  const beforeCurrency = before.currency === 'TJS' ? 'TJS' : 'USD'
  const totalUsd = paidUsd + usd
  if (beforeCurrency === currency) {
    const original = (Number(before.original_amount) || (currency === 'USD' ? paidUsd : 0)) + amount
    return { payment_received: round2(totalUsd), original_amount: round2(original), currency, exchange_rate: currency === 'TJS' ? Math.round((original / totalUsd) * 10000) / 10000 : 1 }
  }
  return { payment_received: round2(totalUsd), original_amount: round2(totalUsd), currency: 'USD', exchange_rate: 1 }
}
