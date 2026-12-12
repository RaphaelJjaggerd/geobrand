// The footer (PRD §3.12): the legal links and the data credits.
import { Link } from '@tanstack/react-router'

import { Credits } from '~/features/help'

/** `logoDev`: a logo.dev logo can show, so the attribution line is due (PRD §3.5). */
export function Footer({ className = '', logoDev }: { className?: string; logoDev?: boolean }) {
  return (
    <footer data-testid="footer" className={`flex flex-col gap-1.5 ${className}`}>
      <nav aria-label="Legal" className="flex gap-4 text-[13px] font-bold">
        <Link to="/privacy" className="py-1 underline">
          Privacy
        </Link>
        <Link to="/terms" className="py-1 underline">
          Terms
        </Link>
        <Link to="/refunds" className="py-1 underline">
          Refunds
        </Link>
      </nav>
      <Credits className="text-[11px] opacity-70" logoDev={logoDev} />
    </footer>
  )
}
