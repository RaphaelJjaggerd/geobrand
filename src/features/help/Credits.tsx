// The data credits (PRD §3.12), shown in How to play and in Today's footer.
const CREDITS =
  "Map data: Natural Earth, and OCHA for Kenya's counties. City data: GeoNames (CC BY 4.0). Facts: Wikipedia (CC BY-SA 4.0)."

/** `logoDev`: a logo.dev logo can show, so the free plan's attribution line is due (PRD §3.5). */
export function Credits({ className, logoDev }: { className?: string; logoDev?: boolean }) {
  return (
    <p data-testid="credits" className={className}>
      {CREDITS}
      {logoDev && (
        <>
          {' '}
          <a href="https://logo.dev" target="_blank" rel="noreferrer" className="underline">
            Logos provided by Logo.dev
          </a>
        </>
      )}
    </p>
  )
}
