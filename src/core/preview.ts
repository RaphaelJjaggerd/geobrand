// The refusals while the site is in preview (PRD §3.15). The server throws them and the screens
// may match them.
export const PREVIEW_NEEDS_ACCOUNT = 'GeoBrand is in preview: playing needs a free account'
export const PREVIEW_NO_SALES = 'Plus goes on sale at launch'
export const PREVIEW_NO_ADS = 'Ads are off during the preview'
export const PREVIEW_ONE_GAME = 'You have had your one game: the rest opens at launch'
export const PREVIEW_LOCKED = 'Practice, Archive, Places and Play friends open at launch'

// A day before the Round 1 date counts 0 or below: a Preview day, which has no number.
export type RoundNumber = number | 'Preview'
export const shownNumber = (number: number): RoundNumber => (number < 1 ? 'Preview' : number)
export const roundName = (number: RoundNumber) =>
  number === 'Preview' || number < 1 ? 'Preview' : `Round ${number}`
/** As it follows the app's name, on a result and in the share text; nothing for no round. */
export const roundTag = (number: RoundNumber | null) =>
  number === null ? '' : number === 'Preview' ? ' Preview' : ` #${number}`
