import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { branchUser } from "@/lib/branch-32"
import CatalogCategories from "./catalog-categories"

export const metadata: Metadata = {
  title: { absolute: "หมวดสินค้า | 32พานิช" },
  robots: { index: false, follow: false },
}

export default async function CatalogCategoriesPage() {
  if (!await branchUser()) redirect("/branch-32")
  return <CatalogCategories />
}
