import { useEffect, useRef } from 'react'
import clsx from 'clsx'
import { AlertTriangle, X } from 'lucide-react'
import { Stamp } from '@/components/ui/Coupon'

export interface EmployeeBreakdown {
  id: string
  name: string
  shiftCount: number
  totalHours: number
  slots: {
    morning: number
    afternoon: number
    night: number
  }
  weekendShifts: number
  violations: string[]
}

export interface GenerationResults {
  metrics?: {
    efficiency_score?: number
    fairness_score?: number
    coverage_percentage?: number
    constraint_violations?: number
    total_hours_assigned?: number
  }
  violations?: string[]
  recommendations?: string[]
  totalShifts?: number
  employeeCount?: number
  employeeBreakdown?: EmployeeBreakdown[]
}

const pct = (value: number) =>
  `%${value.toLocaleString('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}`

interface Figure {
  key: string
  label: string
  value: string
}

function figuresOf(r: GenerationResults): Figure[] {
  const m = r.metrics
  const out: Figure[] = []
  if (m?.coverage_percentage !== undefined)
    out.push({
      key: 'cov',
      label: 'Kapsam',
      value: pct(m.coverage_percentage),
    })
  if (m?.fairness_score !== undefined)
    out.push({
      key: 'fair',
      label: 'Denge skoru',
      value: pct(m.fairness_score * 100),
    })
  if (m?.efficiency_score !== undefined)
    out.push({
      key: 'eff',
      label: 'Verimlilik',
      value: pct(m.efficiency_score * 100),
    })
  if (r.totalShifts !== undefined) out.push({ key: 'tot', label: 'Vardiya', value: String(r.totalShifts) })
  if (r.employeeCount !== undefined) out.push({ key: 'emp', label: 'Çalışan', value: String(r.employeeCount) })
  return out
}

/** Verdict stamp, derived only from what the generator returned */
export function GenerationVerdict({ results, size = 'lg' }: { results: GenerationResults; size?: 'md' | 'lg' }) {
  const warnings = results.violations?.length ?? 0
  const constraintViolations = results.metrics?.constraint_violations
  if (warnings > 0) {
    return (
      <Stamp tone="ochre" tilt size={size} pulseKey={warnings}>
        {warnings} uyarı
      </Stamp>
    )
  }
  if (constraintViolations === 0) {
    return (
      <Stamp tone="green" tilt size={size}>
        İhlal yok
      </Stamp>
    )
  }
  return null
}

/** Perforated row of figure cells */
function FigureRow({ figures, compact }: { figures: Figure[]; compact?: boolean }) {
  if (figures.length === 0) return null
  return (
    <dl className={clsx('grid', compact ? 'grid-cols-3 sm:grid-cols-5' : 'grid-cols-2 sm:grid-cols-5')}>
      {figures.map((f, i) => (
        <div
          key={f.key}
          className={clsx(
            'border-dashed border-navy-900/60 px-4 py-3',
            i > 0 && 'sm:border-l',
            compact ? i % 3 !== 0 && 'border-l' : i % 2 === 1 && 'border-l',
            compact ? i >= 3 && 'border-t sm:border-t-0' : i >= 2 && 'border-t sm:border-t-0',
            !compact && i === figures.length - 1 && figures.length % 2 === 1 && 'col-span-2 sm:col-span-1',
          )}
        >
          <dt className="label-caps !text-xs !text-navy-700">{f.label}</dt>
          <dd className={clsx('figure leading-none mt-1', compact ? 'text-2xl' : 'text-[34px]')}>{f.value}</dd>
        </div>
      ))}
    </dl>
  )
}

/* ------------------------------------------------------------------ */
/* Inline coupon: the last generation stays on the page                */
/* ------------------------------------------------------------------ */

export function GenerationSummaryCoupon({ results, onOpen }: { results: GenerationResults; onOpen: () => void }) {
  return (
    <section className="coupon" aria-label="Son vardiya üretimi">
      <header className="coupon-head">
        <h2>Son üretim sonucu</h2>
        <div className="flex items-center gap-3">
          <GenerationVerdict results={results} size="md" />
          <button type="button" className="btn-ghost btn-sm" onClick={onOpen}>
            Ayrıntılar
          </button>
        </div>
      </header>
      <FigureRow figures={figuresOf(results)} compact />
    </section>
  )
}

/* ------------------------------------------------------------------ */
/* Result dialog                                                       */
/* ------------------------------------------------------------------ */

