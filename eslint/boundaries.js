// The import rules of PRD section 4. Each import is resolved to a path from the
// repo root, so relative and `~/` imports are judged the same way.
import path from 'node:path'

const frameworks = /^(react|react-dom|@tanstack\/[^/]+)(\/|$)/
const database = /^(drizzle-[^/]+|pg|pg-boss|postgres)(\/|$)/

const within = (target, dir) => target === dir || target.startsWith(`${dir}/`)
const onlyDirs =
  (...dirs) =>
  (target) =>
    dirs.some((dir) => within(target, dir))
const featureOf = (target) => /^src\/features\/([^/]+)/.exec(target)?.[1]

const zones = [
  {
    dir: 'src/core',
    packages: [frameworks, database],
    app: onlyDirs('src/core', 'src/shared/geo/engine'),
  },
  {
    dir: 'src/shared/geo/engine',
    packages: [frameworks, database],
    app: onlyDirs('src/shared/geo/engine'),
  },
  {
    dir: 'src/shared/geo/view',
    packages: [frameworks, database],
    app: onlyDirs('src/shared/geo/view', 'src/shared/geo/engine'),
  },
  { dir: 'src/shared/ui', app: (target) => !within(target, 'src/features') },
  {
    dir: 'src/features',
    app: (target, file) => {
      if (within(target, 'src/routes') || within(target, 'rooms')) return false
      const other = featureOf(target)
      if (!other || other === featureOf(file)) return true
      return /^src\/features\/[^/]+(\/index(\.tsx?)?)?$/.test(target)
    },
  },
  { dir: 'src/routes', app: (target) => !within(target, 'src/shared/db') },
  {
    dir: 'rooms',
    packages: [frameworks, database],
    app: onlyDirs('rooms', 'src/core', 'src/shared/geo/engine'),
  },
]

export default {
  meta: {
    type: 'problem',
    schema: [],
    messages: { forbidden: '{{zone}} must not import "{{source}}" (PRD section 4).' },
  },
  create(context) {
    const file = path.relative(context.cwd, context.filename).replaceAll('\\', '/')
    const zone = zones.find((z) => within(file, z.dir))
    if (!zone) return {}

    function check(node) {
      const source = node.source?.value
      if (typeof source !== 'string') return
      let target
      if (source.startsWith('.')) target = path.posix.join(path.posix.dirname(file), source)
      else if (source.startsWith('~/')) target = path.posix.join('src', source.slice(2))

      const ok = target
        ? zone.app(target, file)
        : !zone.packages?.some((pattern) => pattern.test(source))
      if (!ok) context.report({ node, messageId: 'forbidden', data: { zone: zone.dir, source } })
    }

    return {
      ImportDeclaration: check,
      ExportNamedDeclaration: check,
      ExportAllDeclaration: check,
      ImportExpression: check,
    }
  },
}
