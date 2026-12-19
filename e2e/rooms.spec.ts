// Create, join and the lobby (PRD §3.8), through the screens: a guest is asked to sign in to start
// a room, a signed-in player starts one, a second browser joins it by its code or its invite link and
// the two meet in the lobby.
import { expect, test } from '@playwright/test'
import postgres from 'postgres'

import { makePlus } from './make-plus'
import { invalidSearchShowsNormalState } from './invalid-search'
import { dropPin, lockButton } from './pin'
import { playRoomGame, roomOfTwo } from './room-of-two'
import { signInAsOwner } from './sign-in-as-owner'
import { setFlagAsOwner } from './set-flag'
import { open, sheet, signInByLink } from './sign-in-by-link'

test.describe('with rooms on', () => {
  test.beforeEach(async ({ browser }, testInfo) => {
    await setFlagAsOwner(browser, testInfo, 'Rooms', true)
  })
  // every later spec on the smoke database runs with rooms as they found them
  test.afterEach(async ({ browser }, testInfo) => {
    await setFlagAsOwner(browser, testInfo, 'Rooms', false)
  })

  test('a guest who taps Start a room is asked to sign in, and says why', async ({ page }) => {
    await open(page)
    await page.getByRole('button', { name: 'Play friends' }).click()
    await page.getByRole('button', { name: 'Start a room' }).click()
    await expect(sheet(page).getByTestId('sign-in-reason')).toHaveText(
      'Hosting a room needs a free account. Friends can join without one.',
    )
  })

  test('the rooms page wears the Play friends button yellow: page, Start a room and Join', async ({
    page,
  }) => {
    await open(page)
    const colour = (locator: ReturnType<typeof page.locator>) =>
      locator.evaluate((el) => getComputedStyle(el).backgroundColor)
    const friends = page.getByRole('button', { name: 'Play friends' })
    const yellow = await colour(friends)
    await friends.click()
    await expect(page).toHaveURL(/\/rooms$/)
    // Start a room is mist until the room info loads: wait for the yellow, which retries
    await expect(page.getByRole('button', { name: 'Start a room' })).toHaveCSS(
      'background-color',
      yellow,
    )
    expect(await colour(page.getByRole('button', { name: 'Join' }))).toBe(yellow)
    expect(await colour(page.getByTestId('rooms-page'))).toBe(yellow)
  })

  test('a signed-in player starts a room and a second browser joins it by code', async ({
    page,
    request,
    browser,
  }, testInfo) => {
    await open(page)
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    await signInByLink(page, request, `host-${testInfo.project.name}@example.com`)

    const yellow = await page
      .getByRole('button', { name: 'Play friends' })
      .evaluate((el) => getComputedStyle(el).backgroundColor)
    await page.getByRole('button', { name: 'Play friends' }).click()
    await expect(page).toHaveURL(/\/rooms$/)
    await page.getByRole('button', { name: 'Start a room' }).click()
    const code = await page.getByTestId('room-code').innerText()
    expect(code).toMatch(/^[A-Z]+-\d\d$/)

    const friend = await browser.newContext({ ...testInfo.project.use })
    try {
      const other = await friend.newPage()
      await open(other)
      await other.getByRole('button', { name: 'Play friends' }).click()
      await other.getByLabel('Room code').fill(code.toLowerCase())
      await other.getByLabel('Your nickname').fill('Bea')
      await other.getByRole('button', { name: 'Join' }).click()
      await expect(other.getByTestId('room-code')).toHaveText(code)

      // the two meet in the lobby, each seeing both, the host marked
      for (const view of [page, other]) {
        const players = view.getByTestId('players').getByRole('listitem')
        await expect(players).toHaveCount(2)
        await expect(players.first()).toContainText('Host')
        await expect(players.nth(1)).toContainText('Bea')
        await expect(players.nth(1)).toContainText('Ready')
      }

      // the lobby wears the same yellow: the host's Start the game, own row and pill
      await expect(page.getByRole('button', { name: 'Start the game' })).toHaveCSS(
        'background-color',
        yellow,
      )
      const own = page.getByTestId('players').getByRole('listitem').first()
      await expect(own.locator('div').first()).toHaveCSS('background-color', yellow)
      await expect(own.getByText('Host', { exact: true })).toHaveCSS('background-color', yellow)

      // the invite link opens the join with the code filled in
      await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
      await page.getByRole('button', { name: 'Copy invite link' }).click()
      await expect(page.getByRole('status')).toHaveText('Invite link copied')
      const link = await page.evaluate(() => navigator.clipboard.readText())
      expect(link).toMatch(/\/rooms\?join=/)
      const third = await friend.newPage()
      await third.goto(link)
      await expect(third.getByLabel('Room code')).toHaveValue(code)

      // Bea leaves, and the host sees the seat go
      await other.getByRole('button', { name: 'Leave' }).click()
      await expect(page.getByTestId('players').getByRole('listitem')).toHaveCount(1)

      // a code no room has is said so, and the view stays
      await other.goto('/rooms')
      await other.getByLabel('Room code').fill('NONE-00')
      await other.getByLabel('Your nickname').fill('Bea')
      await other.getByRole('button', { name: 'Join' }).click()
      await expect(other.getByRole('alert')).toHaveText('There is no room with that code')
    } finally {
      await friend.close()
    }
  })

  test('a player whose connection drops is back in the same seat without doing anything', async ({
    page,
    request,
    browser,
  }, testInfo) => {
    // each connection Bea's browser opens to the rooms service, so one can be cut from the server's side
    const connections: { close: () => void }[] = []
    const { friend, close } = await roomOfTwo(
      { page, request, browser },
      testInfo,
      `drop-${testInfo.project.name}@example.com`,
      undefined,
      async (bea) => {
        await bea.routeWebSocket(/:3200\//, (socket) => {
          connections.push(socket.connectToServer())
        })
      },
    )
    try {
      const bea = page.getByTestId('players').getByRole('listitem').nth(1)
      await expect(bea).toContainText('Ready')
      expect(connections).toHaveLength(1)
      connections.at(0)?.close()
      // the host sees the seat go away, then come back: the same one, not a second seat
      await expect(bea).toContainText('Away')
      await expect(bea).toContainText('Ready')
      await expect(page.getByTestId('players').getByRole('listitem')).toHaveCount(2)
      expect(connections).toHaveLength(2)
      await expect(friend.getByTestId('players').getByRole('listitem')).toHaveCount(2)
    } finally {
      await close()
    }
  })

  test('a player whose network stays down is told the connection was lost, not that the room is closed', async ({
    page,
    request,
    browser,
  }, testInfo) => {
    // Bea's first connection reaches the service; every later one is refused at once, as a dead network would
    const connections: { close: () => void }[] = []
    let refused = 0
    const { friend, close } = await roomOfTwo(
      { page, request, browser },
      testInfo,
      `lost-${testInfo.project.name}@example.com`,
      undefined,
      async (bea) => {
        // a fake clock, so the retry waits (1 s growing to 5 s, ten tries) pass in the test at once
        await bea.clock.install()
        await bea.routeWebSocket(/:3200\//, (socket) => {
          if (connections.length === 0) connections.push(socket.connectToServer())
          else {
            refused += 1
            socket.close()
          }
        })
      },
    )
    try {
      await expect(page.getByTestId('players').getByRole('listitem').nth(1)).toContainText('Ready')
      connections.at(0)?.close()
      await expect(page.getByTestId('players').getByRole('listitem').nth(1)).toContainText('Away')
      // the close reaches the browser a moment after the host sees the seat go away: pass time until it has
      await expect(async () => {
        await friend.clock.runFor(60_000)
        await expect(
          friend.getByText('The connection was lost. Reload the page to rejoin.'),
        ).toBeVisible({ timeout: 500 })
      }).toPass()
      await expect(friend.getByText('This room is no longer open here.')).toHaveCount(0)
      // the ten tries were made, then it stopped
      expect(refused).toBe(10)
    } finally {
      await close()
    }
  })
})

