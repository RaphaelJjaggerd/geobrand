// The data credits (PRD §3.12), shown in How to play and in Today's footer.
export const CREDITS =
  "Map data: Natural Earth, and OCHA for Kenya's counties. City data: GeoNames (CC BY 4.0)."

export function Credits({ className }: { className?: string }) {
  return (
    <p data-testid="credits" className={className}>
      {CREDITS}
    </p>
  )
}
