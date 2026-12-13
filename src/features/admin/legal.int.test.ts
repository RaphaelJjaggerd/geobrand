import { sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import { CONTACT_PLACEHOLDER, DEFAULT_LEGAL_TEXTS } from '~/core/legal'
import { DEFAULT_SETTINGS } from '~/core/settings'
import { adminActions, type AdminCaller } from './admin.server'
import { createDb } from '~/shared/db/client'
import { auditLog, settings, user } from '~/shared/db/schema'
import { databaseUrl } from '~/shared/db/url'

import { legalPage } from '~/shared/db/legal'

const db = createDb(databaseUrl())
afterAll(() => db.$client.end())

const owner: AdminCaller = { userId: 'owner', role: 'admin', now: new Date('2026-03-10T12:00:00Z') }

beforeEach(async () => {
  await db.execute(sql`truncate audit_log, settings restart identity cascade`)
  await db.execute(sql`delete from "user"`)
  await db
    .insert(user)
    .values({ id: 'owner', name: 'Owner', email: 'owner@example.com', role: 'admin' })
  await db.insert(settings).values({ id: 1, json: { round1Date: '2026-03-01' } })
})

const saveLegal = (legal: Partial<typeof DEFAULT_SETTINGS.legal>) =>
  adminActions.saveSettings(db, owner, {
    ...DEFAULT_SETTINGS,
    legal: { ...DEFAULT_SETTINGS.legal, ...legal },
  })

const texts = (blocks: { text: string }[]) => blocks.map((b) => b.text).join('\n')

describe('the legal pages', () => {
  it('show the draft with the placeholder until a text and an address are saved', async () => {
    const blocks = await legalPage(db, 'refunds')

    expect(texts(blocks)).toContain(CONTACT_PLACEHOLDER)
    expect(texts(blocks)).toContain('A refund is made in Stripe or Paystack')
    // the corrected credits line (card 8.2a)
    expect(DEFAULT_LEGAL_TEXTS.terms).toContain('Map and city data credits are in the footer')
    expect(DEFAULT_LEGAL_TEXTS.terms).not.toContain('home screen')
  })

  it('return the saved text and contact address on the next read, and the save is audited', async () => {
    await saveLegal({
      privacy: '## Our promise\n\nWe keep little.\n\nWrite to {contact}.',
      contact: 'hi@example.com',
    })

    expect(await legalPage(db, 'privacy')).toEqual([
      { kind: 'heading', text: 'Our promise' },
      { kind: 'paragraph', text: 'We keep little.' },
      { kind: 'paragraph', text: 'Write to hi@example.com.' },
    ])
    expect(texts(await legalPage(db, 'terms'))).toContain('hi@example.com')
    expect(texts(await legalPage(db, 'refunds'))).toContain('hi@example.com')
    const [row] = await db.select().from(auditLog)
    expect(row).toMatchObject({
      action: 'settings.save',
      after: {
        legal: {
          contact: 'hi@example.com',
          privacy: '## Our promise\n\nWe keep little.\n\nWrite to {contact}.',
        },
      },
    })
  })

  it('hold a script tag as plain characters, never as markup', async () => {
    await saveLegal({ terms: '<script>alert(1)</script>' })

    expect(await legalPage(db, 'terms')).toEqual([
      { kind: 'paragraph', text: '<script>alert(1)</script>' },
    ])
  })

  it('fall back to the draft when a saved text is blanked', async () => {
    await saveLegal({ terms: 'Something' })
    await saveLegal({ terms: '  ' })

    expect(texts(await legalPage(db, 'terms'))).toContain('By playing you agree')
  })
})
