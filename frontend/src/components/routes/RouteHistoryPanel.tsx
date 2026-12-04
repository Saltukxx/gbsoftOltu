/**
 * Route History Panel
 * Displays previously optimized routes with comparison functionality
 */

import { useState, useEffect, useRef } from 'react'
import clsx from 'clsx'
import { Eye, RefreshCw, X, ChevronDown } from 'lucide-react'
import { apiClient } from '@/services/api'
import { formatDistanceToNow } from 'date-fns'
import { tr } from 'date-fns/locale'
import { EmptyLine, Stamp } from '@/components/ui/Coupon'

export const ALGORITHM_LABEL: Record<string, string> = {
  nearest_neighbor: 'En yakın komşu',
  NEAREST_NEIGHBOR: 'En yakın komşu',
  genetic: 'Genetik',
  GENETIC: 'Genetik',
  ant_colony: 'Karınca kolonisi',
  ANT_COLONY: 'Karınca kolonisi',
  hybrid: 'Hibrit',
  HYBRID: 'Hibrit',
}

export const algorithmLabel = (algorithm?: string) =>
  algorithm ? ALGORITHM_LABEL[algorithm] ?? algorithm.replace(/_/g, ' ').toLocaleLowerCase('tr-TR') : '—'

const num1 = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 1 })
const num0 = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 })
const ago = (iso: string) => formatDistanceToNow(new Date(iso), { addSuffix: true, locale: tr })

interface RouteHistoryItem {
  id: string
  vehicleId: string
  vehicleRouteId?: string
  vehicle: {
    plateNumber: string
    type: string
    model: string
  }
  algorithm: string
  pattern: string
  optimizedDistance: number
  optimizedTime: number
  optimizedFuelCost: number
  distanceSavings?: number
  distanceSavingsPercent?: number
  timeSavings?: number
  timeSavingsPercent?: number
  fuelSavings?: number
  fuelSavingsPercent?: number
  numberOfStops: number
  optimizedPath: Array<[number, number]>
  isApplied: boolean
  createdAt: string
}

interface RouteHistoryPanelProps {
  vehicleId?: string
  onRouteSelect?: (route: RouteHistoryItem) => void
  onCompare?: (routes: RouteHistoryItem[]) => void
}

/** "12,4 km" with an optional "%8 tasarruf" line, figures in carbon */
function Metric({ label, value, unit, percent }: { label: string; value: string; unit: string; percent?: number }) {
  return (
    <div>
      <dt className="field-label mb-0.5">{label}</dt>
      <dd className="text-sm text-stock-600">
        <span className="figure text-lg leading-none">{value}</span> {unit}
        {!!percent && percent > 0 && (
          <span className="block text-xs">
            <span className="figure text-xs">%{num0.format(percent)}</span> tasarruf
          </span>
        )}
      </dd>
    </div>
  )
}

