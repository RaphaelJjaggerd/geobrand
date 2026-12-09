// A brand's logo in the entry editor (PRD §3.9, D24): preview, upload, remove, and the
// "hide logo" switch. The preview is the player's own address, so it shows what they get.
import { useRouter } from '@tanstack/react-router'
import { useEffect, useState, type ChangeEvent } from 'react'

import { Button } from '~/shared/ui/Button'

import { adminRemoveLogo, adminSetLogoHidden, adminUploadLogo } from './functions'
import { LOGO_MAX_BYTES } from './inputs'

const LOGO_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const
type LogoType = (typeof LOGO_TYPES)[number]

type Props = { id: number; logoKey: string | null; logoHidden: boolean; domain: string | null }

const toBase64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
    reader.onerror = () => reject(new Error('The file could not be read'))
    reader.readAsDataURL(file)
  })

export function LogoPanel({ id, logoKey, logoHidden, domain }: Props) {
  const router = useRouter()
  const [problem, setProblem] = useState('')
  // 'checking' until the image has answered. The <img> is rendered only after mount, so its
  // error event cannot fire before the handler is attached (a full page load).
  const [shown, setShown] = useState<'checking' | 'ok' | 'none'>('checking')
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])

  async function run(change: () => Promise<unknown>) {
    setProblem('')
    try {
      await change()
      setShown('checking')
      await router.invalidate()
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'The change failed')
    }
  }

  async function upload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (!LOGO_TYPES.includes(file.type as LogoType))
      return setProblem('A logo must be a PNG, JPEG or WebP')
    if (file.size > LOGO_MAX_BYTES)
      return setProblem(`A logo must be at most ${LOGO_MAX_BYTES / 1000} KB`)
    await run(async () =>
      adminUploadLogo({
        data: { id, contentType: file.type as LogoType, data: await toBase64(file) },
      }),
    )
  }

  return (
    <fieldset className="grid gap-3 rounded-xl border-3 border-ink p-3 sm:col-span-2">
      <legend className="px-1 font-bold">Logo</legend>
      <div className="flex items-center gap-3">
        <span className="flex size-13 flex-none items-center justify-center overflow-hidden rounded-[14px] border-3 border-ink bg-paper">
          {mounted && shown !== 'none' && (
            <img
              data-testid="logo-preview"
              // a new upload gets a new key, so the browser's one day cache is stepped around
              src={`/api/logo/${id}?v=${logoKey ?? domain ?? ''}-${logoHidden}`}
              alt=""
              className="size-full object-contain"
              onError={() => setShown('none')}
              onLoad={() => setShown('ok')}
            />
          )}
        </span>
        <p className="text-sm" data-testid="logo-state">
          {shown === 'checking'
            ? 'Checking the logo…'
            : shown === 'none'
              ? logoHidden
                ? 'Hidden: players see the initials'
                : 'No logo: players see the initials'
              : logoKey
                ? 'Uploaded logo'
                : 'Logo from logo.dev'}
        </p>
      </div>
      <label className="grid gap-1 text-sm font-bold">
        Upload a logo (PNG, JPEG or WebP, up to {LOGO_MAX_BYTES / 1000} KB)
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp"
          data-testid="logo-file"
          onChange={upload}
        />
      </label>
      <label className="flex items-center gap-2 text-sm font-bold">
        <input
          type="checkbox"
          data-testid="logo-hidden"
          checked={logoHidden}
          onChange={(event) =>
            run(() => adminSetLogoHidden({ data: { id, hidden: event.target.checked } }))
          }
        />
        Hide logo (show the initials instead)
      </label>
      <div className="flex flex-wrap gap-2">
        {logoKey && (
          <Button
            type="button"
            className="h-10"
            onClick={() => run(() => adminRemoveLogo({ data: { id } }))}
          >
            Remove the upload
          </Button>
        )}
      </div>
      {problem && (
        <p role="alert" className="font-bold">
          {problem}
        </p>
      )}
    </fieldset>
  )
}
