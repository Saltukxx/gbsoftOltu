import { useEffect, useRef } from 'react'
import { websocketService } from '@/services/websocketService'
import { useToast } from '@/components/ui/Toast'
import { TELEMETRY_ALERT_ROLES, hasAnyRole } from '@/utils/roleAccess'

const ALERT_TITLES: Record<string, string> = {
  LOW_FUEL: 'Düşük yakıt uyarısı',
  SPEED_VIOLATION: 'Hız ihlali',
  MAINTENANCE_ALERT: 'Bakım uyarısı',
}

/**
 * Shows a toast for `telemetry:alert` events (backend emits them to
 * admin / supervisor / president rooms).
 */
export function useTelemetryAlerts(role: string | undefined) {
  const toast = useToast()
  const toastRef = useRef(toast)
  toastRef.current = toast

  const enabled = hasAnyRole(role, TELEMETRY_ALERT_ROLES)

  useEffect(() => {
    if (!enabled) return

    const handler = (payload: any) => {
      const alert = payload?.data ?? {}
      const title = ALERT_TITLES[alert.type] ?? 'Araç telemetri uyarısı'
      const plate = alert.plateNumber ? `${alert.plateNumber}: ` : ''
      toastRef.current.warning(title, `${plate}${alert.message ?? ''}`.trim())
    }

    websocketService.onTelemetryAlert(handler)
    return () => websocketService.off('telemetry:alert', handler)
  }, [enabled])
}
