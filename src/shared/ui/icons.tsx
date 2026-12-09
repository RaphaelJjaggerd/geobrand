export function CloseIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  )
}

function LineIcon({ size = 18, width = 2.2, d }: { size?: number; width?: number; d: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={width}
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d={d} />
    </svg>
  )
}

export const HelpIcon = () => (
  <LineIcon width={2.4} d="M9 9a3 3 0 1 1 4.5 2.6c-.9.5-1.5 1.2-1.5 2.4M12 18h.01" />
)
export const GlobeIcon = () => (
  <LineIcon d="M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18" />
)
export const ArchiveIcon = () => (
  <LineIcon d="M6 5h12a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM4 10h16M9 3v4M15 3v4" />
)
export const StatsIcon = () => <LineIcon d="M5 20V10M12 20V4M19 20v-7" />
export const PlusIcon = () => <LineIcon width={2.4} d="M12 5v14M5 12h14" />
export const MinusIcon = () => <LineIcon width={2.4} d="M5 12h14" />
export const WholeWorldIcon = () => (
  <LineIcon width={2.4} d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
)
export const FlagIcon = () => <LineIcon d="M5 21V4M5 4h11l-2.5 4 2.5 4H5" />
