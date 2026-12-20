// The Overview screen (PRD §3.9): today's counts, the last 30 days and the server's health.
import { getRouteApi, Link } from '@tanstack/react-router'

import { DailyCharts } from './DailyCharts'

const route = getRouteApi('/admin/_panel/')
const number = new Intl.NumberFormat('en-US')
const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })
const megabytes = (bytes: number) => `${number.format(Math.round(bytes / 1024 / 1024))} MB`

function Counts({ label, counts }: { label: string; counts: [string, string][] }) {
  return (
    <dl aria-label={label} className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-4">
      {counts.map(([name, value]) => (
        <div key={name} className="rounded-xl border-3 border-ink bg-paper p-3">
          <dt className="text-sm font-bold text-faded">{name}</dt>
          <dd className="text-2xl font-extrabold">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

export function Overview() {
  const o = route.useLoaderData()
  const finishRate = o.plays ? `${Math.round((o.finished / o.plays) * 100)}%` : 'No plays'
  const average = o.averageScore === null ? 'No finished plays' : number.format(o.averageScore)

  return (
    <>
      <h1 className="text-3xl font-extrabold tracking-tight">Overview</h1>

      <h2 className="mt-4 text-xl font-extrabold">Today, {o.date} (UTC)</h2>
      <Counts
        label="Today"
        counts={[
          ['Players', number.format(o.players)],
          ['Plays', number.format(o.plays)],
          ['Finish rate', finishRate],
          ['Average score', average],
          ['Sign-ups', number.format(o.signups)],
          ['Plus buys', number.format(o.plusBuys)],
          ['Revenue', money.format(o.revenueCents / 100)],
        ]}
      />
      <p className="mt-2 text-sm text-faded">
        Plus buys and revenue stay at 0 until payments exist.
      </p>

      <p className="mt-4 font-bold">
        <Link to="/admin/review" className="underline underline-offset-4">
          Open reports: {number.format(o.openReports)}
        </Link>
      </p>

      <h2 className="mt-6 text-xl font-extrabold">Last 30 days</h2>
      <DailyCharts days={o.days} />

      <h2 className="mt-6 text-xl font-extrabold">Server health</h2>
      <Counts
        label="Server health"
        counts={[
          ['Database size', megabytes(o.databaseBytes)],
          [
            'Last backup',
            o.lastBackup.unreadable
              ? 'Cannot read the bucket'
              : o.lastBackup.at
                ? new Date(o.lastBackup.at).toISOString().replace('T', ' ').slice(0, 16) + ' UTC'
                : 'No backup yet',
          ],
        ]}
      />

      <h3 className="mt-4 font-extrabold">Job queue</h3>
      {o.jobs.length === 0 ? (
        <p className="mt-1">No jobs waiting, running or failed.</p>
      ) : (
        <table className="mt-1 text-left">
          <thead>
            <tr>
              {['Queue', 'Waiting', 'Running', 'Failed'].map((head) => (
                <th key={head} scope="col" className="pr-6 text-sm text-faded">
                  {head}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {o.jobs.map((job) => (
              <tr key={job.queue}>
                <th scope="row" className="pr-6">
                  {job.queue}
                </th>
                <td className="pr-6">{job.waiting}</td>
                <td className="pr-6">{job.active}</td>
                <td className="pr-6">{job.failed}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  )
}
