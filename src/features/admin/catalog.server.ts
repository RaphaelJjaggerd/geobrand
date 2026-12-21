// The Entries list and the Categories screen (PRD §3.9). Reads and audited changes.
import { and, asc, count, eq, ilike, isNull, max, sql, type SQL } from 'drizzle-orm'

import { checkLocation } from '~/core/location'
import { initialsOf } from '~/core/initials'
import { categories, entries } from '~/shared/db/schema'

import { serverGeo } from './geo.server'
import { audited, literal, requireAdmin, type AdminCaller, type Db } from './guard.server'
import {
  ENTRIES_PAGE_SIZE,
  categoryAdd,
  categoryOrder,
  categoryRename,
  entriesFilter,
  entryId,
  entrySave,
  entryStatus,
  type EntriesFilter,
  type EntrySave,
} from './inputs'

const slugOf = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')

const refusal = (what: string, country: string, found: string | null) =>
  found === null
    ? `${what} is not on land on the map`
    : `${what} is in ${found} on the map, not ${country}`

const categoryList = (db: Db) =>
  db
    .select({
      id: categories.id,
      name: categories.name,
      slug: categories.slug,
      sortOrder: categories.sortOrder,
    })
    .from(categories)
    .orderBy(asc(categories.sortOrder), asc(categories.id))

const distinct = async (db: Db, column: typeof entries.label | typeof entries.country) =>
  (await db.selectDistinct({ value: column }).from(entries).orderBy(asc(column))).map(
    (row) => row.value,
  )

/**
 * Parses an entry to save and checks each place on the map: the region comes from `hit`,
 * and a point at sea or in another country is refused (PRD §3.3). Throws the refusal.
 */
export function checkedEntry(input: EntrySave, now: Date) {
  const e = parsedEntry(input)
  const geo = serverGeo()

  const base = checkLocation(geo, e.lat, e.lon, e.country)
  if (!base.ok) throw new Error(refusal('The place', e.country, base.found))
  let origin: { region: string } | null = null
  if (e.originCountry !== undefined) {
    const check = checkLocation(geo, e.originLat!, e.originLon!, e.originCountry)
    if (!check.ok) throw new Error(refusal('The founding place', e.originCountry, check.found))
    origin = check
  }

  const values = {
    ...entryFields(e),
    region: base.region,
    originRegion: origin?.region ?? null,
    // the admin has just looked at it
    checkedAt: now.toISOString().slice(0, 10),
  }
  return { e, values, base, origin }
}

export const parsedEntry = (input: EntrySave) => entrySave.parse(input)

/** The columns an admin gives: everything but the map's regions and the check date. */
export const entryFields = (e: ReturnType<typeof parsedEntry>) => ({
  name: e.name,
  initials: e.initials ?? (initialsOf(e.name) || e.name.slice(0, 2).toUpperCase()),
  kind: e.kind,
  label: e.label,
  category: e.category,
  tier: e.tier,
  year: e.year,
  city: e.city,
  lat: e.lat,
  lon: e.lon,
  country: e.country,
  originCity: e.originCity ?? null,
  originLat: e.originLat ?? null,
  originLon: e.originLon ?? null,
  originCountry: e.originCountry ?? null,
  domain: e.domain ?? null,
  notes: e.notes ?? null,
  fact: e.fact ?? null,
})

/**
 * What a save does to the fact's two marks. A fact the admin changed is theirs: it loses the
 * Wikipedia link a fetched one carried. A fact they removed stays removed: the fill skips it.
 */
export const factMarks = (fact: string | null) => ({
  factSource: sql`case when ${entries.fact} is not distinct from ${fact} then ${entries.factSource} else null end`,
  // only ever set: a fact written later is safe from the fill because it is not empty
  ...(!fact && { factCleared: sql`${entries.factCleared} or coalesce(${entries.fact}, '') <> ''` }),
})

// one entry as the audit log keeps it: dates as ISO strings
export const entryState = async (db: Db, id: number) => {
  const [row] = await db.select().from(entries).where(eq(entries.id, id))
  return row
    ? { ...row, createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString() }
    : null
}

