// A room's players in memory (PRD §3.8). A dropped connection keeps its seat, shown as away;
// only a leave takes the seat away. The game itself is in game.ts.

import type { LobbyState, Seat } from '../src/core/rooms-wire.ts'

export class Lobby {
  private seats = new Map<string, Seat>()
  /** A game is running. */
  playing = false

  constructor(
    readonly id: number,
    readonly code: string,
    readonly size: number,
  ) {}

  /** The player takes their seat, or comes back to the one they had. */
  join(id: string, nickname: string, host: boolean) {
    // a seat that was handed the host role keeps it when its token still says player
    this.seats.set(id, {
      id,
      nickname,
      host: host || this.seats.get(id)?.host === true,
      connected: true,
    })
  }

  /** A dropped connection: the seat stays. */
  drop(id: string) {
    const seat = this.seats.get(id)
    if (seat) seat.connected = false
  }

  /** A player who left for good. */
  leave(id: string) {
    const was = this.seats.get(id)
    this.seats.delete(id)
    // the host role passes to the next seat, in the order they sat (§3.8)
    if (was?.host) {
      const next = this.seats.values().next().value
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
