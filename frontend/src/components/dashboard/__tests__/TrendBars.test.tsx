import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { TrendBars } from '../TrendBars'

describe('TrendBars', () => {
  it('renders one bar per point with a dated baseline', () => {
    const points = [
      { label: '1 Ara', value: 2 },
      { label: '2 Ara', value: 5 },
    ]
    const { container } = render(<TrendBars points={points} ariaLabel="Uyarılar" />)
    expect(screen.getByRole('img', { name: /Uyarılar: son değer 5/ })).toBeInTheDocument()
    expect(container.querySelectorAll('[title]')).toHaveLength(2)
    expect(screen.getByText('1 Ara')).toBeInTheDocument()
  })

  it('shows an honest empty line without data', () => {
    render(<TrendBars points={[]} ariaLabel="Boş" />)
    expect(screen.getByText('Bu dönem için kayıt yok.')).toBeInTheDocument()
  })
})