export const catalogActions = {
  /** One entry for the editor (none for a new one), with the choices its fields offer. */
  async entry(db: Db, caller: AdminCaller, input: { id?: number } = {}) {
    requireAdmin(caller)
    const { id } = entryId.parse(input)
    const entry = id === undefined ? null : await entryState(db, id)
    if (id !== undefined && !entry) throw new Error('No such entry')
    return {
      entry,
      choices: {
        categories: await categoryList(db),
        labels: await distinct(db, entries.label),
        countries: await distinct(db, entries.country),
      },
    }
  },

  /**
   * Creates an entry (no `id`) or saves one. Each place is checked on the map: the
   * region comes from `hit`, and a point at sea or in another country is refused (PRD §3.3).
   * A new entry is live; saving never changes the status.
   */
  async saveEntry(db: Db, caller: AdminCaller, input: EntrySave) {
    requireAdmin(caller)
    const { e, values, base, origin } = checkedEntry(input, caller.now)

    let saved = e.id ?? 0
    return audited(db, caller, {
      action: e.id === undefined ? 'entry.create' : 'entry.update',
      get target() {
        return `entry ${saved}`
      },
      read: async (tx) => (await entryState(tx, saved)) ?? null,
      write: async (tx) => {
        const [category] = await tx
          .select({ id: categories.id })
          .from(categories)
          .where(eq(categories.slug, e.category))
        if (!category) throw new Error('No such category')
        if (e.id === undefined) {
          const [row] = await tx.insert(entries).values(values).returning({ id: entries.id })
          saved = row!.id
        } else {
          const changed = await tx
            .update(entries)
            .set({ ...values, ...factMarks(values.fact) })
            .where(eq(entries.id, e.id))
            .returning({ id: entries.id })
          if (changed.length === 0) throw new Error('No such entry')
        }
        return { id: saved, region: base.region, originRegion: origin?.region ?? null }
      },
    })
  },

  /** Makes an entry live, hides it, or sends it to review. Hidden and review entries leave the auto-fills. */
  async setEntryStatus(
    db: Db,
    caller: AdminCaller,
    input: { id: number; status: 'live' | 'review' | 'hidden' },
  ) {
    requireAdmin(caller)
    const { id, status } = entryStatus.parse(input)
    return audited(db, caller, {
      action: 'entry.status',
      target: `entry ${id}`,
      read: async (tx) => {
        const [row] = await tx
          .select({ id: entries.id, status: entries.status })
          .from(entries)
          .where(eq(entries.id, id))
        return row ?? null
      },
      write: async (tx) => {
        const changed = await tx
          .update(entries)
          .set({ status })
          .where(eq(entries.id, id))
          .returning({ id: entries.id })
        if (changed.length === 0) throw new Error('No such entry')
      },
    })
  },

  /** One page of entries matching every filter given, with the choices the filters offer. */
  async entries(db: Db, caller: AdminCaller, input: EntriesFilter = {}) {
    requireAdmin(caller)
    const f = entriesFilter.parse(input)
    const where: (SQL | undefined)[] = [
      f.search ? ilike(entries.name, `%${literal(f.search)}%`) : undefined,
      f.kind ? eq(entries.kind, f.kind) : undefined,
      f.category ? eq(entries.category, f.category) : undefined,
      f.label ? eq(entries.label, f.label) : undefined,
      f.tier ? eq(entries.tier, f.tier) : undefined,
      f.country ? eq(entries.country, f.country) : undefined,
      f.status ? eq(entries.status, f.status) : undefined,
      f.noLogo
        ? and(eq(entries.kind, 'brand'), isNull(entries.logoKey), isNull(entries.domain))
        : undefined,
    ]
    const filter = and(...where)

    const [{ total } = { total: 0 }] = await db
      .select({ total: count() })
      .from(entries)
      .where(filter)
    const rows = await db
      .select({
        id: entries.id,
        name: entries.name,
        kind: entries.kind,
        label: entries.label,
        category: entries.category,
        tier: entries.tier,
        city: entries.city,
        country: entries.country,
        region: entries.region,
        status: entries.status,
      })
      .from(entries)
      .where(filter)
      .orderBy(asc(entries.name), asc(entries.id))
      .limit(ENTRIES_PAGE_SIZE)
      .offset((f.page - 1) * ENTRIES_PAGE_SIZE)

    return {
      rows,
      total,
      page: f.page,
      pageSize: ENTRIES_PAGE_SIZE,
      choices: {
        categories: await categoryList(db),
        labels: await distinct(db, entries.label),
        countries: await distinct(db, entries.country),
      },
    }
  },

  /** The categories in order, each with how many entries hold it. */
  async categories(db: Db, caller: AdminCaller) {
    requireAdmin(caller)
    const counts = await db
      .select({ slug: entries.category, entries: count() })
      .from(entries)
      .groupBy(entries.category)
    const held = new Map(counts.map((row) => [row.slug, row.entries]))
    return (await categoryList(db)).map((row) => ({ ...row, entries: held.get(row.slug) ?? 0 }))
  },

  async addCategory(db: Db, caller: AdminCaller, input: { name: string }) {
    requireAdmin(caller)
    const { name } = categoryAdd.parse(input)
    const slug = slugOf(name)
    if (!slug) throw new Error('The name needs a letter or a number')
    let added = 0
    return audited(db, caller, {
      action: 'category.add',
      get target() {
        return `category ${added}`
      },
      read: categoryList,
      write: async (tx) => {
        const [{ top } = { top: null }] = await tx
          .select({ top: max(categories.sortOrder) })
          .from(categories)
        const taken = await tx
          .select({ id: categories.id, name: categories.name })
          .from(categories)
          .where(eq(categories.slug, slug))
        if (taken.length > 0) {
          throw new Error(
            `The short name "${slug}" is already used by the category "${taken[0]!.name}"`,
          )
        }
        const [row] = await tx
          .insert(categories)
          .values({ name, slug, sortOrder: (top ?? 0) + 1 })
          .returning({ id: categories.id })
        added = row!.id
      },
    })
  },

  /** Renames a category. The slug stays, so its entries stay in it (PRD §3.3). */
  async renameCategory(db: Db, caller: AdminCaller, input: { id: number; name: string }) {
    requireAdmin(caller)
    const { id, name } = categoryRename.parse(input)
    return audited(db, caller, {
      action: 'category.rename',
      target: `category ${id}`,
      read: categoryList,
      write: async (tx) => {
        const changed = await tx
          .update(categories)
          .set({ name })
          .where(eq(categories.id, id))
          .returning({ id: categories.id })
        if (changed.length === 0) throw new Error('No such category')
      },
    })
  },

  /** Sets the order from a list of every category id, first to last. */
  async orderCategories(db: Db, caller: AdminCaller, input: { ids: number[] }) {
    requireAdmin(caller)
    const { ids } = categoryOrder.parse(input)
    return audited(db, caller, {
      action: 'category.order',
      target: 'categories',
      read: categoryList,
      write: async (tx) => {
        const known = (await tx.select({ id: categories.id }).from(categories)).map((r) => r.id)
        if (ids.length !== known.length || !known.every((id) => ids.includes(id)))
          throw new Error('The order must list every category once')
        for (const [index, id] of ids.entries())
          await tx
            .update(categories)
            .set({ sortOrder: index + 1 })
            .where(eq(categories.id, id))
      },
    })
  },
}
