import type { ComponentProps } from 'react'

const looks = {
  plain: 'h-13 bg-paper text-[17px] font-bold',
  lime: 'h-13 bg-lime text-[17px] font-bold',
  sun: 'h-13 bg-sun text-[17px] font-bold',
  primary: 'h-15 bg-pink text-[22px] font-extrabold shadow-drop',
  // the primary's size in the Play friends button's yellow: the main action on the rooms pages
  sunBig: 'h-15 bg-sun text-[22px] font-extrabold shadow-drop',
  blue: 'h-15 bg-ocean text-xl font-extrabold text-paper shadow-drop',
  small: 'h-10 rounded-xl! bg-paper px-3! text-sm font-bold',
}

const press =
  'enabled:active:translate-x-[3px] enabled:active:translate-y-[3px] enabled:active:shadow-press'

type Props = ComponentProps<'button'> & { look?: keyof typeof looks }

export function Button({ look = 'plain', className = '', ...props }: Props) {
  return (
    <button
      type="button"
      className={`flex items-center justify-center gap-2 rounded-2xl border-3 border-ink px-4 transition-[translate,box-shadow] duration-75 disabled:bg-mist disabled:text-faded disabled:shadow-none ${press} ${looks[look]} ${className}`}
      {...props}
    />
  )
}

type IconProps = ComponentProps<'button'> & {
  label: string
  // the small round one of headers and sheets
  round?: boolean
}

export function IconButton({ label, round, className = '', ...props }: IconProps) {
  return (
    <button
      type="button"
      aria-label={label}
      className={`flex flex-none items-center justify-center border-3 border-ink bg-paper shadow-small active:translate-x-0.5 active:translate-y-0.5 active:shadow-press ${round ? 'size-9 rounded-full' : 'size-11 rounded-xl'} ${className}`}
      {...props}
    />
  )
}
