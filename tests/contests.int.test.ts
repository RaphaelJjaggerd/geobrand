// Contests in Admin (PRD §3.15, §3.9): create, edit, list, the partner logo. Each change audited.
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import { serveContestLogo } from '~/features/contests/logo.server'
import { createDb } from '~/shared/db/client'
import { auditLog, contests, user } from '~/shared/db/schema'
import { databaseUrl } from '~/shared/db/url'
import { diskStorage } from '~/shared/platform/storage'

import { adminActions } from '~/features/admin/admin.server'

const db = createDb(databaseUrl())
const store = diskStorage(mkdtempSync(path.join(tmpdir(), 'geobrand-admin-contests-')))
const owner = { userId: 'owner', role: 'admin', now: new Date('2026-03-10T12:00:00Z') }

const contest = {
  code: 'JAVA24',
  partnerName: 'Java House',
  prize: 'A coffee voucher',
  country: 'KE',
  city: 'Nairobi',
  firstDay: '2026-04-01',
  lastDay: '2026-04-07',
  winnersPerDay: 2,
  claimDays: 14,
  terms: 'Entry is free. Skill decides.',
}

const clean = async () => {
  await db.execute(sql`truncate audit_log, contests restart identity cascade`)
  await db.execute(sql`delete from "user"`)
}
beforeEach(async () => {
  await clean()
  await db
    .insert(user)
    .values({ id: 'owner', name: 'Owner', email: 'owner@example.com', role: 'admin' })
})
afterAll(async () => {
  await clean()
  await db.$client.end()
})

const save = (input: Partial<Record<keyof typeof contest | 'id', unknown>> = {}) =>
  adminActions.saveContest(db, owner, { ...contest, ...input } as never)
const list = () => adminActions.contests(db, owner)
const logRows = () => db.select().from(auditLog).orderBy(auditLog.id)
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3])

describe('saving a contest', () => {
  it('reads back what was saved, the code in capitals', async () => {
    const { id } = await save({ code: ' java24 ' })

    expect(await list()).toEqual([{ ...contest, id, logoKey: null }])
  })

  it('edits a contest and keeps its own code', async () => {
    const { id } = await save()
    await save({ id, prize: 'Two vouchers', winnersPerDay: 1 })

    expect(await list()).toMatchObject([{ id, prize: 'Two vouchers', winnersPerDay: 1 }])
  })

  it('takes a contest of one day', async () => {
    await save({ lastDay: contest.firstDay })

    expect(await list()).toHaveLength(1)
  })

  it('refuses a last day before the first', async () => {
    await expect(save({ lastDay: '2026-03-31' })).rejects.toThrow(
      'The last day is before the first day',
    )
    expect(await db.select().from(contests)).toEqual([])
    expect(await logRows()).toEqual([])
  })

  it.each([0, 3, 1.5])('refuses %s winners per day', async (winnersPerDay) => {
    await expect(save({ winnersPerDay })).rejects.toThrow()
    expect(await db.select().from(contests)).toEqual([])
  })

  it('refuses a code another contest uses, in any case, on create and on edit', async () => {
    await save()
    await expect(save({ code: 'java24', partnerName: 'Other' })).rejects.toThrow(
      'The code JAVA24 is already used by the challenge of Java House',
    )
    const { id } = await save({ code: 'SECOND' })
    await expect(save({ id, code: 'JAVA24' })).rejects.toThrow('already used')

    expect((await list()).map((c) => c.code).sort()).toEqual(['JAVA24', 'SECOND'])
    expect(await logRows()).toHaveLength(2)
  })

  it.each(['XX', 'ZZ', 'EU', 'BU', 'Kenya'])('refuses the country %s', async (country) => {
    await expect(save({ country })).rejects.toThrow()
    expect(await db.select().from(contests)).toEqual([])
  })

  it('refuses a contest that is not there', async () => {
    await expect(save({ id: 99 })).rejects.toThrow('No such challenge')
    expect(await logRows()).toEqual([])
  })

  it('writes each save to the audit log with before and after', async () => {
    const { id } = await save()
    await save({ id, city: 'Mombasa' })

    const [created, edited] = await logRows()
    expect(created).toMatchObject({
      adminId: 'owner',
      action: 'contest.create',
      target: `contest ${id}`,
      before: null,
      after: { code: 'JAVA24', city: 'Nairobi' },
    })
    expect(edited).toMatchObject({
      action: 'contest.edit',
      target: `contest ${id}`,
      before: { city: 'Nairobi' },
      after: { city: 'Mombasa' },
    })
  })
})

describe('the partner logo', () => {
  const upload = (id: number, bytes: Buffer = png) =>
    adminActions.uploadContestLogo(
      db,
      owner,
      { id, contentType: 'image/png', data: bytes.toString('base64') },
      store,
    )

  it('is stored, served, audited, and replaced by the next upload', async () => {
    const { id } = await save()
    await upload(id)
    const first = (await list())[0]!.logoKey!
    expect(await serveContestLogo(db, store, id)).toEqual({
      bytes: new Uint8Array(png),
      contentType: 'image/png',
    })

    await upload(id)
    const second = (await list())[0]!.logoKey!
    expect(second).not.toBe(first)
    expect(await store.get(first)).toBeNull()

    const rows = await logRows()
    expect(rows).toHaveLength(3)
    expect(rows[2]).toMatchObject({
      action: 'contest.logo',
      target: `contest ${id}`,
      before: { logoKey: first },
      after: { logoKey: second },
    })
  })

  it('survives an edit of the contest', async () => {
    const { id } = await save()
    await upload(id)
    await save({ id, city: 'Mombasa' })

    expect((await list())[0]!.logoKey).not.toBeNull()
  })

  it('is refused when the file is not what it says', async () => {
    const { id } = await save()
    await expect(upload(id, Buffer.from('<svg/>'))).rejects.toThrow('That file is not a image/png')
    expect((await list())[0]!.logoKey).toBeNull()
  })

  it('is refused for a contest that is not there', async () => {
    await expect(upload(99)).rejects.toThrow('No such challenge')
  })

  it('is none for a contest without one', async () => {
    const { id } = await save()
    expect(await serveContestLogo(db, store, id)).toBeNull()
    expect(await serveContestLogo(db, store, 99)).toBeNull()
  })
})
