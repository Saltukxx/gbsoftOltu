import { useEffect, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'
import clsx from 'clsx'
import type { StampTone } from '@/components/ui/Coupon'
import {
  WarehouseItemCondition,
  WarehouseTransactionType,
  type WarehouseItem,
} from '@/types/warehouse'

/* ------------------------------------------------------------------ */
/* Stock vocabulary shared by the warehouse coupons                    */
/* ------------------------------------------------------------------ */

/** Below this quantity an item is "Az" (same threshold the list always used) */
export const LOW_STOCK_THRESHOLD = 10

export function stockStamp(quantity: number): { label: string; tone: StampTone } | null {
  if (quantity <= 0) return { label: 'Tükendi', tone: 'red' }
  if (quantity < LOW_STOCK_THRESHOLD) return { label: 'Az', tone: 'ochre' }
  return null
}

export const CONDITION_TONE: Record<WarehouseItemCondition, StampTone> = {
  [WarehouseItemCondition.EXCELLENT]: 'green',
  [WarehouseItemCondition.GOOD]: 'green',
  [WarehouseItemCondition.FAIR]: 'navy',
  [WarehouseItemCondition.POOR]: 'ochre',
  [WarehouseItemCondition.DAMAGED]: 'red',
}

export const TRANSACTION_TONE: Record<WarehouseTransactionType, StampTone> = {
  [WarehouseTransactionType.CHECK_IN]: 'green',
  [WarehouseTransactionType.CHECK_OUT]: 'navy',
  [WarehouseTransactionType.TRANSFER]: 'carbon',
  [WarehouseTransactionType.ADJUSTMENT]: 'ochre',
}

/* ------------------------------------------------------------------ */
/* Voucher modal: a square coupon panel over a navy backdrop           */
/* ------------------------------------------------------------------ */

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

interface VoucherModalProps {
  isOpen: boolean
  onClose: () => void
  title: string
  /** Optional item stub printed under the head */
  item?: Pick<WarehouseItem, 'name' | 'sku' | 'quantity' | 'location'> | null
  children: ReactNode
  size?: 'md' | 'lg' | 'xl'
}

export function VoucherModal({ isOpen, onClose, title, item, children, size = 'md' }: VoucherModalProps) {
  const panelRef = useRef<HTMLDivElement>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    if (!isOpen) return
    const previouslyFocused = document.activeElement as HTMLElement | null
    const panel = panelRef.current
    // Focus the first field (skip the close button) so phone users can type at once
    const fields = panel?.querySelectorAll<HTMLElement>(FOCUSABLE)
    const first = fields ? Array.from(fields).find((el) => !el.dataset.voucherClose) : undefined
    ;(first ?? panel)?.focus()

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onCloseRef.current()
        return
      }
      if (e.key !== 'Tab' || !panel) return
      const nodes = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE))
      if (nodes.length === 0) return
      const firstNode = nodes[0]
      const lastNode = nodes[nodes.length - 1]
      if (e.shiftKey && document.activeElement === firstNode) {
        e.preventDefault()
        lastNode.focus()
      } else if (!e.shiftKey && document.activeElement === lastNode) {
        e.preventDefault()
        firstNode.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      previouslyFocused?.focus?.()
    }
  }, [isOpen])

  if (!isOpen) return null

  const titleId = `voucher-${title.replace(/\s+/g, '-').toLowerCase()}`

  return (
    <div
      className="fixed inset-0 z-50 !m-0 flex items-end justify-center bg-navy-950/60 sm:items-center sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={clsx(
          'coupon flex w-full flex-col shadow-xl max-h-[92dvh] sm:max-h-[90vh] outline-none',
          size === 'md' && 'sm:max-w-md',
          size === 'lg' && 'sm:max-w-2xl',
          size === 'xl' && 'sm:max-w-4xl'
        )}
      >
        <header className="coupon-head flex-shrink-0">
          <h2 id={titleId}>{title}</h2>
          <button
            type="button"
            data-voucher-close="true"
            onClick={onClose}
            aria-label="Kapat"
            className="-mr-2 inline-flex h-10 w-10 items-center justify-center text-navy-700 hover:bg-navy-50 hover:text-navy-900"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </header>

        {item && (
          <div className="flex-shrink-0 grid grid-cols-[1fr_auto] gap-x-4 border-b border-dashed border-navy-900 bg-stock-50 px-4 py-3">
            <div className="min-w-0">
              <p className="font-semibold leading-snug">{item.name}</p>
              <p className="text-sm text-stock-600">
                {item.sku ? <span className="figure">{item.sku}</span> : 'SKU yok'}
                {' · '}
                {item.location}
              </p>
            </div>
            <div className="text-right">
              <p className="field-label mb-0">Mevcut</p>
              <p className="figure text-2xl leading-none">{item.quantity}</p>
            </div>
          </div>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
      </div>
    </div>
  )
}

/** Footer row for voucher forms: cancel left of the one primary action */
export function VoucherActions({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-col-reverse gap-2 border-t border-dashed border-navy-900 px-4 py-3 sm:flex-row sm:justify-end">
      {children}
    </div>
  )
}

/** Required marker for field labels */
export function Req() {
  return (
    <span className="text-stamp-600" aria-hidden="true">
      {' '}*
    </span>
  )
}
