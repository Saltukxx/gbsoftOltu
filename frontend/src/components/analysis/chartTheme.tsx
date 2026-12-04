import type { ReactNode } from 'react'
import clsx from 'clsx'

/*
 * Chart ink for the Kupon ve Mühür system.
 * Series use carbon, navy, ochre and field in that order; stamp red is kept
 * for alarm series only. Gridlines are stock, axes navy, tooltips are square
 * white slips with a navy hairline.
 */

export const INK = {
  carbon: '#4B2E83', // carbon-700
  navy: '#0E1C40', // navy-900
  ochre: '#A9751A', // ochre-500
  field: '#2F7650', // field-500
  stamp: '#C4262E', // stamp-500, alarm only
  grid: '#E2E2DD', // stock-200
  axis: '#243259', // navy-700
} as const

export const SERIES = [INK.carbon, INK.navy, INK.ochre, INK.field] as const

export const gridProps = {
  stroke: INK.grid,
  strokeDasharray: '4 4',
  vertical: false,
} as const

const tick = { fill: INK.axis, fontSize: 12, fontFamily: '"Sofia Sans Variable", "Sofia Sans", system-ui, sans-serif' }

export const axisProps = {
  stroke: INK.axis,
  tick,
  tickLine: false,
  axisLine: { stroke: INK.axis },
} as const

export const legendProps = {
  iconType: 'square' as const,
  iconSize: 10,
  wrapperStyle: { fontSize: 13, color: INK.axis, paddingTop: 8 },
  // Legend text stays navy ink; only the swatch carries the series colour
  formatter: (value: string) => <span style={{ color: INK.axis }}>{value}</span>,
}

const numberFmt = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 2 })
export const fmt = (n: number, digits = 2) =>
  new Intl.NumberFormat('tr-TR', { maximumFractionDigits: digits }).format(n)

interface TooltipEntry {
  name?: string | number
  value?: number | string
  color?: string
  payload?: Record<string, unknown>
}

/** Square white tooltip slip with navy border; pass as <Tooltip content={<ChartTooltip />} /> */
export function ChartTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean
  payload?: TooltipEntry[]
  label?: string | number
}) {
  if (!active || !payload || payload.length === 0) return null
  return (
    <div className="border border-navy-900 bg-coupon px-3 py-2 text-sm shadow-md">
      {label !== undefined && label !== '' && <p className="label-caps mb-1 text-xs">{label}</p>}
      <ul className="space-y-0.5">
        {payload.map((entry, i) => (
          <li key={i} className="flex items-center gap-2">
            <span aria-hidden="true" className="inline-block h-2.5 w-2.5" style={{ background: entry.color }} />
            <span className="text-stock-700">{entry.name}</span>
            <span className="figure ml-auto pl-3">
              {typeof entry.value === 'number' ? numberFmt.format(entry.value) : entry.value}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

export const tooltipCursor = { fill: 'rgba(14, 28, 64, 0.06)' }

/* ------------------------------------------------------------------ */
/* Labels for enum keys coming from the API                             */
/* ------------------------------------------------------------------ */

const LABELS: Record<string, string> = {
  TRUCK: 'Kamyon',
  CAR: 'Otomobil',
  MOTORCYCLE: 'Motosiklet',
  HEAVY_MACHINERY: 'İş makinesi',
  AMBULANCE: 'Ambulans',
  FIRE_TRUCK: 'İtfaiye aracı',
  GASOLINE: 'Benzin',
  DIESEL: 'Dizel',
  ELECTRIC: 'Elektrik',
  HYBRID: 'Hibrit',
}

export const keyLabel = (key: string) => LABELS[key] ?? key

/* ------------------------------------------------------------------ */
/* Figure row: carbon figures separated by perforations                 */
/* ------------------------------------------------------------------ */

export interface FigureItem {
  label: string
  value: string
  unit?: string
  note?: ReactNode
}

export function FigureRow({ items, className, ruled = true }: { items: FigureItem[]; className?: string; ruled?: boolean }) {
  return (
    <dl
      className={clsx(
        'grid grid-cols-2',
        ruled && 'border-b border-navy-900',
        items.length >= 4 ? 'lg:grid-cols-4' : 'lg:grid-cols-3',
        className
      )}
    >
      {items.map((item, i) => (
        <div
          key={item.label}
          className={clsx(
            'min-w-0 px-4 py-3.5 border-dashed border-navy-900',
            i % 2 === 1 && 'border-l',
            i >= 2 && 'border-t lg:border-t-0',
            i >= 1 && 'lg:border-l',
            items.length % 2 === 1 && i === items.length - 1 && 'col-span-2 lg:col-span-1'
          )}
        >
          <dt className="field-label mb-1">{item.label}</dt>
          <dd className="flex items-baseline gap-1.5">
            <span className="figure text-[28px] leading-none sm:text-[34px]">{item.value}</span>
            {item.unit && <span className="figure text-base text-carbon-500">{item.unit}</span>}
          </dd>
          {item.note && <dd className="mt-1 text-sm text-stock-600">{item.note}</dd>}
        </div>
      ))}
    </dl>
  )
}

/* ------------------------------------------------------------------ */
/* Chart panel: caps label over a chart, ruled from its siblings        */
/* ------------------------------------------------------------------ */

export function ChartPanel({
  title,
  aside,
  children,
  className,
}: {
  title: string
  aside?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <figure className={clsx('min-w-0 px-4 pb-4 pt-3.5', className)}>
      <figcaption className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <span className="label-caps text-navy-700 text-xs">{title}</span>
        {aside}
      </figcaption>
      {children}
    </figure>
  )
}

export function NoData({ children = 'Bu dönem için veri yok.' }: { children?: ReactNode }) {
  return <p className="flex h-40 items-center text-[15px] text-stock-600">{children}</p>
}
