// Outgoing mail (PRD §2 D7, §3.13, §6). With `RESEND_API_KEY` set, a message goes to
// Resend. Without it, it is printed to the console and the newest are kept in
// memory, for the end-to-end run to read.
export type Message = { to: string; subject: string; text: string }

import { secret } from './secrets'
export type Mail = { send: (message: Message) => Promise<void> }

// The newest 500 messages only, so a server running on the local mailer does not grow forever.
const KEPT = 500
const all: Message[] = []

/** The newest 500 messages sent to this address since the last `forgetMessages` (local side only). */
export const messagesTo = (to: string) => all.filter((m) => m.to.toLowerCase() === to.toLowerCase())

/** The last message sent to this address, if any (local side only). */
export const lastMessage = (to: string) => messagesTo(to).at(-1)

export const forgetMessages = () => {
  all.length = 0
}

export const localMail: Mail = {
  send: async (message) => {
    all.push(message)
    if (all.length > KEPT) all.shift()
    console.log(`[mail] to ${message.to}: ${message.subject}\n${message.text}`)
  },
}

// Resend's shared sender, which delivers only to the Resend account's own address.
const DEFAULT_FROM = 'onboarding@resend.dev'

/** Logs and throws when Resend refuses the message or cannot be reached. */
const resendMail = (apiKey: string, from: string): Mail => ({
  send: async ({ to, subject, text }) => {
    try {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
        body: JSON.stringify({ from, to, subject, text }),
        signal: AbortSignal.timeout(10_000),
      })
      if (!response.ok) throw new Error(`${response.status} ${await response.text()}`)
    } catch (error) {
      // the message's text is left out: it holds a link that signs in
      console.error(`[mail] Resend did not send "${subject}": ${(error as Error).message}`)
      throw error
    }
  },
})

export const mail = (): Mail => {
  const apiKey = secret('RESEND_API_KEY')
  return apiKey ? resendMail(apiKey, process.env.MAIL_FROM || DEFAULT_FROM) : localMail
}
