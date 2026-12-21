// The contest day board (PRD §3.15), end to end: the public page shows today's board, counted
// by the contest country's date, with an extra hint at 0 and a disqualified player left off.
import { expect, test } from '@playwright/test'

import { kenyaURL } from '../playwright.config'
import { contestFixture, nairobiDay } from '../tests/setup/contest-fixture'

test.use({ baseURL: kenyaURL })

const code = 'E2EBOARD'
const fx = contestFixture(process.env.DATABASE_URL!)

test.beforeEach(async () => {
  const today = nairobiDay()
  const contest = await fx.contest({
    code,
    partnerName: 'Board Cafe',
    prize: 'A voucher',
    firstDay: nairobiDay(-1),
    lastDay: nairobiDay(30),
  })
  const { roundId, entryId } = await fx.roundOn(today)
  // ann 1000 and 500, one extra hint on the second: 1000 on the board; bob 700; cat is out
  const players = [
    { id: 'board-ann', nick: 'Ann', points: [1000, 500], hinted: [true, true], out: false },
    { id: 'board-bob', nick: 'Bob', points: [700], hinted: [false], out: false },
    { id: 'board-cat', nick: 'Cat', points: [900], hinted: [false], out: true },
  ]
  for (const p of players) {
    await fx.user(p.id, { nickname: p.nick })
    await fx.join(contest, p.id, {
      at: new Date(Date.now() - 2 * 86_400_000),
      out: p.out ? { at: new Date(), reason: 'out' } : undefined,
    })
    await fx.play({
      userId: p.id,
      roundId,
      entryId,
      clientDate: today,
      started: new Date(Date.now() - 60_000),
      finished: new Date(),
      rows: p.points.map((points, i) => ({ points, hinted: p.hinted[i] })),
    })
  }
})

test.afterEach(() => fx.remove())
test.afterAll(() => fx.end())

test('the contest page shows today’s board: the extra hint counts 0, the disqualified player is off', async ({
  page,
}) => {
  await page.goto(`/challenge/${code}`)
  const board = page.getByRole('list', { name: 'Challenge board' })
  await expect(board.getByRole('listitem')).toHaveText(['1Ann1,000', '2Bob700'])
})
