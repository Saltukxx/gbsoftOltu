import React, { useState, useEffect } from 'react'
import type { AdjustmentInput, WarehouseItem } from '@/types/warehouse'
import { VoucherModal, VoucherActions, Req } from './VoucherModal'

interface AdjustmentModalProps {
  isOpen: boolean
  onClose: () => void
  onSubmit: (data: AdjustmentInput) => Promise<void>
  currentQuantity: number
  item?: WarehouseItem | null
}

export const AdjustmentModal: React.FC<AdjustmentModalProps> = ({
  isOpen,
  onClose,
  onSubmit,
  currentQuantity,
  item,
}) => {
  const [newQuantity, setNewQuantity] = useState(currentQuantity)
  const [notes, setNotes] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)

  useEffect(() => {
    if (isOpen) {
      setNewQuantity(currentQuantity)
      setNotes('')
    }
  }, [isOpen, currentQuantity])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (newQuantity < 0 || !notes.trim()) return

    setIsSubmitting(true)
    try {
      await onSubmit({
        newQuantity,
        notes: notes.trim(),
      })
      setNotes('')
      onClose()
    } catch (error) {
      // Error handled by parent
    } finally {
      setIsSubmitting(false)
    }
  }

  const difference = newQuantity - currentQuantity

  return (
    <VoucherModal isOpen={isOpen} onClose={onClose} title="Sayım düzeltme" item={item}>
      <form onSubmit={handleSubmit}>
        <div className="space-y-4 px-4 py-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="adjust-current" className="field-label">
                Kayıtlı miktar
              </label>
              <input id="adjust-current" type="number" value={currentQuantity} className="input h-11 font-cond font-bold text-lg text-carbon-700 tabular-nums" disabled />
            </div>
            <div>
              <label htmlFor="adjust-new" className="field-label">
                Sayılan miktar<Req />
              </label>
              <input
                id="adjust-new"
                type="number"
                inputMode="numeric"
                value={newQuantity}
                onChange={(e) => setNewQuantity(parseInt(e.target.value) || 0)}
                className="input h-11 font-cond font-bold text-lg text-carbon-700 tabular-nums"
                min={0}
                aria-describedby="adjust-diff"
                required
              />
            </div>
          </div>
          <p id="adjust-diff" className="text-sm text-stock-700" aria-live="polite">
            Fark:{' '}
            <span className={`figure text-base ${difference < 0 ? 'text-stamp-600' : ''}`}>
              {difference > 0 ? '+' : ''}
              {difference}
            </span>
          </p>

          <div>
            <label htmlFor="adjust-notes" className="field-label">
              Düzeltme nedeni<Req />
            </label>
            <textarea
              id="adjust-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="input h-auto min-h-[5rem]"
              rows={3}
              required
              placeholder="Örn. aylık sayımda eksik çıktı"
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
            disabled={isSubmitting || newQuantity < 0 || !notes.trim()}
          >
            {isSubmitting ? 'İşleniyor...' : 'Düzelt'}
          </button>
        </VoucherActions>
      </form>
    </VoucherModal>
  )
}
