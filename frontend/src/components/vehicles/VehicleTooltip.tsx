import { useEffect, useState } from 'react'
import type { VehicleDeckPoint } from '@/types/vehicles'

interface VehicleTooltipProps {
  point: VehicleDeckPoint | null
  x: number
  y: number
}

/**
 * Tooltip component for vehicle hover information
 * Positioned relative to map container using fixed positioning
 */
export function VehicleTooltip({ point, x, y }: VehicleTooltipProps) {
  const [position, setPosition] = useState({ x: 0, y: 0 })

  useEffect(() => {
    if (point && x && y) {
      setPosition({ x, y })
    }
  }, [point, x, y])

  if (!point) return null

  return (
    <div
      className="fixed pointer-events-none z-50 bg-navy-900 text-white px-2.5 py-2 max-w-xs shadow-md"
      style={{
        left: `${position.x}px`,
        top: `${position.y}px`,
        transform: 'translate(-50%, -100%)',
        marginTop: '-10px'
      }}
    >
      <div className="font-cond font-bold uppercase tracking-[0.06em] text-sm">{point.plateNumber}</div>
      <div className="text-[13px] text-navy-100">
        <div>
          Hız: <span className="font-cond font-bold tabular-nums text-white">{Math.round(point.speed)}</span> km/sa
        </div>
        <div className="text-navy-200 tabular-nums">
          {new Date(point.recordedAt).toLocaleTimeString('tr-TR')}
        </div>
      </div>
      {/* Arrow */}
      <div
        className="absolute top-full left-1/2 -translate-x-1/2"
        style={{
          width: 0,
          height: 0,
          borderLeft: '6px solid transparent',
          borderRight: '6px solid transparent',
          borderTop: '6px solid #0E1C40'
        }}
      />
    </div>
  )
}
