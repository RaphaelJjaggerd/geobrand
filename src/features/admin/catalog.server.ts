// The Entries list and the Categories screen (PRD §3.9). Reads and audited changes.
import { and, asc, count, eq, ilike, isNull, max, type SQL } from 'drizzle-orm'

import { categories, entries } from '~/shared/db/schema'

import { audited, requireAdmin, type AdminCaller, type Db } from './guard.server'
import {
  ENTRIES_PAGE_SIZE,
  categoryAdd,
  categoryOrder,
  categoryRename,
  entriesFilter,
  type EntriesFilter,
} from './inputs'

const slugOf = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')

// `%` and `_` in a search are letters, not wildcards
const literal = (text: string) => text.replace(/[\\%_]/g, (c) => `\\${c}`)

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

export const catalogActions = {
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
    return audited(db, caller, {
      action: 'category.add',
      target: `category ${slug}`,
      read: categoryList,
      write: async (tx) => {
        const [{ top } = { top: null }] = await tx
          .select({ top: max(categories.sortOrder) })
          .from(categories)
        const taken = await tx
          .select({ id: categories.id })
          .from(categories)
          .where(eq(categories.slug, slug))
        if (taken.length > 0) throw new Error('That category already exists')
        await tx.insert(categories).values({ name, slug, sortOrder: (top ?? 0) + 1 })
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
