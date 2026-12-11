// The Categories screen (PRD §3.9): add, rename, order.
import { getRouteApi, useRouter } from '@tanstack/react-router'
import { useState, type FormEvent } from 'react'

import { Button } from '~/shared/ui/Button'

import { adminAddCategory, adminOrderCategories, adminRenameCategory } from './functions'

const route = getRouteApi('/admin/_panel/categories')
const field = 'h-10 rounded-xl border-3 border-ink bg-paper px-2'

export function Categories() {
  const list = route.useLoaderData()
  const router = useRouter()
  const [problem, setProblem] = useState('')

  // runs a change, then reads the list again; a refusal is shown, not thrown
  async function change(run: () => Promise<unknown>) {
    setProblem('')
    try {
      await run()
      await router.invalidate()
      return true
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'The change failed')
      return false
    }
  }

  const move = (index: number, by: -1 | 1) => {
    const ids = list.map((c) => c.id)
    const [id] = ids.splice(index, 1)
    ids.splice(index + by, 0, id!)
    return change(() => adminOrderCategories({ data: { ids } }))
  }

  function rename(id: number, event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const name = String(new FormData(event.currentTarget).get('name') ?? '')
    return change(() => adminRenameCategory({ data: { id, name } }))
  }

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const name = String(new FormData(form).get('name') ?? '')
    // a refused name stays in the field, to be corrected
    if (await change(() => adminAddCategory({ data: { name } }))) form.reset()
  }

  return (
    <>
      <h1 className="text-3xl font-extrabold tracking-tight">Categories</h1>
      <ul className="mt-4 flex flex-col gap-3">
        {list.map((category, index) => (
          <li
            key={category.id}
            className="flex flex-wrap items-end gap-2 rounded-xl border-3 border-ink bg-paper p-3"
          >
            <form onSubmit={(event) => rename(category.id, event)} className="flex items-end gap-2">
              <label className="grid gap-1 text-sm font-bold">
                Name
                <input
                  key={category.name}
                  name="name"
                  defaultValue={category.name}
                  className={field}
                />
              </label>
              <Button type="submit" className="h-10" aria-label={`Rename ${category.name}`}>
                Rename
              </Button>
            </form>
            <span className="text-sm text-faded">
              {category.entries} {category.entries === 1 ? 'entry' : 'entries'}
            </span>
            <span className="ml-auto flex gap-2">
              <Button
                className="h-10"
                disabled={index === 0}
                onClick={() => move(index, -1)}
                aria-label={`Move ${category.name} up`}
              >
                Up
              </Button>
              <Button
                className="h-10"
                disabled={index === list.length - 1}
                onClick={() => move(index, 1)}
                aria-label={`Move ${category.name} down`}
              >
                Down
              </Button>
            </span>
          </li>
        ))}
      </ul>
      <form onSubmit={add} className="mt-6 flex items-end gap-2">
        <label className="grid gap-1 text-sm font-bold">
          New category
          <input name="name" required className={field} />
        </label>
        <Button look="lime" type="submit" className="h-10">
          Add category
        </Button>
      </form>
      {problem && (
        <p role="alert" className="mt-3 font-bold">
          {problem}
        </p>
      )}
    </>
  )
}
