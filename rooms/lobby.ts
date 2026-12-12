// A room's players in memory (PRD §3.8). A dropped connection keeps its seat, shown as away;
// only a leave takes the seat away. The timer, entries and scoring come in 7.3.

import type { LobbyState, Seat } from '../src/core/rooms-wire.ts'

export class Lobby {
  private seats = new Map<string, Seat>()

  constructor(
    readonly id: number,
    readonly code: string,
    readonly size: number,
  ) {}

  /** The player takes their seat, or comes back to the one they had. */
  join(id: string, nickname: string, host: boolean) {
    this.seats.set(id, { id, nickname, host, connected: true })
  }

  /** A dropped connection: the seat stays. */
  drop(id: string) {
    const seat = this.seats.get(id)
    if (seat) seat.connected = false
  }

  /** A player who left for good. */
  leave(id: string) {
    this.seats.delete(id)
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
    }
  }
}
