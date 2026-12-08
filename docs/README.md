---
title: 31panich Documentation Index
last_reviewed: 2026-04-19
audience: both
---

# 31panich Documentation

Single source of truth for how this codebase fits together. **AI sessions: start with [`ai-quickstart.md`](./ai-quickstart.md)** — 30 seconds to get oriented.

## For AI sessions

1. [`ai-quickstart.md`](./ai-quickstart.md) — Project map + stack + 10 commands you'll actually run + "where-to-find-X" table
2. [`architecture.md`](./architecture.md) — Data flow diagrams (mermaid): how requests move through the app
3. [`folder-map.md`](./folder-map.md) — What every folder under `web/` is responsible for
4. [`debugging.md`](./debugging.md) — Symptoms → root cause → fix recipes
5. [`quota-strategy.md`](./quota-strategy.md) — How to stay inside Vercel/Upstash/Gemini free tiers

## Recipes (common tasks)

- [`recipes/add-product.md`](./recipes/add-product.md) — เพิ่มสินค้าใหม่
- [`recipes/edit-ai-prompt.md`](./recipes/edit-ai-prompt.md) — แก้ AI system prompt
- [`recipes/add-category.md`](./recipes/add-category.md) — เพิ่มหมวดสินค้าใหม่
- [`recipes/add-catalog.md`](./recipes/add-catalog.md) — เพิ่มแคตตาล็อกแบรนด์บนหน้าแรก
- [`recipes/clear-stale-coupon-claims.md`](./recipes/clear-stale-coupon-claims.md) — ล้าง claim count คูปอง

## Subsystems

- [โครงระบบขายหน้าร้าน 32พานิช](./branch-32-pos-foundation.md) — ทะเบียนสินค้า สต็อกตั้งต้น และลำดับงานขาย จัดซื้อ เจ้าหนี้ และสมาชิก
- [`task-board.md`](./task-board.md) — ระบบใบสั่งงาน `/admin/tasks` (พนักงาน → ทีมทำสื่อ): โครงข้อมูล, สิทธิ์แบนราบ, รูปต้นฉบับ/Cloudinary, **กับดัก 4 ข้อที่ต้องอ่านก่อนแก้**

## Reference

- [`performance-checklist.md`](./performance-checklist.md) — ISR values, image sizes, prefetch strategy

## External pointers

- [`/CLAUDE.md`](../../CLAUDE.md) — Top-level dev guidelines (deploy, code rules, key configs)
- [`/31site_readme.md`](../../31site_readme.md) — Admin login, env vars, role permissions
- [`/admin_files/IMAGE_SPEC.md`](../../admin_files/IMAGE_SPEC.md) — Image conversion specs (WebP, sizes per type)
- [`/PRODUCT_SCRAPING_GUIDE.md`](../../PRODUCT_SCRAPING_GUIDE.md) — JSON schema for bulk product import

## Changelog

### 2026-10-09
- **ไทยช่วยไทย พลัส ขยายรอบเพิ่มเติม** (v2.1.30, ครม. 22 ก.ย. 69): ใช้ได้ **1 ต.ค.–30 พ.ย. 69**, รัฐช่วยรวม **1,000฿/คน ตลอด 2 เดือน** (ไม่ใช่ต่อเดือน), เพดาน 200฿/วันเท่าเดิม · ลูกค้าต้องกดยืนยันสิทธิ์ในเป๋าตัง 1–15 ต.ค. · ร้านต้องกดยืนยันในแอปถุงเงิน (ร้านยืนยันแล้ว) — แก้ข้อความ+ไทม์ไลน์ใน `ThaiChuayThaiBanner.tsx`, campaign `endDate` → `2026-11-30` + `answerDetail` (PUT production ผ่าน admin API แล้ว — chip ในแชทหายไปตั้งแต่ 1 ต.ค. เพราะเลย endDate เดิม). คำตอบสั้น (`answer`) ไม่เปลี่ยน → WAV cache ใช้ต่อได้
- **ตรวจสุขภาพทั้งเว็บ**: sitemap 176 URL ตอบ 200 หมด, asset 137 ไฟล์ไม่มีลิงก์เสีย, runtime errors 0, Redis 0.33/64 MB · ⚠ ทดสอบ URL ภาษาไทยด้วย node fetch เท่านั้น — curl บน Windows ส่ง UTF-8 เพี้ยนจนได้ 500 หลอก 152 หน้า
- **AI แชทหาสินค้าที่มีจริงไม่เจอ** (v2.1.31): "มีสว่านไร้สาย makita ไหม" → ตอบว่าไม่มี ทั้งที่มี CLX228X1 — ดู [`debugging.md`](./debugging.md) § "AI บอกว่าไม่มีสินค้า ทั้งที่มีในระบบ"
- **AI context refresh** (v2.1.31): `ai-config` เพิ่มกลุ่มสินค้า + แบรนด์จากแคตตาล็อกจริง 154 รายการ (PUMPKIN มากสุด 16, ไม่เคยถูกพูดถึง) · production เคย drift เป็นข้อความ **เก่ากว่า** seed ใน git (บรรทัดสีทาบ้าน) — PUT ทับแล้ว · `SYSTEM_TEMPLATE` ปลดกฎ "สีน้ำมันห้าม SEARCH" เพราะมีสีน้ำมันกาแลนท์ในระบบแล้ว
- **ปิดโปรโมชั่นหมดอายุ 3 รายการ** (v2.1.31): แต้ม X2, แจกเสื้อเปิดเว็บ, BEWON "ถึง 31 มี.ค." → `active: false` (ไม่ลบ) · `promotions.json` อ่านจาก **ไฟล์ ไม่ใช่ Redis** จึงต้อง deploy
- ข้อสังเกตที่ไม่ใช่บั๊ก: คูปองทั้ง 4 ใบหมดอายุตั้งแต่ เม.ย. (ไม่มีคูปองใช้ได้) · รายการวันปิดร้านว่าง (เป็นวันปิดร้าน ไม่ใช่วันหยุดราชการ — เพิ่มเมื่อร้านจะปิด)

