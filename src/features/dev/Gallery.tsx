// Development page showing every component of the UI kit.
import { useEffect, useState, type ReactNode } from 'react'

import { mapStyle } from '~/shared/geo/view/skin'
import { Button, IconButton } from '~/shared/ui/Button'
import { Chip } from '~/shared/ui/Chip'
import { Globe } from '~/shared/ui/Globe'
import { Panel } from '~/shared/ui/Panel'
import { Pips } from '~/shared/ui/Pips'
import { Dot, Row } from '~/shared/ui/Row'
import { Sheet } from '~/shared/ui/Sheet'
import { Tabs } from '~/shared/ui/Tabs'
import { Tile } from '~/shared/ui/Tile'
import { TimerBar } from '~/shared/ui/TimerBar'
import { Toast } from '~/shared/ui/Toast'

const dot = <span aria-hidden="true">●</span>
const tabs = [
  { href: '/dev/ui', label: 'Today', icon: dot },
  { href: '/archive', label: 'Archive', icon: dot },
  { href: '/stats', label: 'Stats', icon: dot },
]

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-lg font-extrabold">{title}</h2>
      {children}
    </section>
  )
}

export function Gallery() {
  const [ready, setReady] = useState(false)
  const [sheet, setSheet] = useState(false)
  const [toast, setToast] = useState<string | null>(null)

  useEffect(() => setReady(true), [])

  return (
    <main className="mx-auto flex max-w-[560px] flex-col gap-6 p-4">
      <h1 className="text-3xl font-extrabold tracking-tight">UI kit</h1>

      <Section title="Buttons">
        <Button look="primary">Lock it in</Button>
        <Button look="blue">Share result</Button>
        <div className="grid grid-cols-2 gap-2.5">
          <Button look="lime">Practice</Button>
          <Button look="sun">Play friends</Button>
          <Button>Done</Button>
          <Button disabled>Disabled</Button>
        </div>
        <div className="flex gap-2.5">
          <Button look="small">Hint</Button>
          <IconButton label="How to play">?</IconButton>
          <IconButton label="Help" round>
            ?
          </IconButton>
        </div>
      </Section>

      <Section title="Chips">
        <div className="flex flex-wrap gap-2">
          <Chip>7 days free</Chip>
          <Chip tone="sun">12</Chip>
          <Chip onClick={() => setToast('Signed out')}>Sign in</Chip>
        </div>
      </Section>

      <Section title="Panels">
        <Panel className="p-4" data-testid="panel">
          Everyone pins the same five at the same time.
        </Panel>
      </Section>

      <Section title="Rows">
        <Row lead={<Dot grade="good" />} title="Safaricom" sub="Nairobi, Kenya">
          <b className="tabular-nums">1,000</b>
        </Row>
        <Row
          lead={<Dot grade="close" />}
          title="A very long name that cannot fit on one line of a phone screen at all"
          sub="A very long place name that cannot fit on one line of a phone screen either"
          you
        >
          <b className="tabular-nums">640</b>
        </Row>
        <Row lead={<Dot grade="bad" />} title="Round 141" onClick={() => setToast('Round 141')}>
          <b>Play</b>
        </Row>
      </Section>

      <Section title="Tiles">
        <div className="grid grid-cols-2 gap-2.5 web:grid-cols-4">
          <Tile tone="sun" value="12" label="Day streak" />
          <Tile tone="lime" value="4,620" label="Best score" />
          <Tile value="141" label="Rounds played" />
          <Tile tone="pink" value="64%" label="Right region" />
        </div>
      </Section>

      <Section title="Pips">
        <Pips pips={['good', 'close', 'bad', 'now', 'todo']} />
      </Section>

      <Section title="Timer bar">
        <TimerBar left={21} total={30} />
        <TimerBar left={4} total={30} low />
      </Section>

      <Section title="Tabs">
        <div>
          <Tabs tabs={tabs} current="/dev/ui" />
        </div>
      </Section>

      <Section title="Sheet and toast">
        <Button disabled={!ready} onClick={() => setSheet(true)}>
          Open sheet
        </Button>
        <Button disabled={!ready} onClick={() => setToast('Copied to the clipboard')}>
          Show toast
        </Button>
      </Section>

      <Section title="Globe">
        <Globe className="h-64" options={{ style: mapStyle }} />
      </Section>

      <Sheet open={sheet} title="Report this answer" onClose={() => setSheet(false)}>
        <p>What is wrong with it?</p>
        <Button look="primary" onClick={() => setToast('Report sent')}>
          Send report
        </Button>
      </Sheet>
      <Toast message={toast} />
    </main>
  )
}
