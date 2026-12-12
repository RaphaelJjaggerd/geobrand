// Room codes (PRD §3.8): `WORD-NN`, as in the prototype's `LIME-42`.
import { randomInt } from 'node:crypto'

import { WORDS } from './words'

export const newCode = () =>
  `${WORDS[randomInt(WORDS.length)]}-${String(randomInt(100)).padStart(2, '0')}`

/** What a player typed, as the code it names: spaces dropped, upper case. */
export const normalizeCode = (typed: string) => typed.replace(/\s+/g, '').toUpperCase()
