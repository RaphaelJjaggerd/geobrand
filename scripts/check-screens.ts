// Every page route has a screenshot case: a `// screen: <route>` line in e2e/screens.spec.ts
// beside its shot, where <route> is the path given to createFileRoute. A route that has none is
// listed in EXEMPT with a reason. Not checked: api routes, the root, and layouts (a route file
// that has a folder of the same name beside it, which holds the pages it wraps).
import { existsSync, globSync, readFileSync } from 'node:fs'

const EXEMPT: Record<string, string> = {
  '/dev/globe':
    'dev-only page, hidden in production (src/features/dev); not a screen a player sees',
  '/dev/ui':
    'dev-only UI gallery, hidden in production (src/features/dev); not a screen a player sees',
  '/admin/_panel/entry/$id':
    'reached only from an Entries row, so it needs a seeded entry; no shot yet',
}

const shots = new Set(
  [...readFileSync('e2e/screens.spec.ts', 'utf8').matchAll(/^\s*\/\/ screen: (\S+)\s*$/gm)].map(
    (match) => match[1]!,
  ),
)

let failed = 0
const fail = (message: string) => {
  failed++
  console.log(`error: ${message}`)
}

const routes = new Set<string>()
for (const raw of globSync('src/routes/**/*.tsx')) {
  const file = raw.replaceAll('\\', '/')
  if (file.startsWith('src/routes/api/') || file === 'src/routes/__root.tsx') continue
  if (existsSync(file.replace(/\.tsx$/, ''))) continue // a layout
  const route = /createFileRoute\(\s*['"]([^'"]+)['"]/.exec(readFileSync(file, 'utf8'))?.[1]
  if (route === undefined) {
    fail(`${file}: no createFileRoute('<path>') found, so no shot can be matched to it`)
    continue
  }
  routes.add(route)
  const exempt = route in EXEMPT
  if (exempt && shots.has(route))
    fail(`${route} is exempt in scripts/check-screens.ts and has a shot: remove the exemption`)
  if (!exempt && !shots.has(route))
    fail(
      `${file}: no shot. Add a "// screen: ${route}" line beside its shoot() in e2e/screens.spec.ts, or exempt it with a reason in scripts/check-screens.ts`,
    )
}
for (const route of [...shots, ...Object.keys(EXEMPT)])
  if (!routes.has(route)) fail(`${route} is named but no page route has that path`)

if (failed > 0) process.exit(1)
