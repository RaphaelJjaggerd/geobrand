// A QR code drawn in the browser (PRD §3.15): the modules as squares in an SVG.
import qrcode from 'qrcode-generator'
import { useMemo } from 'react'

export function Qr({ text, label }: { text: string; label: string }) {
  const cells = useMemo(() => {
    const code = qrcode(0, 'M')
    code.addData(text)
    code.make()
    const size = code.getModuleCount()
    const dark: [number, number][] = []
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) if (code.isDark(y, x)) dark.push([x, y])
    return { size, dark }
  }, [text])
  const quiet = 4
  const span = cells.size + quiet * 2
  return (
    <svg
      role="img"
      aria-label={label}
      data-qr={text}
      viewBox={`0 0 ${span} ${span}`}
      className="h-44 w-44 bg-white"
      shapeRendering="crispEdges"
    >
      {cells.dark.map(([x, y]) => (
        <rect key={`${x}-${y}`} x={x + quiet} y={y + quiet} width="1" height="1" fill="#000" />
      ))}
    </svg>
  )
}
