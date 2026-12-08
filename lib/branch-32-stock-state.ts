import type { StockPosition } from "./branch-32-stock-types"

export const stockPositionsKey = "branch-32:{catalog-v1}:stock-positions"
const dev = globalThis as typeof globalThis & { branch32StockPositions?: Map<string, StockPosition> }
export const localStockPositions = dev.branch32StockPositions ??= new Map<string, StockPosition>()
