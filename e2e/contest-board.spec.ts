// The contest day board (PRD §3.15), end to end: the public page shows today's board, counted
// by the contest country's date, with an extra hint at 0 and a disqualified player left off.
import { expect, test } from '@playwright/test'
import postgres from 'postgres'

import { kenyaURL } from '../playwright.config'

test.use({ baseURL: kenyaURL })

const code = 'E2EBOARD'

test.beforeEach(async () => {
  const db = postgres(process.env.DATABASE_URL!, { max: 1 })
  try {
    await db`delete from contests where code = ${code}`
    await db`delete from "user" where id like 'board-%'`
    const nairobi = db`(now() at time zone 'Africa/Nairobi')::date`
    const [contest] = await db`insert into contests (code, partner_name, prize, country, city,
      first_day, last_day, winners_per_day, claim_days, terms)
      values (${code}, 'Board Cafe', 'A voucher', 'KE', 'Nairobi', ${nairobi}::date - 1,
      ${nairobi}::date + 30, 2, 14, 'Entry is free.') returning id`
    const [round] = await db`select id, entry_ids from rounds
      where date = (now() at time zone 'Africa/Nairobi')::date`
    // ann 1000 and 500, one extra hint on the second: 1000 on the board; bob 700; cat is out
    const players = [
      { id: 'board-ann', nick: 'Ann', points: [1000, 500], hinted: [true, true], out: false },
      { id: 'board-bob', nick: 'Bob', points: [700], hinted: [false], out: false },
      { id: 'board-cat', nick: 'Cat', points: [900], hinted: [false], out: true },
    ]
    for (const p of players) {
      await db`insert into "user" (id, name, nickname, email, email_verified)
        values (${p.id}, ${p.nick}, ${p.nick}, ${p.id + '@example.com'}, true)`
      await db`insert into contest_members (contest_id, user_id, created_at, disqualified_at)
        values (${contest!.id}, ${p.id}, now() - interval '2 days',
        ${p.out ? db`now()` : null})`
      const [play] = await db`insert into plays (user_id, round_id, mode, started_at, finished_at,
        total, client_date)
        values (${p.id}, ${round!.id}, 'daily', now() - interval '1 minute', now(),
        ${p.points.reduce((a, b) => a + b, 0)}, (now() at time zone 'Africa/Nairobi')::date)
        returning id`
      for (const [idx, points] of p.points.entries()) {
        await db`insert into guesses (play_id, user_id, entry_id, idx, shown_at, guessed_at, points,
          hinted)
          values (${play!.id}, ${p.id}, ${round!.entry_ids[0]}, ${idx}, now(), now(), ${points},
          ${p.hinted[idx]!})`
      }
    }
  } finally {
    await db.end()
  }
})

test('the contest page shows today’s board: the extra hint counts 0, the disqualified player is off', async ({
  page,
}) => {
  await page.goto(`/contest/${code}`)
  const board = page.getByRole('list', { name: 'Contest board' })
  await expect(board.getByRole('listitem')).toHaveText(['1. Ann1,000', '2. Bob700'])
})
