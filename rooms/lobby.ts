// A room's players in memory (PRD §3.8). A dropped connection keeps its seat, shown as away;
// only a leave takes the seat away. The game itself is in game.ts.

import type { LobbyState, Seat } from '../src/core/rooms-wire.ts'

export class Lobby {
  private seats = new Map<string, Seat>()
  /** When each away seat's connection dropped. */
  private awaySince = new Map<string, number>()
  /** Whether a seat has ever joined with the host token (the room's creator). */
  private tokenSeen = false
  /** A game is running. */
  playing = false

  constructor(
    readonly id: number,
    readonly code: string,
    readonly size: number,
  ) {}

  /** The player takes their seat, or comes back to the one they had. */
  join(id: string, nickname: string, host: boolean) {
    const had = this.seats.get(id)
    // The first host token the lobby ever sees takes the role from whoever holds it, because until
    // then the role was held only for want of a host. After that a seat keeps what it has: a seat
    // handed the role keeps it, and a host whose role was handed on does not take it back.
    const firstToken = host && !this.tokenSeen
    if (host) this.tokenSeen = true
    if (firstToken) for (const other of this.seats.values()) other.host = false
    const hosted = firstToken || (had ? had.host : false)
    this.seats.set(id, { id, nickname, host: hosted, connected: true })
    this.awaySince.delete(id)
    // A lobby with no host (everyone left, then someone joined) gives the role by the one rule.
    if (!this.hasHost) {
      const next = this.nextHost()
      if (next) next.host = true
    }
  }

  /** A dropped connection: the seat stays, with the time it went away. */
  drop(id: string, at: number) {
    const seat = this.seats.get(id)
    if (!seat) return
    seat.connected = false
    this.awaySince.set(id, at)
  }

  private get hasHost() {
    return [...this.seats.values()].some((seat) => seat.host)
  }

  /**
   * A host away for `afterMs` or more passes the role to the first connected seat (a host who
   * closed the tab never comes back to leave). Returns whether the role moved.
   */
  handOn(at: number, afterMs: number) {
    const host = [...this.seats.values()].find((seat) => seat.host)
    if (!host || host.connected) return false
    const since = this.awaySince.get(host.id)
    if (since === undefined || at - since < afterMs) return false
    const next = this.nextHost()
    if (!next?.connected) return false
    host.host = false
    next.host = true
    return true
  }

  /**
   * The one rule for who hosts next (§3.8): the first connected seat in the order they sat; the
   * first seat only when nobody is connected.
   */
  private nextHost() {
    const seats = [...this.seats.values()]
    return seats.find((seat) => seat.connected) ?? seats[0]
  }

  /** A player who left for good. */
  leave(id: string) {
    const was = this.seats.get(id)
    this.seats.delete(id)
    this.awaySince.delete(id)
    if (was?.host) {
      const next = this.nextHost()
      if (next) next.host = true
    }
  }

  /** Whether a player with no seat yet would fit: the room is not full. */
  get hasRoom() {
    return this.seats.size < this.size
  }

  seat(id: string) {
    return this.seats.get(id)
  }

  /** The seats now, host first as seated. */
  get seated() {
    return [...this.seats.values()]
  }

  has(id: string) {
    return this.seats.has(id)
  }

  get live() {
    return [...this.seats.values()].filter((seat) => seat.connected).length
  }

  state(): LobbyState {
    return {
      type: 'lobby',
      code: this.code,
      size: this.size,
      players: [...this.seats.values()].map((seat) => ({ ...seat })),
      playing: this.playing,
    }
  }
}
