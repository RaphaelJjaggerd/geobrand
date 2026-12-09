import type { ReactNode } from 'react'

type Props = {
  tone?: 'paper' | 'sun'
  // given, the chip is a button
  onClick?: () => void
  children: ReactNode
}

export function Chip({ tone = 'paper', onClick, children }: Props) {
  const look = `inline-flex h-9 items-center gap-1.5 rounded-full border-3 border-ink px-3 font-extrabold tabular-nums shadow-small ${tone === 'sun' ? 'bg-sun' : 'bg-paper'}`
  return onClick ? (
    <button type="button" className={`${look} text-sm`} onClick={onClick}>
      {children}
    </button>
  ) : (
    <span className={look}>{children}</span>
  )
}
