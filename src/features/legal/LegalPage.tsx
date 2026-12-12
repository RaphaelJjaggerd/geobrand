import { Link } from '@tanstack/react-router'

import { Panel } from '~/shared/ui/Panel'
import { Shell } from '~/shared/ui/Shell'

import { Footer } from './Footer'
import type { LegalDoc } from './texts'

export function LegalPage({ doc }: { doc: LegalDoc }) {
  return (
    <Shell current="/">
      <div className="mx-auto flex w-full max-w-[760px] flex-col gap-3.5 p-4 pt-[calc(16px+env(safe-area-inset-top))] web:pt-28">
        <Link to="/" className="text-[13px] font-extrabold underline">
          Back to Today
        </Link>
        <h1 className="text-3xl font-extrabold tracking-tight">{doc.title}</h1>
        <Panel
          data-testid="legal-text"
          className="flex flex-col gap-3 p-5 [&_h2]:mt-2 [&_h2]:text-lg [&_h2]:font-extrabold"
        >
          {doc.body}
        </Panel>
        <Footer className="pb-4" />
      </div>
    </Shell>
  )
}
