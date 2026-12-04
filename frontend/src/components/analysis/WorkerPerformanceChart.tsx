import React from 'react'
import { Coupon } from '@/components/ui/Coupon'
import {
  INK,
  axisProps,
  gridProps,
  legendProps,
  ChartTooltip,
  tooltipCursor,
  ChartPanel,
  FigureRow,
  NoData,
  fmt,
} from './chartTheme'
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from 'recharts'

interface WorkerPerformanceChartProps {
  performance: Array<{
    employeeId: string
    employeeName: string
    department: string
    totalShifts: number
    completedShifts: number
    completionRate: number
    averageEfficiency: number
    hoursWorked: number
    performanceScore: number
  }>
  averageCompletionRate: number
  averageEfficiencyScore: number
  totalHoursWorked: number
}

export const WorkerPerformanceChart: React.FC<WorkerPerformanceChartProps> = ({
  performance,
  averageCompletionRate,
  averageEfficiencyScore,
  totalHoursWorked,
}) => {
  // Top 10 performers by completion rate
  const topPerformers = [...performance]
    .sort((a, b) => b.completionRate - a.completionRate)
    .slice(0, 10)

  const completionData = topPerformers.map((emp) => ({
    name: emp.employeeName.split(' ')[0], // First name only for readability
    completionRate: Number(emp.completionRate.toFixed(1)),
    efficiency: Number(emp.averageEfficiency.toFixed(2)),
  }))

  // Performance by department
  const departmentStats = performance.reduce((acc, emp) => {
    if (!acc[emp.department]) {
      acc[emp.department] = {
        total: 0,
        totalCompletion: 0,
        totalEfficiency: 0,
        totalHours: 0,
      }
    }
    acc[emp.department].total += 1
    acc[emp.department].totalCompletion += emp.completionRate
    acc[emp.department].totalEfficiency += emp.averageEfficiency
    acc[emp.department].totalHours += emp.hoursWorked
    return acc
  }, {} as Record<string, { total: number; totalCompletion: number; totalEfficiency: number; totalHours: number }>)

  const departmentData = Object.entries(departmentStats).map(([dept, stats]) => ({
    name: dept,
    avgCompletionRate: Number((stats.totalCompletion / stats.total).toFixed(1)),
    avgEfficiency: Number((stats.totalEfficiency / stats.total).toFixed(2)),
    totalHours: stats.totalHours,
  }))

  return (
    <Coupon title="Çalışan performansı">
      <FigureRow
        items={[
          { label: 'Ort. tamamlanma', value: `%${fmt(averageCompletionRate, 1)}` },
          { label: 'Ort. verim skoru', value: fmt(averageEfficiencyScore, 2) },
          { label: 'Çalışılan saat', value: fmt(totalHoursWorked, 0), unit: 'sa' },
        ]}
      />

      <div className="grid grid-cols-1 lg:grid-cols-2">
        <ChartPanel title="Tamamlanma oranı en yüksek 10 çalışan (%)">
          {completionData.length === 0 ? (
            <NoData />
          ) : (
            <ResponsiveContainer width="100%" height={Math.max(200, completionData.length * 44 + 48)}>
              <BarChart data={completionData} layout="vertical" margin={{ left: 8, right: 16 }}>
                <CartesianGrid {...gridProps} vertical horizontal={false} />
                <XAxis type="number" domain={[0, 100]} {...axisProps} />
                <YAxis type="category" dataKey="name" width={84} {...axisProps} />
                <Tooltip content={<ChartTooltip />} cursor={tooltipCursor} />
                <Bar dataKey="completionRate" fill={INK.carbon} name="Tamamlanma (%)" barSize={16} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </ChartPanel>

        <ChartPanel
          title="Birime göre performans"
          className="border-t border-dashed border-navy-900 lg:border-t-0 lg:border-l"
        >
          {departmentData.length === 0 ? (
            <NoData />
          ) : (
            <ResponsiveContainer width="100%" height={300}>
              <BarChart data={departmentData} margin={{ left: -8, right: -8 }}>
                <CartesianGrid {...gridProps} />
                <XAxis dataKey="name" {...axisProps} interval={0} />
                <YAxis yAxisId="left" {...axisProps} />
                <YAxis yAxisId="right" orientation="right" {...axisProps} />
                <Tooltip content={<ChartTooltip />} cursor={tooltipCursor} />
                <Legend {...legendProps} />
                <Bar yAxisId="left" dataKey="avgCompletionRate" fill={INK.carbon} name="Tamamlanma (%)" maxBarSize={36} />
                <Bar yAxisId="right" dataKey="totalHours" fill={INK.navy} name="Toplam saat" maxBarSize={36} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </ChartPanel>
      </div>
    </Coupon>
  )
}
