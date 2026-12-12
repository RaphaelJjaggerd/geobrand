// The rooms service (PRD §3.8): a WebSocket server. A browser connects with the token the app
// signed for it; the service opens the room by fetching it from the app, seats the player and tells
// everyone in the room who is there.
import { createServer, type Server } from 'node:http'

import { WebSocket, WebSocketServer } from 'ws'

import { readToken } from '../src/core/rooms-signing.ts'
import { loadGeo } from '../src/shared/geo/engine/load-file.ts'
import type { App } from './app.ts'
import { Lobby } from './lobby.ts'

/** The close codes a browser is sent. */
export const CLOSE = { badToken: 4001, noRoom: 4004, replaced: 4009 } as const

type Live = { lobby: Lobby; sockets: Map<string, WebSocket> }

export function createService(options: { secret: string; app: App; mapDir?: string }): Server {
  const { secret, app } = options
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
          const live = { lobby: new Lobby(info.id, info.code, info.size), sockets: new Map() }
          rooms.set(id, live)
          return live
        })
        .finally(() => opening.delete(id))
      opening.set(id, pending)
    }
    return pending
  }

  const tell = (live: Live) => {
    const state = live.lobby.state()
    // each browser is also told which seat is its own
    for (const [user, socket] of live.sockets) socket.send(JSON.stringify({ ...state, you: user }))
  }

  const http = createServer((request, response) => {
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
        // one connection a seat: a second one takes it over
        sockets.get(token.user)?.close(CLOSE.replaced, 'Joined from elsewhere')
        sockets.set(token.user, socket)
        lobby.join(token.user, token.nickname, token.role === 'host')
        tell(live)

        let left = false
        let leaving = false
        const handle = async (text: string) => {
          let message: unknown
          try {
            message = JSON.parse(text)
          } catch {
            return
          }
          if (typeof message !== 'object' || message === null || !('type' in message)) return
          if (message.type !== 'leave' || leaving) return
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
          socket.close(1000, 'Left')
        }
        handler = handle
        for (const text of queue.splice(0)) await handle(text)

        socket.on('close', () => {
          // a connection that was taken over leaves the seat to its new one
          if (left || sockets.get(token.user) !== socket) return
          sockets.delete(token.user)
          lobby.drop(token.user)
          tell(live)
        })
      })
      .catch((failure) => {
        console.error(failure)
        socket.close(1011, 'The room could not be opened')
      })
  })

  http.on('close', () => wss.close())
  return http
}
