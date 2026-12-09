import type { ComponentProps } from 'react'

export function Panel({ className = '', ...props }: ComponentProps<'div'>) {
  return (
    <div
      className={`rounded-[18px] border-3 border-ink bg-paper shadow-panel ${className}`}
      {...props}
    />
  )
}
