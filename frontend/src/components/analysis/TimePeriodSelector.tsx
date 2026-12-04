import React from 'react'
import type { TimePeriod } from '@/types'

interface TimePeriodSelectorProps {
  value: TimePeriod
  onChange: (period: TimePeriod) => void
}

const periodOptions: { value: TimePeriod; label: string }[] = [
  { value: 'today', label: 'Bugün' },
  { value: 'week', label: 'Bu Hafta' },
  { value: 'month', label: 'Bu Ay' },
  { value: 'quarter', label: 'Bu Çeyrek' },
]

export const TimePeriodSelector: React.FC<TimePeriodSelectorProps> = ({ value, onChange }) => {
  return (
    <label className="flex items-center gap-2">
      <span className="field-label mb-0">Dönem</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as TimePeriod)}
        className="input h-11 w-auto min-w-[9rem] cursor-pointer pr-8"
      >
        {periodOptions.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  )
}