### 2026-07-28
- **หน้าแลกแต้ม `/points` ของใหม่ 3 รายการ** (v2.1.27 → 2.1.28): เลื่อยโซ่ PITA 21V 300 แต้ม / เครื่องเชื่อม APOLLO 120A T 250 แต้ม / เครื่องเจียร EUROX 750W 150 แต้ม — วางบนสุดของกริด + หัวข้อเปลี่ยนเป็น "ของใหม่สุดอลังการ ให้แลกได้แล้ววันนี้". **Hero เปลี่ยนเป็น `banner-2026-main.webp`** (poster เกือบจัตุรัส 1400×1273, โลโก้อยู่ล่าง) จึงต้องปรับ frame ตาม: `aspect-[16/9]`→`aspect-[1400/1273]`, mask fade `56%`→`92%` (fade เดิมลึกเกิน จะลบโลโก้ทิ้ง), `max-w-5xl`→`max-w-3xl` (เท่า `HowToCollect` พอดี), overlap `-mt-20/-28`→`-mt-8/-10`. ⚠ ถ้าเปลี่ยน hero กลับเป็นแบนเนอร์ 16:9 ที่โลโก้อยู่**บน** ต้องคืนค่าทั้ง 4 ตัวนี้พร้อมกัน — `banner-2026.webp` ตัวเดิมยังอยู่ใน `public/points/`
- **RewardsCarousel หน้าแรกตามของใหม่** (v2.1.29): เพิ่ม 300/250/150 ไว้บนสุดเรียงเหมือนหน้า `/points` — carousel โชว์ 8 ใบจากทั้งหมด 12 (ยังไม่รวม cooker + zootopia ที่อยู่โซนโปรโมชั่นแล้ว) และ "อีก N+ รายการ" = 4
- **⚠ ของรางวัล 1 รายการ = ต้องแก้ 3 ไฟล์พร้อมกัน** (ยังไม่มี single source of truth):

  | ไฟล์ | บทบาท |
  |---|---|
  | `app/(shop)/points/page.tsx` | กริดเต็มหน้า `/points` — **รายการหลัก นับจำนวนจากที่นี่** |
  | `components/home/RewardsCarousel.tsx` | 8 ใบเด่นบนหน้าแรก + ตัวเลข **hardcode** ในการ์ด "อีก N+ รายการ" (N = จำนวนในหน้า `/points` − จำนวนใบใน carousel) |
  | `data/knowledge/points.txt` | AI chat ตอบคำถามเรื่องแต้ม — อ่านจาก **filesystem ไม่ใช่ Redis** จึง push แล้วมีผลทันที ไม่ต้องแก้ผ่าน admin |

  เลข "อีก N+" หลุดมาแล้ว 2 รอบใน session เดียว ถ้าจะแตะโซนนี้บ่อย ควรยุบเป็น `lib/rewards.ts` แหล่งเดียวแบบ `lib/categories.ts` แล้วให้ทั้งสองหน้า import + คำนวณ N เอง (ต้องมี field `shortName` เพราะ carousel ใช้ชื่อสั้นกว่าหน้า `/points`)
