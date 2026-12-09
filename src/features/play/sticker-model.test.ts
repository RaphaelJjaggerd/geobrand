import { describe, expect, it } from 'vitest'

import { advance, start, type Env, type Model, type Sticker } from './sticker-model'

const set: Sticker[] = Array.from({ length: 30 }, (_, i) => ({ name: `S${i}`, lat: i, lon: i }))

// every sticker sits on the near side, spread across the box so none is crowded
const spot = (s: Sticker) => ({ x: 150 + s.lat * 20, y: 100 + (s.lat % 3) * 80, z: 0.9 })

const env = (over: Partial<Env> = {}): Env => ({
  now: 1000,
  speed: 0,
  idle: true,
  visible: true,
  width: 1000,
  place: spot,
  random: () => 0.5,
  ...over,
})

/** Frames of 600 ms, long enough apart to add one each time. */
function run(frames: number, over: (n: number) => Partial<Env> = () => ({})) {
  let model = start()
  const removed: number[] = []
  for (let n = 1; n <= frames; n++) {
    const next = advance(model, set, env({ now: n * 600, ...over(n) }))
    model = next.model
    removed.push(...next.removed.map((t) => t.id))
  }
  return { model, removed }
}

describe('sticker model', () => {
  it('adds one sticker per half second and never more than six', () => {
    let model = start()
    const counts: number[] = []
    // a different random each frame, so the spots differ
    let r = 0
    for (let n = 1; n <= 12; n++) {
      model = advance(
        model,
        set,
        env({ now: n * 100, random: () => (r = (r + 0.137) % 1), place: spot }),
      ).model
      counts.push(model.tags.length)
    }
    // 100 ms frames: one at 600 ms, one at 1200 ms
    expect(counts).toEqual([0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 2])

    const full = run(40, () => ({ random: () => (r = (r + 0.137) % 1) }))
    expect(full.model.tags.length).toBeLessThanOrEqual(6)
  })

  it('does nothing for an empty set', () => {
    const next = advance(start(), [], env({ now: 5000 }))
    expect(next.model.tags).toEqual([])
    expect(next.removed).toEqual([])
  })

  it('scatters every sticker when the globe is spun hard, and adds none until it is idle', () => {
    const up: Model = run(3).model
    expect(up.tags.length).toBeGreaterThan(0)

    const spun = advance(up, set, env({ now: 3000, speed: 0.46, idle: false }))
    expect(spun.model.tags).toEqual([])
    expect(spun.removed.map((t) => t.id).sort()).toEqual(up.tags.map((t) => t.id).sort())

    const still = advance(spun.model, set, env({ now: 9000, speed: 0.2, idle: false }))
    expect(still.model.tags).toEqual([])
    expect(still.model.scattered).toBe(true)

    // idle again: they may return, but only after a beat
    const calm = advance(still.model, set, env({ now: 9100, idle: true }))
    expect(calm.model.scattered).toBe(false)
    expect(calm.model.tags).toEqual([])
    const back = advance(calm.model, set, env({ now: 9700, idle: true }))
    expect(back.model.tags).toHaveLength(1)
  })

  it('takes a sticker away when it ends its life or turns to the far side', () => {
    const [tag] = run(1).model.tags
    expect(tag).toBeDefined()
    const model: Model = { ...start(), tags: [tag!], lastAdded: 0, nextId: 2 }

    const old = advance(model, set, env({ now: tag!.born + tag!.life + 1, visible: false }))
    expect(old.removed.map((t) => t.id)).toEqual([tag!.id])

    const far = advance(
      model,
      set,
      env({ now: tag!.born + 10, place: () => ({ x: 400, y: 100, z: 0.1 }) }),
    )
    expect(far.removed.map((t) => t.id)).toEqual([tag!.id])
  })

  it('keeps tags apart, off the left edge, and on the near side', () => {
    // a different sticker each try, all in the same place: only the first fits
    let r = 0
    const crowded = run(10, () => ({
      random: () => (r = (r + 0.137) % 1),
      place: () => ({ x: 500, y: 200, z: 0.9 }),
    }))
    expect(crowded.model.tags).toHaveLength(1)

    const edge = run(10, () => ({ place: () => ({ x: 50, y: 200, z: 0.9 }) }))
    expect(edge.model.tags).toEqual([])

    const behind = run(10, () => ({ place: () => ({ x: 500, y: 200, z: 0.2 }) }))
    expect(behind.model.tags).toEqual([])
  })

  it('adds none while the page is hidden, and fades a tag toward the edge of the globe', () => {
    expect(run(5, () => ({ visible: false })).model.tags).toEqual([])

    const { model } = run(1)
    const dim = advance(model, set, env({ now: 700, place: () => ({ x: 500, y: 200, z: 0.25 }) }))
    expect(dim.model.tags[0]?.fade).toBeCloseTo(0.4)
  })
})
