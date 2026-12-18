// One fixture for the contest tests, integration and end to end (10.0b): a contest, its members,
// finished daily plays and a settled day. It uses plain SQL on its own connection, so both kinds
// of test can import it, and `remove()` deletes exactly the rows it made (and the accounts it was
// told about), so a spec leaves nothing for the next one or for the screenshots.
import postgres from 'postgres'

export type ContestInput = {
  code?: string
  partnerName?: string
  prize?: string
  country?: string
  city?: string
  firstDay: string
  lastDay: string
  winnersPerDay?: number
  claimDays?: number
  terms?: string
}

/** One guess of a play: its points, whether it used an extra hint or a granted ad hint. */
export type Row = { points: number; hinted?: boolean; ad?: boolean }

/** The calendar day in the contest country's (Nairobi's) time zone, `offset` days from today. */
export function nairobiDay(offset = 0, now = new Date()) {
  const at = new Date(now.getTime() + offset * 86_400_000)
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Nairobi' }).format(at)
}

export function contestFixture(url: string) {
  const sql = postgres(url, { max: 1, onnotice: () => {} })
  const contestIds: number[] = []
  const codes: string[] = []
  const userIds = new Set<string>()
  const emails = new Set<string>()
  const roundIds: number[] = []
  const entryIds: number[] = []
  const categorySlugs: string[] = []
  let entry: number | undefined

  /** The fixture's one entry, made on first use, which every round it makes holds. */
  async function theEntry() {
    if (entry) return entry
    const slug = 'fixture-cars'
    await sql`insert into categories (name, slug, sort_order) values ('Fixture cars', ${slug}, 0)
      on conflict do nothing`
    categorySlugs.push(slug)
    const [made] = await sql`insert into entries (name, initials, kind, label, category, tier, year,
      city, lat, lon, country, region)
      values ('Fiat', 'F', 'brand', 'Cars', ${slug}, 1, 1899, 'Turin', 45.07, 7.68, 'Italy', 'Turin')
      returning id`
    entry = made!.id as number
    entryIds.push(entry)
    return entry
  }

  const api = {
    sql,

    async contest(o: ContestInput) {
      const code = o.code ?? 'JAVA24'
      await sql`delete from contests where code = ${code}`
      const [made] = await sql`insert into contests (code, partner_name, prize, country, city,
        first_day, last_day, winners_per_day, claim_days, terms)
        values (${code}, ${o.partnerName ?? 'Java House'}, ${o.prize ?? 'A coffee voucher'},
        ${o.country ?? 'KE'}, ${o.city ?? 'Nairobi'}, ${o.firstDay}, ${o.lastDay},
        ${o.winnersPerDay ?? 2}, ${o.claimDays ?? 14}, ${o.terms ?? 'Entry is free.'})
        returning id`
      contestIds.push(made!.id as number)
      return made!.id as number
    },

    /** A contest code the code under test may create: `remove()` deletes it if it exists. */
    expectCode(code: string) {
      codes.push(code)
    },

    /** A contest the app made (through a form): tracked, so `remove()` deletes it. */
    async adopt(code: string) {
      const [found] = await sql`select id from contests where code = ${code}`
      contestIds.push(found!.id as number)
      return found!.id as number
    },

    /** An account, with the email `<id>@example.com` unless given. */
    async user(
      id: string,
      o: {
        role?: string
        email?: string
        nickname?: string
        verified?: boolean
        guest?: boolean
        banned?: boolean
        banExpires?: Date
      } = {},
    ) {
      await sql`delete from "user" where id = ${id}`
      await sql`insert into "user" (id, name, nickname, email, email_verified, role, is_anonymous,
        banned, ban_expires)
        values (${id}, ${id}, ${o.nickname ?? id}, ${o.email ?? `${id}@example.com`}, ${o.verified ?? true},
        ${o.role ?? 'user'}, ${o.guest ?? false}, ${o.banned ?? false}, ${o.banExpires ?? null})`
      userIds.add(id)
      return id
    },

    /**
     * An address the app will sign up itself (a sign-in link in a browser test): any account
     * with it is deleted now and again at `remove()`.
     */
    async signUpEmail(email: string) {
      await sql`delete from "user" where email = ${email}`
      emails.add(email)
      return email
    },

    /** The account with this address, or none yet. */
    async userIdOf(email: string) {
      const [found] = await sql`select id from "user" where email = ${email}`
      return found?.id as string | undefined
    },

    /** A round on `date` holding the fixture's entry. */
    async round(date: string, number = 1) {
      const entryId = await theEntry()
      const [made] = await sql`insert into rounds (date, number, entry_ids, source)
        values (${date}, ${number}, ${[entryId]}, 'auto') returning id`
      roundIds.push(made!.id as number)
      return { roundId: made!.id as number, entryId }
    },

    /** A round the database already holds (the seeded one); it is not removed. */
    async roundOn(date: string) {
      const [found] = await sql`select id, entry_ids from rounds where date = ${date}`
      return { roundId: found!.id as number, entryId: (found!.entry_ids as number[])[0]! }
    },

    async join(
      contestId: number,
      userId: string,
      o: { at?: Date | string; out?: { at: Date; reason: string } } = {},
    ) {
      const at = new Date(o.at ?? '2026-04-03T06:00:00Z')
      await sql`insert into contest_members (contest_id, user_id, created_at, disqualified_at,
        disqualified_reason)
        values (${contestId}, ${userId}, ${at}, ${o.out?.at ?? null}, ${o.out?.reason ?? null})
        on conflict do nothing`
    },

    /** A daily play of the round with one guess per row; `finished: false` leaves it unranked. */
    async play(o: {
      userId: string
      roundId: number
      entryId: number
      rows: Row[]
      clientDate: string
      started?: Date | string
      finished?: Date | string | false
    }) {
      const started = new Date(o.started ?? '2026-04-03T08:00:00Z')
      const finished = o.finished === false ? null : new Date(o.finished ?? '2026-04-03T08:05:00Z')
      const total = o.rows.reduce((a, r) => a + r.points, 0)
      const [made] = await sql`insert into plays (user_id, round_id, mode, started_at, finished_at,
        total, client_date)
        values (${o.userId}, ${o.roundId}, 'daily', ${started}, ${finished}, ${total}, ${o.clientDate})
        returning id`
      for (const [idx, r] of o.rows.entries()) {
        await sql`insert into guesses (play_id, user_id, entry_id, idx, shown_at, guessed_at, points,
          hinted, ad_granted_at)
          values (${made!.id}, ${o.userId}, ${o.entryId}, ${idx}, ${started},
          ${finished ? started : null}, ${finished ? r.points : null}, ${!!r.hinted},
          ${r.ad ? started : null})`
      }
      return made!.id as number
    },

    /** A settled day with its winners, in place order; the prize text is each winner's own. */
    async settle(
      contestId: number,
      day: string,
      winners: { userId: string; total: number; prize?: string }[],
    ) {
      await sql`insert into contest_days (contest_id, day) values (${contestId}, ${day})`
      for (const [i, w] of winners.entries()) {
        await sql`insert into contest_winners (contest_id, day, place, user_id, total, prize)
          values (${contestId}, ${day}, ${i + 1}, ${w.userId}, ${w.total}, ${w.prize ?? null})`
      }
    },

    /** Deletes what this fixture made, and what the code under test wrote about it. */
    async remove() {
      const ids = [...userIds]
      const byEmail = [...emails]
      const accounts = [
        ...ids,
        ...(byEmail.length
          ? (await sql`select id from "user" where email in ${sql(byEmail)}`).map(
              (r) => r.id as string,
            )
          : []),
      ]
      if (accounts.length) {
        await sql`delete from audit_log where admin_id in ${sql(accounts)}`
        await sql`delete from plays where user_id in ${sql(accounts)}`
      }
      if (roundIds.length) await sql`delete from plays where round_id in ${sql(roundIds)}`
      for (const id of contestIds)
        await sql`delete from audit_log where target = ${`contest ${id}`}`
      if (codes.length) await sql`delete from contests where code in ${sql(codes)}`
      if (contestIds.length) await sql`delete from contests where id in ${sql(contestIds)}`
      if (accounts.length) await sql`delete from "user" where id in ${sql(accounts)}`
      if (roundIds.length) await sql`delete from rounds where id in ${sql(roundIds)}`
      if (entryIds.length) await sql`delete from entries where id in ${sql(entryIds)}`
      if (categorySlugs.length)
        await sql`delete from categories where slug in ${sql(categorySlugs)}`
      codes.length =
        contestIds.length =
        roundIds.length =
        entryIds.length =
        categorySlugs.length =
          0
      userIds.clear()
      emails.clear()
      entry = undefined
    },

    async end() {
      await sql.end()
    },
  }
  return api
}
