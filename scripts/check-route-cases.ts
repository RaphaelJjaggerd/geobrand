// Two end-to-end cases every page route must have:
//  - a route with a `$` parameter: a call to `longAddressGoesToList` (e2e/long-address.ts) naming it,
//    opening it with an over-long value
//  - a route with `validateSearch`: a call to `invalidSearchShowsNormalState`
//    (e2e/invalid-search.ts) naming it, opening it with a search value that is not valid
import { globSync, readFileSync } from 'node:fs'

const specs = globSync('e2e/**/*.spec.ts').map((file) => readFileSync(file, 'utf8'))
let missing = 0

/** A call from the start of a line (so a commented-out call does not count) whose first argument is `route`. */
function called(helper: string, route: string) {
  return specs.some((spec) =>
    spec
      .split(new RegExp(`^[ \\t]*${helper}\\(\\s*`, 'm'))
      .slice(1)
      .some((call) => call.startsWith(`'${route}'`)),
  )
}

for (const file of globSync('src/routes/**/*.tsx')) {
  const source = readFileSync(file, 'utf8')
  const wantsLong = file.includes('$')
  const wantsSearch = source.includes('validateSearch')
  if (!wantsLong && !wantsSearch) continue

  const route = /FileRoute\(\s*['"]([^'"]+)['"]/.exec(source)?.[1]
  if (route === undefined) {
    missing++
    console.log(
      `error: ${file}: no createFileRoute('<path>') found, so no case can be matched to it.`,
    )
    continue
  }
  if (wantsLong && !called('longAddressGoesToList', route)) {
    missing++
    console.log(
      `error: ${file}: no over-long address case. Call longAddressGoesToList('${route}', ...) in an e2e spec (e2e/long-address.ts).`,
    )
  }
  if (wantsSearch && !called('invalidSearchShowsNormalState', route)) {
    missing++
    console.log(
      `error: ${file}: no invalid search case. Call invalidSearchShowsNormalState('${route}', ...) in an e2e spec (e2e/invalid-search.ts).`,
    )
  }
}

if (missing > 0) process.exit(1)