export function RouteHistoryPanel({
  vehicleId,
  onRouteSelect,
  onCompare,
}: RouteHistoryPanelProps) {
  const [history, setHistory] = useState<RouteHistoryItem[]>([])
  const [isLoading, setIsLoading] = useState(false)
  const [selectedRoutes, setSelectedRoutes] = useState<Set<string>>(new Set())
  const [compareMode, setCompareMode] = useState(false)
  const [expandedId, setExpandedId] = useState<string | null>(null)

  // Fetch history when vehicle changes
  useEffect(() => {
    if (vehicleId) {
      fetchHistory()
    }
  }, [vehicleId])

  const fetchHistory = async () => {
    if (!vehicleId) return

    setIsLoading(true)
    try {
      const response = await apiClient.getOptimizationHistory(vehicleId, 20)
      if (response.success && response.data) {
        setHistory(response.data)
      }
    } catch (error) {
      console.error('Failed to fetch route history:', error)
    } finally {
      setIsLoading(false)
    }
  }

  const handleRouteClick = (route: RouteHistoryItem) => {
    if (compareMode) {
      toggleRouteSelection(route.id)
    } else {
      onRouteSelect?.(route)
      setExpandedId(expandedId === route.id ? null : route.id)
    }
  }

  const toggleRouteSelection = (routeId: string) => {
    const newSelection = new Set(selectedRoutes)
    if (newSelection.has(routeId)) {
      newSelection.delete(routeId)
    } else {
      if (newSelection.size < 3) {
        // Limit to 3 routes for comparison
        newSelection.add(routeId)
      }
    }
    setSelectedRoutes(newSelection)
  }

  const handleCompare = () => {
    const routesToCompare = history.filter((route) => selectedRoutes.has(route.id))
    onCompare?.(routesToCompare)
  }

  const handleMarkAsApplied = async (routeId: string, e: React.MouseEvent) => {
    e.stopPropagation()
    try {
      await apiClient.markOptimizationAsApplied(routeId)
      // Refresh history
      fetchHistory()
    } catch (error) {
      console.error('Failed to mark route as applied:', error)
    }
  }

  if (!vehicleId) {
    return <EmptyLine>Geçmiş rotaları görüntülemek için bir araç seçin</EmptyLine>
  }

  return (
    <div className="flex h-full flex-col">
      {/* Header */}
      <div className="border-b border-dashed border-navy-900 px-4 py-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="sr-only">Rota Geçmişi</h2>
          <p className="text-sm text-stock-600">
            Seçili aracın son <span className="figure">{history.length}</span> optimizasyonu
          </p>
          <button
            onClick={fetchHistory}
            disabled={isLoading}
            className="inline-flex h-11 w-11 items-center justify-center text-navy-700 hover:bg-navy-50 hover:text-navy-900 disabled:opacity-50 sm:h-9 sm:w-9"
            aria-label="Geçmişi yenile"
          >
            <RefreshCw className={clsx('h-4 w-4', isLoading && 'animate-spin')} aria-hidden="true" />
          </button>
        </div>

        {/* Compare Mode Toggle */}
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <button
            onClick={() => {
              setCompareMode(!compareMode)
              setSelectedRoutes(new Set())
            }}
            aria-pressed={compareMode}
            className={clsx('btn-secondary btn-sm max-sm:h-11', compareMode && 'bg-navy-900 text-white')}
          >
            {compareMode ? 'Karşılaştırma Modunda' : 'Karşılaştır'}
          </button>

          {compareMode && selectedRoutes.size >= 2 && (
            <button onClick={handleCompare} className="btn-secondary btn-sm max-sm:h-11">
              <span className="figure text-sm">{selectedRoutes.size}</span> Rotayı Karşılaştır
            </button>
          )}
        </div>

        {compareMode && (
          <p className="mt-2 text-sm text-stock-600">
            Karşılaştırmak için en fazla 3 rota seçin (<span className="figure">{selectedRoutes.size}/3</span>)
          </p>
        )}
      </div>

      {/* History List */}
      <div className="flex-1 overflow-y-auto">
        {isLoading ? (
          <p className="flex items-center gap-2 px-4 py-6 label-caps" role="status">
            <span className="spinner h-4 w-4" aria-hidden="true" />
            Yükleniyor...
          </p>
        ) : history.length === 0 ? (
          <EmptyLine>Henüz optimize edilmiş rota yok</EmptyLine>
        ) : (
          <ul>
            {history.map((route) => {
              const isSelected = selectedRoutes.has(route.id)
              const isExpanded = expandedId === route.id

              return (
                <li
                  key={route.id}
                  className={clsx('book-row', isSelected && 'bg-carbon-50 ring-2 ring-inset ring-carbon-700')}
                >
                  <div className="flex items-start gap-3 px-4 pt-3">
                    {/* Selection Checkbox (in compare mode) */}
                    {compareMode && (
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleRouteSelection(route.id)}
                        disabled={!isSelected && selectedRoutes.size >= 3}
                        className="mt-1 h-5 w-5 shrink-0 accent-carbon-700"
                        aria-label={`${route.numberOfStops} duraklı rotayı karşılaştırmaya ekle`}
                      />
                    )}

                    <button
                      type="button"
                      onClick={() => handleRouteClick(route)}
                      aria-expanded={compareMode ? undefined : isExpanded}
                      className="min-w-0 flex-1 text-left"
                    >
                      <span className="flex flex-wrap items-baseline gap-x-2">
                        <span className="text-[15px] text-navy-900">
                          <span className="figure text-xl leading-none">{route.numberOfStops}</span> Durak
                        </span>
                        <span className="text-sm text-stock-600">· {algorithmLabel(route.algorithm)}</span>
                      </span>
                      <span className="mt-0.5 flex items-center gap-1 text-sm text-stock-600">
                        {ago(route.createdAt)}
                        {!compareMode && (
                          <ChevronDown
                            className={clsx('h-4 w-4 transition-transform', isExpanded && 'rotate-180')}
                            aria-hidden="true"
                          />
                        )}
                      </span>
                    </button>

                    <div className="shrink-0">
                      {route.isApplied ? (
                        <Stamp tone="green">
                          Uygulandı
                        </Stamp>
                      ) : (
                        !compareMode && (
                          <button
                            onClick={(e) => handleMarkAsApplied(route.id, e)}
                            className="btn-ghost btn-sm max-sm:h-11"
                          >
                            Uygula
                          </button>
                        )
                      )}
                    </div>
                  </div>

                  {/* Metrics */}
                  <dl className="grid grid-cols-3 gap-2 px-4 pb-3 pt-2.5">
                    <Metric
                      label="Mesafe"
                      value={num1.format(route.optimizedDistance / 1000)}
                      unit="km"
                      percent={route.distanceSavingsPercent}
                    />
                    <Metric label="Süre" value={num0.format(route.optimizedTime)} unit="dk" percent={route.timeSavingsPercent} />
                    <Metric
                      label="Yakıt"
                      value={num1.format(route.optimizedFuelCost)}
                      unit="L"
                      percent={route.fuelSavingsPercent}
                    />
                  </dl>

                  {/* Expanded Details */}
                  {isExpanded && !compareMode && (
                    <div className="mx-4 mb-3 border-t border-dashed border-navy-900 pt-2.5">
                      <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
                        <div>
                          <dt className="field-label mb-0">Algoritma</dt>
                          <dd>{algorithmLabel(route.algorithm)}</dd>
                        </div>
                        <div>
                          <dt className="field-label mb-0">Desen</dt>
                          <dd className="lowercase">{route.pattern}</dd>
                        </div>
                        <div>
                          <dt className="field-label mb-0">Araç</dt>
                          <dd className="figure uppercase">{route.vehicle.plateNumber}</dd>
                        </div>
                        <div>
                          <dt className="field-label mb-0">Durak Sayısı</dt>
                          <dd className="figure">{route.numberOfStops}</dd>
                        </div>
                      </dl>

                      {!!route.distanceSavings && (
                        <div className="mt-2.5">
                          <p className="field-label mb-0.5">Tasarruf</p>
                          <ul className="space-y-0.5 text-sm text-stock-700">
                            {route.distanceSavings > 0 && (
                              <li>
                                <span className="figure">{num1.format(route.distanceSavings / 1000)}</span> km mesafe
                              </li>
                            )}
                            {!!route.timeSavings && route.timeSavings > 0 && (
                              <li>
                                <span className="figure">{num0.format(route.timeSavings)}</span> dakika zaman
                              </li>
                            )}
                            {!!route.fuelSavings && route.fuelSavings > 0 && (
                              <li>
                                <span className="figure">{num1.format(route.fuelSavings)}</span> L yakıt
                              </li>
                            )}
                          </ul>
                        </div>
                      )}
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </div>
  )
}

/**
 * Route Comparison Modal
 */
interface RouteComparisonModalProps {
  routes: RouteHistoryItem[]
  onClose: () => void
  onSelectRoute?: (route: RouteHistoryItem) => void
}

export function RouteComparisonModal({
  routes,
  onClose,
  onSelectRoute,
}: RouteComparisonModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)

  // Focus the dialog on open, return focus to the opener on close
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null
    closeRef.current?.focus()
    return () => opener?.focus?.()
  }, [])

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation()
      onClose()
      return
    }
    if (e.key !== 'Tab' || !dialogRef.current) return
    const focusables = dialogRef.current.querySelectorAll<HTMLElement>(
      'button:not([disabled]), [href], input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])'
    )
    if (focusables.length === 0) return
    const first = focusables[0]
    const last = focusables[focusables.length - 1]
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault()
      last.focus()
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault()
      first.focus()
    }
  }

  if (routes.length === 0) return null

  // Calculate best route for each metric
  const bestDistance = routes.reduce((min, route) =>
    route.optimizedDistance < min.optimizedDistance ? route : min
  )
  const bestTime = routes.reduce((min, route) =>
    route.optimizedTime < min.optimizedTime ? route : min
  )
  const bestFuel = routes.reduce((min, route) =>
    route.optimizedFuelCost < min.optimizedFuelCost ? route : min
  )


  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/60 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="route-compare-title"
        onKeyDown={handleKeyDown}
        className="coupon flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden shadow-xl"
      >
        {/* Header */}
        <div className="coupon-head">
          <div>
            <h2 id="route-compare-title">Rota Karşılaştırması</h2>
            <p className="mt-0.5 text-sm text-stock-600">
              <span className="figure">{routes.length}</span> rota karşılaştırılıyor
            </p>
          </div>
          <button
            ref={closeRef}
            onClick={onClose}
            className="inline-flex h-11 w-11 items-center justify-center text-navy-700 hover:bg-navy-50 hover:text-navy-900"
            aria-label="Karşılaştırmayı kapat"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto">
          {/* Best-of strip */}
          <div className="grid grid-cols-1 border-b border-navy-900 sm:grid-cols-3">
            {[
              { key: 'd', title: 'En Kısa Mesafe', value: num1.format(bestDistance.optimizedDistance / 1000), unit: 'km', algo: bestDistance.algorithm },
              { key: 't', title: 'En Hızlı Süre', value: num0.format(bestTime.optimizedTime), unit: 'dk', algo: bestTime.algorithm },
              { key: 'f', title: 'En Az Yakıt', value: num1.format(bestFuel.optimizedFuelCost), unit: 'L', algo: bestFuel.algorithm },
            ].map((c, i) => (
              <div
                key={c.key}
                className={clsx(
                  'relative px-5 py-4',
                  i > 0 && 'border-t border-dashed border-navy-900 sm:border-l sm:border-t-0 sm:notched'
                )}
              >
                <h3 className="label-caps">{c.title}</h3>
                <p className="mt-1 text-stock-600">
                  <span className="figure text-[36px] leading-none">{c.value}</span> {c.unit}
                </p>
                <p className="mt-1 text-sm text-stock-600">{algorithmLabel(c.algo)} algoritması</p>
              </div>
            ))}
          </div>

          {/* Detailed Comparison Table */}
          <div className="overflow-x-auto">
            <table className="table-ruled">
              <thead>
                <tr>
                  <th scope="col">Algoritma</th>
                  <th scope="col" className="text-right">Durak</th>
                  <th scope="col" className="text-right">Mesafe</th>
                  <th scope="col" className="text-right">Süre</th>
                  <th scope="col" className="text-right">Yakıt</th>
                  <th scope="col">Tasarruf</th>
                  <th scope="col"><span className="sr-only">Aksiyon</span></th>
                </tr>
              </thead>
              <tbody>
                {routes.map((route) => (
                  <tr key={route.id}>
                    <td>
                      <div className="flex flex-wrap items-center gap-2">
                        <span>{algorithmLabel(route.algorithm)}</span>
                        {route.isApplied && <Stamp tone="green">Uygulandı</Stamp>}
                      </div>
                      <div className="text-sm text-stock-600">{ago(route.createdAt)}</div>
                    </td>
                    <td className="text-right">
                      <span className="figure">{route.numberOfStops}</span>
                    </td>
                    <td className="whitespace-nowrap text-right">
                      <span className="figure">{num1.format(route.optimizedDistance / 1000)}</span> km
                      {route.id === bestDistance.id && <Stamp tone="carbon" className="ml-2">En iyi</Stamp>}
                    </td>
                    <td className="whitespace-nowrap text-right">
                      <span className="figure">{num0.format(route.optimizedTime)}</span> dk
                      {route.id === bestTime.id && <Stamp tone="carbon" className="ml-2">En iyi</Stamp>}
                    </td>
                    <td className="whitespace-nowrap text-right">
                      <span className="figure">{num1.format(route.optimizedFuelCost)}</span> L
                      {route.id === bestFuel.id && <Stamp tone="carbon" className="ml-2">En iyi</Stamp>}
                    </td>
                    <td className="whitespace-nowrap text-sm">
                      {(route.distanceSavingsPercent || 0) > 0 ||
                      (route.timeSavingsPercent || 0) > 0 ||
                      (route.fuelSavingsPercent || 0) > 0 ? (
                        <ul className="space-y-0.5">
                          {(route.distanceSavingsPercent || 0) > 0 && (
                            <li>
                              <span className="figure">%{num0.format(route.distanceSavingsPercent!)}</span> mesafe
                            </li>
                          )}
                          {(route.timeSavingsPercent || 0) > 0 && (
                            <li>
                              <span className="figure">%{num0.format(route.timeSavingsPercent!)}</span> süre
                            </li>
                          )}
                          {(route.fuelSavingsPercent || 0) > 0 && (
                            <li>
                              <span className="figure">%{num0.format(route.fuelSavingsPercent!)}</span> yakıt
                            </li>
                          )}
                        </ul>
                      ) : (
                        <span className="text-stock-600">-</span>
                      )}
                    </td>
                    <td className="text-right">
                      <button
                        onClick={() => {
                          onSelectRoute?.(route)
                          onClose()
                        }}
                        className="btn-ghost btn-sm"
                      >
                        <Eye className="h-4 w-4" aria-hidden="true" />
                        Görüntüle
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Recommendation, computed from the rows above */}
          <div className="border-t border-navy-900 px-5 py-4">
            <h3 className="label-caps mb-1">Öneri</h3>
            <p className="max-w-[70ch] text-[15px] text-navy-900">
              {bestDistance.id === bestTime.id && bestTime.id === bestFuel.id ? (
                <>
                  <strong>{algorithmLabel(bestDistance.algorithm)}</strong> algoritması tüm metriklerde en iyi
                  sonucu verdi. Bu rotayı kullanmanızı öneririz.
                </>
              ) : (
                <>
                  Farklı algoritmalar farklı metriklerde öne çıkıyor. Yakıt tasarrufu için{' '}
                  <strong>{algorithmLabel(bestFuel.algorithm)}</strong>, hız için{' '}
                  <strong>{algorithmLabel(bestTime.algorithm)}</strong> algoritmasını tercih edebilirsiniz.
                </>
              )}
            </p>
          </div>
        </div>
      </div>
    </div>
  )
}
