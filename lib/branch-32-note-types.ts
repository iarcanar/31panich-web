import type { BranchPhoto } from "./branch-32-types"

export type DeskNote = {
  id: string
  title: string
  text: string
  photo?: BranchPhoto
  createdAt: string
  updatedAt: string
}
