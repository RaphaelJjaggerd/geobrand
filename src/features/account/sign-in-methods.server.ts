import { db } from '~/shared/db/client'
import { readSettings } from '~/shared/db/settings'

import { facebookKeys, googleKeys } from './provider-keys'

/** Facebook needs its keys and the owner's flag, which is read each time (PRD §3.9). */
export async function facebookOn() {
  return facebookKeys() !== null && (await readSettings(db())).flags.facebook
}

/** Which sign-in methods this server offers besides email, which is always on. */
export async function offeredSignInMethods() {
  return { google: googleKeys() !== null, facebook: await facebookOn() }
}
