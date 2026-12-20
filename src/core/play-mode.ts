// The kinds of play (PRD §3.9 Analytics): the play schema's `mode` column and the Analytics filter.
export const PLAY_MODES = ['daily', 'archive', 'practice', 'places'] as const
export type PlayMode = (typeof PLAY_MODES)[number]
