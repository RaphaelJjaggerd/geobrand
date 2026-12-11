/** A new account's nickname (PRD §3.6): the Google name, or the first part of the email. */
export const defaultNickname = (name: string, email: string) => name.trim() || email.split('@')[0]!