- **ภาพรางวัลห้าม crop 1:1** — ตัวหนังสือไทย + จำนวนแต้มฝังอยู่ในภาพ ถ้า crop จะกินตัวอักษรริมซ้าย-ขวา · ของจริงทุกใบเป็น **600×546 คงสัดส่วนเดิม** แล้วปล่อยให้ `object-cover` ในการ์ดครอปเอง · ⚠ reMAGE preset "Reward" ยังตั้ง `max_w=400, crop="1:1"` ซึ่งไม่ตรงกับของจริง — แก้สเป็คใน `admin_files/IMAGE_SPEC.md` แล้ว แต่ตัว preset ในโค้ดยังไม่ได้แก้
- **ระบบใบสั่งงาน `/admin/tasks`** (adminVersion 1.10.0 → 1.11.0): พนักงานหน้าร้านสั่งงานทีมทำสื่อ — การ์ดละ 1 โปร ผูกสินค้าจาก DB แนบรูปต้นฉบับ ติดตามสถานะ รอทำ/กำลังทำ/เสร็จแล้ว + เครื่องมือดาวน์โหลดรูปทั้งหมด/ตั้งชื่อไฟล์อัตโนมัติ/คัดลอกบรีฟ → [`task-board.md`](./task-board.md)
- **`/api/upload/sign` รับ flag `keepOriginal`**: ข้ามการบังคับ `format=webp` เพื่อเก็บภาพต้นฉบับเต็มความละเอียด (backward compatible — reels/products ไม่ส่ง flag จึงได้ webp เหมือนเดิม) · ตอนแสดงผลต้องมี `f_auto` เสมอ ไม่งั้น HEIC จาก iPhone เปิดไม่ขึ้นบน Android
- **`components/admin/ui/TextInput.tsx` → `text-base md:text-sm`**: input ทั้ง admin เลิก auto-zoom บน iOS (แก้จุดเดียวมีผลทุกหน้า)

### 2026-06-10
- **Campaign chip answer + TTS cache** (v2.1.21): "ไทยช่วยไทย" chip now returns a short fixed answer with a pre-generated WAV (`campaign-thaichuaythai.wav`); details stay in `answerDetail`. `gen-tts-cache.mjs` accepts filename args for selective regen.
- **Docs: Pipeline D documented** across architecture/debugging/quota/edit-ai-prompt (was missing since v2.1.17); folder-map caught up on `lib/` (campaigns, coupon-status, date-utils, error-log, quota-check) and `data/` (campaigns, runtime-errors).
- **New debugging section: "Redis seed drift"** — editing in-code seeds/`data/*.json` does NOT update production once Redis holds the key; update via admin UI/API. This bit us with the campaign answer (production had a stale long answer + missing `answerDetail`).

### 2026-05-31
- **Discount badges → baht** (v2.1.16, 8 spots): pinned/hero, card, and variant badges now show "ลดทันที ฿X" / "ลด ฿X" instead of "%" (small-shop discounts read stronger in baht). Red/orange thresholds still use % internally — see [[project_admin_price_model]].
- **Docs accuracy**: corrected stale "5-min cache" → 30s across architecture/debugging/recipes (matches `CACHE_TTL` since 2026-05-29); removed the obsolete advice to raise `CACHE_TTL` to cut Upstash (it doesn't gate Upstash — the 60s `unstable_cache` does) — see [[blob-store-cache-30s-ttl-revalidatetag-needs-expire-0]].

### 2026-05-29
- **Homepage redesign** (v2.1.11–2.1.15): sci-fi hero → real-storefront `HomeHero` (greeter + welcome + phone/LINE); added bottom "ดูเล่นเพลินๆ" `DiscoverFeed`; A/B/C engagement tuning (card width, see-more, reviews, product cues); fixed PromoGrid 404 posters (moved to `public/promotions/`); fixed Thai mid-word line-break with `whitespace-nowrap` spans (DevTools ≠ real phone — see [[project_thai_linebreak_nowrap]]).
- **Admin product price** (adminVersion 1.6.9): unified single + variant to "ราคาเต็ม + ส่วนลด → ราคาขายจริง"; the form now shows the actual selling price clearly (was: single=final-price / variant=full-price, inverted).
- **Faster admin edits**: blob-store in-memory cache `CACHE_TTL` 5min→30s (quota-neutral; the 60s `unstable_cache` still gates Redis) so price edits reach ISR storefront cards within ~30s.

## Maintenance

Each doc has a `last_reviewed` date in its frontmatter. Refresh every quarter or when the architecture changes meaningfully.
