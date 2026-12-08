import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { branchUser } from "@/lib/branch-32"
import StockDesk from "./stock-desk"

export const metadata: Metadata = {
  title: { absolute: "C2 เช็กราคาและสต็อก | 32พานิช" },
  robots: { index: false, follow: false },
}

export default async function StockPage() {
  if (!await branchUser()) redirect("/branch-32")
  return <StockDesk />
}
