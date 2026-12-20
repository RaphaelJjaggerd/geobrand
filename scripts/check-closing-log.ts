// A closing log may not carry two slips that came back from review five times (9.G):
//   1. a test line that says `not seen failing`, `did not break` or `not broken separately`
//      (STANDARDS: a test for a done-criterion clause is broken and seen failing before the card
//      closes). A line that also says `screenshot` is allowed: STANDARDS accepts the phrase for a
//      test that only guards a screenshot.
//   2. a change to a `.tsx` under src/features or src/routes whose added log lines name no
//      `phone-*.png` and no `web-*.png` (the shots the card viewed under Logs/screens/).
// Where it reads from, in order:
//   - docs/TASKS.md changed in the working tree: the working tree against HEAD (the log is written).
//   - any other change in the working tree (the log is not written yet, as when /task runs verify):
//     skipped, nothing to judge.
//   - a clean tree: the last commit, unless it is a review commit (those quote the phrases).
import { execFileSync } from 'node:child_process'

const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8' })

const BAD_PHRASE = /not seen failing|did not (?:re-?)?break|did not re-?run|not broken separately/i
const SHOT = { phone: /\bphone-[\w.-]+\.png/, web: /\bweb-[\w.-]+\.png/ }
const SCREEN_FILE = /^src\/(features|routes)\/.+\.tsx$/

export function checkClosingLog(logLines: string[], changedFiles: string[]): string[] {
  const errors: string[] = []
  for (const line of logLines)
    if (BAD_PHRASE.test(line) && !/screenshot/i.test(line))
      errors.push(
        `docs/TASKS.md: added log line says a test was not seen failing: "${line.trim().slice(0, 120)}". Break the test, see it fail, and log how; a line may say so only if it is about a screenshot guard.`,
      )
  const screens = changedFiles.filter((file) => SCREEN_FILE.test(file))
  if (screens.length > 0) {
    const text = logLines.join('\n')
    for (const viewport of ['phone', 'web'] as const)
      if (!SHOT[viewport].test(text))
        errors.push(
          `${screens[0]} changed but the added log lines name no ${viewport}-*.png under Logs/screens/. Run bash scripts/smoke.sh e2e/screens.spec.ts, open the shots, name them.`,
        )
  }
  return errors
}

function main() {
  let range: string[]
  if (git('diff', '--name-only', 'HEAD', '--', 'docs/TASKS.md').trim() !== '') range = ['HEAD']
  else if (git('status', '--porcelain', '--untracked-files=no').trim() !== '') {
    console.log('closing-log: skipped, the log is not written yet')
    return
  } else if (/^review/i.test(git('log', '-1', '--format=%s').trim())) {
    console.log('closing-log: skipped, the last commit is a review')
    return
  } else range = ['HEAD~1', 'HEAD']

  const files = git('diff', '--name-only', ...range)
    .split('\n')
    .filter(Boolean)
  const added = git('diff', '-U0', ...range, '--', 'docs/TASKS.md')
    .split('\n')
    .filter((line) => line.startsWith('+') && !line.startsWith('+++'))
    .map((line) => line.slice(1))
  const errors = checkClosingLog(added, files)
  for (const error of errors) console.log(`error: ${error}`)
  if (errors.length > 0) process.exit(1)
  console.log('closing-log: ok')
}

if (
  process.argv[1] !== undefined &&
  import.meta.url.endsWith(process.argv[1].replaceAll('\\', '/'))
)
  main()
