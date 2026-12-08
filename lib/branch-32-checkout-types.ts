export const checkoutCloseoutApi = "/api/branch-32/checkout"
export const checkoutGroupLimit = 2000

export type CheckoutCloseout = {
  id: string
  closedAt: string
  count: number
  total: string
}
