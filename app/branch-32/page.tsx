import type { Metadata } from "next"
import { branchUser } from "@/lib/branch-32"
import ReceiptDesk from "./receipt-desk"

export const metadata: Metadata = {
  title: "โต๊ะรับบิล สาขาสามสอง",
  description: "ระบบบันทึกบิลสำหรับพนักงานร้านสามสอง",
  robots: { index: false, follow: false },
}

export default async function Branch32Page() {
  const user = await branchUser()
  return <ReceiptDesk userName={user?.name ?? null} />
}
