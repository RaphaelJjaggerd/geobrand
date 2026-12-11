import { z } from 'zod'

export const NICKNAME_MAX = 30

/** A nickname the player types in Your account. */
export const nicknameInput = z.string().trim().min(1).max(NICKNAME_MAX)

/** A new account's nickname (PRD §3.6): the Google name, or the first part of the email. */
export const defaultNickname = (name: string, email: string) => name.trim() || email.split('@')[0]!
