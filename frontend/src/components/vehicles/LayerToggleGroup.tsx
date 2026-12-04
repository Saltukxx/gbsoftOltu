import clsx from 'clsx'
import { Truck, Route, Play, Map } from 'lucide-react'

interface LayerToggleGroupProps {
  showVehicleLayer: boolean
  showRouteLayer: boolean
  showTripsLayer?: boolean
  showRoadNetwork?: boolean
  onToggleVehicleLayer: () => void
  onToggleRouteLayer: () => void
  onToggleTripsLayer?: () => void
  onToggleRoadNetwork?: () => void
  className?: string
}

function Toggle({
  pressed,
  onClick,
  title,
  icon: Icon,
  children
}: {
  pressed: boolean
  onClick: () => void
  title: string
  icon: typeof Truck
  children: string
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={pressed}
      title={title}
      className={clsx(
        'inline-flex h-11 sm:h-9 items-center gap-1.5 px-3 font-cond text-xs font-bold uppercase tracking-[0.06em] transition-colors',
        'border-l border-navy-900 first:border-l-0',
        pressed ? 'bg-navy-900 text-white' : 'bg-coupon text-navy-900 hover:bg-navy-50'
      )}
    >
      <Icon className="h-4 w-4" aria-hidden="true" />
      {children}
    </button>
  )
}

/**
 * Component for toggling Deck.gl layer visibility
 * A segmented row of pressed/unpressed toggles: vehicles, routes, trips, roads
 */
export function LayerToggleGroup({
  showVehicleLayer,
  showRouteLayer,
  showTripsLayer = false,
  showRoadNetwork = false,
  onToggleVehicleLayer,
  onToggleRouteLayer,
  onToggleTripsLayer,
  onToggleRoadNetwork,
  className = ''
}: LayerToggleGroupProps) {
  return (
    <div
      role="group"
      aria-label="Harita katmanları"
      className={clsx('inline-flex flex-wrap border border-navy-900', className)}
    >
      <Toggle pressed={showVehicleLayer} onClick={onToggleVehicleLayer} title="Araçları göster/gizle" icon={Truck}>
        Araçlar
      </Toggle>
      <Toggle pressed={showRouteLayer} onClick={onToggleRouteLayer} title="Rotaları göster/gizle" icon={Route}>
        Rotalar
      </Toggle>
      {onToggleTripsLayer && (
        <Toggle pressed={showTripsLayer} onClick={onToggleTripsLayer} title="Animasyonlu rotaları göster/gizle" icon={Play}>
          Animasyon
        </Toggle>
      )}
      {onToggleRoadNetwork && (
        <Toggle pressed={showRoadNetwork} onClick={onToggleRoadNetwork} title="Yol ağını göster/gizle" icon={Map}>
          Yollar
        </Toggle>
      )}
    </div>
  )
}
