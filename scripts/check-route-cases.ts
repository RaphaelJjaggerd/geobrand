// Every page route with a parameter has an end-to-end case that opens it with an over-long value
// and expects a list: a call to `longAddressGoesToList` (e2e/long-address.ts) naming the route.
import { globSync, readFileSync } from 'node:fs'

const specs = globSync('e2e/**/*.spec.ts').map((file) => readFileSync(file, 'utf8'))
let missing = 0

for (const file of globSync('src/routes/**/*.tsx')) {
  if (!file.includes('$')) continue
  const route = /FileRoute\(\s*['"]([^'"]+)['"]/.exec(readFileSync(file, 'utf8'))?.[1]
  // from the start of a line, so a commented-out call does not count
  const covered =
    route !== undefined &&
    specs.some((spec) =>
      spec
        .split(/^[ \t]*longAddressGoesToList\(\s*/m)
        .slice(1)
        .some((call) => call.startsWith(`'${route}'`)),
    )
  if (covered) continue
  missing++
  console.log(
    `error: ${file}: no over-long address case. Call longAddressGoesToList('${route}', ...) in an e2e spec (e2e/long-address.ts).`,
  )
}

if (missing > 0) process.exit(1)
