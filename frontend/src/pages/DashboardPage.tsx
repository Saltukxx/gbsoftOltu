import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowRight, WifiOff, RotateCw } from 'lucide-react'
import clsx from 'clsx'
import { apiClient } from '@/services/api'
import type { DashboardSummary, DashboardMetricsResponse, DashboardEmissionsResponse } from '@/types'
import { ErrorBoundary } from '@/components/ui/ErrorBoundary'
import { RoleGuard } from '@/components/guards/RoleGuard'
import { ROUTE_ROLES, SHIFT_EDIT_ROLES, hasAnyRole } from '@/utils/roleAccess'
import { PageLoading } from '@/components/ui/LoadingStates'
import { useNetworkStatus } from '@/components/ui/Toast'
import { useAuthStore } from '@/stores/authStore'
import { Coupon, EmptyLine, PageHeader, Stamp, type StampTone } from '@/components/ui/Coupon'
import { TrendBars } from '@/components/dashboard/TrendBars'

const SLOT_LABEL: Record<string, string> = {
  MORNING: 'Sabah 08–16',
  AFTERNOON: 'Öğle 16–24',
  NIGHT: 'Gece 00–08',
}

const SHIFT_STATUS: Record<string, { label: string; tone: StampTone }> = {
  SCHEDULED: { label: 'Planlı', tone: 'navy' },
  ACTIVE: { label: 'Sürüyor', tone: 'green' },
  COMPLETED: { label: 'Tamam', tone: 'muted' },
  CANCELLED: { label: 'İptal', tone: 'red' },
}

const SEVERITY: Record<string, { label: string; tone: StampTone }> = {
  CRITICAL: { label: 'Kritik', tone: 'red' },
  HIGH: { label: 'Yüksek', tone: 'ochre' },
  MEDIUM: { label: 'Orta', tone: 'navy' },
  LOW: { label: 'Düşük', tone: 'muted' },
}

const timeFmt = new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit' })
const dayFmt = new Intl.DateTimeFormat('tr-TR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
const shortDay = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short' })
const num = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 })

function connectionAware<T>(fn: () => Promise<T>) {
  return async () => {
    try {
      return await fn()
    } catch (err: any) {
      if (err?.code === 'ECONNREFUSED' || !err?.response) throw new Error('Sunucuya bağlanılamıyor')
      throw err
    }
  }
}

const noRetryWhenOffline = (limit: number) => (failureCount: number, error: any) =>
  error?.message?.includes('Sunucuya bağlanılamıyor') || !error?.response ? false : failureCount < limit

/* ------------------------------------------------------------------ */
/* Coupon strip: the signature of the surface                          */
/* ------------------------------------------------------------------ */

interface StripCoupon {
  key: string
  title: string
  figure: string
  of?: string
  caption: string
  href: string
  linkLabel: string
  stamp?: { label: string; tone: StampTone }
}

function CouponStrip({ coupons }: { coupons: StripCoupon[] }) {
  return (
    <section aria-label="Bugünün özeti" className="coupon grid grid-cols-2 xl:grid-cols-4">
      {coupons.map((c, i) => (
        <article
          key={c.key}
          className={clsx(
            'relative flex flex-col min-h-[150px] sm:min-h-[188px] border-dashed border-navy-900',
            // perforations: 2×2 on phones and tablets, one row of four on wide screens
            i % 2 === 1 && 'border-l',
            i >= 2 && 'border-t xl:border-t-0',
            i === 2 && 'xl:border-l',
            i > 0 && 'xl:notched'
          )}
        >
          <header className="flex items-center justify-between px-3.5 pt-3.5 sm:px-5 sm:pt-4">
            <h2 className="label-caps">{c.title}</h2>
          </header>
          <div className="flex items-end gap-2 px-3.5 pt-1.5 sm:px-5 sm:pt-2">
            <span className="figure text-[44px] sm:text-[64px] leading-[0.9]">{c.figure}</span>
            {c.of && <span className="figure text-xl sm:text-2xl leading-none pb-1 text-carbon-500">/ {c.of}</span>}
          </div>
          <p className="px-3.5 pt-2 text-sm sm:px-5 sm:text-[15px] text-stock-600">{c.caption}</p>
          <div className="mt-auto flex flex-wrap items-end justify-between gap-x-3 gap-y-2 px-3.5 pb-3.5 pt-3 sm:px-5 sm:pb-4 sm:pt-4">
            <Link
              to={c.href}
              className="tap inline-flex items-center gap-1 font-cond font-bold uppercase text-sm tracking-[0.06em] text-navy-900 hover:text-stamp-600"
            >
              {c.linkLabel}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            {c.stamp && (
              <Stamp tone={c.stamp.tone} tilt size="lg" pulseKey={c.stamp.label} className="max-sm:text-sm max-sm:px-1.5">
                {c.stamp.label}
              </Stamp>
            )}
          </div>
        </article>
      ))}
    </section>
  )
}

