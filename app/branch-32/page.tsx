import type { Metadata } from "next"
import { branchUser } from "@/lib/branch-32"
import ReceiptDesk from "./receipt-desk"

export const metadata: Metadata = {
  title: { absolute: "โต๊ะรับบิล | 32พานิช" },
  description: "ระบบบันทึกบิลสำหรับพนักงาน 32พานิช",
  openGraph: { title: "โต๊ะรับบิล | 32พานิช", siteName: "32พานิช" },
  robots: { index: false, follow: false },
}

export default async function Branch32Page() {
  const user = await branchUser()
  return <ReceiptDesk userName={user?.name ?? null} userId={user?.id ?? null} />
}
