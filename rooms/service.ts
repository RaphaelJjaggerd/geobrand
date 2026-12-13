// The rooms service (PRD §3.8): a WebSocket server. A browser connects with the token the app
// signed for it; the service opens the room by fetching it from the app, seats the player and tells
// everyone in the room who is there.
import { createServer, type Server } from 'node:http'

import { WebSocket, WebSocketServer } from 'ws'

import {
  clientMessage,
  type EntryMessage,
  type RevealMessage,
  type StandingsMessage,
} from '../src/core/rooms-wire.ts'
import { readToken, validCall } from '../src/core/rooms-signing.ts'
import { loadGeo } from '../src/shared/geo/engine/load-file.ts'
import type { App } from './app.ts'
import { Game } from './game.ts'
import { Lobby } from './lobby.ts'

/** The close codes a browser is sent. */
export const CLOSE = {
  badToken: 4001,
  noRoom: 4004,
  replaced: 4009,
  full: 4005,
  closed: 4010,
} as const

type Live = {
  lobby: Lobby
  sockets: Map<string, WebSocket>
  timerMs: number
  game: Game | null
  /** Runs while nobody is connected; at its end the room closes. */
  empty: NodeJS.Timeout | null
}

export function createService(options: {
  secret: string
  app: App
  mapDir?: string
  /** How long a reveal stays before the next entry; tests shorten it. */
  revealMs?: number
  /** The clock the game reads; tests move it. */
  now?: () => number
  /** How long a room may stand empty before it closes; tests shorten it. */
  emptyMs?: number
  /** How long a host's seat may be away before the role passes on; tests shorten it. */
  awayMs?: number
}): Server {
  const { secret, app } = options
  const revealMs = options.revealMs ?? 8000
  const now = options.now ?? Date.now
  const emptyMs = options.emptyMs ?? 30 * 60_000
  // longer than the browser's retries (about 40 s), so a short drop never moves the role
  const awayMs = options.awayMs ?? 60_000
  // loaded at start, so an image without the map fails at once, not at the first score
  const geo = loadGeo(options.mapDir)
  const mapCheck = geo.hit(51.5, -0.12)?.c ?? null

  const rooms = new Map<number, Live>()
  const opening = new Map<number, Promise<Live | null>>()

  const open = (id: number) => {
    const known = rooms.get(id)
    if (known) return Promise.resolve(known)
    let pending = opening.get(id)
    if (!pending) {
      pending = app
        .fetchRoom(id)
        .then((info) => {
          if (!info) return null
          const live: Live = {
            lobby: new Lobby(info.id, info.code, info.size),
            sockets: new Map(),
            timerMs: info.timerSeconds * 1000,
            game: null,
            empty: null,
          }
          rooms.set(id, live)
          return live
        })
        .finally(() => opening.delete(id))
      opening.set(id, pending)
    }
    return pending
  }

  /** Starts the empty-room clock when nobody is connected, stops it when someone is. */
  const watch = (live: Live) => {
    if (live.lobby.live > 0) {
      if (live.empty) clearTimeout(live.empty)
      live.empty = null
      return
    }
    if (live.empty) return
    live.empty = setTimeout(() => {
      live.empty = null
      if (live.lobby.live > 0) return
      app
        .postClosed(live.lobby.id)
        .then(() => {
          live.game?.stop()
          rooms.delete(live.lobby.id)
        })
        .catch(console.error)
    }, emptyMs)
  }

  /** Drops a room: its players are disconnected, its game and clock stopped. False when it is not held. */
  const closeRoom = (id: number) => {
    const live = rooms.get(id)
    if (!live) return false
    rooms.delete(id)
    if (live.empty) clearTimeout(live.empty)
    live.empty = null
    live.game?.stop()
    const sockets = [...live.sockets.values()]
    // emptied first, so a closing socket is not taken for a dropped player
    live.sockets.clear()
    for (const socket of sockets) socket.close(CLOSE.closed, 'Closed')
    return true
  }

  const tell = (live: Live) => {
    const state = live.lobby.state()
    // each browser is also told which seat is its own
    for (const [user, socket] of live.sockets) socket.send(JSON.stringify({ ...state, you: user }))
  }

  const sendTo = (
    live: Live,
    to: string[],
    message: EntryMessage | RevealMessage | StandingsMessage,
  ) => {
    for (const user of to) live.sockets.get(user)?.send(JSON.stringify(message))
  }

  /** The host starts a game: two players at least, none running, the round fetched from the app. */
  const start = async (live: Live, user: string) => {
    const { lobby } = live
    const refuse = (text: string) =>
      live.sockets.get(user)?.send(JSON.stringify({ type: 'notice', text }))
    if (!lobby.seat(user)?.host) return refuse('Only the host can start the game')
    if (lobby.playing) return refuse('A game is already running')
    const players = lobby.seated.filter((seat) => seat.connected)
    if (players.length < 2) return refuse('A game needs at least 2 players')
    // held first, so two starts at once make one game
    lobby.playing = true
    let entries
    try {
      entries = await app.fetchRound(lobby.id)
    } catch (failure) {
      lobby.playing = false
      refuse('The game could not start. Try again.')
      throw failure
    }
    live.game = new Game({
      entries,
      players: players.map(({ id, nickname }) => ({ id, nickname })),
      map: geo,
      timerMs: live.timerMs,
      revealMs,
      now,
      send: (to, message) => sendTo(live, to, message),
      connected: (id) => lobby.seat(id)?.connected === true,
      onEnd: (standings) => {
        live.game = null
        lobby.playing = false
        tell(live)
        // the result is the app's to keep; the game is over for the players whatever it answers
        app.postResult(lobby.id, standings).catch(console.error)
      },
    })
    tell(live)
    live.game.start()
  }

  const http = createServer((request, response) => {
    const address = request.url ?? '/'
    if (address === '/admin/rooms' || address.startsWith('/admin/close?')) {
      const method = address === '/admin/rooms' ? 'GET' : 'POST'
      const signed =
        request.method === method &&
        validCall(
          secret,
          {
            method,
            address,
            time: request.headers['x-rooms-time']?.toString() ?? null,
            signature: request.headers['x-rooms-signature']?.toString() ?? null,
          },
          new Date(),
        )
      if (!signed) {
        response.statusCode = 401
        response.end()
        return
      }
      if (method === 'GET') {
        response.setHeader('content-type', 'application/json')
        response.end(
          JSON.stringify({
            rooms: [...rooms.values()].map((live) => ({
              id: live.lobby.id,
              code: live.lobby.code,
              players: live.lobby.seated.map(({ nickname, connected }) => ({
                nickname,
                connected,
              })),
              // the lobby's host: the role passes on (§3.8), which the app's row does not follow
              host: live.lobby.seated.find((seat) => seat.host)?.nickname ?? null,
              playing: live.lobby.playing,
            })),
          }),
        )
        return
      }
      const id = Number(new URL(address, 'http://rooms').searchParams.get('id'))
      response.statusCode = Number.isInteger(id) && closeRoom(id) ? 204 : 404
      response.end()
      return
    }
    if (request.url === '/health') {
      response.setHeader('content-type', 'application/json')
      response.end(JSON.stringify({ ok: true, map: mapCheck, rooms: rooms.size }))
      return
    }
    response.statusCode = 404
    response.end()
  })

  const wss = new WebSocketServer({ server: http })
  wss.on('connection', (socket, request) => {
    // the first message is not read before the room is open, so hold them until then
    const token = readToken(
      new URL(request.url ?? '/', 'http://rooms').searchParams.get('token') ?? '',
      secret,
    )
    if (!token) return socket.close(CLOSE.badToken, 'Bad token')
    const queue: string[] = []
    let handler: ((text: string) => Promise<void>) | null = null
    socket.on('message', (data) => {
      const text = data.toString()
      if (handler) void handler(text).catch(console.error)
      else queue.push(text)
    })

    open(token.room)
      .then(async (live) => {
        if (!live) return socket.close(CLOSE.noRoom, 'No such room')
        // dropped while the room was being fetched: no seat for a dead connection
        if (socket.readyState !== WebSocket.OPEN) return
        const { lobby, sockets } = live
        // a token is not a seat: a new player needs room, whatever the token says
        if (!lobby.has(token.user) && !lobby.hasRoom)
          return socket.close(CLOSE.full, 'Room is full')
        // one connection a seat: a second one takes it over
        sockets.get(token.user)?.close(CLOSE.replaced, 'Joined from elsewhere')
        sockets.set(token.user, socket)
        lobby.join(token.user, token.nickname, token.role === 'host')
        // a host who has been away too long and nobody was there to take over from
        lobby.handOn(now(), awayMs)
        tell(live)
        watch(live)
        // someone who comes back to a running game is shown where it is
        const back = live.game?.snapshot(token.user)
        if (back) socket.send(JSON.stringify(back))
        live.game?.check()

        let left = false
        let leaving = false
        const handle = async (text: string) => {
          let message: unknown
          try {
            message = JSON.parse(text)
          } catch {
            return
          }
          const parsed = clientMessage.safeParse(message)
          if (!parsed.success) return
          const asked = parsed.data
          if (asked.type === 'start') return start(live, token.user)
          if (asked.type === 'lock') {
            const { lat, lon } = asked
            const pin = lat !== undefined && lon !== undefined ? { lat, lon } : null
            return live.game?.lock(token.user, asked.idx, pin)
          }
          if (leaving) return
          leaving = true
          try {
            await app.postLeave(token.room, token.user)
          } catch (failure) {
            // the seat stays, so the player is not shown as gone; another leave may try again
            leaving = false
            throw failure
          }
          left = true
          lobby.leave(token.user)
          if (sockets.get(token.user) === socket) sockets.delete(token.user)
          tell(live)
          watch(live)
          live.game?.check()
          socket.close(1000, 'Left')
        }
        socket.on('close', () => {
          // a connection that was taken over leaves the seat to its new one
          if (left || sockets.get(token.user) !== socket) return
          sockets.delete(token.user)
          lobby.drop(token.user, now())
          // a host who does not come back passes the role on; the browser's retries take about 40 s
          setTimeout(() => {
            if (rooms.get(lobby.id) === live && lobby.handOn(now(), awayMs)) tell(live)
          }, awayMs).unref()
          tell(live)
          watch(live)
          live.game?.check()
        })
        handler = handle
        for (const text of queue.splice(0)) await handle(text)
      })
      .catch((failure) => {
        console.error(failure)
        socket.close(1011, 'The room could not be opened')
      })
  })

  http.on('close', () => {
    for (const live of rooms.values()) {
      live.game?.stop()
      if (live.empty) clearTimeout(live.empty)
    }
    wss.close()
  })
  return http
}
