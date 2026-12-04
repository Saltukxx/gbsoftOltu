import React from 'react'
import { LineChart, Line, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts'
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

interface FuelAnalysisChartProps {
  totalConsumption: number
  totalCost: number
  averageEfficiency: number
  consumptionByVehicleType: Record<string, number>
  trends: Array<{
    period: string
    consumption: number
  }>
}

export const FuelAnalysisChart: React.FC<FuelAnalysisChartProps> = ({
  totalConsumption,
  totalCost,
  averageEfficiency,
  consumptionByVehicleType,
  trends,
}) => {
  const vehicleTypeData = Object.entries(consumptionByVehicleType).map(([type, consumption]) => ({
    name: keyLabel(type),
    consumption: Number(consumption.toFixed(2)),
  }))

  const trendsData = trends.map((trend) => ({
    period: trend.period,
    consumption: Number(trend.consumption.toFixed(2)),
  }))

  return (
    <Coupon title="Yakıt">
      <FigureRow
        items={[
          { label: 'Toplam tüketim', value: fmt(totalConsumption, 0), unit: 'L' },
          { label: 'Toplam maliyet', value: fmt(totalCost, 0), unit: '₺' },
          { label: 'Ortalama verim', value: fmt(averageEfficiency, 2), unit: 'km/L' },
        ]}
      />

      <div className="grid grid-cols-1 lg:grid-cols-2">
        <ChartPanel title="Tüketim eğilimi (L)">
          {trendsData.length === 0 ? (
            <NoData />
          ) : (
            <ResponsiveContainer width="100%" height={260}>
              <LineChart data={trendsData} margin={{ left: -8, right: 8 }}>
                <CartesianGrid {...gridProps} />
                <XAxis dataKey="period" {...axisProps} />
                <YAxis {...axisProps} />
                <Tooltip content={<ChartTooltip />} cursor={{ stroke: INK.grid }} />
                <Line
                  type="linear"
                  dataKey="consumption"
                  stroke={INK.carbon}
                  strokeWidth={2}
                  dot={{ r: 3, fill: INK.carbon, strokeWidth: 0 }}
                  activeDot={{ r: 5, fill: INK.carbon, stroke: '#fff', strokeWidth: 2 }}
                  name="Tüketim (L)"
                />
              </LineChart>
            </ResponsiveContainer>
          )}
        </ChartPanel>

        <ChartPanel
          title="Araç tipine göre tüketim (L)"
          className="border-t border-dashed border-navy-900 lg:border-t-0 lg:border-l"
        >
          {vehicleTypeData.length === 0 ? (
            <NoData />
          ) : (
            <ResponsiveContainer width="100%" height={260}>
              <BarChart data={vehicleTypeData} margin={{ left: -8, right: 8 }}>
                <CartesianGrid {...gridProps} />
                <XAxis dataKey="name" {...axisProps} interval={0} />
                <YAxis {...axisProps} />
                <Tooltip content={<ChartTooltip />} cursor={tooltipCursor} />
                <Bar dataKey="consumption" fill={INK.navy} name="Tüketim (L)" maxBarSize={48} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </ChartPanel>
      </div>
    </Coupon>
  )
}
