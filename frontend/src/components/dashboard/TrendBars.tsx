export interface TrendPoint {
  label: string
  value: number
}

interface TrendBarsProps {
  points: TrendPoint[]
  unit?: string
  ariaLabel: string
  /** Bars at or above this value are inked in stamp red */
  alertAt?: number
  height?: number
}

/**
 * Carbon-ink bar strip with a dated baseline. Values are real counts or
 * measurements; an empty series renders an honest empty line.
 */
export function TrendBars({ points, unit = '', ariaLabel, alertAt, height = 96 }: TrendBarsProps) {
  if (!points.length) {
    return <p className="py-6 text-[15px] text-stock-600">Bu dönem için kayıt yok.</p>
  }

  const max = Math.max(...points.map((p) => p.value), 1)
  const last = points[points.length - 1]

  return (
    <figure aria-label={ariaLabel} className="m-0">
      <div className="flex items-end gap-[3px]" style={{ height }} role="img" aria-label={`${ariaLabel}: son değer ${last.value}${unit}`}>
        {points.map((p, i) => {
          const h = Math.max(2, Math.round((p.value / max) * height))
          const hot = alertAt !== undefined && p.value >= alertAt && p.value > 0
          return (
            <div
              key={`${p.label}-${i}`}
              title={`${p.label}: ${p.value}${unit}`}
              className={hot ? 'flex-1 bg-stamp-500' : i === points.length - 1 ? 'flex-1 bg-carbon-700' : 'flex-1 bg-carbon-300'}
              style={{ height: h }}
            />
          )
        })}
      </div>
      <figcaption className="mt-2 flex justify-between border-t border-navy-900 pt-1.5 text-sm text-stock-600">
        <span>{points[0].label}</span>
        <span>{last.label}</span>
      </figcaption>
    </figure>
  )
}
