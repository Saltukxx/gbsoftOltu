import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { apiClient } from '@/services/api'
import type { AnalysisOverview, TimePeriod } from '@/types'
import { RotateCw, WifiOff } from 'lucide-react'
import { PageHeader, Stamp } from '@/components/ui/Coupon'
import { FigureRow, fmt } from '@/components/analysis/chartTheme'
import { ErrorBoundary } from '@/components/ui/ErrorBoundary'
import { RoleGuard } from '@/components/guards/RoleGuard'
import { ROUTE_ROLES } from '@/utils/roleAccess'
import { PageLoading } from '@/components/ui/LoadingStates'
import { useNetworkStatus } from '@/components/ui/Toast'
import { TimePeriodSelector } from '@/components/analysis/TimePeriodSelector'
import { VehicleFleetChart } from '@/components/analysis/VehicleFleetChart'
import { WorkerPerformanceChart } from '@/components/analysis/WorkerPerformanceChart'
import { FuelAnalysisChart } from '@/components/analysis/FuelAnalysisChart'
import { EmissionsChart } from '@/components/analysis/EmissionsChart'

const dateFmt = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short', year: 'numeric' })

function AnalysisPageContent() {
  const { isOnline } = useNetworkStatus()
  const [period, setPeriod] = useState<TimePeriod>('month')

  const { data: analysisData, isLoading, error } = useQuery<AnalysisOverview>({
    queryKey: ['analysis-overview', period],
    queryFn: async () => {
      try {
        const response = await apiClient.get<AnalysisOverview>(`/api/analysis/overview?period=${period}`)
        // Ensure response has success property
        if (response && typeof response === 'object' && 'success' in response) {
          return response
        }
        // If response doesn't have success, wrap it
        return { success: true, ...(response as object) } as AnalysisOverview
      } catch (err: any) {
        if (err?.code === 'ECONNREFUSED' || !err?.response) {
          throw new Error('Sunucuya bağlanılamıyor')
        }
        // Handle 500 errors specifically
        if (err?.response?.status === 500) {
          const errorMessage = err?.response?.data?.message || err?.response?.data?.error || 'Sunucu hatası oluştu'
          throw new Error(errorMessage)
        }
        throw err
      }
    },
    enabled: isOnline,
    refetchInterval: isOnline ? 120000 : false, // Refetch every 2 minutes
    refetchOnWindowFocus: false,
    staleTime: 60000, // Consider data fresh for 60 seconds
    retry: (failureCount, error: any) => {
      if (error?.message?.includes('Sunucuya bağlanılamıyor') || !error?.response) {
        return false
      }
      // Don't retry 500 errors
      if (error?.response?.status === 500) {
        return false
      }
      return failureCount < 2
    },
    meta: { errorTitle: 'Analiz verisi alınamadı' },
  })

  if (isLoading) {
    return <PageLoading message="Analiz verileri yükleniyor..." />
  }

  if (error) {
    return (
      <div className="coupon max-w-xl p-6">
        <Stamp tone="red" tilt size="lg">Veri yok</Stamp>
        <h2 className="mt-4 font-cond font-extrabold uppercase text-xl">Analiz verileri alınamadı</h2>
        <p className="mt-1 text-stock-600">
          {error instanceof Error && error.message ? `${error.message}. ` : ''}Bağlantınızı kontrol edip sayfayı yenileyin.
        </p>
        <button type="button" onClick={() => window.location.reload()} className="btn-secondary mt-5 h-11">
          <RotateCw className="h-4 w-4" aria-hidden="true" />
          Sayfayı yenile
        </button>
      </div>
    )
  }

  if (!analysisData) {
    return null
  }

  // A partial answer (e.g. an older backend) must not take the whole page down
  if (!analysisData.municipality || !analysisData.vehicles || !analysisData.workers || !analysisData.fuel || !analysisData.emissions) {
    return (
      <div className="coupon max-w-xl p-6">
        <Stamp tone="ochre" tilt size="lg">Eksik veri</Stamp>
        <h2 className="mt-4 font-cond font-extrabold uppercase text-xl">Analiz verisi tamamlanmadı</h2>
        <p className="mt-1 text-stock-600">Sunucudan gelen özet beklenen bölümleri içermiyor. Birkaç dakika sonra yeniden deneyin.</p>
        <button type="button" onClick={() => window.location.reload()} className="btn-secondary mt-5 h-11">
          <RotateCw className="h-4 w-4" aria-hidden="true" />
          Sayfayı yenile
        </button>
      </div>
    )
  }

  const { municipality, vehicles, workers, fuel, emissions, timeRange } = analysisData
  const range =
    timeRange?.start && timeRange?.end
      ? `${dateFmt.format(new Date(timeRange.start))} – ${dateFmt.format(new Date(timeRange.end))}`
      : null

  return (
    <div className="space-y-6">
      <PageHeader
        title="Analiz"
        meta={range ? `Dönem: ${range}` : 'Belediye operasyonlarının dönemsel özeti'}
        actions={<TimePeriodSelector value={period} onChange={setPeriod} />}
      />

      {!isOnline && (
        <div className="coupon flex items-center gap-3 px-4 py-3" role="status">
          <WifiOff className="h-5 w-5 text-ochre-600" aria-hidden="true" />
          <p>
            <strong className="font-semibold">İnternet bağlantısı yok.</strong>{' '}
            <span className="text-stock-600">Veriler güncel olmayabilir.</span>
          </p>
        </div>
      )}

      <section aria-label="Genel bakış" className="coupon">
        <FigureRow
          ruled={false}
          items={[
            { label: 'Araç', value: fmt(municipality.totalVehicles, 0) },
            { label: 'Çalışan', value: fmt(municipality.totalEmployees, 0) },
            {
              label: 'Vardiya',
              value: fmt(municipality.activeShifts, 0),
              note: `${fmt(municipality.totalShifts, 0)} vardiyadan sürüyor · ${fmt(municipality.completedShifts ?? 0, 0)} tamam`,
            },
            { label: 'Yakıt', value: fmt(fuel.totalConsumption, 0), unit: 'L' },
          ]}
        />
      </section>

      <VehicleFleetChart
        distribution={vehicles.distribution}
        efficiencyByType={vehicles.efficiencyByType}
        utilizationRate={vehicles.utilizationRate}
      />

      <WorkerPerformanceChart
        performance={workers.performance}
        averageCompletionRate={workers.averageCompletionRate}
        averageEfficiencyScore={workers.averageEfficiencyScore}
        totalHoursWorked={workers.totalHoursWorked}
      />

      <FuelAnalysisChart
        totalConsumption={fuel.totalConsumption}
        totalCost={fuel.totalCost}
        averageEfficiency={fuel.averageEfficiency}
        consumptionByVehicleType={fuel.consumptionByVehicleType}
        trends={fuel.trends}
      />

      <EmissionsChart
        total={emissions.total}
        byFuelType={emissions.byFuelType}
        byVehicleType={emissions.byVehicleType}
        averagePerVehicle={emissions.averagePerVehicle}
      />
    </div>
  )
}

export default function AnalysisPage() {
  return (
    <ErrorBoundary>
      <RoleGuard requiredRole={ROUTE_ROLES.analysis}>
        <AnalysisPageContent />
      </RoleGuard>
    </ErrorBoundary>
  )
}
