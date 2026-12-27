// The Contests page (PRD §3.15 player views): the contests the player is in and the open ones in
// their country, each with today's board.
import { Link } from '@tanstack/react-router'
import { useEffect, useState } from 'react'

import { longDate } from '~/core/dates'
import { Panel } from '~/shared/ui/Panel'
import { Shell } from '~/shared/ui/Shell'

import { ContestBoard } from './ContestBoard'
import { myContests } from './functions'

type Lists = Awaited<ReturnType<typeof myContests>>
type Item = Lists['mine'][number]

function Card({ item }: { item: Item }) {
  const { board } = item
  return (
    <Panel className="flex flex-col gap-2 p-4">
      <h3 className="text-lg font-extrabold">
        <Link to="/challenge/$code" params={{ code: item.code }} className="underline">
          {item.partnerName}
        </Link>
      </h3>
      <p>
        Prize: {item.prize} · {item.starts && `${item.starts} · `}until {longDate(item.lastDay)} ·{' '}
        {item.city}, {item.countryName}
      </p>
      {board && (
        <>
          <p className="font-bold">
            {item.ended ? 'Final day' : 'Today'}'s board · {longDate(board.date)}
            {item.place !== null && ` · your place: ${item.place}`}
          </p>
          {board.top.length || board.own ? (
            <ContestBoard board={board} />
          ) : (
            <p>
              {item.ended ? 'No one finished that day.' : "No one has finished today's round yet."}
            </p>
          )}
        </>
      )}
    </Panel>
  )
}

export function ContestsPage() {
  // undefined while loading, null when it did not load (a guest has no contests)
  const [lists, setLists] = useState<Lists | null>()

  useEffect(() => {
    myContests()
      .then(setLists)
      .catch((error) => {
        console.error(error)
        setLists(null)
      })
  }, [])

  return (
    <Shell>
      <div className="mx-auto flex w-full max-w-[760px] flex-col gap-3.5 p-4 pt-[calc(16px+env(safe-area-inset-top))] web:pt-28">
        <h1 className="text-3xl font-extrabold tracking-tight">Challenges</h1>
        {lists === null && (
          <Panel className="p-4">
            <p role="alert">Sign in to see your challenges.</p>
          </Panel>
        )}
        {lists && (
          <>
            <h2 className="mt-1.5 text-xl font-extrabold">Your challenges</h2>
            {lists.mine.length ? (
              lists.mine.map((item) => <Card key={item.code} item={item} />)
            ) : (
              <Panel className="p-4">
                <p>You are not in a challenge yet.</p>
              </Panel>
            )}
            <h2 className="mt-1.5 text-xl font-extrabold">Open where you are</h2>
            {lists.open.length ? (
              lists.open.map((item) => <Card key={item.code} item={item} />)
            ) : (
              <Panel className="p-4">
                <p>No other challenge is open in your country.</p>
              </Panel>
            )}
          </>
        )}
      </div>
    </Shell>
  )
}