test.describe('a game in a room', () => {
  test.beforeEach(async ({ browser }, testInfo) => {
    await setFlagAsOwner(browser, testInfo, 'Rooms', true)
  })
  test.afterEach(async ({ browser }, testInfo) => {
    await setFlagAsOwner(browser, testInfo, 'Rooms', false)
  })

  test('two browsers play one entry through the room screen and see both on the scoreboard', async ({
    page,
    request,
    browser,
  }, testInfo) => {
    const { friend, close } = await roomOfTwo(
      { page, request, browser },
      testInfo,
      `game-${testInfo.project.name}@example.com`,
    )
    try {
      // only the host has the button, and it is on once a second player is in
      await expect(friend.getByRole('button', { name: 'Start the game' })).toHaveCount(0)
      await page.getByRole('button', { name: 'Start the game' }).click()

      // the same entry, at the same time
      await expect(page.getByTestId('entry-name')).not.toBeEmpty()
      const name = await page.getByTestId('entry-name').innerText()
      await expect(friend.getByTestId('entry-name')).toHaveText(name)

      await dropPin(page)
      // somewhere else on the globe, so the two pins are different km from the answer
      await dropPin(friend, [
        { dx: 50, dy: 0 },
        { dx: -50, dy: 0 },
        { dx: 0, dy: 50 },
        { dx: 0, dy: -50 },
        { dx: 0, dy: 0 },
      ])
      await lockButton(page).click()
      // the other has not locked: the first waits
      await expect(page.getByText('Locked in. Waiting for the others.')).toBeVisible()
      await lockButton(friend).click()

      for (const view of [page, friend]) {
        const board = view.getByTestId('scoreboard').getByRole('listitem')
        await expect(board).toHaveCount(2)
        await expect(board.filter({ hasText: 'Bea' })).toHaveCount(1)
        await expect(view.locator('[data-testid=scoreboard] [data-you]')).toHaveCount(1)
        await expect(view.getByTestId('points')).toBeVisible()
        // both pins reached the service: each row shows its km, not No pin
        await expect(view.getByTestId('board-km')).toHaveText([/^[\d,]+ km$/, /^[\d,]+ km$/])
      }
      // and the two browsers read the same board
      const rows = (view: typeof page) =>
        view.getByTestId('scoreboard').getByRole('listitem').allInnerTexts()
      expect(await rows(friend)).toEqual(await rows(page))
    } finally {
      await close()
    }
  })

  test('two browsers finish a room, see the same standings and play again', async ({
    page,
    request,
    browser,
  }, testInfo) => {
    test.setTimeout(120_000)
    const { friend, close } = await roomOfTwo(
      { page, request, browser },
      testInfo,
      `standings-${testInfo.project.name}@example.com`,
    )
    try {
      await playRoomGame(page, friend)
      for (const view of [page, friend])
        await view.getByRole('button', { name: 'See the standings' }).click()

      // each browser sees both players with a place and a total, and the same standings
      const rows = async (view: typeof page) =>
        (await view.getByTestId('standings-rows').getByRole('listitem').allInnerTexts()).map(
          (text) => text.replace(' (you)', '').replace(/\s+/g, ' '),
        )
      for (const view of [page, friend]) {
        await expect(view.getByTestId('standings-rows').getByRole('listitem')).toHaveCount(2)
        await expect(view.getByTestId('results-title')).toHaveText(
          /^You (won the room!|came 2nd of 2)$/,
        )
        await expect(view.getByTestId('standings-rows').getByText('(you)')).toHaveCount(1)
        // your own five rows are there, and the total is the one your standings row shows
        await expect(
          view.getByRole('list', { name: 'Your answers' }).getByRole('listitem'),
        ).toHaveCount(5)
        const mine = view.locator('[data-testid=standings-rows] [data-you] b')
        await expect(view.getByTestId('results-total')).toContainText(
          (await mine.innerText()).trim(),
        )
      }
      expect(await rows(friend)).toEqual(await rows(page))
      expect((await rows(page)).join()).toMatch(/Bea/)
      expect((await rows(page))[0]).toMatch(/^1 /)

      // only the host plays again; the new game starts with both on the first entry
      await expect(page.getByRole('button', { name: 'Play again' })).toBeVisible()
      await expect(friend.getByRole('button', { name: 'Play again' })).toHaveCount(0)
      await page.getByRole('button', { name: 'Play again' }).click()
      for (const view of [page, friend]) {
        await expect(view.getByTestId('entry-name')).not.toBeEmpty()
        await expect(view.getByTestId('score-chip')).toHaveText('0')
      }
    } finally {
      await close()
    }
  })
})

