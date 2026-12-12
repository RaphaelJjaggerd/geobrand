// One game in a room (PRD §3.4, §3.8): five entries, each shown to everyone at once. The service
// holds the clock and the answers and scores every pin with core's `scoreGuess`. After each entry
// everyone is sent each player's points and the running order.
import {
  RULES,
  answers,
  grade,
  isTimedOut,
  scoreGuess,
  type Pin,
  type ScoringMap,
} from '../src/core/scoring.ts'
import {
  standingsOf,
  type EntryMessage,
  type RevealMessage,
  type StandingRow,
  type StandingsMessage,
} from '../src/core/rooms-wire.ts'
import { scorePlace, type Place } from '../src/core/places.ts'
import type { RoundItem } from './app.ts'

/** A places room's item has answers of its own; a brand or athlete is scored from its fields. */
const isPlace = (item: RoundItem): item is Place => 'answers' in item

type Player = { id: string; nickname: string }
type Lock = { pin: Pin | null; at: number }

export type GameOptions = {
  entries: RoundItem[]
  /** Who plays: the seats when the host started. Someone who joins later is not in it. */
  players: Player[]
  map: ScoringMap
  timerMs: number
  /** How long a reveal stays before the next entry. */
  revealMs: number
  now: () => number
  /** Sends one message to the browsers of these players, if they are connected. */
  send: (to: string[], message: EntryMessage | RevealMessage | StandingsMessage) => void
  /** Whether the player has a connection now. */
  connected: (id: string) => boolean
  /** After the last reveal, with the final standings. */
  onEnd: (standings: StandingRow[]) => void
}

export class Game {
  private idx = -1
  private shownAt = 0
  private locks = new Map<string, Lock>()
  private totals = new Map<string, number>()
  private revealed: RevealMessage | null = null
  private timer: ReturnType<typeof setTimeout> | undefined
  private over = false

  constructor(private o: GameOptions) {
    for (const p of o.players) this.totals.set(p.id, 0)
  }

  has(id: string) {
    return this.totals.has(id)
  }

  start() {
    this.show(0)
  }

  stop() {
    this.over = true
    clearTimeout(this.timer)
  }

  /** What a player who comes back during the game is sent: the open entry, or the last reveal. */
  snapshot(id: string): (EntryMessage | RevealMessage) | null {
    if (!this.has(id) || this.over) return null
    return this.revealed ?? this.entryMessage()
  }

  /** A pin, or none when time ran out. The first lock for the open entry is the one that counts. */
  lock(id: string, idx: number, pin: Pin | null) {
    if (this.over || this.revealed || idx !== this.idx || !this.has(id) || this.locks.has(id))
      return
    this.locks.set(id, { pin, at: this.o.now() })
    this.check()
  }

  /** Reveals early when every connected player has locked. Called when a connection changes too. */
  check() {
    if (this.over || this.revealed) return
    const waiting = this.o.players.filter((p) => this.o.connected(p.id))
    if (waiting.length && waiting.every((p) => this.locks.has(p.id))) this.reveal()
  }

  private entryMessage(): EntryMessage {
    const e = this.o.entries[this.idx]!
    const left = Math.max(0, this.shownAt + this.o.timerMs - this.o.now())
    if (isPlace(e))
      return {
        type: 'entry',
        idx: this.idx,
        entryId: this.idx,
        name: e.name,
        initials: e.initials,
        kind: e.kind,
        label: '',
        year: 0,
        tier: null,
        logo: null,
        msLeft: left,
        msTotal: this.o.timerMs,
      }
    return {
      type: 'entry',
      idx: this.idx,
      entryId: e.id,
      name: e.name,
      initials: e.initials,
      kind: e.kind,
      label: e.label,
      year: e.year,
      tier: e.tier,
      logo: e.logo,
      msLeft: left,
      msTotal: this.o.timerMs,
    }
  }

  private show(idx: number) {
    this.idx = idx
    this.shownAt = this.o.now()
    this.locks.clear()
    this.revealed = null
    this.o.send(
      this.o.players.map((p) => p.id),
      this.entryMessage(),
    )
    // a pin after the time and the grace scores 0, so the entry is over then
    this.timer = setTimeout(() => this.reveal(), this.o.timerMs + RULES.GRACE)
  }

  private reveal() {
    clearTimeout(this.timer)
    const entry = this.o.entries[this.idx]!
    const shown = new Date(this.shownAt)
    const rows = this.o.players.map((p) => {
      const lock = this.locks.get(p.id)
      // a pin that landed after the time and the grace does not count
      const late = !lock || isTimedOut(shown, new Date(lock.at), this.o.timerMs)
      const pin = lock && !late ? lock.pin : null
      const score = isPlace(entry)
        ? scorePlace(entry, pin, false, this.o.map)
        : scoreGuess(entry, pin, false, this.o.map)
      const total = (this.totals.get(p.id) ?? 0) + score.pts
      this.totals.set(p.id, total)
      return {
        id: p.id,
        nickname: p.nickname,
        points: score.pts,
        total,
        grade: grade(score),
        km: score.km,
        matched: pin ? (score.ai === 0 ? ('base' as const) : ('origin' as const)) : null,
        timedOut: !pin,
        pin,
      }
    })
    const last = this.idx >= this.o.entries.length - 1
    this.revealed = {
      type: 'reveal',
      idx: this.idx,
      last,
      answers: isPlace(entry) ? entry.answers : answers(entry),
      // best total first; players level on points keep their seat order
      board: rows.sort((a, b) => b.total - a.total),
    }
    this.o.send(
      this.o.players.map((p) => p.id),
      this.revealed,
    )
    if (last) {
      this.over = true
      const rows = standingsOf(this.revealed.board)
      this.o.send(
        this.o.players.map((p) => p.id),
        { type: 'standings', rows },
      )
      this.o.onEnd(rows)
      return
    }
    this.timer = setTimeout(() => this.show(this.idx + 1), this.o.revealMs)
  }
}
