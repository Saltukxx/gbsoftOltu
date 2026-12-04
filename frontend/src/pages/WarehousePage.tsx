import { useState, useEffect, useMemo, useRef } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Plus, Search, X, RotateCw, Trash2 } from 'lucide-react'
import { PageHeader, Stamp } from '@/components/ui/Coupon'
import { VoucherModal, VoucherActions, LOW_STOCK_THRESHOLD } from '@/components/warehouse/VoucherModal'
import { ErrorBoundary } from '@/components/ui/ErrorBoundary'
import { RoleGuard } from '@/components/guards/RoleGuard'
import { ROUTE_ROLES } from '@/utils/roleAccess'
import { useToast, useNetworkStatus } from '@/components/ui/Toast'
import { useAuthStore } from '@/stores/authStore'
import { warehouseApi } from '@/services/warehouseApi'
import { websocketService } from '@/services/websocketService'
import { ItemList } from '@/components/warehouse/ItemList'
import { ItemForm } from '@/components/warehouse/ItemForm'
import { ItemDetail } from '@/components/warehouse/ItemDetail'
import { CheckoutModal } from '@/components/warehouse/CheckoutModal'
import { CheckinModal } from '@/components/warehouse/CheckinModal'
import { TransferModal } from '@/components/warehouse/TransferModal'
import { AdjustmentModal } from '@/components/warehouse/AdjustmentModal'
import type {
  WarehouseItem,
  WarehouseItemCreateInput,
  WarehouseItemUpdateInput,
  WarehouseFilters,
  WarehouseItemCategory,
  WarehouseItemCondition,
  CheckoutInput,
  CheckinInput,
  TransferInput,
  AdjustmentInput,
} from '@/types/warehouse'
import {
  WarehouseItemCategory as CategoryEnum,
  WarehouseItemCondition as ConditionEnum,
  categoryDisplayNames,
  conditionDisplayNames,
} from '@/types/warehouse'

