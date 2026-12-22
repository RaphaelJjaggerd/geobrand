import { useEffect, useState } from 'react'

/**
 * A tab hanging from the top edge, on admin accounts only. Not every player page has a
 * header, so it is not part of one. It is 16px tall: most pages have that much padding at the
 * top, and on the play screen, whose cards start at 12px, it covers no control. Signing in or out loads the page again, so asking once is enough.
 */
export function AdminLink() {
  const [href, setHref] = useState<string | null>(null)

  useEffect(() => {
    fetch('/api/admin-link')
      .then((response) => response.json() as Promise<{ href: string | null }>)
      .then((link) => setHref(link.href))
      // the address can still be typed
      .catch(console.error)
  }, [])

  if (!href) return null
  return (
    <a
      href={href}
      className="fixed left-1/2 top-[env(safe-area-inset-top)] z-30 flex h-4 -translate-x-1/2 items-center rounded-b-md border-2 border-t-0 border-ink bg-paper px-3 text-[11px] font-extrabold leading-none"
    >
      Admin
    </a>
  )
}