test.describe('room rules', () => {
  test.beforeEach(async ({ browser }, testInfo) => {
    await setFlagAsOwner(browser, testInfo, 'Rooms', true)
  })
  test.afterEach(async ({ browser }, testInfo) => {
    await setFlagAsOwner(browser, testInfo, 'Rooms', false)
  })

  test('the owner closes a live room from the Admin Rooms screen and its players are disconnected', async ({
    page,
    request,
    browser,
  }, testInfo) => {
    const { friend, close } = await roomOfTwo(
      { page, request, browser },
      testInfo,
      `closed-by-admin-${testInfo.project.name}@example.com`,
    )
    const code = await page.getByTestId('room-code').innerText()
    const context = await browser.newContext({ ...testInfo.project.use })
    try {
      const admin = await context.newPage()
      await signInAsOwner(admin, context.request)
      await admin.getByRole('link', { name: 'Rooms', exact: true }).click()
      const row = admin
        .getByRole('listitem')
        .filter({ has: admin.getByRole('heading', { name: code }) })
      await expect(row).toContainText('2 connected of 2')
      await row.getByRole('button', { name: 'Close room' }).click()
      await expect(admin.getByRole('status')).toContainText(
        `Room ${code} closed and its players disconnected`,
      )
      await expect(row).toHaveCount(0)
      for (const view of [page, friend])
        await expect(view.getByText('This room is no longer open here.')).toBeVisible()
    } finally {
      await context.close()
      await close()
    }
  })

  test('a free host sees the size and the round choice locked to Plus', async ({
    page,
    request,
  }, testInfo) => {
    await open(page)
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    await signInByLink(page, request, `free-${testInfo.project.name}@example.com`)
    await page.getByRole('button', { name: 'Play friends' }).click()
    await expect(page.getByLabel(/^Players/)).toBeDisabled()
    await expect(page.getByLabel(/^Round/)).toBeDisabled()
    await expect(page.getByLabel(/^Round/)).toContainText("Today's mix")
    await expect(page.getByText('(your choice with Plus)')).toBeVisible()
    await expect(page.getByText('(more with Plus)')).toBeVisible()
  })

  test("a Plus host picks a category and the room's entries are in it", async ({
    page,
    request,
    browser,
  }, testInfo) => {
    let slug = ''
    const { close } = await roomOfTwo(
      { page, request, browser },
      testInfo,
      `plus-${testInfo.project.name}@example.com`,
      async (host) => {
        await makePlus(host)
        // the screen reads what it may offer when it opens
        await host.reload()
        await expect(host.getByLabel(/^Round/)).toBeEnabled()
        await expect(host.getByLabel(/^Players/)).toBeEnabled()
        await host.getByLabel(/^Round/).selectOption('category')
        const option = host.getByLabel('Category', { exact: true }).locator('option').nth(1)
        slug = (await option.getAttribute('value')) ?? ''
        await host.getByLabel('Category', { exact: true }).selectOption(slug)
      },
    )
    try {
      expect(slug).not.toBe('')
      await page.getByRole('button', { name: 'Start the game' }).click()
      await expect(page.getByTestId('entry-name')).not.toBeEmpty()
      const name = await page.getByTestId('entry-name').innerText()
      const db = postgres(process.env.DATABASE_URL!, { max: 1 })
      try {
        const rows = await db`select category from entries where name = ${name}`
        expect(rows.map((row) => row.category)).toContain(slug)
      } finally {
        await db.end()
      }
    } finally {
      await close()
    }
  })

  test('a Plus host starts a places room and two browsers play it', async ({
    page,
    request,
    browser,
  }, testInfo) => {
    const { friend, close } = await roomOfTwo(
      { page, request, browser },
      testInfo,
      `places-${testInfo.project.name}@example.com`,
      async (host) => {
        await makePlus(host)
        await host.reload()
        await host.getByLabel(/^Round/).selectOption('places')
      },
    )
    try {
      await page.getByRole('button', { name: 'Start the game' }).click()
      for (const view of [page, friend]) {
        await expect(view.getByTestId('entry-name')).not.toBeEmpty()
        // the first place of a places round is a country
        await expect(view.getByText('Pin this country')).toBeVisible()
      }
      expect(await page.getByTestId('entry-name').innerText()).toBe(
        await friend.getByTestId('entry-name').innerText(),
      )
      // both pin the country and lock, and the reveal lists both players
      await dropPin(page)
      await dropPin(friend)
      await lockButton(page).click()
      await lockButton(friend).click()
      for (const view of [page, friend])
        await expect(view.getByTestId('scoreboard').getByRole('listitem')).toHaveCount(2)
      // the other four places are played to the standings
      for (let idx = 1; idx < 5; idx++) {
        await expect(page.getByTestId('scoreboard')).toBeHidden()
        await dropPin(page)
        await dropPin(friend)
        await lockButton(page).click()
        await lockButton(friend).click()
        await expect(page.getByTestId('scoreboard')).toBeVisible()
        await expect(friend.getByTestId('scoreboard')).toBeVisible()
      }
      await page.getByRole('button', { name: 'See the standings' }).click()
      await expect(page.getByTestId('standings-rows').getByRole('listitem')).toHaveCount(2)
    } finally {
      await close()
    }
  })
})

test('with rooms off, Play friends says they are not open yet', async ({ page }) => {
  await open(page)
  await page.getByRole('button', { name: 'Play friends' }).click()
  await expect(page.getByText('Rooms are not open yet.')).toBeVisible()
})

invalidSearchShowsNormalState('/rooms', {
  search: 'join=123',
  shows: (page) => page.getByRole('heading', { level: 1, name: 'Play friends' }),
})
