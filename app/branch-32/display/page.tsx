import type { Metadata } from "next"
import CheckoutDisplayViewer from "./viewer"

export const metadata: Metadata = {
  title: { absolute: "จอแสดงเครื่องคิดเงิน | 32พานิช" },
  robots: { index: false, follow: false },
  referrer: "no-referrer",
}

export default function DisplayPage() {
  return <CheckoutDisplayViewer />
}
