export type OpeningColor = "yellow" | "green" | "blue" | "rose"

export type OpeningState = {
  day: string
  resetAt: string
  opensAt: string
  open: boolean
  items: { id: string; label: string; done: boolean }[]
  notes: { id: string; title: string; color: OpeningColor }[]
}
