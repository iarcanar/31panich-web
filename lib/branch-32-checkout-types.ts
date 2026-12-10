export const checkoutCloseoutApi = "/api/branch-32/checkout"
export const checkoutGroupLimit = 2000

export function isCheckoutAmounts(value: unknown): value is string[] {
  return Array.isArray(value) && value.length > 0 && value.length <= checkoutGroupLimit &&
    value.every((amount) => typeof amount === "string" && /^-?\d{1,17}\.\d{2}$/.test(amount))
}

export type CheckoutCloseout = {
  id: string
  closedAt: string
  count: number
  total: string
  amounts?: string[]
  /** Id of the closed bill this one was edited from; that bill stays stored for the record. */
  replaces?: string
}
