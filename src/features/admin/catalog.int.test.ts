import { eq, sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import { createDb } from '~/shared/db/client'
import { auditLog, categories, entries, user } from '~/shared/db/schema'
import { databaseUrl } from '~/shared/db/url'

import { adminActions, type AdminCaller } from './admin.server'
import { ENTRIES_PAGE_SIZE } from './inputs'

const db = createDb(databaseUrl())
afterAll(() => db.$client.end())

const owner: AdminCaller = { userId: 'owner', role: 'admin', now: new Date('2026-03-10T12:00:00Z') }

type Seed = Partial<typeof entries.$inferInsert> & { name: string }
const entry = (seed: Seed): typeof entries.$inferInsert => ({
  initials: seed.name.slice(0, 2).toUpperCase(),
  kind: 'brand',
  label: 'Soft drinks',
  category: 'food',
  tier: 2,
  year: 1990,
  city: 'Nairobi',
  lat: -1.29,
  lon: 36.82,
  country: 'Kenya',
  region: 'Nairobi',
  ...seed,
})

beforeEach(async () => {
  await db.execute(sql`truncate audit_log, entries, categories restart identity cascade`)
  await db.delete(user)
  await db.insert(user).values({ id: 'owner', name: 'O', email: 'o@example.com', role: 'admin' })
  await db.insert(categories).values([
    { name: 'Food', slug: 'food', sortOrder: 1 },
    { name: 'Sport', slug: 'sport', sortOrder: 2 },
    { name: 'Cars', slug: 'cars', sortOrder: 3 },
  ])
})

const names = async (filter: Parameters<typeof adminActions.entries>[2]) =>
  (await adminActions.entries(db, owner, filter)).rows.map((row) => row.name)

describe('the entries list', () => {
  beforeEach(async () => {
    await db.insert(entries).values([
      entry({
        name: 'Eliud Kipchoge',
        kind: 'athlete',
        category: 'sport',
        label: 'Athletics',
        tier: 1,
      }),
      entry({
        name: 'Wilson Kipsang',
        kind: 'athlete',
        category: 'sport',
        label: 'Athletics',
        tier: 2,
      }),
      entry({ name: 'Kenya Airways', tier: 1, category: 'cars', label: 'Airlines' }),
      entry({ name: 'Safaricom', tier: 1, domain: 'safaricom.co.ke', status: 'review' }),
      entry({
        name: 'Nike',
        tier: 1,
        country: 'United States',
        region: 'Oregon',
        city: 'Beaverton',
        status: 'hidden',
      }),
      entry({
        name: 'Mo Farah',
        kind: 'athlete',
        category: 'sport',
        tier: 1,
        country: 'United Kingdom',
      }),
    ])
  })

  it('filters to tier 1 athletes in Kenya, each filter narrowing the last', async () => {
    expect(await names({ tier: 1 })).toEqual([
      'Eliud Kipchoge',
      'Kenya Airways',
      'Mo Farah',
      'Nike',
      'Safaricom',
    ])
    expect(await names({ tier: 1, kind: 'athlete' })).toEqual(['Eliud Kipchoge', 'Mo Farah'])
    expect(await names({ tier: 1, kind: 'athlete', country: 'Kenya' })).toEqual(['Eliud Kipchoge'])
    // a tier 2 athlete in Kenya and a tier 1 brand in Kenya are each left out above
    expect(await names({ kind: 'athlete', country: 'Kenya' })).toEqual([
      'Eliud Kipchoge',
      'Wilson Kipsang',
    ])
  })

  it('combines search, category, label and status with the others', async () => {
    expect(await names({ search: 'kip' })).toEqual(['Eliud Kipchoge', 'Wilson Kipsang'])
    expect(await names({ search: 'KIP', category: 'sport', tier: 2 })).toEqual(['Wilson Kipsang'])
    expect(await names({ label: 'Airlines', status: 'live' })).toEqual(['Kenya Airways'])
    expect(await names({ status: 'review' })).toEqual(['Safaricom'])
    expect(await names({ status: 'hidden', country: 'Kenya' })).toEqual([])
  })

  it('reads a percent sign in a search as a letter', async () => {
    expect(await names({ search: '%' })).toEqual([])
    expect(await names({ search: 'K_n' })).toEqual([])
  })

  it('finds brands that have neither an uploaded logo nor a domain', async () => {
    await db.update(entries).set({ logoKey: 'logos/nike.png' }).where(eq(entries.name, 'Nike'))

    // Safaricom has a domain, Nike a logo, and athletes never carry one
    expect(await names({ noLogo: true })).toEqual(['Kenya Airways'])
  })

  it('treats a blank filter as no filter and a numeric search as text', async () => {
    expect(await names({ country: '', kind: '' as never, tier: '' as never })).toHaveLength(6)
    await db.update(entries).set({ name: '7 Up' }).where(eq(entries.name, 'Nike'))
    expect(await names({ search: 7 as never })).toEqual(['7 Up'])
  })

  it('counts every match and returns one page of them', async () => {
    await db
      .insert(entries)
      .values(
        Array.from({ length: ENTRIES_PAGE_SIZE }, (_, i) =>
          entry({ name: `Extra ${String(i).padStart(2, '0')}` }),
        ),
      )

    const first = await adminActions.entries(db, owner, { page: 1 })
    const second = await adminActions.entries(db, owner, { page: 2 })

    expect(first.total).toBe(ENTRIES_PAGE_SIZE + 6)
    expect(first.rows).toHaveLength(ENTRIES_PAGE_SIZE)
    expect(second.rows).toHaveLength(6)
    expect(new Set([...first.rows, ...second.rows].map((row) => row.id)).size).toBe(
      ENTRIES_PAGE_SIZE + 6,
    )
  })

  it('offers the categories, labels and countries the entries use', async () => {
    const { choices } = await adminActions.entries(db, owner, {})

    expect(choices.categories.map((c) => c.slug)).toEqual(['food', 'sport', 'cars'])
    expect(choices.labels).toEqual(['Airlines', 'Athletics', 'Soft drinks'])
    expect(choices.countries).toEqual(['Kenya', 'United Kingdom', 'United States'])
  })
})

describe('the categories', () => {
  const slugs = async () => (await adminActions.categories(db, owner)).map((c) => c.slug)

  it('lists them in order with the number of entries each holds', async () => {
    await db
      .insert(entries)
      .values([entry({ name: 'A' }), entry({ name: 'B' }), entry({ name: 'C', category: 'cars' })])

    expect(await adminActions.categories(db, owner)).toMatchObject([
      { slug: 'food', entries: 2 },
      { slug: 'sport', entries: 0 },
      { slug: 'cars', entries: 1 },
    ])
  })

  it('keeps a rename, and its entries stay in the category', async () => {
    await db.insert(entries).values(entry({ name: 'A', category: 'sport' }))
    const [sport] = (await adminActions.categories(db, owner)).filter((c) => c.slug === 'sport')

    await adminActions.renameCategory(db, owner, { id: sport!.id, name: '  Sports  ' })

    expect(await adminActions.categories(db, owner)).toMatchObject([
      { name: 'Food' },
      { name: 'Sports', slug: 'sport', entries: 1 },
      { name: 'Cars' },
    ])
    expect(await names({ category: 'sport' })).toEqual(['A'])
  })

  it('keeps a new order', async () => {
    const [food, sport, cars] = await adminActions.categories(db, owner)

    await adminActions.orderCategories(db, owner, { ids: [cars!.id, food!.id, sport!.id] })

    expect(await slugs()).toEqual(['cars', 'food', 'sport'])
  })

  it('refuses an order that leaves one out, repeats one or names a stranger', async () => {
    const [food, sport, cars] = await adminActions.categories(db, owner)
    const bad = [
      [food!.id, sport!.id],
      [food!.id, food!.id, sport!.id],
      [food!.id, sport!.id, 999],
      [food!.id, sport!.id, cars!.id, cars!.id],
    ]

    for (const ids of bad)
      await expect(adminActions.orderCategories(db, owner, { ids })).rejects.toThrow(
        'The order must list every category once',
      )
    expect(await slugs()).toEqual(['food', 'sport', 'cars'])
  })

  it('adds a category last, and refuses a name that is already there', async () => {
    await adminActions.addCategory(db, owner, { name: 'Fashion & Style' })

    expect(await adminActions.categories(db, owner)).toMatchObject([
      {},
      {},
      {},
      { name: 'Fashion & Style', slug: 'fashion-style', sortOrder: 4 },
    ])
    await expect(adminActions.addCategory(db, owner, { name: 'food' })).rejects.toThrow(
      'The short name "food" is already used by the category "Food"',
    )
    // a renamed category keeps its slug, and the refusal names that clash
    const [food] = await adminActions.categories(db, owner)
    await adminActions.renameCategory(db, owner, { id: food!.id, name: 'Eating' })
    await expect(adminActions.addCategory(db, owner, { name: 'Food' })).rejects.toThrow(
      'is already used by the category "Eating"',
    )
    await expect(adminActions.addCategory(db, owner, { name: '!!!' })).rejects.toThrow(
      'The name needs a letter or a number',
    )
    await expect(adminActions.renameCategory(db, owner, { id: 999, name: 'X' })).rejects.toThrow(
      'No such category',
    )
    expect(await slugs()).toHaveLength(4)
  })

  it('writes the state before and after for each change', async () => {
    const [food] = await adminActions.categories(db, owner)
    await adminActions.renameCategory(db, owner, { id: food!.id, name: 'Eating' })
    await adminActions.orderCategories(db, owner, {
      ids: (await adminActions.categories(db, owner)).map((c) => c.id).reverse(),
    })
    await adminActions.addCategory(db, owner, { name: 'Travel' })

    const rows = await db.select().from(auditLog).orderBy(auditLog.id)
    expect(rows.map((r) => r.action)).toEqual(['category.rename', 'category.order', 'category.add'])
    expect(rows[0]).toMatchObject({
      adminId: 'owner',
      target: `category ${food!.id}`,
      before: [{ name: 'Food' }, {}, {}],
      after: [{ name: 'Eating' }, {}, {}],
    })
    expect(rows[1]!.before).not.toEqual(rows[1]!.after)
    // an add is logged by id, like a rename, with the new row only in `after`
    const added = (await adminActions.categories(db, owner)).find((c) => c.slug === 'travel')
    expect(rows[2]).toMatchObject({ target: `category ${added!.id}` })
    expect(rows[2]!.before).toHaveLength(3)
    expect(rows[2]!.after).toHaveLength(4)
  })
})
