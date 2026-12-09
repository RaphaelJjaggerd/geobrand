// What the home globe's stickers do, apart from the page: which ones are up, when a new one
// appears, when they all leave and when they may return. Plain data in, plain data out, so it
// runs in Node tests. `sticker-layer.ts` draws it.

export type Sticker = { name: string; lat: number; lon: number }
/** Where a place is in the globe's box; z below 0 is the far side. */
export type Spot = { x: number; y: number; z: number }

export type Tag = {
  id: number
  sticker: Sticker
  born: number
  life: number
  x: number
  y: number
  /** 0 to 1: a tag turning toward the edge of the globe fades out */
  fade: number
}
export type Model = { tags: Tag[]; scattered: boolean; lastAdded: number; nextId: number }

export type Env = {
  /** milliseconds, any clock that only goes up */
  now: number
  speed: number
  idle: boolean
  visible: boolean
  width: number
  place: (sticker: Sticker) => Spot
  random: () => number
}

const MOST = 6
const EVERY_MS = 500
const SCATTER_SPEED = 0.45
const LIFE_MS = [3000, 4800] as const
const NEAR_SIDE = 0.3 // z needed to appear
const EDGE = 0.15 // z at which a tag is gone
const FROM_LEFT = 0.15 // the globe turns right to left, so new tags start toward the right
const TO_RIGHT = 0.92
const APART = { x: 100, y: 34 }
const TRIES = 24

export const start = (): Model => ({ tags: [], scattered: false, lastAdded: 0, nextId: 1 })

function newTag(model: Model, set: Sticker[], env: Env): Tag | null {
  for (let k = 0; k < TRIES; k++) {
    const sticker = set[Math.floor(env.random() * set.length)]!
    const spot = env.place(sticker)
    const placeable =
      spot.z >= NEAR_SIDE && spot.x >= env.width * FROM_LEFT && spot.x <= env.width * TO_RIGHT
    const crowded = model.tags.some(
      (t) =>
        t.sticker === sticker ||
        (Math.abs(t.x - spot.x) < APART.x && Math.abs(t.y - spot.y) < APART.y),
    )
    if (placeable && !crowded) {
      const [min, max] = LIFE_MS
      return {
        id: model.nextId,
        sticker,
        born: env.now,
        life: min + env.random() * (max - min),
        x: spot.x,
        y: spot.y,
        fade: 0,
      }
    }
  }
  return null
}

/** One frame. `removed` are the tags that left this frame; the model holds the rest. */
export function advance(model: Model, set: Sticker[], env: Env) {
  const removed: Tag[] = []
  let { tags, scattered, lastAdded, nextId } = model

  if (!scattered && env.speed > SCATTER_SPEED) {
    scattered = true
    removed.push(...tags)
    tags = []
  } else if (scattered && env.idle) {
    scattered = false
    lastAdded = env.now // the first one waits a beat after the globe settles
  }

  if (
    !scattered &&
    set.length > 0 &&
    tags.length < MOST &&
    env.now - lastAdded > EVERY_MS &&
    env.visible
  ) {
    const tag = newTag({ tags, scattered, lastAdded, nextId }, set, env)
    if (tag) {
      tags = [...tags, tag]
      nextId++
    }
    lastAdded = env.now // a failed try also waits, so a crowded globe is not searched every frame
  }

  const kept: Tag[] = []
  for (const tag of tags) {
    const spot = env.place(tag.sticker)
    if (env.now - tag.born > tag.life || spot.z < EDGE) removed.push(tag)
    else kept.push({ ...tag, x: spot.x, y: spot.y, fade: Math.min(1, (spot.z - EDGE) * 4) })
  }
  return { model: { tags: kept, scattered, lastAdded, nextId }, removed }
}