function WarehousePageContent() {
  const [searchTerm, setSearchTerm] = useState('')
  const [categoryFilter, setCategoryFilter] = useState<WarehouseItemCategory | 'all'>('all')
  const [conditionFilter, setConditionFilter] = useState<WarehouseItemCondition | 'all'>('all')
  const [locationFilter, setLocationFilter] = useState('')
  const [isActiveFilter, setIsActiveFilter] = useState<boolean | 'all'>('all')
  const [page, setPage] = useState(1)
  const [showCreateModal, setShowCreateModal] = useState(false)
  const [showEditModal, setShowEditModal] = useState(false)
  const [showDetailModal, setShowDetailModal] = useState(false)
  const [showCheckoutModal, setShowCheckoutModal] = useState(false)
  const [showCheckinModal, setShowCheckinModal] = useState(false)
  const [showTransferModal, setShowTransferModal] = useState(false)
  const [showAdjustModal, setShowAdjustModal] = useState(false)
  const [showDeleteModal, setShowDeleteModal] = useState(false)
  const [selectedItem, setSelectedItem] = useState<WarehouseItem | null>(null)
  const [itemToDelete, setItemToDelete] = useState<WarehouseItem | null>(null)

  const { user } = useAuthStore()
  const queryClient = useQueryClient()
  const toast = useToast()
  const { isOnline } = useNetworkStatus()

  // Users items can be checked out to (warehouse roles may not list /api/employees, C4)
  const { data: usersResponse } = useQuery({
    queryKey: ['warehouse-assignable-users'],
    queryFn: () => warehouseApi.getAssignableUsers(),
    staleTime: 5 * 60 * 1000,
    retry: 2,
    meta: { errorTitle: 'Kullanıcı listesi alınamadı' },
  })

  const users = (usersResponse?.data || []).filter((u) => u.id !== user?.id)

  // Build filters
  const filters: WarehouseFilters = useMemo(
    () => ({
      search: searchTerm || undefined,
      category: categoryFilter !== 'all' ? categoryFilter : undefined,
      condition: conditionFilter !== 'all' ? conditionFilter : undefined,
      location: locationFilter || undefined,
      isActive: isActiveFilter !== 'all' ? isActiveFilter : undefined,
      page,
      limit: 20,
    }),
    [searchTerm, categoryFilter, conditionFilter, locationFilter, isActiveFilter, page]
  )

  // Fetch warehouse items
  const {
    data: itemsResponse,
    isLoading,
    error,
  } = useQuery({
    queryKey: ['warehouse-items', filters],
    queryFn: () => warehouseApi.getWarehouseItems(filters),
    enabled: isOnline,
    refetchOnWindowFocus: false,
    staleTime: 30000,
    retry: (failureCount, error: any) => {
      if (error?.message?.includes('Sunucuya bağlanılamıyor') || !error?.response) {
        return false
      }
      return failureCount < 2
    },
  })

  const items = itemsResponse?.data || []
  const pagination = itemsResponse?.pagination

  // Fetch item detail when selected
  const { data: itemDetailResponse } = useQuery({
    queryKey: ['warehouse-item', selectedItem?.id],
    queryFn: () => warehouseApi.getWarehouseItem(selectedItem!.id),
    enabled: !!selectedItem && showDetailModal,
  })

  const itemDetail = itemDetailResponse?.data

  // Outstanding checkouts, used to pick who returns an item on check-in
  const { data: assignedItemsResponse } = useQuery({
    queryKey: ['warehouse-assigned-items'],
    queryFn: () => warehouseApi.getAssignedItems(),
    enabled: showCheckinModal,
    staleTime: 10000,
  })
  const checkinHolders = useMemo(
    () => (assignedItemsResponse?.data || []).filter((entry) => entry.itemId === selectedItem?.id),
    [assignedItemsResponse, selectedItem?.id]
  )

  // WebSocket subscription
  const toastRef = useRef(toast)
  toastRef.current = toast
  const userIdRef = useRef(user?.id)
  userIdRef.current = user?.id

  useEffect(() => {
    if (!isOnline) return

    // Own actions are already confirmed by the mutation toasts
    const isOwn = (actorId?: string) => !!actorId && actorId === userIdRef.current

    const handleItemCreated = (data: any) => {
      queryClient.invalidateQueries({ queryKey: ['warehouse-items'] })
      if (!isOwn(data?.createdBy)) toastRef.current.success('Yeni ürün eklendi', data?.item?.name)
    }

    const handleItemUpdated = (data: any) => {
      queryClient.invalidateQueries({ queryKey: ['warehouse-items'] })
      queryClient.invalidateQueries({ queryKey: ['warehouse-item'] })
      if (!isOwn(data?.updatedBy)) toastRef.current.info('Ürün güncellendi', data?.item?.name)
    }

    const handleItemDeleted = (data: any) => {
      queryClient.invalidateQueries({ queryKey: ['warehouse-items'] })
      if (!isOwn(data?.deletedBy)) toastRef.current.info('Ürün silindi')
    }

    const handleTransactionCreated = (data: any) => {
      queryClient.invalidateQueries({ queryKey: ['warehouse-items'] })
      queryClient.invalidateQueries({ queryKey: ['warehouse-item'] })
      if (!isOwn(data?.createdBy)) toastRef.current.success('İşlem kaydedildi')
    }

    websocketService.on('warehouse:item:created', handleItemCreated)
    websocketService.on('warehouse:item:updated', handleItemUpdated)
    websocketService.on('warehouse:item:deleted', handleItemDeleted)
    websocketService.on('warehouse:transaction:created', handleTransactionCreated)

    return () => {
      websocketService.off('warehouse:item:created', handleItemCreated)
      websocketService.off('warehouse:item:updated', handleItemUpdated)
      websocketService.off('warehouse:item:deleted', handleItemDeleted)
      websocketService.off('warehouse:transaction:created', handleTransactionCreated)
    }
  }, [isOnline, queryClient])

  // Create item mutation
  const createItemMutation = useMutation({
    mutationFn: (data: WarehouseItemCreateInput) => warehouseApi.createWarehouseItem(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['warehouse-items'] })
      toast.success('Ürün başarıyla oluşturuldu')
      setShowCreateModal(false)
    },
    onError: (error: any) => {
      toast.error('Ürün oluşturulamadı', error.response?.data?.error || error.message)
    },
  })

  // Update item mutation
  const updateItemMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: WarehouseItemUpdateInput }) =>
      warehouseApi.updateWarehouseItem(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['warehouse-items'] })
      queryClient.invalidateQueries({ queryKey: ['warehouse-item'] })
      toast.success('Ürün başarıyla güncellendi')
      setShowEditModal(false)
      setSelectedItem(null)
    },
    onError: (error: any) => {
      toast.error('Ürün güncellenemedi', error.response?.data?.error || error.message)
    },
  })

  // Delete item mutation
  const deleteItemMutation = useMutation({
    mutationFn: (id: string) => warehouseApi.deleteWarehouseItem(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['warehouse-items'] })
      toast.success('Ürün başarıyla silindi')
      setShowDeleteModal(false)
      setItemToDelete(null)
    },
    onError: (error: any) => {
      toast.error('Ürün silinemedi', error.response?.data?.error || error.message)
    },
  })

  // Checkout mutation
  const checkoutMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: CheckoutInput }) =>
      warehouseApi.checkoutItem(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['warehouse-items'] })
      queryClient.invalidateQueries({ queryKey: ['warehouse-item'] })
      queryClient.invalidateQueries({ queryKey: ['warehouse-assigned-items'] })
      toast.success('Ürün çıkışı yapıldı')
      setShowCheckoutModal(false)
      setSelectedItem(null)
    },
    onError: (error: any) => {
      toast.error('Çıkış yapılamadı', error.response?.data?.error || error.message)
    },
  })

  // Checkin mutation
  const checkinMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: CheckinInput }) =>
      warehouseApi.checkinItem(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['warehouse-items'] })
      queryClient.invalidateQueries({ queryKey: ['warehouse-item'] })
      queryClient.invalidateQueries({ queryKey: ['warehouse-assigned-items'] })
      toast.success('Ürün girişi yapıldı')
      setShowCheckinModal(false)
      setSelectedItem(null)
    },
    onError: (error: any) => {
      toast.error('Giriş yapılamadı', error.response?.data?.error || error.message)
    },
  })

  // Transfer mutation
  const transferMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: TransferInput }) =>
      warehouseApi.transferItem(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['warehouse-items'] })
      queryClient.invalidateQueries({ queryKey: ['warehouse-item'] })
      toast.success('Ürün transfer edildi')
      setShowTransferModal(false)
      setSelectedItem(null)
    },
    onError: (error: any) => {
      toast.error('Transfer yapılamadı', error.response?.data?.error || error.message)
    },
  })

  // Adjustment mutation
  const adjustmentMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: AdjustmentInput }) =>
      warehouseApi.adjustQuantity(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['warehouse-items'] })
      queryClient.invalidateQueries({ queryKey: ['warehouse-item'] })
      toast.success('Miktar düzeltildi')
      setShowAdjustModal(false)
      setSelectedItem(null)
    },
    onError: (error: any) => {
      toast.error('Düzeltme yapılamadı', error.response?.data?.error || error.message)
    },
  })

  const handleCreate = async (data: WarehouseItemCreateInput | WarehouseItemUpdateInput) => {
    // ItemForm without an `item` always submits the full create payload
    await createItemMutation.mutateAsync(data as WarehouseItemCreateInput)
  }

  const handleUpdate = async (data: WarehouseItemUpdateInput) => {
    if (!selectedItem) return
    await updateItemMutation.mutateAsync({ id: selectedItem.id, data })
  }

  const handleDelete = () => {
    if (!itemToDelete) return
    deleteItemMutation.mutate(itemToDelete.id)
  }

  const handleCheckout = async (data: CheckoutInput) => {
    if (!selectedItem) return
    await checkoutMutation.mutateAsync({ id: selectedItem.id, data })
  }

  const handleCheckin = async (data: CheckinInput) => {
    if (!selectedItem) return
    await checkinMutation.mutateAsync({ id: selectedItem.id, data })
  }

  const handleTransfer = async (data: TransferInput) => {
    if (!selectedItem) return
    await transferMutation.mutateAsync({ id: selectedItem.id, data })
  }

  const handleAdjust = async (data: AdjustmentInput) => {
    if (!selectedItem) return
    await adjustmentMutation.mutateAsync({ id: selectedItem.id, data })
  }

  const clearFilters = () => {
    setSearchTerm('')
    setCategoryFilter('all')
    setConditionFilter('all')
    setLocationFilter('')
    setIsActiveFilter('all')
    setPage(1)
  }

  const hasActiveFilters =
    searchTerm || categoryFilter !== 'all' || conditionFilter !== 'all' || locationFilter || isActiveFilter !== 'all'

  const outCount = items.filter((i) => i.quantity <= 0).length
  const lowCount = items.filter((i) => i.quantity > 0 && i.quantity < LOW_STOCK_THRESHOLD).length

  if (error) {
    return (
      <div className="coupon max-w-xl p-6">
        <Stamp tone="red" tilt size="lg">Bağlantı yok</Stamp>
        <h2 className="mt-4 font-cond font-extrabold uppercase text-xl">Depo listesi alınamadı</h2>
        <p className="mt-1 text-stock-600">
          {error instanceof Error && error.message ? `${error.message}. ` : ''}Bağlantınızı kontrol edip yeniden deneyin.
        </p>
        <button
          type="button"
          onClick={() => queryClient.invalidateQueries({ queryKey: ['warehouse-items'] })}
          className="btn-secondary mt-5 h-11"
        >
          <RotateCw className="h-4 w-4" aria-hidden="true" />
          Yeniden dene
        </button>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Depo"
        meta={
          items.length > 0 ? (
            <>
              {outCount > 0 || lowCount > 0 ? (
                <>
                  Bu sayfada <span className="figure">{outCount}</span> kalem tükendi,{' '}
                  <span className="figure">{lowCount}</span> kalem az
                  <span className="text-stock-600"> ({LOW_STOCK_THRESHOLD} adetten az)</span>
                </>
              ) : (
                'Bu sayfadaki tüm kalemlerde yeterli stok var'
              )}
            </>
          ) : (
            'Stok, çıkış, iade ve transferler'
          )
        }
        actions={
          <button type="button" onClick={() => setShowCreateModal(true)} className="btn-primary h-11">
            <Plus className="h-4 w-4" aria-hidden="true" />
            Yeni Ürün Ekle
          </button>
        }
      />

      {/* Filters */}
      <section aria-label="Filtreler" className="coupon">
        <div className="grid grid-cols-2 gap-3 px-4 py-3 md:grid-cols-6 xl:grid-cols-12">
          <div className="col-span-2 md:col-span-6 xl:col-span-4">
            <label htmlFor="wh-search" className="field-label">
              Ara
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-navy-700" aria-hidden="true" />
              <input
                id="wh-search"
                type="search"
                placeholder="Ürün adı veya SKU"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="input h-11 pl-9"
              />
            </div>
          </div>

          <div className="md:col-span-2 xl:col-span-2">
            <label htmlFor="wh-category" className="field-label">
              Kategori
            </label>
            <select
              id="wh-category"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as WarehouseItemCategory | 'all')}
              className="input h-11"
            >
              <option value="all">Tümü</option>
              {Object.values(CategoryEnum).map((cat) => (
                <option key={cat} value={cat}>
                  {categoryDisplayNames[cat]}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2 xl:col-span-2">
            <label htmlFor="wh-condition" className="field-label">
              Durum
            </label>
            <select
              id="wh-condition"
              value={conditionFilter}
              onChange={(e) => setConditionFilter(e.target.value as WarehouseItemCondition | 'all')}
              className="input h-11"
            >
              <option value="all">Tümü</option>
              {Object.values(ConditionEnum).map((cond) => (
                <option key={cond} value={cond}>
                  {conditionDisplayNames[cond]}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2 xl:col-span-2">
            <label htmlFor="wh-location" className="field-label">
              Konum
            </label>
            <input
              id="wh-location"
              type="text"
              placeholder="Örn. Ana depo"
              value={locationFilter}
              onChange={(e) => setLocationFilter(e.target.value)}
              className="input h-11"
            />
          </div>

          <div className="md:col-span-6 xl:col-span-2">
            <label htmlFor="wh-active" className="field-label">
              Kayıt
            </label>
            <div className="flex items-center gap-2">
              <select
                id="wh-active"
                value={isActiveFilter === 'all' ? 'all' : String(isActiveFilter)}
                onChange={(e) =>
                  setIsActiveFilter(e.target.value === 'all' ? 'all' : e.target.value === 'true')
                }
                className="input h-11"
              >
                <option value="all">Tümü</option>
                <option value="true">Aktif</option>
                <option value="false">Pasif</option>
              </select>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="btn-ghost h-11 w-11 flex-shrink-0 px-0"
                  title="Filtreleri temizle"
                  aria-label="Filtreleri temizle"
                >
                  <X className="h-5 w-5" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Items List */}
      <ItemList
        items={items}
        isLoading={isLoading}
        total={pagination?.total}
        onEdit={(item) => {
          setSelectedItem(item)
          setShowEditModal(true)
        }}
        onDelete={(item) => {
          setItemToDelete(item)
          setShowDeleteModal(true)
        }}
        onCheckout={(item) => {
          setSelectedItem(item)
          setShowCheckoutModal(true)
        }}
        onCheckin={(item) => {
          setSelectedItem(item)
          setShowCheckinModal(true)
        }}
        onTransfer={(item) => {
          setSelectedItem(item)
          setShowTransferModal(true)
        }}
        onAdjust={(item) => {
          setSelectedItem(item)
          setShowAdjustModal(true)
        }}
        onViewDetail={(item) => {
          setSelectedItem(item)
          setShowDetailModal(true)
        }}
      />

      {/* Pagination */}
      {pagination && pagination.totalPages > 1 && (
        <nav aria-label="Sayfalar" className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-[15px] text-stock-700">
            Toplam <span className="figure">{pagination.total}</span> ürün · Sayfa{' '}
            <span className="figure">{pagination.page}</span> / <span className="figure">{pagination.totalPages}</span>
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page === 1}
              className="btn-secondary h-11"
            >
              Önceki
            </button>
            <button
              type="button"
              onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
              disabled={page === pagination.totalPages}
              className="btn-secondary h-11"
            >
              Sonraki
            </button>
          </div>
        </nav>
      )}

      {/* Modals */}
      <ItemForm
        isOpen={showCreateModal}
        onClose={() => setShowCreateModal(false)}
        onSubmit={handleCreate}
      />

      <ItemForm
        isOpen={showEditModal}
        onClose={() => {
          setShowEditModal(false)
          setSelectedItem(null)
        }}
        onSubmit={handleUpdate}
        item={selectedItem || undefined}
      />

      <ItemDetail
        item={itemDetail || selectedItem}
        isOpen={showDetailModal}
        onClose={() => {
          setShowDetailModal(false)
          setSelectedItem(null)
        }}
      />

      <CheckoutModal
        isOpen={showCheckoutModal}
        onClose={() => {
          setShowCheckoutModal(false)
          setSelectedItem(null)
        }}
        onSubmit={handleCheckout}
        users={users}
        maxQuantity={selectedItem?.quantity || 0}
        item={selectedItem}
      />

      <CheckinModal
        isOpen={showCheckinModal}
        onClose={() => {
          setShowCheckinModal(false)
          setSelectedItem(null)
        }}
        onSubmit={handleCheckin}
        holders={checkinHolders}
        item={selectedItem}
      />

      <TransferModal
        isOpen={showTransferModal}
        onClose={() => {
          setShowTransferModal(false)
          setSelectedItem(null)
        }}
        onSubmit={handleTransfer}
        currentLocation={selectedItem?.location || ''}
        maxQuantity={selectedItem?.quantity || 0}
        item={selectedItem}
      />

      <AdjustmentModal
        isOpen={showAdjustModal}
        onClose={() => {
          setShowAdjustModal(false)
          setSelectedItem(null)
        }}
        onSubmit={handleAdjust}
        currentQuantity={selectedItem?.quantity || 0}
        item={selectedItem}
      />

      {/* Delete Confirmation */}
      <VoucherModal
        isOpen={showDeleteModal && !!itemToDelete}
        onClose={() => {
          setShowDeleteModal(false)
          setItemToDelete(null)
        }}
        title="Ürünü sil"
        item={itemToDelete}
      >
        <p className="px-4 py-4 text-[15px]">
          "{itemToDelete?.name}" adlı ürünü silmek istediğinizden emin misiniz? Bu işlem geri alınamaz.
        </p>
        <VoucherActions>
          <button
            type="button"
            onClick={() => {
              setShowDeleteModal(false)
              setItemToDelete(null)
            }}
            className="btn-ghost h-11"
          >
            İptal
          </button>
          <button type="button" onClick={handleDelete} className="btn-danger h-11" disabled={deleteItemMutation.isPending}>
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            Sil
          </button>
        </VoucherActions>
      </VoucherModal>
    </div>
  )
}

export default function WarehousePage() {
  return (
    <ErrorBoundary>
      <RoleGuard requiredRole={ROUTE_ROLES.warehouse}>
        <WarehousePageContent />
      </RoleGuard>
    </ErrorBoundary>
  )
}

