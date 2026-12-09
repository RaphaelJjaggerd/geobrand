// The one source of time for server functions (PRD §6). The offset is zero
// unless the test-only route has moved it.
let offsetMs = 0

export const now = () => new Date(Date.now() + offsetMs)

export function setClockOffset(ms: number) {
  offsetMs = ms
}
