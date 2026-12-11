import { createFileRoute } from '@tanstack/react-router'

import { PlayScreen, playSearch } from '~/features/play'

export const Route = createFileRoute('/play')({
  validateSearch: playSearch,
  component: Play,
})

function Play() {
  const { date } = Route.useSearch()
  // another round is another screen, with nothing kept from the last
  return <PlayScreen key={date ?? 'today'} date={date} />
}
