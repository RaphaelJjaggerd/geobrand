// The rooms service (PRD §3.8): lobby over a real WebSocket against a fake app, and the image's
// layout: the bundle run from a folder holding only what the Dockerfile copies in.
import { execSync, spawn, type ChildProcess } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'
import { WebSocket } from 'ws'

import { signToken } from '../src/core/rooms-signing.ts'
import type { App, RoomInfo } from '../rooms/app.ts'
import { createService } from '../rooms/service.ts'

const secret = 'test-secret'
const room: RoomInfo = { id: 5, code: 'LIME-42', mode: 'brands', size: 4, timerSeconds: 30 }

const opened: { close(): void }[] = []
afterEach(() => {
  for (const thing of opened.splice(0)) thing.close()
})

function start(app: Partial<App> = {}) {
  const left: string[] = []
  const service = createService({
    secret,
    app: {
      fetchRoom: async (id) => (id === room.id ? room : null),
      postLeave: async (_id, user) => void left.push(user),
      ...app,
    },
  })
  opened.push(service)
  return new Promise<{ url: string; left: string[] }>((resolve) =>
    service.listen(0, () =>
      resolve({ url: `ws://127.0.0.1:${(service.address() as AddressInfo).port}`, left }),
    ),
  )
}

const token = (user: string, nickname: string, role: 'host' | 'player', roomId = room.id) =>
  signToken({ room: roomId, user, nickname, role }, secret)

type Names = { nickname: string; connected: boolean }[]

/** A client that keeps what the service last said and the code it was closed with. */
function connect(url: string, token: string) {
  const ws = new WebSocket(`${url}?token=${encodeURIComponent(token)}`)
  opened.push({ close: () => ws.terminate() })
  const client = {
    ws,
    players: [] as Names,
    you: '',
    code: 0,
    lobby: new Promise<void>(() => {}),
    closed: new Promise<number>((resolve) =>
      ws.on('close', (code) => resolve((client.code = code))),
    ),
    until: (check: (players: Names) => boolean) =>
      new Promise<Names>((resolve, reject) => {
        const timer = setTimeout(
          () => reject(new Error(`never saw it; last saw ${JSON.stringify(client.players)}`)),
          3000,
        )
        const look = () => {
          if (!check(client.players)) return false
          clearTimeout(timer)
          resolve(client.players)
          return true
        }
        if (!look()) ws.on('message', () => look())
      }),
  }
  ws.on('message', (data) => {
    const message = JSON.parse(data.toString())
    client.players = message.players
    client.you = message.you
  })
  return client
}

describe('the lobby', () => {
  it('shows two browsers the same players, the host marked', async () => {
    const { url } = await start()
    const host = connect(url, token('u1', 'Ann', 'host'))
    await host.until((players) => players.length === 1)
    const friend = connect(url, token('u2', 'Bea', 'player'))
    const seen = await friend.until((players) => players.length === 2)
    expect(seen).toMatchObject([
      { nickname: 'Ann', host: true },
      { nickname: 'Bea', host: false },
    ])
    expect(await host.until((players) => players.length === 2)).toEqual(seen)
  })

  it('tells each browser which seat is its own', async () => {
    const { url } = await start()
    const host = connect(url, token('u1', 'Ann', 'host'))
    const friend = connect(url, token('u2', 'Bea', 'player'))
    await friend.until((players) => players.length === 2)
    await host.until((players) => players.length === 2)
    expect([host.you, friend.you]).toEqual(['u1', 'u2'])
  })

  it('keeps the seat of a dropped connection, and gives it back to the same player', async () => {
    const { url } = await start()
    const host = connect(url, token('u1', 'Ann', 'host'))
    const friend = connect(url, token('u2', 'Bea', 'player'))
    await friend.until((players) => players.length === 2)
    friend.ws.close()
    expect(await host.until((players) => players.some((p) => !p.connected))).toMatchObject([
      { connected: true },
      { nickname: 'Bea', connected: false },
    ])
    const back = connect(url, token('u2', 'Bea', 'player'))
    expect(
      await back.until((players) => players.length === 2 && players.every((p) => p.connected)),
    ).toHaveLength(2)
  })

  it('frees the seat of a player who leaves, through the app', async () => {
    const { url, left } = await start()
    const host = connect(url, token('u1', 'Ann', 'host'))
    const friend = connect(url, token('u2', 'Bea', 'player'))
    await friend.until((players) => players.length === 2)
    friend.ws.send(JSON.stringify({ type: 'leave' }))
    expect(await host.until((players) => players.length === 1)).toMatchObject([{ nickname: 'Ann' }])
    expect(left).toEqual(['u2'])
  })

  it('refuses a token it did not sign, and a room the app does not have', async () => {
    const { url } = await start()
    const forged = signToken({ room: 5, user: 'u9', nickname: 'Eve', role: 'host' }, 'other')
    expect(await connect(url, forged).closed).toBe(4001)
    expect(await connect(url, token('u1', 'Ann', 'host', 99)).closed).toBe(4004)
  })

  it('lets a second connection take over a seat', async () => {
    const { url } = await start()
    const first = connect(url, token('u1', 'Ann', 'host'))
    await first.until((players) => players.length === 1)
    const second = connect(url, token('u1', 'Ann', 'host'))
    expect(await first.closed).toBe(4009)
    expect(
      await second.until((players) => players.length === 1 && players[0]?.connected === true),
    ).toHaveLength(1)
  })
})

describe('the image', () => {
  it('holds the map: the bundle run beside only the files the Dockerfile copies in loads it', async () => {
    const dockerfile = readFileSync('rooms/Dockerfile', 'utf8')
    expect(dockerfile).toContain('ENV MAP_DIR=public/map')
    expect(dockerfile).toContain('COPY --from=build /app/public/map ./public/map')
    expect(dockerfile).toContain('COPY --from=build /app/rooms/dist/rooms.mjs ./rooms.mjs')

    const dir = mkdtempSync(join(tmpdir(), 'rooms-image-'))
    let child: ChildProcess | undefined
    try {
      execSync('pnpm rooms:build', { stdio: 'pipe' })
      cpSync('rooms/dist/rooms.mjs', join(dir, 'rooms.mjs'))
      cpSync('public/map', join(dir, 'public/map'), { recursive: true })
      child = spawn(process.execPath, ['rooms.mjs'], {
        cwd: dir,
        env: {
          PATH: process.env.PATH,
          ROOMS_SECRET: secret,
          APP_URL: 'http://127.0.0.1:1',
          PORT: '3290',
          MAP_DIR: 'public/map',
        },
      })
      let health: { ok: boolean; map: string | null } | null = null
      for (let attempt = 0; attempt < 50 && !health; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 100))
        health = await fetch('http://127.0.0.1:3290/health')
          .then((response) => response.json() as Promise<{ ok: boolean; map: string | null }>)
          .catch(() => null)
      }
      expect(health).toMatchObject({ ok: true, map: expect.any(String) })
    } finally {
      if (child && child.exitCode === null) {
        const exited = new Promise((resolve) => child!.on('exit', resolve))
        child.kill()
        await exited
      }
      rmSync(dir, { recursive: true, force: true })
    }
  }, 60_000)
})
