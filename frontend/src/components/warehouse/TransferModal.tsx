import React, { useState } from 'react'
import type { TransferInput, WarehouseItem } from '@/types/warehouse'
import { VoucherModal, VoucherActions, Req } from './VoucherModal'

interface TransferModalProps {
  isOpen: boolean
  onClose: () => void
  onSubmit: (data: TransferInput) => Promise<void>
  currentLocation: string
  maxQuantity: number
  item?: WarehouseItem | null
}

export const TransferModal: React.FC<TransferModalProps> = ({
  isOpen,
  onClose,
  onSubmit,
  currentLocation,
  maxQuantity,
  item,
}) => {
  const [transferToLocation, setTransferToLocation] = useState('')
  const [quantity, setQuantity] = useState(maxQuantity)
  const [notes, setNotes] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!transferToLocation.trim() || quantity < 1 || quantity > maxQuantity) return

    setIsSubmitting(true)
    try {
      await onSubmit({
        transferToLocation: transferToLocation.trim(),
        quantity: quantity !== maxQuantity ? quantity : undefined,
        notes: notes.trim() || undefined,
      })
      setTransferToLocation('')
      setQuantity(maxQuantity)
      setNotes('')
      onClose()
    } catch (error) {
      // Error handled by parent
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <VoucherModal isOpen={isOpen} onClose={onClose} title="Transfer fişi" item={item}>
      <form onSubmit={handleSubmit}>
        <div className="space-y-4 px-4 py-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="transfer-from" className="field-label">
                Mevcut konum
              </label>
              <input id="transfer-from" type="text" value={currentLocation} className="input h-11" disabled />
            </div>
            <div>
              <label htmlFor="transfer-to" className="field-label">
                Yeni konum<Req />
              </label>
              <input
                id="transfer-to"
                type="text"
                value={transferToLocation}
                onChange={(e) => setTransferToLocation(e.target.value)}
                className="input h-11"
                required
              />
            </div>
          </div>

          <div>
            <label htmlFor="transfer-qty" className="field-label">
              Miktar
            </label>
            <input
              id="transfer-qty"
              type="number"
              inputMode="numeric"
              value={quantity}
              onChange={(e) => setQuantity(parseInt(e.target.value) || maxQuantity)}
              className="input h-11 font-cond font-bold text-lg text-carbon-700 tabular-nums"
              min={1}
              max={maxQuantity}
              aria-describedby="transfer-qty-hint"
            />
            <p id="transfer-qty-hint" className="mt-1.5 text-sm text-stock-600">
              Depoda {maxQuantity} adet var. Tümünü taşımak için boş bırakın.
            </p>
          </div>

          <div>
            <label htmlFor="transfer-notes" className="field-label">
              Not
            </label>
            <textarea
              id="transfer-notes"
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
            disabled={isSubmitting || !transferToLocation.trim() || quantity < 1 || quantity > maxQuantity}
          >
            {isSubmitting ? 'İşleniyor...' : 'Transfer Et'}
          </button>
        </VoucherActions>
      </form>
    </VoucherModal>
  )
}
