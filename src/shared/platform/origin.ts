// The app's own origin, for links that leave the app (checkout returns, email).
export const appOrigin = () => process.env.BETTER_AUTH_URL ?? 'http://localhost:3000'
