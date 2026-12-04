import React, { useState } from 'react'
import type { AssignedItem, CheckinInput, WarehouseItem } from '@/types/warehouse'
import { VoucherModal, VoucherActions, Req } from './VoucherModal'

interface CheckinModalProps {
  isOpen: boolean
  onClose: () => void
  onSubmit: (data: CheckinInput) => Promise<void>
  // Users currently holding this item (outstanding checkouts)
  holders?: AssignedItem[]
  item?: WarehouseItem | null
}

export const CheckinModal: React.FC<CheckinModalProps> = ({
  isOpen,
  onClose,
  onSubmit,
  holders = [],
  item,
}) => {
  const [quantity, setQuantity] = useState(1)
  const [assignedUserId, setAssignedUserId] = useState('')
  const [notes, setNotes] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (quantity < 1) return

    setIsSubmitting(true)
    try {
      await onSubmit({
        quantity,
        notes: notes.trim() || undefined,
        assignedUserId: assignedUserId || undefined,
      })
      setQuantity(1)
      setNotes('')
      setAssignedUserId('')
      onClose()
    } catch (error) {
      // Error handled by parent
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <VoucherModal isOpen={isOpen} onClose={onClose} title="Giriş fişi" item={item}>
      <form onSubmit={handleSubmit}>
        <div className="space-y-4 px-4 py-4">
          {holders.length > 0 && (
            <div>
              <label htmlFor="checkin-holder" className="field-label">
                İade eden
              </label>
              <select
                id="checkin-holder"
                value={assignedUserId}
                onChange={(e) => setAssignedUserId(e.target.value)}
                className="input h-11"
              >
                <option value="">Belirtilmedi</option>
                {holders.map((holder) => (
                  <option key={holder.assignedUserId} value={holder.assignedUserId}>
                    {holder.assignedUser
                      ? `${holder.assignedUser.firstName} ${holder.assignedUser.lastName}`
                      : holder.assignedUserId}{' '}
                    ({holder.quantity} adet)
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label htmlFor="checkin-qty" className="field-label">
              Miktar<Req />
            </label>
            <input
              id="checkin-qty"
              type="number"
              inputMode="numeric"
              value={quantity}
              onChange={(e) => setQuantity(parseInt(e.target.value) || 1)}
              className="input h-11 font-cond font-bold text-lg text-carbon-700 tabular-nums"
              min={1}
              required
            />
          </div>

          <div>
            <label htmlFor="checkin-notes" className="field-label">
              Not
            </label>
            <textarea
              id="checkin-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="input h-auto min-h-[5rem]"
              rows={3}
            />
          </div>
        </div>

        <VoucherActions>
          <button type="button" onClick={onClose} className="btn-ghost h-11" disabled={isSubmitting}>
            İptal
          </button>
          <button type="submit" className="btn-primary h-11" disabled={isSubmitting || quantity < 1}>
            {isSubmitting ? 'İşleniyor...' : 'Giriş Yap'}
          </button>
        </VoucherActions>
      </form>
    </VoucherModal>
  )
}
