import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import {
  ADMIN_DAILY_UPLOADS,
  GB,
  MAX_FILE_BYTES,
  MAX_PER_TARGET,
  MB,
  MEMBER_DAILY_UPLOADS,
  MONTHLY_UPLOADS_CAP,
  STORAGE_CAP_BYTES,
  monthRange,
  quotaRefusal,
  quotaRefusalFor,
  readQuota,
  takeUpload,
  uploadsEnabled,
} from "./attachments-quota"
import { checkImage, imageInfo } from "./attachments"
import type { Env } from "./env"
import { fakeD1 } from "./test/fake-d1"
import { SAMPLE } from "./test/images"

// The cost guard (#91): each cap keeps R2 inside its free tier. If one of these numbers changes, the
// change has to be argued in docs/RUNNING.md ("Cost guard") first.
describe("cost guard caps", () => {
  it("are the numbers the user agreed to, all inside R2's free tier", () => {
    expect(STORAGE_CAP_BYTES).toBe(5 * GB) // free: 10 GB-month
    expect(MONTHLY_UPLOADS_CAP).toBe(20_000) // free: 1M Class A a month
    expect(ADMIN_DAILY_UPLOADS).toBe(200)
    expect(MEMBER_DAILY_UPLOADS).toBe(30)
    expect(MAX_FILE_BYTES).toBe(3 * MB)
    expect(MAX_PER_TARGET).toBe(10)
    // Even every upload at the biggest size can't pass the storage cap in a month by more than the cap itself:
    // the storage check refuses first. And a month of uploads is 2% of the free writes.
    expect(MONTHLY_UPLOADS_CAP / 1_000_000).toBeLessThanOrEqual(0.02)
  })

  const ok = { storedBytes: 0, monthUploads: 0, dayUploads: 0 }

  it("refuses a file over 3 MB", () => {
    expect(quotaRefusal(ok, MAX_FILE_BYTES, false)).toBeNull()
    expect(quotaRefusal(ok, MAX_FILE_BYTES + 1, false)).toMatchObject({ status: 413 })
  })

  it("refuses when storage would pass 5 GB, and allows it again once space is freed", () => {
    expect(quotaRefusal({ ...ok, storedBytes: STORAGE_CAP_BYTES - 100 }, 100, true)).toBeNull()
    const full = quotaRefusal({ ...ok, storedBytes: STORAGE_CAP_BYTES - 100 }, 101, true)
    expect(full).toMatchObject({ status: 507 })
    expect(full!.error).toMatch(/storage is full/i)
    expect(quotaRefusal({ ...ok, storedBytes: STORAGE_CAP_BYTES - MB }, 100, true)).toBeNull()
  })

  it("refuses the 20,001st upload of the month, for the admin too", () => {
    expect(quotaRefusal({ ...ok, monthUploads: MONTHLY_UPLOADS_CAP - 1 }, 10, true)).toBeNull()
    const r = quotaRefusal({ ...ok, monthUploads: MONTHLY_UPLOADS_CAP }, 10, true)
    expect(r).toMatchObject({ status: 429 })
    expect(r!.error).toMatch(/1st \(UTC\)/)
  })

  it("caps the admin at 200 uploads a day and everyone else at 30", () => {
    expect(quotaRefusal({ ...ok, dayUploads: ADMIN_DAILY_UPLOADS - 1 }, 10, true)).toBeNull()
    expect(quotaRefusal({ ...ok, dayUploads: ADMIN_DAILY_UPLOADS }, 10, true)).toMatchObject({ status: 429 })
    expect(quotaRefusal({ ...ok, dayUploads: MEMBER_DAILY_UPLOADS - 1 }, 10, false)).toBeNull()
    expect(quotaRefusal({ ...ok, dayUploads: MEMBER_DAILY_UPLOADS }, 10, false)).toMatchObject({ status: 429 })
  })

  it("checks a batch of uploads as a whole (an agent's ask with several images)", () => {
    expect(quotaRefusalFor(ok, [MB, MB, MB], false)).toBeNull()
    expect(quotaRefusalFor(ok, [MB, MAX_FILE_BYTES + 1], false)).toMatchObject({ status: 413 })
    expect(quotaRefusalFor({ ...ok, dayUploads: MEMBER_DAILY_UPLOADS - 2 }, [10, 10], false)).toBeNull()
    expect(quotaRefusalFor({ ...ok, dayUploads: MEMBER_DAILY_UPLOADS - 2 }, [10, 10, 10], false)).toMatchObject({ status: 429 })
    expect(quotaRefusalFor({ ...ok, monthUploads: MONTHLY_UPLOADS_CAP - 1 }, [10, 10], true)).toMatchObject({ status: 429 })
    expect(quotaRefusalFor({ ...ok, storedBytes: STORAGE_CAP_BYTES - 2 * MB }, [MB, MB], true)).toBeNull()
    expect(quotaRefusalFor({ ...ok, storedBytes: STORAGE_CAP_BYTES - 2 * MB }, [MB, MB + 1], true)).toMatchObject({ status: 507 })
  })

  it("uses UTC calendar months", () => {
    expect(monthRange(Date.UTC(2026, 11, 31, 23, 59))).toEqual({ from: "2026-12-01", to: "2027-01-01" })
    expect(monthRange(Date.UTC(2027, 0, 1, 0, 0))).toEqual({ from: "2027-01-01", to: "2027-02-01" })
  })

  it("has a kill switch: uploads need ATTACHMENTS_ENABLED=true and the bucket", () => {
    const bucket = {} as R2Bucket
    expect(uploadsEnabled({ ATTACHMENTS_ENABLED: "true", ATTACHMENTS: bucket } as Env)).toBe(true)
    expect(uploadsEnabled({ ATTACHMENTS_ENABLED: "false", ATTACHMENTS: bucket } as Env)).toBe(false)
    expect(uploadsEnabled({ ATTACHMENTS: bucket } as Env)).toBe(false)
    expect(uploadsEnabled({ ATTACHMENTS_ENABLED: "true" } as Env)).toBe(false)
  })
})

