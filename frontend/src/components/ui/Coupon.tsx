import { ReactNode, useEffect, useRef, useState } from 'react'
import clsx from 'clsx'

/* ------------------------------------------------------------------ */
/* Stamp: the state vocabulary of the whole app                        */
/* ------------------------------------------------------------------ */

export type StampTone = 'red' | 'navy' | 'carbon' | 'green' | 'ochre' | 'muted'

// Literal class names so Tailwind keeps them (dynamic `stamp-${tone}` would be purged)
const TONE_CLASS: Record<StampTone, string> = {
  red: 'stamp-red',
  navy: 'stamp-navy',
  carbon: 'stamp-carbon',
  green: 'stamp-green',
  ochre: 'stamp-ochre',
  muted: 'stamp-muted',
}

interface StampProps {
  children: ReactNode
  tone?: StampTone
  /** Rotated "wet stamp" look; use on coupons, not inside dense tables */
  tilt?: boolean
  size?: 'md' | 'lg'
  /** Re-plays the stamp-in animation whenever this value changes */
  pulseKey?: string | number
  className?: string
  title?: string
}

export function Stamp({ children, tone = 'navy', tilt = false, size = 'md', pulseKey, className, title }: StampProps) {
  const [animate, setAnimate] = useState(false)
  // Compare against the previous key (not a "first run" flag) so StrictMode's
  // double effect run never replays the stamp on mount.
  const prevKey = useRef(pulseKey)

  useEffect(() => {
    if (prevKey.current === pulseKey) return
    prevKey.current = pulseKey
    setAnimate(true)
    const t = window.setTimeout(() => setAnimate(false), 320)
    return () => window.clearTimeout(t)
  }, [pulseKey])

  return (
    <span
      title={title}
      className={clsx(
        'stamp',
        TONE_CLASS[tone],
        size === 'lg' && 'stamp-lg',
        tilt && 'stamp-tilt',
        animate && 'animate-stamp-in',
        className
      )}
      style={tilt ? ({ ['--stamp-rot' as string]: '-6deg' } as React.CSSProperties) : undefined}
    >
      {children}
    </span>
  )
}

/* ------------------------------------------------------------------ */
/* Coupon: a ruled white sheet with a tabbed caps head                 */
/* ------------------------------------------------------------------ */

interface CouponProps {
  title?: ReactNode
  /** Right side of the head: counts, links, actions */
  aside?: ReactNode
  children: ReactNode
  className?: string
  bodyClassName?: string
  as?: 'section' | 'div' | 'article'
}

export function Coupon({ title, aside, children, className, bodyClassName, as: Tag = 'section' }: CouponProps) {
  return (
    <Tag className={clsx('coupon flex flex-col min-w-0', className)}>
      {(title || aside) && (
        <header className="coupon-head">
          {typeof title === 'string' ? <h2>{title}</h2> : title}
          {aside && <div className="flex items-center gap-3 text-sm text-stock-600">{aside}</div>}
        </header>
      )}
      <div className={clsx('flex-1 min-h-0', bodyClassName)}>{children}</div>
    </Tag>
  )
}

/* ------------------------------------------------------------------ */
/* Page header: condensed caps title, plain meta line, actions         */
/* ------------------------------------------------------------------ */

interface PageHeaderProps {
  title: string
  meta?: ReactNode
  actions?: ReactNode
}

export function PageHeader({ title, meta, actions }: PageHeaderProps) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 pb-5">
      <div className="min-w-0">
        <h1 className="page-title">{title}</h1>
        {meta && <p className="mt-1.5 text-[15px] text-stock-600">{meta}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Empty line inside a coupon book                                     */
/* ------------------------------------------------------------------ */

export function EmptyLine({ children }: { children: ReactNode }) {
  return <p className="px-4 py-6 text-[15px] text-stock-600">{children}</p>
}

/* ------------------------------------------------------------------ */
/* Official logo slot                                                  */
/* ------------------------------------------------------------------ */

/**
 * Renders the official Oltu Belediyesi emblem from /brand/oltu-belediyesi-logo.png
 * (source: oltu.bel.tr site icon, masked to its circle). The logo is never drawn
 * or approximated in code: if the file is missing, an empty, labelled slot shows.
 */
export function LogoSlot({ className, inverted = false }: { className?: string; inverted?: boolean }) {
  const sources = ['/brand/oltu-belediyesi-logo.png']
  const [index, setIndex] = useState(0)

  if (index >= sources.length) {
    return (
      <span
        aria-hidden="true"
        className={clsx(
          'inline-flex items-center justify-center border border-dashed font-cond font-bold uppercase text-2xs',
          inverted ? 'border-navy-300 text-navy-200' : 'border-navy-400 text-navy-500',
          className
        )}
      >
        Logo
      </span>
    )
  }

  return (
    <img
      src={sources[index]}
      alt="Oltu Belediyesi logosu"
      width={225}
      height={225}
      decoding="async"
      className={clsx('object-contain', className)}
      onError={() => setIndex((i) => i + 1)}
    />
  )
}
