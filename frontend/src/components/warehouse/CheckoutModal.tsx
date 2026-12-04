import React, { useState } from 'react'
import type { CheckoutInput, WarehouseItem } from '@/types/warehouse'
import type { AssignableUser } from '@/types/warehouse'
import { VoucherModal, VoucherActions, Req } from './VoucherModal'

interface CheckoutModalProps {
  isOpen: boolean
  onClose: () => void
  onSubmit: (data: CheckoutInput) => Promise<void>
  users: AssignableUser[]
  maxQuantity: number
  item?: WarehouseItem | null
}

export const CheckoutModal: React.FC<CheckoutModalProps> = ({
  isOpen,
  onClose,
  onSubmit,
  users,
  maxQuantity,
  item,
}) => {
  const [assignedUserId, setAssignedUserId] = useState('')
  const [quantity, setQuantity] = useState(1)
  const [notes, setNotes] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!assignedUserId || quantity < 1 || quantity > maxQuantity) return

    setIsSubmitting(true)
    try {
      await onSubmit({
        assignedUserId,
        quantity,
        notes: notes.trim() || undefined,
      })
      setAssignedUserId('')
      setQuantity(1)
      setNotes('')
      onClose()
    } catch (error) {
      // Error handled by parent
    } finally {
      setIsSubmitting(false)
    }
  }

  const overMax = quantity > maxQuantity

  return (
    <VoucherModal isOpen={isOpen} onClose={onClose} title="Çıkış fişi" item={item}>
      <form onSubmit={handleSubmit}>
        <div className="space-y-4 px-4 py-4">
          <div>
            <label htmlFor="checkout-user" className="field-label">
              Teslim alan<Req />
            </label>
            <select
              id="checkout-user"
              value={assignedUserId}
              onChange={(e) => setAssignedUserId(e.target.value)}
              className="input h-11"
              required
            >
              <option value="">Kullanıcı seçin</option>
              {users.map((user) => (
                <option key={user.id} value={user.id}>
                  {user.firstName} {user.lastName}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="checkout-qty" className="field-label">
              Miktar<Req />
            </label>
            <input
              id="checkout-qty"
              type="number"
              inputMode="numeric"
              value={quantity}
              onChange={(e) => setQuantity(parseInt(e.target.value) || 1)}
              className={`input h-11 font-cond font-bold text-lg text-carbon-700 tabular-nums ${overMax ? 'border-stamp-500' : ''}`}
              min={1}
              max={maxQuantity}
              aria-describedby="checkout-qty-hint"
              required
            />
            <p id="checkout-qty-hint" className={`mt-1.5 text-sm ${overMax ? 'text-stamp-700' : 'text-stock-600'}`}>
              {overMax ? `Depoda yalnızca ${maxQuantity} adet var.` : `Depoda ${maxQuantity} adet var.`}
            </p>
          </div>

          <div>
            <label htmlFor="checkout-notes" className="field-label">
              Not
            </label>
            <textarea
              id="checkout-notes"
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
          <button
            type="submit"
            className="btn-primary h-11"
            disabled={isSubmitting || !assignedUserId || quantity < 1 || overMax}
          >
            {isSubmitting ? 'İşleniyor...' : 'Çıkış Yap'}
          </button>
        </VoucherActions>
      </form>
    </VoucherModal>
  )
}
