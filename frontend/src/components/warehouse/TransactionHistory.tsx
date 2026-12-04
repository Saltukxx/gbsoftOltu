import React from 'react'
import type { WarehouseTransaction } from '@/types/warehouse'
import { transactionTypeDisplayNames } from '@/types/warehouse'
import { EmptyLine, Stamp } from '@/components/ui/Coupon'
import { TRANSACTION_TONE } from './VoucherModal'

interface TransactionHistoryProps {
  transactions: WarehouseTransaction[]
  isLoading?: boolean
}

const dateFmt = new Intl.DateTimeFormat('tr-TR', { day: '2-digit', month: 'short', year: 'numeric' })
const timeFmt = new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit' })

const person = (u?: { firstName: string; lastName: string } | null) => (u ? `${u.firstName} ${u.lastName}` : null)

/** Ledger of stock movements: one ruled line per voucher, its type stamped */
export const TransactionHistory: React.FC<TransactionHistoryProps> = ({ transactions, isLoading }) => {
  return (
    <section className="border-t border-navy-900" aria-labelledby="ledger-title">
      <h3 id="ledger-title" className="label-caps px-4 pb-2 pt-3.5">
        İşlem defteri
      </h3>

      {isLoading ? (
        <EmptyLine>Yükleniyor...</EmptyLine>
      ) : transactions.length === 0 ? (
        <EmptyLine>Henüz işlem kaydı bulunmuyor.</EmptyLine>
      ) : (
        <ol className="border-t border-navy-900">
          {transactions.map((t) => {
            const when = new Date(t.createdAt)
            const actor = person(t.user)
            const to = person(t.assignedUser)
            const delta = t.newQuantity - t.previousQuantity
            return (
              <li
                key={t.id}
                className="book-row grid grid-cols-[auto_1fr_auto] items-start gap-x-3 gap-y-1 px-4 py-3"
              >
                <div className="w-[4.5rem]">
                  <p className="figure text-[15px] leading-tight">{timeFmt.format(when)}</p>
                  <p className="text-xs text-stock-600">{dateFmt.format(when)}</p>
                </div>

                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Stamp tone={TRANSACTION_TONE[t.type]}>{transactionTypeDisplayNames[t.type]}</Stamp>
                    <span className="text-sm text-stock-700">
                      {actor ?? '—'}
                      {to && <> → {to}</>}
                      {t.transferToLocation && <> → {t.transferToLocation}</>}
                    </span>
                  </div>
                  {t.notes && <p className="mt-1 text-sm text-stock-600">{t.notes}</p>}
                </div>

                <div className="text-right">
                  <p className="figure text-lg leading-tight">
                    {delta > 0 ? '+' : ''}
                    {delta !== 0 ? delta : t.quantity}
                  </p>
                  <p className="text-xs text-stock-600 whitespace-nowrap">
                    <span className="figure text-carbon-500">{t.previousQuantity}</span> →{' '}
                    <span className="figure">{t.newQuantity}</span>
                  </p>
                </div>
              </li>
            )
          })}
        </ol>
      )}
    </section>
  )
}
