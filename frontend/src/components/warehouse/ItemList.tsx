import React from 'react'
import { Pencil, Trash2, ArrowRightLeft, ClipboardList, MapPin } from 'lucide-react'
import type { WarehouseItem } from '@/types/warehouse'
import { categoryDisplayNames, conditionDisplayNames } from '@/types/warehouse'
import { Coupon, EmptyLine, Stamp } from '@/components/ui/Coupon'
import { TableSkeleton } from '@/components/ui/LoadingStates'
import { CONDITION_TONE, stockStamp } from './VoucherModal'

interface ItemListProps {
  items: WarehouseItem[]
  isLoading?: boolean
  /** Total across all pages, for the head count */
  total?: number
  onEdit: (item: WarehouseItem) => void
  onDelete: (item: WarehouseItem) => void
  onCheckout: (item: WarehouseItem) => void
  onCheckin: (item: WarehouseItem) => void
  onTransfer: (item: WarehouseItem) => void
  onAdjust: (item: WarehouseItem) => void
  onViewDetail: (item: WarehouseItem) => void
}

const iconBtn =
  'inline-flex h-11 w-11 lg:h-9 lg:w-9 items-center justify-center text-navy-700 hover:bg-navy-50 hover:text-navy-900 disabled:opacity-40 disabled:pointer-events-none'

export const ItemList: React.FC<ItemListProps> = ({
  items,
  isLoading,
  total,
  onEdit,
  onDelete,
  onCheckout,
  onCheckin,
  onTransfer,
  onAdjust,
  onViewDetail,
}) => {
  const count = total ?? items.length

  const actions = (item: WarehouseItem) => {
    const empty = item.quantity === 0
    return (
      <>
        <button
          type="button"
          onClick={() => onCheckout(item)}
          disabled={empty}
          className="btn-secondary h-11 px-3 lg:h-9"
          aria-label={`${item.name}: çıkış`}
        >
          Çıkış
        </button>
        <button
          type="button"
          onClick={() => onCheckin(item)}
          className="btn-secondary h-11 px-3 lg:h-9"
          aria-label={`${item.name}: giriş`}
        >
          Giriş
        </button>
        <button
          type="button"
          onClick={() => onTransfer(item)}
          disabled={empty}
          className={iconBtn}
          title="Transfer"
          aria-label={`${item.name}: transfer`}
        >
          <ArrowRightLeft className="h-[18px] w-[18px]" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => onAdjust(item)}
          className={iconBtn}
          title="Sayım düzeltme"
          aria-label={`${item.name}: sayım düzeltme`}
        >
          <ClipboardList className="h-[18px] w-[18px]" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => onEdit(item)}
          className={iconBtn}
          title="Düzenle"
          aria-label={`${item.name}: düzenle`}
        >
          <Pencil className="h-[18px] w-[18px]" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => onDelete(item)}
          className={`${iconBtn} hover:!bg-stamp-50 hover:!text-stamp-600`}
          title="Sil"
          aria-label={`${item.name}: sil`}
        >
          <Trash2 className="h-[18px] w-[18px]" aria-hidden="true" />
        </button>
      </>
    )
  }

  return (
    <Coupon
      title="Stok defteri"
      aside={
        !isLoading && (
          <span>
            <span className="figure">{count}</span> kalem
          </span>
        )
      }
    >
      {isLoading ? (
        <TableSkeleton rows={6} columns={5} />
      ) : items.length === 0 ? (
        <EmptyLine>Henüz ürün bulunmuyor.</EmptyLine>
      ) : (
        <>
          {/* Wide screens: one ruled table */}
          <div className="hidden lg:block">
            <table className="table-ruled">
              <thead>
                <tr>
                  <th scope="col">Ürün</th>
                  <th scope="col">SKU</th>
                  <th scope="col" className="text-right">Miktar</th>
                  <th scope="col">Konum</th>
                  <th scope="col">Durum</th>
                  <th scope="col" className="text-right">İşlem</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => {
                  const stock = stockStamp(item.quantity)
                  return (
                    <tr key={item.id} className="cursor-pointer" onClick={() => onViewDetail(item)}>
                      <td className="max-w-[22rem]">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            onViewDetail(item)
                          }}
                          className="tap text-left font-semibold hover:underline"
                        >
                          {item.name}
                        </button>
                        <div className="truncate text-sm text-stock-600">
                          {categoryDisplayNames[item.category]}
                          {item.description && ` · ${item.description}`}
                        </div>
                      </td>
                      <td className="figure text-[15px] whitespace-nowrap">{item.sku || <span className="text-stock-500 font-sans font-normal">—</span>}</td>
                      <td className="text-right whitespace-nowrap">
                        <span className="inline-flex items-center gap-2">
                          {stock && <Stamp tone={stock.tone}>{stock.label}</Stamp>}
                          <span className="figure text-2xl leading-none">{item.quantity}</span>
                        </span>
                      </td>
                      <td className="whitespace-nowrap text-stock-700">{item.location}</td>
                      <td>
                        <Stamp tone={CONDITION_TONE[item.condition]}>{conditionDisplayNames[item.condition]}</Stamp>
                      </td>
                      <td className="text-right">
                        <div
                          className="inline-flex items-center justify-end gap-1"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {actions(item)}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          {/* Phones and tablets: a book of item coupons */}
          <ul className="lg:hidden">
            {items.map((item) => {
              const stock = stockStamp(item.quantity)
              return (
                <li key={item.id} className="book-row px-4 py-3.5">
                  <div className="grid grid-cols-[1fr_auto] gap-x-3">
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => onViewDetail(item)}
                        className="tap text-left text-[17px] font-semibold leading-snug hover:underline"
                      >
                        {item.name}
                      </button>
                      <p className="mt-0.5 text-sm text-stock-600">
                        {item.sku ? <span className="figure text-[15px]">{item.sku}</span> : 'SKU yok'}
                        {' · '}
                        {categoryDisplayNames[item.category]}
                      </p>
                      <p className="mt-0.5 flex items-center gap-1 text-sm text-stock-700">
                        <MapPin className="h-4 w-4 flex-shrink-0 text-navy-700" aria-hidden="true" />
                        {item.location}
                      </p>
                    </div>
                    <div className="flex flex-col items-end gap-1.5">
                      <span className="figure text-[40px] leading-[0.9]">{item.quantity}</span>
                      {stock && (
                        <Stamp tone={stock.tone} tilt>
                          {stock.label}
                        </Stamp>
                      )}
                    </div>
                  </div>
                  <div className="mt-2">
                    <Stamp tone={CONDITION_TONE[item.condition]}>{conditionDisplayNames[item.condition]}</Stamp>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-1.5">{actions(item)}</div>
                </li>
              )
            })}
          </ul>
        </>
      )}
    </Coupon>
  )
}
