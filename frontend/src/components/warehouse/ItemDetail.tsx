import React from 'react'
import type { WarehouseItem } from '@/types/warehouse'
import { categoryDisplayNames, conditionDisplayNames } from '@/types/warehouse'
import { Stamp } from '@/components/ui/Coupon'
import { TransactionHistory } from './TransactionHistory'
import { VoucherModal, CONDITION_TONE, stockStamp } from './VoucherModal'

interface ItemDetailProps {
  item: WarehouseItem | null
  isOpen: boolean
  onClose: () => void
}

export const ItemDetail: React.FC<ItemDetailProps> = ({ item, isOpen, onClose }) => {
  if (!isOpen || !item) return null
  const stock = stockStamp(item.quantity)

  return (
    <VoucherModal isOpen={isOpen} onClose={onClose} title={item.name} size="xl">
      <div className="grid grid-cols-[1fr_auto] items-end gap-4 px-4 pb-4 pt-4">
        <div className="min-w-0">
          <p className="field-label mb-0.5">SKU</p>
          <p className="figure text-xl">{item.sku || '—'}</p>
        </div>
        <div className="flex items-end gap-3">
          {stock && (
            <Stamp tone={stock.tone} tilt size="lg">
              {stock.label}
            </Stamp>
          )}
          <div className="text-right">
            <p className="field-label mb-0.5">Miktar</p>
            <p className="figure text-5xl leading-[0.9]">{item.quantity}</p>
          </div>
        </div>
      </div>

      <dl className="grid grid-cols-2 border-t border-dashed border-navy-900 sm:grid-cols-4">
        <div className="px-4 py-3">
          <dt className="field-label mb-0.5">Konum</dt>
          <dd>{item.location}</dd>
        </div>
        <div className="border-l border-dashed border-navy-900 px-4 py-3">
          <dt className="field-label mb-0.5">Kategori</dt>
          <dd>{categoryDisplayNames[item.category]}</dd>
        </div>
        <div className="border-t border-dashed border-navy-900 px-4 py-3 sm:border-l sm:border-t-0">
          <dt className="field-label mb-1">Durum</dt>
          <dd>
            <Stamp tone={CONDITION_TONE[item.condition]}>{conditionDisplayNames[item.condition]}</Stamp>
          </dd>
        </div>
        <div className="border-l border-t border-dashed border-navy-900 px-4 py-3 sm:border-t-0">
          <dt className="field-label mb-1">Kayıt</dt>
          <dd>
            <Stamp tone={item.isActive ? 'green' : 'muted'}>{item.isActive ? 'Aktif' : 'Pasif'}</Stamp>
          </dd>
        </div>
      </dl>

      {item.description && (
        <div className="border-t border-dashed border-navy-900 px-4 py-3">
          <p className="field-label mb-0.5">Açıklama</p>
          <p className="text-[15px]">{item.description}</p>
        </div>
      )}

      <TransactionHistory transactions={item.transactions ?? []} isLoading={item.transactions === undefined} />
    </VoucherModal>
  )
}
