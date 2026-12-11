import { isIsoDate } from '~/core/dates'

/** `/play?date=` replays that day's round. Anything else there is today's round. */
export const playSearch = (search: Record<string, unknown>): { date?: string } =>
  typeof search.date === 'string' && isIsoDate(search.date) ? { date: search.date } : {}
