// The two letters shown for an entry with no logo. The prototype's rule (`build-map.js`, line 77):
// the first letters of the first two words, or the first two letters of a single word.
export function initialsOf(name: string): string {
  const words = name
    .replace(/[^A-Za-z0-9À-ž ]/g, ' ')
    .trim()
    .split(/\s+/)
  const first = words[0] ?? ''
  const second = words[1]
  return (second ? first.slice(0, 1) + second.slice(0, 1) : first.slice(0, 2)).toUpperCase()
}