export function GenerationResultsDialog({ results, onClose }: { results: GenerationResults; onClose: () => void }) {
  const panelRef = useRef<HTMLDivElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    closeRef.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onCloseRef.current()
        return
      }
      if (e.key !== 'Tab' || !panelRef.current) return
      const focusable = panelRef.current.querySelectorAll<HTMLElement>(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
      )
      if (focusable.length === 0) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      previous?.focus?.()
    }
  }, [])

  const breakdown = results.employeeBreakdown ?? []
  const totalHours = breakdown.reduce((sum, emp) => sum + emp.totalHours, 0)
  const withViolations = breakdown.filter((emp) => emp.violations && emp.violations.length > 0).length

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto">
      <div className="fixed inset-0 bg-navy-950/60" onClick={onClose} aria-hidden="true" />
      <div className="relative flex min-h-full items-start justify-center px-3 py-6 sm:px-6 sm:py-12">
        <div
          ref={panelRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby="generation-results-title"
          className="coupon relative w-full max-w-3xl shadow-xl"
        >
          <header className="coupon-head">
            <h2 id="generation-results-title">Vardiya planı üretildi</h2>
            <div className="flex items-center gap-3">
              <GenerationVerdict results={results} size="md" />
              <button
                ref={closeRef}
                type="button"
                onClick={onClose}
                className="-mr-2 inline-flex h-10 w-10 items-center justify-center text-navy-700 hover:bg-navy-50 hover:text-navy-900"
                aria-label="Kapat"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
          </header>

          <FigureRow figures={figuresOf(results)} />

          {results.violations && results.violations.length > 0 && (
            <section className="border-t border-navy-900">
              <h3 className="label-caps px-4 pt-3 pb-1">
                Uyarılar <span className="figure">{results.violations.length}</span>
              </h3>
              <ul>
                {results.violations.map((violation, index) => (
                  <li key={index} className="book-row flex items-start gap-2.5 px-4 py-2">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-ochre-600" aria-hidden="true" />
                    <span>{violation}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {results.recommendations && results.recommendations.length > 0 && (
            <section className="border-t border-navy-900">
              <h3 className="label-caps px-4 pt-3 pb-1">
                Öneriler <span className="figure">{results.recommendations.length}</span>
              </h3>
              <ul>
                {results.recommendations.map((recommendation, index) => (
                  <li key={index} className="book-row px-4 py-2 text-stock-700">
                    {recommendation}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {breakdown.length > 0 && (
            <section className="border-t border-navy-900">
              <h3 className="label-caps px-4 pt-3 pb-1">
                Çalışan dağılımı <span className="figure">{breakdown.length}</span>
              </h3>
              <div className="max-h-96 overflow-auto">
                <table className="table-ruled min-w-[640px]">
                  <thead className="sticky top-0">
                    <tr>
                      <th scope="col">Çalışan</th>
                      <th scope="col" className="text-right">
                        Vardiya
                      </th>
                      <th scope="col" className="text-right">
                        Saat
                      </th>
                      <th scope="col" className="text-right">
                        Sabah
                      </th>
                      <th scope="col" className="text-right">
                        Öğle
                      </th>
                      <th scope="col" className="text-right">
                        Gece
                      </th>
                      <th scope="col" className="text-right">
                        Hafta sonu
                      </th>
                      <th scope="col" className="text-right">
                        Durum
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {breakdown.map((emp) => {
                      const hasViolations = emp.violations && emp.violations.length > 0
                      const isOverworked = emp.totalHours > 40
                      const tooManyWeekends = emp.weekendShifts > 2
                      return (
                        <tr key={emp.id}>
                          <td className="font-semibold whitespace-nowrap">{emp.name}</td>
                          <td className="text-right">
                            <span className="figure">{emp.shiftCount}</span>
                          </td>
                          <td className="text-right">
                            <span className={clsx('figure', isOverworked && '!text-stamp-600')}>
                              {emp.totalHours} sa
                            </span>
                          </td>
                          <td className="text-right">
                            <span className="figure">{emp.slots.morning}</span>
                          </td>
                          <td className="text-right">
                            <span className="figure">{emp.slots.afternoon}</span>
                          </td>
                          <td className="text-right">
                            <span className="figure">{emp.slots.night}</span>
                          </td>
                          <td className="text-right">
                            <span className={clsx('figure', tooManyWeekends && '!text-ochre-700')}>
                              {emp.weekendShifts}
                            </span>
                          </td>
                          <td className="text-right">
                            {hasViolations ? (
                              <Stamp tone="ochre" title={emp.violations.join(', ')}>
                                İhlal
                              </Stamp>
                            ) : (
                              <span className="text-sm text-stock-600">Uygun</span>
                            )}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
              <dl className="grid grid-cols-3 border-t border-navy-900">
                <div className="px-4 py-3">
                  <dt className="text-sm text-stock-600">Toplam saat</dt>
                  <dd className="figure text-xl">{totalHours} sa</dd>
                </div>
                <div className="border-l border-dashed border-navy-900/60 px-4 py-3">
                  <dt className="text-sm text-stock-600">Ortalama / çalışan</dt>
                  <dd className="figure text-xl">
                    {(totalHours / breakdown.length).toLocaleString('tr-TR', {
                      maximumFractionDigits: 1,
                    })}{' '}
                    sa
                  </dd>
                </div>
                <div className="border-l border-dashed border-navy-900/60 px-4 py-3">
                  <dt className="text-sm text-stock-600">İhlalli çalışan</dt>
                  <dd className={clsx('figure text-xl', withViolations > 0 && '!text-stamp-600')}>{withViolations}</dd>
                </div>
              </dl>
            </section>
          )}

          <footer className="flex justify-end border-t border-navy-900 px-4 py-3">
            <button type="button" onClick={onClose} className="btn-secondary">
              Tamam
            </button>
          </footer>
        </div>
      </div>
    </div>
  )
}
