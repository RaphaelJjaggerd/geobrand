export const tones = { paper: 'bg-paper', sun: 'bg-sun', lime: 'bg-lime', pink: 'bg-pink' }
export type PillTone = Extract<keyof typeof tones, 'lime' | 'sun'>

type Props = { value: string; label: string; tone?: keyof typeof tones }

export function Tile({ value, label, tone = 'paper' }: Props) {
  return (
    <div
      className={`flex flex-col rounded-[18px] border-3 border-ink p-3.5 shadow-drop ${tones[tone]}`}
    >
      <b className="text-3xl font-extrabold leading-tight tracking-tight tabular-nums">{value}</b>
      <span className="text-[13px] font-bold">{label}</span>
    </div>
  )
}
