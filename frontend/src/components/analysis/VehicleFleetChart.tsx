import React from 'react'
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts'
import { Coupon } from '@/components/ui/Coupon'
import {
  INK,
  axisProps,
  gridProps,
  ChartTooltip,
  tooltipCursor,
  ChartPanel,
  FigureRow,
  NoData,
  keyLabel,
  fmt,
} from './chartTheme'

interface VehicleFleetChartProps {
  distribution: Record<string, number>
  efficiencyByType: Array<{
    type: string
    averageEfficiency: number
  }>
  utilizationRate: number
}

export const VehicleFleetChart: React.FC<VehicleFleetChartProps> = ({
  distribution,
  efficiencyByType,
  utilizationRate,
}) => {
  const distributionData = Object.entries(distribution).map(([type, count]) => ({
    name: keyLabel(type),
    value: count,
  }))

  const efficiencyData = efficiencyByType.map((item) => ({
    name: keyLabel(item.type),
    efficiency: Number(item.averageEfficiency.toFixed(2)),
  }))

  const totalVehicles = distributionData.reduce((s, d) => s + d.value, 0)

  return (
    <Coupon title="Araç filosu">
      <FigureRow
        items={[
          { label: 'Araç', value: fmt(totalVehicles, 0), note: `${distributionData.length} tip` },
          {
            label: 'Kullanım oranı',
            value: `%${fmt(utilizationRate, 1)}`,
            note: 'dönemde kullanılan araçların payı',
          },
          {
            label: 'En verimli tip',
            value: efficiencyData.length
              ? [...efficiencyData].sort((a, b) => b.efficiency - a.efficiency)[0].name
              : '—',
          },
        ]}
      />

      <div className="grid grid-cols-1 lg:grid-cols-2">
        <ChartPanel title="Tipe göre araç sayısı">
          {distributionData.length === 0 ? (
            <NoData />
          ) : (
            <ResponsiveContainer width="100%" height={Math.max(160, distributionData.length * 44)}>
              <BarChart data={distributionData} layout="vertical" margin={{ left: 8, right: 16 }}>
                <CartesianGrid {...gridProps} vertical horizontal={false} />
                <XAxis type="number" allowDecimals={false} {...axisProps} />
                <YAxis type="category" dataKey="name" width={96} {...axisProps} />
                <Tooltip content={<ChartTooltip />} cursor={tooltipCursor} />
                <Bar dataKey="value" name="Araç" fill={INK.navy} barSize={18} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </ChartPanel>

        <ChartPanel
          title="Tipe göre ortalama verim (km/L)"
          className="border-t border-dashed border-navy-900 lg:border-t-0 lg:border-l"
        >
          {efficiencyData.length === 0 ? (
            <NoData />
          ) : (
            <ResponsiveContainer width="100%" height={260}>
              <BarChart data={efficiencyData} margin={{ left: -8, right: 8 }}>
                <CartesianGrid {...gridProps} />
                <XAxis dataKey="name" {...axisProps} interval={0} />
                <YAxis {...axisProps} />
                <Tooltip content={<ChartTooltip />} cursor={tooltipCursor} />
                <Bar dataKey="efficiency" name="Verim (km/L)" fill={INK.carbon} maxBarSize={48} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </ChartPanel>
      </div>
    </Coupon>
  )
}
