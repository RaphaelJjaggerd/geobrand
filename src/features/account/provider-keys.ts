// Google and Facebook sign-in each need both keys; without them it is off and its button
// is hidden. Facebook also needs its flag (sign-in-methods.server.ts).
const both = (clientId: string | undefined, clientSecret: string | undefined) =>
  clientId && clientSecret ? { clientId, clientSecret } : null

export const googleKeys = () => both(process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET)

export const facebookKeys = () =>
  both(process.env.FACEBOOK_CLIENT_ID, process.env.FACEBOOK_CLIENT_SECRET)
