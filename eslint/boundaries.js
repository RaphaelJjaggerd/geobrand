// The import rules of PRD section 4. Each import is resolved to a path from the
// repo root, so relative and `~/` imports are judged the same way.
import path from 'node:path'

// The folder holding eslint.config.js, so zones match whatever ESLint's cwd is.
const root = path.resolve(import.meta.dirname, '..')

const frameworks = /^(react|react-dom|@tanstack\/[^/]+)(\/|$)/
const database = /^(drizzle-[^/]+|pg|pg-boss|postgres)(\/|$)/
// Stylesheets, images and fonts are not code, so shared/ui and routes may import them.
const asset = /\.(css|svg|png|jpe?g|webp|avif|woff2?)(\?.*)?$/

// Server code by place or name; none of it may reach the geo view (PRD §3.1).
const serverFile =
  /^src\/(shared\/(db|platform)\/|features\/.*(\.server|\/functions|\/schema)\.tsx?$)/

const within = (target, dir) => target === dir || target.startsWith(`${dir}/`)
const onlyDirs =
  (...dirs) =>
  (target) =>
    dirs.some((dir) => within(target, dir))
const orAssets = (mayImport) => (target) => asset.test(target) || mayImport(target)
const featureOf = (target) => /^src\/features\/([^/]+)/.exec(target)?.[1]

const zones = [
  {
    dir: 'src/core',
    packages: [frameworks, database],
    mayImport: onlyDirs('src/core', 'src/shared/geo/engine'),
  },
  {
    dir: 'src/shared/geo/engine',
    packages: [frameworks, database],
    mayImport: onlyDirs('src/shared/geo/engine'),
  },
  {
    dir: 'src/shared/geo/view',
    packages: [frameworks, database],
    mayImport: onlyDirs('src/shared/geo/view', 'src/shared/geo/engine'),
  },
  {
    dir: 'src/shared/ui',
    packages: [database],
    mayImport: orAssets(onlyDirs('src/shared/ui', 'src/shared/geo/view', 'src/shared/geo/engine')),
  },
  {
    dir: 'src/features',
    mayImport: (target, file) => {
      if (within(target, 'src/routes') || within(target, 'rooms')) return false
      const other = featureOf(target)
      if (!other || other === featureOf(file)) return true
      return /^src\/features\/[^/]+(\/index(\.tsx?)?)?$/.test(target)
    },
  },
  { dir: 'src/routes', packages: [database], mayImport: orAssets(onlyDirs('src/features')) },
  {
    dir: 'rooms',
    packages: [frameworks, database],
    mayImport: onlyDirs('rooms', 'src/core', 'src/shared/geo/engine'),
  },
]

export default {
  meta: {
    type: 'problem',
    schema: [],
    messages: { forbidden: '{{zone}} must not import "{{source}}" (PRD section 4).' },
  },
  create(context) {
    const file = path.relative(root, context.filename).replaceAll('\\', '/')
    const zone = zones.find((z) => within(file, z.dir))
    const server = serverFile.test(file)
    if (!zone && !server) return {}

    function check(node) {
      const source = node.source?.value
      if (typeof source !== 'string') return
      let target
      if (source.startsWith('.')) target = path.posix.join(path.posix.dirname(file), source)
      else if (source.startsWith('~/')) target = path.posix.join('src', source.slice(2))

      const ok =
        !(server && target && within(target, 'src/shared/geo/view')) &&
        (!zone ||
          (target
            ? zone.mayImport(target, file)
            : !zone.packages?.some((pattern) => pattern.test(source))))
      if (!ok)
        context.report({
          node,
          messageId: 'forbidden',
          data: { zone: zone?.dir ?? 'server code', source },
        })
    }

    return {
      ImportDeclaration: check,
      ExportNamedDeclaration: check,
      ExportAllDeclaration: check,
      ImportExpression: check,
    }
  },
}
