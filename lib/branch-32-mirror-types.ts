export const mirrorApi = "/api/branch-32/mirror"
export const mirrorViewerPath = "/branch-32/display"
export const mirrorSessionMs = 120_000
export const mirrorHeartbeatMs = 1_000
export const mirrorStaleMs = 3_000
export const mirrorRowLimit = 12
export const mirrorFormulaLimit = 80
export const mirrorChannelLabel = "branch-32-display"
export const mirrorFramesLabel = "branch-32-display-frames"

export type MirrorView = { view: "paused" } | {
  view: "checkout"
  expression: string
  current: string
  subtotal: string
  amountDue: string | null
  paymentReady?: boolean
  closed?: boolean
  received: string | null
  change: string | null
  shortfall: string | null
  rows: string[]
  /** How each row was calculated (e.g. "120 × 3"), "" for a plain amount. Absent from older hosts. */
  rowFormulas?: string[]
  rowCount: number
  saving: boolean
  error: boolean
}

export type MirrorFrame = { version: 1; sequence: number; payload: MirrorView }
export type MirrorRound = { id: string; round: string; expiresAt: number }
export type MirrorPair = MirrorRound & { code: string }
export type MirrorHostSignal = { claimed: boolean; answer: string | null }
export type MirrorViewerSignal = { offer: string | null; round: string | null; remembered: boolean }

export function isMirrorId(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{32}$/.test(value)
}

export function isMirrorSecret(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{48}$/.test(value)
}

export function readMirrorFrame(data: unknown): MirrorFrame | null {
  if (typeof data !== "string" || data.length > 6_000) return null
  try {
    const frame = JSON.parse(data) as MirrorFrame | null
    if (!frame || frame.version !== 1 || !Number.isSafeInteger(frame.sequence) || frame.sequence < 1) return null
    const view = frame.payload
    if (view?.view === "paused") return frame
    const text = (value: unknown, limit: number) => typeof value === "string" && value.length <= limit
    const amount = (value: unknown) => value === null || text(value, 80)
    if (view?.view !== "checkout" || !text(view.expression, 2_000) || !text(view.current, 150) ||
        !text(view.subtotal, 80) || !amount(view.amountDue) || !amount(view.received) ||
        (view.paymentReady !== undefined && typeof view.paymentReady !== "boolean") ||
        (view.closed !== undefined && typeof view.closed !== "boolean") ||
        !amount(view.change) || !amount(view.shortfall) || typeof view.saving !== "boolean" ||
        typeof view.error !== "boolean" || !Array.isArray(view.rows) || view.rows.length > mirrorRowLimit ||
        !view.rows.every((row) => text(row, 80)) ||
        (view.rowFormulas !== undefined && (!Array.isArray(view.rowFormulas) || view.rowFormulas.length !== view.rows.length ||
          !view.rowFormulas.every((formula) => text(formula, mirrorFormulaLimit)))) ||
        !Number.isSafeInteger(view.rowCount) ||
        view.rowCount < view.rows.length) return null
    return frame
  } catch {
    return null
  }
}
