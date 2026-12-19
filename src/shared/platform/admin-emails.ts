// `ADMIN_EMAILS` (PRD §3.6): the owner's addresses, comma separated. A user
// created with a listed address gets the `admin` role.

/** The addresses in the variable, trimmed and lowercased. */
export const adminEmails = (value = process.env.ADMIN_EMAILS) =>
  (value ?? '')
    .split(',')
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean)

/** `admin` for a listed address, else whatever role the user would have had. */
export const roleFor = (email: string, current?: string | null, listed = adminEmails()) =>
  listed.includes(email.trim().toLowerCase()) ? 'admin' : (current ?? undefined)