describe("upload counting in D1", () => {
  function db() {
    const { db, DB } = fakeD1()
    for (const f of readdirSync("migrations").sort()) db.exec(readFileSync(join("migrations", f), "utf8"))
    const as = (person: string) => ({ DB, VIEWER: { person, userId: null } }) as unknown as Env
    return { db, as }
  }

  it("counts per person per UTC day, atomically refuses past the daily cap, and sums the month across everyone", async () => {
    const { as } = db()
    const t = Date.UTC(2026, 11, 14, 12)
    const member = as("member")
    for (let i = 0; i < MEMBER_DAILY_UPLOADS; i++) expect(await takeUpload(member, false, t)).toBe(true)
    expect(await takeUpload(member, false, t)).toBe(false)
    // A new UTC day starts again.
    expect(await takeUpload(member, false, Date.UTC(2026, 11, 15, 0, 1))).toBe(true)
    // The admin's cap is their own.
    expect(await takeUpload(as("me"), true, t)).toBe(true)
    const q = await readQuota(member, t)
    expect(q).toEqual({ storedBytes: 0, monthUploads: MEMBER_DAILY_UPLOADS + 2, dayUploads: MEMBER_DAILY_UPLOADS })
    // Last month's uploads don't count this month.
    expect((await readQuota(member, Date.UTC(2027, 0, 2))).monthUploads).toBe(0)
  })

  it("reads stored bytes from D1 rows, never from R2", async () => {
    const { db: raw, as } = db()
    raw.prepare(`INSERT INTO attachments (id, person, r2_key, content_type, size, created_by, created_at) VALUES ('a', 'me', 'att/a', 'image/webp', ?, 'me', 0)`).run(2 * MB)
    raw.prepare(`INSERT INTO attachments (id, person, r2_key, content_type, size, created_by, created_at) VALUES ('b', 'x', 'att/b', 'image/webp', ?, 'me', 0)`).run(MB)
    expect((await readQuota(as("me"))).storedBytes).toBe(3 * MB)
  })
})

describe("what the bytes are (magic bytes, never the declared type)", () => {
  it("reads PNG, JPEG, WebP and GIF with their size", () => {
    expect(imageInfo(SAMPLE.png(640, 480))).toEqual({ type: "image/png", width: 640, height: 480 })
    expect(imageInfo(SAMPLE.jpeg(1600, 1200))).toEqual({ type: "image/jpeg", width: 1600, height: 1200 })
    expect(imageInfo(SAMPLE.webp(1600, 900))).toEqual({ type: "image/webp", width: 1600, height: 900 })
    expect(imageInfo(SAMPLE.gif(320, 200))).toEqual({ type: "image/gif", width: 320, height: 200 })
  })

  it("refuses anything else, and a declared type that doesn't match", () => {
    const enc = (s: string) => new TextEncoder().encode(s)
    expect(checkImage(enc("<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>"), "image/svg+xml")).toMatchObject({ ok: false, status: 415 })
    expect(checkImage(enc("<html><body>hi</body></html>"), "image/png")).toMatchObject({ ok: false, status: 415 })
    expect(checkImage(enc("%PDF-1.7"), "application/pdf")).toMatchObject({ ok: false, status: 415 })
    expect(checkImage(new Uint8Array(), "image/png")).toMatchObject({ ok: false, status: 400 })
    expect(checkImage(SAMPLE.png(), "image/jpeg")).toMatchObject({ ok: false, status: 415 })
    expect(checkImage(SAMPLE.png(), "image/png")).toMatchObject({ ok: true })
    expect(checkImage(SAMPLE.jpeg(), "image/jpg")).toMatchObject({ ok: true })
    const big = new Uint8Array(MAX_FILE_BYTES + 1)
    big.set(SAMPLE.png())
    expect(checkImage(big, "image/png")).toMatchObject({ ok: false, status: 413 })
  })
})
