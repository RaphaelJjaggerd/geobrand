// Outgoing mail (PRD §3.13, §6). Locally a message is printed to the console and
// the last one per address is kept in memory, for the end-to-end run to read.
// 4.9 adds the production side (Resend) behind the same `Mail` type.
export type Message = { to: string; subject: string; text: string }
export type Mail = { send: (message: Message) => Promise<void> }

const last = new Map<string, Message>()

/** The last message sent to this address, if any (local side only). */
export const lastMessage = (to: string) => last.get(to.toLowerCase())

export const forgetMessages = () => last.clear()

const localMail: Mail = {
  send: async (message) => {
    last.set(message.to.toLowerCase(), message)
    console.log(`[mail] to ${message.to}: ${message.subject}\n${message.text}`)
  },
}

export const mail = (): Mail => localMail