/* ------------------------------------------------------------------ */

export function DashboardPageContent() {
  const { isOnline } = useNetworkStatus()
  const role = useAuthStore((s) => s.user?.role)
  const canPlan = hasAnyRole(role, SHIFT_EDIT_ROLES)

  const { data: dashboardData, isLoading, error, refetch, dataUpdatedAt, isFetching } = useQuery({
    queryKey: ['dashboard-summary'],
    queryFn: connectionAware(() => apiClient.get<DashboardSummary>('/api/dashboard/summary')),
    refetchInterval: isOnline ? 60000 : false,
    refetchOnWindowFocus: false,
    staleTime: 30000,
    retry: noRetryWhenOffline(2),
    meta: { errorTitle: 'Genel durum verisi alınamadı' },
  })

  const { data: emissionsData } = useQuery({
    queryKey: ['dashboard-emissions'],
    queryFn: connectionAware(() => apiClient.get<DashboardEmissionsResponse>('/api/dashboard/emissions')),
    enabled: isOnline && !!dashboardData,
    refetchInterval: isOnline ? 120000 : false,
    refetchOnWindowFocus: false,
    staleTime: 60000,
    retry: noRetryWhenOffline(1),
    meta: { errorTitle: 'Emisyon verisi alınamadı', errorLevel: 'warning' },
  })

  const { data: metricsData } = useQuery({
    queryKey: ['dashboard-metrics'],
    queryFn: connectionAware(() => apiClient.get<DashboardMetricsResponse>('/api/dashboard/metrics?days=14')),
    enabled: isOnline && !!dashboardData,
    refetchInterval: isOnline ? 120000 : false,
    refetchOnWindowFocus: false,
    staleTime: 60000,
    retry: noRetryWhenOffline(1),
  })

  const efficiencyTrend = useMemo(
    () =>
      metricsData?.data.efficiency?.map((item) => ({
        label: shortDay.format(new Date(item.date)),
        value: Math.round((item.score ?? 0) * 100),
      })) ?? [],
    [metricsData]
  )
  const fuelTrend = useMemo(
    () => metricsData?.data.fuel?.map((item) => ({ label: item.period, value: Math.round(item.consumption) })) ?? [],
    [metricsData]
  )
  const alertTrend = useMemo(
    () =>
      metricsData?.data.alerts?.map((item) => ({
        label: shortDay.format(new Date(item.date)),
        value: item.total,
      })) ?? [],
    [metricsData]
  )

  const coupons = useMemo<StripCoupon[]>(() => {
    if (!dashboardData) return []
    const { shifts, vehicles, alerts, messages } = dashboardData
    const alertCount = (alerts.critical ?? 0) + (alerts.high ?? 0)
    return [
      {
        key: 'shifts',
        title: 'Vardiya',
        figure: num.format(shifts.total),
        caption: `bugün planlı · ${shifts.active} sürüyor · ${shifts.completed} tamamlandı`,
        href: '/shifts',
        linkLabel: 'Vardiya planı',
        stamp: shifts.total === 0 ? { label: 'Plan yok', tone: 'red' } : undefined,
      },
      {
        key: 'fleet',
        title: 'Filo',
        figure: num.format(vehicles.currentlyActive),
        of: num.format(vehicles.total),
        caption: 'araç son 30 dakikada konum gönderdi',
        href: '/vehicles',
        linkLabel: 'Canlı harita',
        stamp:
          vehicles.total > 0 && vehicles.currentlyActive === 0
            ? { label: 'Sinyal yok', tone: 'ochre' }
            : undefined,
      },
      {
        key: 'alerts',
        title: 'Uyarılar',
        figure: num.format(alertCount),
        caption: `${alerts.critical} kritik · ${alerts.high} yüksek öncelikli`,
        href: '/vehicles',
        linkLabel: 'Araçlara git',
        stamp: alerts.critical > 0 ? { label: 'Kritik', tone: 'red' } : undefined,
      },
      {
        key: 'messages',
        title: 'Mesajlar',
        figure: num.format(messages.unread),
        caption: 'okunmamış mesaj',
        href: '/messages',
        linkLabel: 'Mesajlara git',
      },
    ]
  }, [dashboardData])

  const todayShifts = useMemo(() => dashboardData?.shifts.recent?.slice(0, 8) ?? [], [dashboardData])
  const locations = useMemo(() => dashboardData?.vehicles.recentLocations?.slice(0, 6) ?? [], [dashboardData])
  const recentAlerts = useMemo(() => dashboardData?.alerts.recent?.slice(0, 6) ?? [], [dashboardData])

  if (isLoading) {
    return <PageLoading message="Genel durum yükleniyor…" />
  }

  if (error) {
    return (
      <div className="coupon max-w-xl p-6">
        <Stamp tone="red" tilt size="lg">Bağlantı yok</Stamp>
        <h2 className="mt-4 font-cond font-extrabold uppercase text-xl">Genel durum alınamadı</h2>
        <p className="mt-1 text-stock-600">Sunucuya ulaşılamadı. Bağlantınızı kontrol edip yeniden deneyin.</p>
        <button type="button" onClick={() => refetch()} className="btn-secondary mt-5">
          <RotateCw className="h-4 w-4" aria-hidden="true" />
          Yeniden dene
        </button>
      </div>
    )
  }

  const updated = dataUpdatedAt ? timeFmt.format(new Date(dataUpdatedAt)) : null
  const co2 = emissionsData?.emissions?.total_emissions?.CO2
  const fuel = dashboardData?.fuel

  return (
    <div className="space-y-6">
      <PageHeader
        title="Bugün"
        meta={
          <>
            <span className="capitalize">{dayFmt.format(new Date())}</span>
            {updated && (
              <>
                {' · '}
                {isFetching ? 'güncelleniyor…' : `son güncelleme ${updated}`}
              </>
            )}
          </>
        }
        actions={
          canPlan ? (
            <Link to="/shifts" className="btn-primary">
              Vardiya planla
            </Link>
          ) : undefined
        }
      />

      {!isOnline && (
        <div className="coupon flex items-center gap-3 px-4 py-3" role="status">
          <WifiOff className="h-5 w-5 text-ochre-600" aria-hidden="true" />
          <p>
            <strong className="font-semibold">İnternet bağlantısı yok.</strong>{' '}
            <span className="text-stock-600">Gösterilen veriler son bağlantı anına ait.</span>
          </p>
        </div>
      )}

      <CouponStrip coupons={coupons} />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <Coupon
          title="Bugünkü vardiyalar"
          aside={<Link to="/shifts" className="tap font-cond font-bold uppercase text-xs tracking-[0.06em] text-navy-900 hover:text-stamp-600">Tümü</Link>}
          className="xl:col-span-5"
        >
          {todayShifts.length === 0 ? (
            <EmptyLine>Bugün için kayıtlı vardiya yok.</EmptyLine>
          ) : (
            <table className="table-ruled">
              <thead>
                <tr>
                  <th scope="col">Personel</th>
                  <th scope="col">Slot</th>
                  <th scope="col" className="text-right">Durum</th>
                </tr>
              </thead>
              <tbody>
                {todayShifts.map((shift) => {
                  const st = SHIFT_STATUS[shift.status] ?? SHIFT_STATUS.SCHEDULED
                  return (
                    <tr key={shift.id}>
                      <td className="font-semibold">
                        {shift.employee?.user?.firstName} {shift.employee?.user?.lastName}
                      </td>
                      <td className="whitespace-nowrap text-stock-700">{SLOT_LABEL[shift.slot] ?? shift.slot}</td>
                      <td className="text-right">
                        <Stamp tone={st.tone}>{st.label}</Stamp>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </Coupon>

        <Coupon
          title="Araçlar"
          aside={<span>son 30 dk</span>}
          className="xl:col-span-3"
        >
          {locations.length === 0 ? (
            <EmptyLine>Son 30 dakikada konum gönderen araç yok.</EmptyLine>
          ) : (
            <ul>
              {locations.map((loc) => (
                <li key={loc.id} className="book-row flex items-center justify-between gap-3 px-4 py-2.5">
                  <Link to={`/vehicles/${loc.vehicleId}`} className="tap figure text-[17px] hover:underline">
                    {loc.vehicle?.plateNumber ?? 'Araç'}
                  </Link>
                  <span className="text-right text-sm text-stock-600">
                    {loc.speed ? `${Math.round(loc.speed)} km/s` : 'duruyor'}
                    {' · '}
                    <span className="figure text-[15px]">{timeFmt.format(new Date(loc.recordedAt))}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Coupon>

        <Coupon title="Son uyarılar" className="xl:col-span-4">
          {recentAlerts.length === 0 ? (
            <EmptyLine>Bu dönemde telemetri uyarısı yok.</EmptyLine>
          ) : (
            <ul>
              {recentAlerts.map((alert, index) => {
                const sev = SEVERITY[alert.severity] ?? SEVERITY.MEDIUM
                return (
                  <li key={alert.id ?? index} className="book-row grid grid-cols-[auto_1fr_auto] items-start gap-x-3 px-4 py-2.5">
                    <span className="figure text-[15px] pt-0.5">{timeFmt.format(new Date(alert.timestamp))}</span>
                    <span className="min-w-0">
                      {alert.vehicle?.plateNumber && (
                        <span className="block font-semibold">{alert.vehicle.plateNumber}</span>
                      )}
                      <span className="block text-[15px] text-stock-700">{alert.message}</span>
                    </span>
                    <Stamp tone={sev.tone}>{sev.label}</Stamp>
                  </li>
                )
              })}
            </ul>
          )}
        </Coupon>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 xl:grid-cols-4">
        <Coupon title="Yakıt · bu ay" bodyClassName="px-4 py-4">
          <dl className="grid grid-cols-2 gap-y-3">
            <dt className="text-stock-600">Toplam tüketim</dt>
            <dd className="figure text-right text-xl">{num.format(fuel?.totalConsumption ?? 0)} L</dd>
            <dt className="text-stock-600">Ortalama verim</dt>
            <dd className="figure text-right text-xl">
              {fuel?.averageEfficiency ? `${fuel.averageEfficiency.toFixed(1)} km/L` : '—'}
            </dd>
            <dt className="text-stock-600">CO₂ (tahmini)</dt>
            <dd className="figure text-right text-xl">{co2 !== undefined ? `${num.format(co2)} kg` : '—'}</dd>
          </dl>
          <p className="mt-3 text-sm text-stock-600">CO₂, yakıt kayıtlarından hesaplanan bir tahmindir.</p>
        </Coupon>

        <Coupon title="Vardiya verimliliği · 14 gün" bodyClassName="px-4 py-4">
          <TrendBars points={efficiencyTrend} unit="%" ariaLabel="Günlük vardiya verimliliği" />
        </Coupon>

        <Coupon title="Yakıt raporları" bodyClassName="px-4 py-4">
          <TrendBars points={fuelTrend} unit=" L" ariaLabel="Dönemsel yakıt tüketimi" />
        </Coupon>

        <Coupon title="Uyarılar · 14 gün" bodyClassName="px-4 py-4">
          <TrendBars
            points={alertTrend}
            ariaLabel="Günlük telemetri uyarıları"
            alertAt={Math.max(3, Math.ceil(alertTrend.reduce((s, p) => s + p.value, 0) / (alertTrend.length || 1)) * 2)}
          />
        </Coupon>
      </div>
    </div>
  )
}

export default function DashboardPage() {
  return (
    <ErrorBoundary>
      <RoleGuard requiredRole={ROUTE_ROLES.dashboard}>
        <DashboardPageContent />
      </RoleGuard>
    </ErrorBoundary>
  )
}
