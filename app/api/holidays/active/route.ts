import { NextResponse } from "next/server"
import { getActiveHoliday, getUpcomingHoliday } from "@/lib/holidays"

export const revalidate = 300 // ISR: revalidate every 5 minutes

export async function GET() {
  try {
    const [holiday, upcoming] = await Promise.all([getActiveHoliday(), getUpcomingHoliday()])
    // upcoming: lets the "closed" chip avoid saying "เปิดพรุ่งนี้" the evening before a holiday
    return NextResponse.json({ holiday, upcoming })
  } catch (err) {
    console.error("[api/holidays/active]", err)
    return NextResponse.json({ holiday: null }, { status: 200 })
  }
}
