import Image from "next/image"
import openingIcon from "./tray-opening.webp"
import receiptsIcon from "./tray-receipts.webp"
import notesIcon from "./tray-notes.webp"

export type DeskPane = "opening" | "receipts" | "notes"

const icons = { opening: openingIcon, receipts: receiptsIcon, notes: notesIcon }

export default function TrayIcon({ pane }: { pane: DeskPane }) {
  return <Image src={icons[pane]} alt="" width={31} height={31} unoptimized />
}
