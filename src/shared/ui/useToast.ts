// The message of the one toast, which goes away by itself.
import { useCallback, useEffect, useState } from 'react'

export function useToast() {
  // a new object each time, so that the same message again starts its time afresh
  const [toast, setToast] = useState<{ text: string } | null>(null)

  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(null), 2600)
    return () => clearTimeout(timer)
  }, [toast])

  const show = useCallback((text: string) => setToast({ text }), [])
  return [toast?.text ?? null, show] as const
}
