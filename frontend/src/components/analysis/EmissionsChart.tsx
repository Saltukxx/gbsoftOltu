import React from 'react'
import { Coupon, Stamp } from '@/components/ui/Coupon'
import {
  INK,
  SERIES,
  axisProps,
  gridProps,
  legendProps,
  ChartTooltip,
  tooltipCursor,
  ChartPanel,
  FigureRow,
  NoData,
  keyLabel,
  fmt,
  type FigureItem,
} from './chartTheme'
import {
  BarChart,
  Bar,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from 'recharts'

interface EmissionsChartProps {
  total: {
    CO2: number
    NOx?: number
    PM?: number
  }
  byFuelType: Record<string, { CO2: number }>
  byVehicleType: Record<string, {
    vehicleCount: number
    totalCO2: number
    averageCO2PerVehicle: number
  }>
  averagePerVehicle: number
}

export const EmissionsChart: React.FC<EmissionsChartProps> = ({
  total,
  byFuelType,
  byVehicleType,
  averagePerVehicle,
}) => {
  const fuelTypeData = Object.entries(byFuelType).map(([fuelType, data]) => ({
    name: keyLabel(fuelType),
    value: Number(data.CO2.toFixed(2)),
  }))

  const vehicleTypeData = Object.entries(byVehicleType).map(([type, data]) => ({
    name: keyLabel(type),
    totalCO2: Number(data.totalCO2.toFixed(2)),
    averageCO2: Number(data.averageCO2PerVehicle.toFixed(2)),
    vehicleCount: data.vehicleCount,
  }))

  const figures: FigureItem[] = [
    { label: 'Toplam CO₂', value: fmt(total.CO2, 0), unit: 'kg' },
    ...(total.NOx ? [{ label: 'Toplam NOx', value: fmt(total.NOx, 2), unit: 'kg' }] : []),
    ...(total.PM ? [{ label: 'Toplam PM', value: fmt(total.PM, 2), unit: 'kg' }] : []),
    { label: 'Araç başına CO₂', value: fmt(averagePerVehicle, 1), unit: 'kg' },
  ]

  return (
    <Coupon title="Karbon emisyonu" aside={<Stamp tone="ochre">Tahmini</Stamp>}>
      <p className="border-b border-dashed border-navy-900 px-4 py-2.5 text-sm text-stock-700">
        Değerler ölçüm değildir: yakıt kayıtları ve yakıt türüne göre emisyon katsayılarıyla hesaplanan tahminlerdir.
      </p>
      <FigureRow items={figures} />

      <div className="grid grid-cols-1 lg:grid-cols-2">
        <ChartPanel title="Yakıt türüne göre CO₂ (kg)">
          {fuelTypeData.length === 0 ? (
            <NoData />
          ) : (
            <ResponsiveContainer width="100%" height={Math.max(160, fuelTypeData.length * 48)}>
              <BarChart data={fuelTypeData} layout="vertical" margin={{ left: 8, right: 16 }}>
                <CartesianGrid {...gridProps} vertical horizontal={false} />
                <XAxis type="number" {...axisProps} />
                <YAxis type="category" dataKey="name" width={72} {...axisProps} />
                <Tooltip content={<ChartTooltip />} cursor={tooltipCursor} />
                <Bar dataKey="value" name="CO₂ (kg)" barSize={18}>
                  {fuelTypeData.map((entry, index) => (
                    <Cell key={entry.name} fill={SERIES[index % SERIES.length]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          )}
        </ChartPanel>

        <ChartPanel
          title="Araç tipine göre CO₂"
          className="border-t border-dashed border-navy-900 lg:border-t-0 lg:border-l"
        >
          {vehicleTypeData.length === 0 ? (
            <NoData />
          ) : (
            <ResponsiveContainer width="100%" height={260}>
              <BarChart data={vehicleTypeData} margin={{ left: -8, right: -8 }}>
                <CartesianGrid {...gridProps} />
                <XAxis dataKey="name" {...axisProps} interval={0} />
                <YAxis yAxisId="left" {...axisProps} />
                <YAxis yAxisId="right" orientation="right" {...axisProps} />
                <Tooltip content={<ChartTooltip />} cursor={tooltipCursor} />
                <Legend {...legendProps} />
                <Bar yAxisId="left" dataKey="totalCO2" fill={INK.carbon} name="Toplam (kg)" maxBarSize={32} />
                <Bar yAxisId="right" dataKey="averageCO2" fill={INK.ochre} name="Araç başına (kg)" maxBarSize={32} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </ChartPanel>
      </div>
    </Coupon>
  )
}
