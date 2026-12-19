// Going live (PRD §3.15): the job's function at a fixed clock, and the "Go live now" action.
import { sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import { DEFAULT_SETTINGS } from '~/core/settings'
import { adminActions } from '~/features/admin/admin.server'
import { goLiveIfDue } from '~/features/admin/golive.server'
import { createDb } from '~/shared/db/client'
import { auditLog, rounds, settings, user } from '~/shared/db/schema'
import { clearSettingsCache, readSettings } from '~/shared/db/settings'
import { databaseUrl } from '~/shared/db/url'
import { forgetMessages, messagesTo } from '~/shared/platform/mail'

const db = createDb(databaseUrl())
afterAll(() => db.$client.end())

// 21:30 UTC on 3 April is 00:30 on 4 April in Kenya (UTC+3)
const now = new Date('2026-04-03T21:30:00Z')
const owner = { userId: 'owner', role: 'admin', now }
const flags = { ...DEFAULT_SETTINGS.flags, ads: true, paystack: true }

const put = async (json: object) => {
  await db.update(settings).set({ json: { round1Date: '2026-03-01', flags, ...json } })
  clearSettingsCache()
}
const accounts = (n: number) =>
  db.insert(user).values(
    Array.from({ length: n }, (_, i) => ({
      id: `p${i}-${Math.random()}`,
      name: 'P',
      email: `p${i}-${Math.random()}@example.com`,
    })),
  )
const live = async () => !(await readSettings(db)).preview

beforeEach(async () => {
  process.env.ADMIN_EMAILS = 'owner@example.com,second@example.com'
  forgetMessages()
  await db.execute(sql`truncate audit_log, settings, rounds restart identity cascade`)
  await db.execute(sql`delete from "user"`)
  await db
    .insert(user)
    .values({ id: 'owner', name: 'Owner', email: 'owner@example.com', role: 'admin' })
  await db.insert(settings).values({ id: 1, json: { round1Date: '2026-03-01' } })
  await put({})
})

describe('the go-live job', () => {
  it('goes live once at a past time, and a second run changes nothing', async () => {
    await put({ goLiveAt: '2026-04-03T21:00:00.000Z' })
    await db.insert(rounds).values({ date: '2026-04-05', number: 35, entryIds: [], source: 'auto' })

    expect(await goLiveIfDue(db, now)).toBe(true)
    expect(await goLiveIfDue(db, new Date(now.getTime() + 60_000))).toBe(false)

    const s = await readSettings(db)
    expect(s).toMatchObject({ preview: false, round1Date: '2026-04-04', flags })
    expect((await db.select().from(rounds))[0]!.number).toBe(2)
    const log = await db.select().from(auditLog)
    expect(log).toHaveLength(1)
    expect(log[0]).toMatchObject({
      action: 'settings.golive',
      adminId: null,
      before: { preview: true, round1Date: '2026-03-01' },
      after: { preview: false, round1Date: '2026-04-04', why: 'time' },
    })
    expect(messagesTo('owner@example.com')).toHaveLength(1)
    expect(messagesTo('second@example.com')).toHaveLength(1)
  })

  it('waits for a time that has not come', async () => {
    await put({ goLiveAt: '2026-04-03T22:00:00.000Z' })
    expect(await goLiveIfDue(db, now)).toBe(false)
    expect(await live()).toBe(false)
    expect(await db.select().from(auditLog)).toHaveLength(0)
  })

  it('goes live at the sign-up count, not before, and guests and banned accounts do not count', async () => {
    await put({ goLiveSignups: 3 })
    await accounts(1) // the owner and this one make 2
    await db.insert(user).values([
      { id: 'g', name: 'G', email: 'g@guest.invalid', isAnonymous: true },
      { id: 'b', name: 'B', email: 'b@example.com', banned: true },
    ])
    expect(await goLiveIfDue(db, now)).toBe(false)

    await accounts(1)
    expect(await goLiveIfDue(db, now)).toBe(true)
    expect(await live()).toBe(true)
  })

  it('counts a banned account again once its ban has run out', async () => {
    await put({ goLiveSignups: 2 })
    await db.insert(user).values({
      id: 'b',
      name: 'B',
      email: 'b@example.com',
      banned: true,
      banExpires: new Date('2026-04-01T00:00:00Z'),
    })
    expect(await goLiveIfDue(db, now)).toBe(true)
  })
})

describe('Go live now', () => {
  it('takes the site live, audited under the admin, and once only', async () => {
    expect(await adminActions.goLiveNow(db, owner)).toBe(true)
    expect(await adminActions.goLiveNow(db, owner)).toBe(false)

    expect(await readSettings(db)).toMatchObject({ preview: false, round1Date: '2026-04-04' })
    const log = await db.select().from(auditLog)
    expect(log).toHaveLength(1)
    expect(log[0]).toMatchObject({ adminId: 'owner', after: { why: 'button' } })
    expect(messagesTo('owner@example.com')).toHaveLength(1)
  })

  it('leaves Admin no way back into the preview', async () => {
    await adminActions.goLiveNow(db, owner)

    await adminActions.saveSettings(db, owner, { ...DEFAULT_SETTINGS, preview: true })

    expect((await readSettings(db)).preview).toBe(false)
  })

  it('saves and clears the go-live conditions', async () => {
    const goLiveAt = '2026-05-01T09:00:00.000Z'
    await adminActions.saveSettings(db, owner, { ...DEFAULT_SETTINGS, goLiveAt, goLiveSignups: 50 })
    expect(await readSettings(db)).toMatchObject({ goLiveAt, goLiveSignups: 50, preview: true })

    await adminActions.saveSettings(db, owner, DEFAULT_SETTINGS)
    expect(await readSettings(db)).toMatchObject({ goLiveAt: undefined, goLiveSignups: undefined })
  })
})
