// The one place a secret is read from the environment. A host holds "unset" as an empty
// string, so '' counts as absent here and nowhere else has to remember it.
// scripts/check-secrets.ts fails the build on a secret read anywhere else in src/.
export const secret = (name: string): string | undefined => process.env[name] || undefined
