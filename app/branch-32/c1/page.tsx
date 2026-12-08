import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { branchUser } from "@/lib/branch-32"
import CatalogDesk from "./catalog-desk"

export const metadata: Metadata = {
  title: { absolute: "C1 เพิ่มข้อมูลสินค้า | 32พานิช" },
  robots: { index: false, follow: false },
}

export default async function CatalogPage() {
  if (!await branchUser()) redirect("/branch-32")
  return <CatalogDesk />
}
