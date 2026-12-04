import { randomBytes, scrypt, timingSafeEqual } from "node:crypto"
import { promisify } from "node:util"
import { findAdminUser, verifyCredentials } from "@/lib/auth"
import { redis } from "@/lib/blob-store"
import { ReceiptError } from "./branch-32"

const credentialsKey = "branch-32:account-credentials:v1"
const derive = promisify(scrypt)
const attemptSeconds = 5 * 60
type Credentials = { username: string; hash?: string }
const local = globalThis as typeof globalThis & {
  branch32Credentials?: Map<string, Credentials>
  branch32PasscodeAttempts?: Map<string, { count: number; expiresAt: number }>
}
const localCredentials = local.branch32Credentials ??= new Map()
const localAttempts = local.branch32PasscodeAttempts ??= new Map()

function checkStore() {
  if (!redis && process.env.VERCEL === "1") {
    throw new ReceiptError(503, "ระบบบัญชี 32พานิชยังไม่พร้อม กรุณาลองใหม่")
  }
}

async function hashPassword(value: string) {
  const salt = randomBytes(16).toString("hex")
  return `${salt}:${(await derive(value, salt, 32) as Buffer).toString("hex")}`
}

async function matchesPassword(value: string, hash: string) {
  const [salt, digest] = hash.split(":")
  if (!salt || !digest || !/^[0-9a-f]{64}$/.test(digest)) return false
  const actual = await derive(value, salt, 32) as Buffer
  return timingSafeEqual(actual, Buffer.from(digest, "hex"))
}

export async function verifyBranchCredentials(username: string, password: string) {
  checkStore()
  const accounts = redis
    ? Object.entries(await redis.hgetall<Record<string, Credentials>>(credentialsKey) ?? {})
    : Array.from(localCredentials.entries())
  const renamed = accounts.find(([, credentials]) => credentials.username === username)
  if (renamed) {
    const [id, { hash }] = renamed
    if (!hash) return verifyCredentials(id, password)
    return await matchesPassword(password, hash) ? findAdminUser(id) : null
  }
  const user = verifyCredentials(username, password)
  return user && !accounts.some(([id]) => id === user.id) ? user : null
}

export async function branchUsername(id: string) {
  checkStore()
  const credentials = redis
    ? await redis.hget<Credentials>(credentialsKey, id)
    : localCredentials.get(id)
  return credentials?.username ?? id
}

const writeCredentials = `
local accounts = redis.call('HGETALL', KEYS[1])
local updated = { username = ARGV[2] }
for i = 1, #accounts, 2 do
  local entry = cjson.decode(accounts[i + 1])
  if accounts[i] == ARGV[1] then
    updated.hash = entry.hash
  elseif entry.username == ARGV[2] then
    return 0
  end
end
if ARGV[3] ~= '' then updated.hash = ARGV[3] end
redis.call('HSET', KEYS[1], ARGV[1], cjson.encode(updated))
return 1
`

export async function updateBranchCredentials(id: string, username: string, password: string) {
  checkStore()
  const original = findAdminUser(username)
  if (original && original.id !== id) throw new ReceiptError(409, "ชื่อผู้ใช้นี้ถูกใช้แล้ว")
  const hash = password ? await hashPassword(password) : undefined
  if (redis) {
    const written = await redis.eval(writeCredentials, [credentialsKey], [id, username, hash ?? ""])
    if (written !== 1) throw new ReceiptError(409, "ชื่อผู้ใช้นี้ถูกใช้แล้ว")
  } else {
    for (const [owner, entry] of localCredentials) {
      if (owner !== id && entry.username === username) throw new ReceiptError(409, "ชื่อผู้ใช้นี้ถูกใช้แล้ว")
    }
    localCredentials.set(id, { username, hash: hash ?? localCredentials.get(id)?.hash })
  }
}

const takeAttempt = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
return count
`

export async function verifyAccountPasscode(id: string, code: unknown) {
  checkStore()
  const expected = process.env.BRANCH_32_SETTINGS_PASSCODE
  if (!expected || !/^\d{6}$/.test(expected)) throw new ReceiptError(503, "ตั้งค่าบัญชียังไม่พร้อมใช้งาน")
  if (typeof code !== "string" || !/^\d{6}$/.test(code)) throw new ReceiptError(400, "กรอกรหัสยืนยัน 6 หลัก")
  const key = `branch-32:account-passcode:${id}`
  let count: number
  if (redis) {
    count = await redis.eval<[number], number>(takeAttempt, [key], [attemptSeconds])
  } else {
    const now = Date.now()
    const prior = localAttempts.get(id)
    const entry = prior && prior.expiresAt > now ? prior : { count: 0, expiresAt: now + attemptSeconds * 1000 }
    count = ++entry.count
    localAttempts.set(id, entry)
  }
  if (count > 5) throw new ReceiptError(429, "ลองหลายครั้งเกินไป กรุณารอ 5 นาที")
  if (!timingSafeEqual(Buffer.from(code), Buffer.from(expected))) throw new ReceiptError(403, "รหัสยืนยันไม่ถูกต้อง")
  if (redis) await redis.del(key)
  else localAttempts.delete(id)
}
