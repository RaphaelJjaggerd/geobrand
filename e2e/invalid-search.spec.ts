import { invalidSearchShowsNormalState } from './invalid-search'

invalidSearchShowsNormalState('/admin/_panel/entries', {
  search: 'tier=9&page=-3&kind=zzz&status=nope&noLogo=maybe',
  shows: (page) => page.getByRole('heading', { name: 'Entries' }),
})

invalidSearchShowsNormalState('/admin/_panel/players', {
  search: 'page=abc&search[]=x',
  shows: (page) => page.getByLabel('Search by email or nickname'),
})

invalidSearchShowsNormalState('/admin/_panel/payments', {
  search: 'provider=zzz&status[]=x&page=-2',
  shows: (page) => page.getByRole('heading', { name: 'Payments' }),
})

invalidSearchShowsNormalState('/admin/_panel/analytics', {
  search: 'mode=zzz&days=5',
  shows: (page) => page.getByRole('heading', { name: 'Analytics' }),
})

invalidSearchShowsNormalState('/play', {
  search: 'date=2026-13-45',
  shows: (page) => page.getByRole('list', { name: 'Progress' }),
})

invalidSearchShowsNormalState('/reset-password', {
  search: 'token=123',
  shows: (page) => page.getByRole('heading', { name: 'Choose a new password' }),
})
