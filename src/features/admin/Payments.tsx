// The Payments screen (PRD §3.9): the `payments` log, by provider and status.
import { getRouteApi } from '@tanstack/react-router'

import { Button } from '~/shared/ui/Button'

const route = getRouteApi('/admin/_panel/payments')

const money = (amount: number, currency: string) => `${(amount / 100).toFixed(2)} ${currency}`

const select = 'h-10 rounded-xl border-3 border-ink bg-paper px-2 font-normal'

export function Payments() {
  const { rows, total, page, pageSize } = route.useLoaderData()
  const filter = route.useSearch()
  const navigate = route.useNavigate()
  const pages = Math.max(1, Math.ceil(total / pageSize))

  return (
    <>
      <h1 className="text-3xl font-extrabold tracking-tight">Payments</h1>
      <p className="mt-1 text-sm text-faded">
        Newest first. Refunds are made in the{' '}
        <a href="https://dashboard.stripe.com/payments" className="font-bold underline">
          Stripe
        </a>{' '}
        or{' '}
        <a href="https://dashboard.paystack.com/#/transactions" className="font-bold underline">
          Paystack
        </a>{' '}
        dashboard.
      </p>
      <div className="mt-4 flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-sm font-bold">
          Provider
          <select
            className={select}
            value={filter.provider ?? ''}
            onChange={(e) =>
              void navigate({
                search: (prev) => ({
                  ...prev,
                  provider: (e.target.value || undefined) as typeof filter.provider,
                  page: 1,
                }),
              })
            }
          >
            <option value="">Any</option>
            <option value="stripe">Stripe</option>
            <option value="paystack">Paystack</option>
          </select>
        </label>
        <label className="grid gap-1 text-sm font-bold">
          Status
          <select
            className={select}
            value={filter.status ?? ''}
            onChange={(e) =>
              void navigate({
                search: (prev) => ({
                  ...prev,
                  status: (e.target.value || undefined) as typeof filter.status,
                  page: 1,
                }),
              })
            }
          >
            <option value="">Any</option>
            <option value="paid">Paid</option>
            <option value="refunded">Refunded</option>
            <option value="disputed">Disputed</option>
          </select>
        </label>
      </div>

      <p className="mt-4 text-sm text-faded" role="status">
        {total} {total === 1 ? 'payment' : 'payments'}
      </p>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b-3 border-ink">
              {['Date', 'Player', 'Provider', 'Plan', 'Amount', 'Status', 'Reference'].map((h) => (
                <th key={h} className="px-2 py-1">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-b border-ink/30">
                <td className="px-2 py-1">{row.createdAt.slice(0, 10)}</td>
                <td className="px-2 py-1">{row.email ?? 'deleted account'}</td>
                <td className="px-2 py-1">{row.provider}</td>
                <td className="px-2 py-1">{row.kind}</td>
                <td className="px-2 py-1">{money(row.amount, row.currency)}</td>
                <td className="px-2 py-1">{row.status}</td>
                <td className="px-2 py-1 break-all">{row.providerRef}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <nav aria-label="Pages" className="mt-4 flex items-center gap-3">
        <Button
          disabled={page <= 1}
          className="h-10"
          onClick={() => navigate({ search: { ...filter, page: page - 1 } })}
        >
          Previous
        </Button>
        <span>
          Page {page} of {pages}
        </span>
        <Button
          disabled={page >= pages}
          className="h-10"
          onClick={() => navigate({ search: { ...filter, page: page + 1 } })}
        >
          Next
        </Button>
      </nav>
    </>
  )
}
