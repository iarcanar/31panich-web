import { createHmac, randomUUID, timingSafeEqual } from "node:crypto"
import { cookies } from "next/headers"
import { findAdminUser } from "@/lib/auth"

const sessionCookie = "branch32_session"
const settingsCookie = "branch32_account_unlock"
const sessionAge = 7 * 24 * 60 * 60
const settingsAge = 5 * 60

type Session = { userId: string; id: string; expiresAt: number }

function signature(name: string, payload: string, secret: string) {
  return createHmac("sha256", secret).update(`${name}.${payload}`).digest()
}

async function setToken(name: string, session: Session, maxAge: number) {
  const secret = process.env.ADMIN_USERS
  if (!secret) throw Error("Branch auth is unavailable")
  const payload = Buffer.from(JSON.stringify(session)).toString("base64url")
  const token = `${payload}.${signature(name, payload, secret).toString("base64url")}`
  const store = await cookies()
  store.set(name, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge,
  })
}

async function readToken(name: string): Promise<Session | null> {
  const secret = process.env.ADMIN_USERS
  const store = await cookies()
  const token = store.get(name)?.value
  if (!secret || !token) return null
  try {
    const [payload, encoded, extra] = token.split(".")
    if (!payload || !encoded || extra !== undefined) return null
    const expected = signature(name, payload, secret)
    const actual = Buffer.from(encoded, "base64url")
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null
    const session = JSON.parse(Buffer.from(payload, "base64url").toString()) as Session
    return session.expiresAt > Date.now() ? session : null
  } catch {
    return null
  }
}

export async function getBranchUser() {
  const session = await readToken(sessionCookie)
  const user = session && findAdminUser(session.userId)
  return user && (user.role === "admin" || user.role === "manager") ? user : null
}

export async function createBranchSession(userId: string) {
  await clearAccountUnlock()
  await setToken(sessionCookie, { userId, id: randomUUID(), expiresAt: Date.now() + sessionAge * 1000 }, sessionAge)
}

export async function destroyBranchSession() {
  const store = await cookies()
  store.delete(sessionCookie)
  store.delete(settingsCookie)
}

export async function unlockAccount(userId: string) {
  const session = await readToken(sessionCookie)
  if (!session || session.userId !== userId) throw Error("Branch session is missing")
  await setToken(settingsCookie, { ...session, expiresAt: Date.now() + settingsAge * 1000 }, settingsAge)
}

export async function accountUnlocked(userId: string) {
  const [session, unlock] = await Promise.all([readToken(sessionCookie), readToken(settingsCookie)])
  return !!(session && unlock && unlock.userId === userId && session.id === unlock.id)
}

export async function clearAccountUnlock() {
  const store = await cookies()
  store.delete(settingsCookie)
}
