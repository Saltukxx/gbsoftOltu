import { ReactNode, useEffect, useId, useRef } from 'react'
import { X } from 'lucide-react'
import clsx from 'clsx'

/**
 * Square coupon dialog used by the Görevler and Mesajlar pages.
 * Navy backdrop, caps head, Esc closes, focus is trapped inside and
 * returned to the opener on close.
 */
interface CouponDialogProps {
  open: boolean
  title: string
  subtitle?: ReactNode
  onClose: () => void
  children: ReactNode
  className?: string
  /** Close when the backdrop is clicked */
  closeOnBackdrop?: boolean
}

const FOCUSABLE =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'

export function CouponDialog({ open, title, subtitle, onClose, children, className, closeOnBackdrop = false }: CouponDialogProps) {
  const titleId = useId()
  const panelRef = useRef<HTMLDivElement>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    if (!open) return
    const opener = document.activeElement as HTMLElement | null
    const panel = panelRef.current
    // Respect an explicit autoFocus inside the panel, otherwise focus the first control
    if (panel && !panel.contains(document.activeElement)) {
      const first = panel.querySelector<HTMLElement>('[autofocus], ' + FOCUSABLE)
      first?.focus()
    }

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onCloseRef.current()
        return
      }
      if (e.key !== 'Tab' || !panelRef.current) return
      const nodes = Array.from(panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE))
      if (nodes.length === 0) return
      const first = nodes[0]
      const last = nodes[nodes.length - 1]
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      if (opener && document.contains(opener)) opener.focus()
    }
  }, [open])

  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-navy-950/60 sm:items-center sm:p-4"
      onClick={closeOnBackdrop ? onClose : undefined}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={clsx(
          'coupon flex max-h-[92dvh] w-full flex-col shadow-xl sm:max-h-[88vh]',
          className ?? 'sm:max-w-lg'
        )}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="coupon-head">
          <div className="min-w-0">
            <h2 id={titleId}>{title}</h2>
            {subtitle && <p className="mt-0.5 truncate text-sm text-stock-600">{subtitle}</p>}
          </div>
          <button type="button" onClick={onClose} className="btn-ghost h-11 w-11 px-0" aria-label="Kapat">
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
      </div>
    </div>
  )
}
