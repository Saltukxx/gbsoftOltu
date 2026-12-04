import React, { useState, useEffect } from 'react'
import type {
  WarehouseItem,
  WarehouseItemCreateInput,
  WarehouseItemUpdateInput,
  WarehouseItemCategory,
  WarehouseItemCondition,
} from '@/types/warehouse'
import {
  WarehouseItemCategory as CategoryEnum,
  WarehouseItemCondition as ConditionEnum,
  categoryDisplayNames,
  conditionDisplayNames,
} from '@/types/warehouse'
import { VoucherModal, VoucherActions, Req } from './VoucherModal'

interface ItemFormProps {
  isOpen: boolean
  onClose: () => void
  onSubmit: (data: WarehouseItemCreateInput | WarehouseItemUpdateInput) => Promise<void>
  item?: WarehouseItem
}

export const ItemForm: React.FC<ItemFormProps> = ({ isOpen, onClose, onSubmit, item }) => {
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [category, setCategory] = useState<WarehouseItemCategory>(CategoryEnum.OTHER)
  const [sku, setSku] = useState('')
  const [quantity, setQuantity] = useState(0)
  const [location, setLocation] = useState('')
  const [condition, setCondition] = useState<WarehouseItemCondition>(ConditionEnum.GOOD)
  const [isSubmitting, setIsSubmitting] = useState(false)

  useEffect(() => {
    if (isOpen) {
      if (item) {
        setName(item.name)
        setDescription(item.description || '')
        setCategory(item.category)
        setSku(item.sku || '')
        setQuantity(item.quantity)
        setLocation(item.location)
        setCondition(item.condition)
      } else {
        setName('')
        setDescription('')
        setCategory(CategoryEnum.OTHER)
        setSku('')
        setQuantity(0)
        setLocation('')
        setCondition(ConditionEnum.GOOD)
      }
    }
  }, [isOpen, item])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim() || !location.trim()) return

    setIsSubmitting(true)
    try {
      if (item) {
        await onSubmit({
          name: name.trim(),
          description: description.trim() || undefined,
          category,
          sku: sku.trim() || undefined,
          location: location.trim(),
          condition,
        })
      } else {
        await onSubmit({
          name: name.trim(),
          description: description.trim() || undefined,
          category,
          sku: sku.trim() || undefined,
          quantity,
          location: location.trim(),
          condition,
        })
      }
      onClose()
    } catch (error) {
      // Error handled by parent
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <VoucherModal isOpen={isOpen} onClose={onClose} title={item ? 'Ürünü düzenle' : 'Yeni ürün'} size="lg">
      <form onSubmit={handleSubmit}>
        <div className="space-y-4 px-4 py-4">
          <div>
            <label htmlFor="item-name" className="field-label">
              Ürün adı<Req />
            </label>
            <input
              id="item-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="input h-11"
              required
            />
          </div>

          <div>
            <label htmlFor="item-description" className="field-label">
              Açıklama
            </label>
            <textarea
              id="item-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="input h-auto min-h-[5rem]"
              rows={3}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="item-category" className="field-label">
                Kategori<Req />
              </label>
              <select
                id="item-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as WarehouseItemCategory)}
                className="input h-11"
                required
              >
                {Object.values(CategoryEnum).map((cat) => (
                  <option key={cat} value={cat}>
                    {categoryDisplayNames[cat]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="item-condition" className="field-label">
                Durum<Req />
              </label>
              <select
                id="item-condition"
                value={condition}
                onChange={(e) => setCondition(e.target.value as WarehouseItemCondition)}
                className="input h-11"
                required
              >
                {Object.values(ConditionEnum).map((cond) => (
                  <option key={cond} value={cond}>
                    {conditionDisplayNames[cond]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="item-sku" className="field-label">
                SKU
              </label>
              <input
                id="item-sku"
                type="text"
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                className="input h-11 font-cond font-bold text-carbon-700 tabular-nums"
                autoCapitalize="characters"
              />
            </div>

            {!item && (
              <div>
                <label htmlFor="item-quantity" className="field-label">
                  Miktar<Req />
                </label>
                <input
                  id="item-quantity"
                  type="number"
                  inputMode="numeric"
                  value={quantity}
                  onChange={(e) => setQuantity(parseInt(e.target.value) || 0)}
                  className="input h-11 font-cond font-bold text-carbon-700 tabular-nums"
                  min={0}
                  required
                />
              </div>
            )}
          </div>

          <div>
            <label htmlFor="item-location" className="field-label">
              Konum<Req />
            </label>
            <input
              id="item-location"
              type="text"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              className="input h-11"
              required
            />
          </div>
        </div>

        <VoucherActions>
          <button type="button" onClick={onClose} className="btn-ghost h-11" disabled={isSubmitting}>
            İptal
          </button>
          <button type="submit" className="btn-primary h-11" disabled={isSubmitting}>
            {isSubmitting ? 'Kaydediliyor...' : item ? 'Güncelle' : 'Oluştur'}
          </button>
        </VoucherActions>
      </form>
    </VoucherModal>
  )
}
