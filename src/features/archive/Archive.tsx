// The past rounds (PRD §3.12): each with its score, or whether it can be played.
import { useNavigate } from '@tanstack/react-router'
import { useEffect, useState } from 'react'

import { FREE_ARCHIVE_DAYS } from '~/core/plus'
import { ensureGuest } from '~/features/account'
import { localDate } from '~/features/play'
import { Button } from '~/shared/ui/Button'
import { Chip } from '~/shared/ui/Chip'
import { Panel } from '~/shared/ui/Panel'
import { Row } from '~/shared/ui/Row'
import { Shell } from '~/shared/ui/Shell'
import { useToast } from '~/shared/ui/useToast'

import { listArchive } from './functions'

type Page = Awaited<ReturnType<typeof listArchive>>
type Round = Page['rounds'][number]

// a calendar day, so no time zone applies
const longDate = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  })

const load = async (before?: string) => {
  await ensureGuest()
  return listArchive({ data: { date: localDate(), before } })
}

export function Archive() {
  // every page so far, as one; undefined while loading, null when it did not load
  const [list, setList] = useState<Page | null>()
  const [loadingOlder, setLoadingOlder] = useState(false)
  const [toast, showToast] = useToast()
  const navigate = useNavigate()

  useEffect(() => {
    load()
      .then(setList)
      .catch((error) => {
        console.error(error)
        setList(null)
      })
  }, [])

  const older = (before: string) => {
    setLoadingOlder(true)
    load(before)
      .then((page) =>
        setList((shown) => ({ ...page, rounds: [...(shown?.rounds ?? []), ...page.rounds] })),
      )
      .catch((error) => {
        console.error(error)
        showToast('Older rounds could not be loaded. Try again.')
      })
      .finally(() => setLoadingOlder(false))
  }

  // the Plus page arrives with 5.4; until then a locked row only says why
  const open = ({ date, locked, waiting }: Round) => {
    if (locked) return showToast('Older rounds come with Plus.')
    if (waiting) return showToast('This round opens once its day is over everywhere.')
    void navigate({ to: '/play', search: { date } })
  }

  return (
    <Shell current="/archive" toast={toast}>
      <div className="mx-auto flex w-full max-w-[760px] flex-col gap-3.5 p-4 pt-[calc(16px+env(safe-area-inset-top))] web:pt-28">
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-3xl font-extrabold tracking-tight">Archive</h1>
          {list && <Chip>{list.plus ? 'All open' : `${FREE_ARCHIVE_DAYS} days free`}</Chip>}
        </div>
        {list === null && (
          <Panel className="p-4">
            <p role="alert">The archive could not be loaded. Try again in a moment.</p>
          </Panel>
        )}
        {list && (
          <>
            <p>
              {list.plus
                ? 'Plus is on: every past round is open.'
                : `Replay any past round. The last ${FREE_ARCHIVE_DAYS} days are free, older ones come with Plus.`}
            </p>
            {!list.rounds.length && (
              <Panel className="p-4">
                <p>There are no past rounds yet.</p>
              </Panel>
            )}
            <ol aria-label="Past rounds" className="flex flex-col gap-2">
              {list.rounds.map((round) => (
                <li key={round.date}>
                  <Row
                    lead={
                      <span
                        aria-hidden="true"
                        className={`flex size-10 flex-none items-center justify-center rounded-xl border-3 border-ink font-extrabold ${round.locked ? 'bg-mist' : 'bg-sun'}`}
                      >
                        {Number(round.date.slice(8))}
                      </span>
                    }
                    title={`Round ${round.number}`}
                    sub={longDate(round.date)}
                    onClick={() => open(round)}
                  >
                    {round.score !== null ? (
                      <b className="tabular-nums">{round.score.toLocaleString('en-US')}</b>
                    ) : (
                      <span
                        className={`rounded-lg border-2 border-ink px-2 py-0.5 text-xs font-bold ${round.locked || round.waiting ? 'bg-mist' : 'bg-lime'}`}
                      >
                        {round.locked ? 'Plus' : round.waiting ? 'Soon' : 'Play'}
                      </span>
                    )}
                  </Row>
                </li>
              ))}
            </ol>
            {list.older && (
              <Button disabled={loadingOlder} onClick={() => older(list.older!)}>
                Show older rounds
              </Button>
            )}
          </>
        )}
      </div>
    </Shell>
  )
}
