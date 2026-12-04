import { useState, useMemo } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { apiClient } from '@/services/api'
import { useAuthStore } from '@/stores/authStore'
import { Search, Check, RotateCw } from 'lucide-react'
import { Coupon, EmptyLine, PageHeader, Stamp, type StampTone } from '@/components/ui/Coupon'
import { ErrorBoundary } from '@/components/ui/ErrorBoundary'
import { RoleGuard } from '@/components/guards/RoleGuard'
import { ROUTE_ROLES } from '@/utils/roleAccess'
import { PageLoading } from '@/components/ui/LoadingStates'
import { useToast } from '@/components/ui/Toast'
import type { UserRole as UserRoleType } from '@/types'

interface User {
  id: string
  email: string
  firstName: string
  lastName: string
  role: UserRoleType
  isActive: boolean
  createdAt: string
  employee?: {
    id: string
    employeeNumber: string
    department: string
    position: string
  }
}

const ROLE_LABELS: Record<UserRoleType, string> = {
  PRESIDENT: 'Başkan',
  ADMIN: 'Yönetici',
  SUPERVISOR: 'Amir',
  OPERATOR: 'Operatör',
  MESSENGER: 'Kurye',
  DEPO_KULLANICISI: 'Depo Kullanıcısı',
}

// Roles are stamped; carbon for the two top offices, navy for the rest
const ROLE_TONES: Record<UserRoleType, StampTone> = {
  PRESIDENT: 'carbon',
  ADMIN: 'carbon',
  SUPERVISOR: 'navy',
  OPERATOR: 'navy',
  MESSENGER: 'navy',
  DEPO_KULLANICISI: 'navy',
}

function UserManagementPageContent() {
  const { user: currentUser } = useAuthStore()
  const queryClient = useQueryClient()
  const toast = useToast()
  const [searchTerm, setSearchTerm] = useState('')
  const [editingUserId, setEditingUserId] = useState<string | null>(null)
  const [selectedRole, setSelectedRole] = useState<UserRoleType | null>(null)

  // Fetch users - optimized
  const { data: usersResponse, isLoading, error } = useQuery({
    queryKey: ['users'],
    queryFn: async () => {
      try {
        return await apiClient.get<{ success: boolean; data: User[]; count: number }>('/api/users')
      } catch (err: any) {
        if (err?.code === 'ECONNREFUSED' || !err?.response) {
          throw new Error('Sunucuya bağlanılamıyor')
        }
        throw err
      }
    },
    refetchOnWindowFocus: false,
    staleTime: 120000, // Consider data fresh for 2 minutes (users don't change often)
    retry: (failureCount, error: any) => {
      if (error?.message?.includes('Sunucuya bağlanılamıyor') || !error?.response) {
        return false
      }
      return failureCount < 2
    },
  })

  // Update user role mutation
  const updateRoleMutation = useMutation({
    mutationFn: async ({ userId, role }: { userId: string; role: UserRoleType }) => {
      const response = await apiClient.patch<{ success: boolean; message: string; data: User }>(
        `/api/users/${userId}/role`,
        { role }
      )
      return response
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['users'] })
      toast.success('Rol güncellendi', `Kullanıcının rolü başarıyla değiştirildi`)
      setEditingUserId(null)
      setSelectedRole(null)
    },
    onError: (error: any) => {
      const errorMessage = error.response?.data?.error || 'Rol güncelleme başarısız oldu'
      toast.error('Hata', errorMessage)
    },
  })

  const users = usersResponse?.data || []

  // Memoize filtered users to avoid recalculation on every render
  const filteredUsers = useMemo(() => {
    if (!searchTerm) return users
    const searchLower = searchTerm.toLowerCase()
    return users.filter((user) => {
      return (
        user.email.toLowerCase().includes(searchLower) ||
        user.firstName.toLowerCase().includes(searchLower) ||
        user.lastName.toLowerCase().includes(searchLower) ||
        ROLE_LABELS[user.role].toLowerCase().includes(searchLower) ||
        user.employee?.department?.toLowerCase().includes(searchLower) ||
        user.employee?.position?.toLowerCase().includes(searchLower)
      )
    })
  }, [users, searchTerm])

  const handleRoleChange = (userId: string, currentRole: UserRoleType) => {
    setEditingUserId(userId)
    setSelectedRole(currentRole)
  }

  const handleRoleSave = (userId: string) => {
    if (!selectedRole) return
    updateRoleMutation.mutate({ userId, role: selectedRole })
  }

  const handleRoleCancel = () => {
    setEditingUserId(null)
    setSelectedRole(null)
  }

  if (isLoading) {
    return <PageLoading message="Kullanıcılar yükleniyor..." />
  }

  if (error) {
    return (
      <div className="coupon max-w-xl p-6">
        <Stamp tone="red" tilt size="lg">Veri yok</Stamp>
        <h2 className="mt-4 font-cond font-extrabold uppercase text-xl">Kullanıcılar yüklenemedi</h2>
        <p className="mt-1 text-stock-600">Sunucuya ulaşılamadı. Bağlantınızı kontrol edip yeniden deneyin.</p>
        <button
          type="button"
          onClick={() => queryClient.invalidateQueries({ queryKey: ['users'] })}
          className="btn-secondary mt-5 h-11"
        >
          <RotateCw className="h-4 w-4" aria-hidden="true" />
          Yeniden dene
        </button>
      </div>
    )
  }

  const activeCount = users.filter((u) => u.isActive).length

  const actionFor = (user: User, isEditing: boolean, isSelf: boolean) =>
    isEditing ? (
      <div className="flex flex-wrap items-center gap-1.5 sm:justify-end">
        <button
          type="button"
          onClick={() => handleRoleSave(user.id)}
          disabled={updateRoleMutation.isPending}
          className="btn-secondary h-10"
        >
          <Check className="h-4 w-4" aria-hidden="true" />
          Kaydet
        </button>
        <button
          type="button"
          onClick={handleRoleCancel}
          disabled={updateRoleMutation.isPending}
          className="btn-ghost h-10"
        >
          Vazgeç
        </button>
      </div>
    ) : isSelf ? (
      <span className="label-caps text-stock-600">Siz</span>
    ) : (
      <button
        type="button"
        onClick={() => handleRoleChange(user.id, user.role)}
        className="btn-ghost h-10 px-3 max-sm:-ml-3"
        aria-label={`${user.firstName} ${user.lastName} rolünü değiştir`}
      >
        Rol değiştir
      </button>
    )

  return (
    <div className="space-y-6">
      <PageHeader
        title="Kullanıcılar"
        meta={
          <>
            <span className="figure">{users.length}</span> kullanıcı ·{' '}
            <span className="figure">{activeCount}</span> aktif
          </>
        }
      />

      <Coupon
        title="Kullanıcı ve roller"
        aside={
          searchTerm ? (
            <span>
              <span className="figure">{filteredUsers.length}</span> sonuç
            </span>
          ) : undefined
        }
      >
        <div className="border-b border-dashed border-navy-900 px-4 py-3">
          <label htmlFor="user-search" className="sr-only">
            Kullanıcı ara
          </label>
          <div className="relative max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-navy-700" aria-hidden="true" />
            <input
              id="user-search"
              type="search"
              placeholder="E-posta, isim, rol veya birim ara"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="input h-11 pl-9"
            />
          </div>
        </div>

        {filteredUsers.length === 0 ? (
          <EmptyLine>{searchTerm ? 'Aramanızla eşleşen kullanıcı yok.' : 'Kayıtlı kullanıcı yok.'}</EmptyLine>
        ) : (
          <div className="overflow-x-auto">
            <table className="table-ruled">
              <thead>
                <tr>
                  <th scope="col">Kullanıcı</th>
                  <th scope="col" className="hidden md:table-cell">Birim / Görev</th>
                  <th scope="col">Rol</th>
                  <th scope="col" className="hidden sm:table-cell">Durum</th>
                  <th scope="col" className="hidden sm:table-cell text-right">İşlem</th>
                </tr>
              </thead>
              <tbody>
                {filteredUsers.map((user) => {
                  const isEditing = editingUserId === user.id
                  const isSelf = user.id === currentUser?.id
                  return (
                    <tr key={user.id}>
                      <td className="min-w-0">
                        <div className="font-semibold">
                          {user.firstName} {user.lastName}
                        </div>
                        <div className="text-sm text-stock-600 [overflow-wrap:anywhere]">{user.email}</div>
                        {user.employee && (
                          <div className="text-sm text-stock-600 md:hidden">
                            {user.employee.department}
                          </div>
                        )}
                        {!user.isActive && (
                          <Stamp tone="muted" className="mt-1 sm:hidden">Pasif</Stamp>
                        )}
                      </td>
                      <td className="hidden md:table-cell">
                        {user.employee ? (
                          <>
                            <div>{user.employee.department}</div>
                            <div className="text-sm text-stock-600">{user.employee.position}</div>
                          </>
                        ) : (
                          <span className="text-stock-600">—</span>
                        )}
                      </td>
                      <td>
                        {isEditing ? (
                          <select
                            value={selectedRole || user.role}
                            onChange={(e) => setSelectedRole(e.target.value as UserRoleType)}
                            className="input h-10 w-auto min-w-[9.5rem]"
                            aria-label={`${user.firstName} ${user.lastName} için yeni rol`}
                            autoFocus
                          >
                            {Object.entries(ROLE_LABELS).map(([role, label]) => (
                              <option key={role} value={role}>
                                {label}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <Stamp tone={ROLE_TONES[user.role]}>{ROLE_LABELS[user.role]}</Stamp>
                        )}
                        <div className="mt-2 sm:hidden">{actionFor(user, isEditing, isSelf)}</div>
                      </td>
                      <td className="hidden sm:table-cell">
                        <Stamp tone={user.isActive ? 'green' : 'muted'}>{user.isActive ? 'Aktif' : 'Pasif'}</Stamp>
                      </td>
                      <td className="hidden sm:table-cell text-right whitespace-nowrap">
                        {actionFor(user, isEditing, isSelf)}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </Coupon>

      <Coupon title="Rol değişikliği hakkında" bodyClassName="px-4 py-3">
        <ul className="space-y-1.5 text-[15px] text-stock-700">
          <li>Rolü değiştirilen kullanıcının oturumu kapanır; yeni yetkileriyle yeniden giriş yapması gerekir.</li>
          <li>Son kalan Başkan rolündeki kullanıcının rolü değiştirilemez.</li>
          <li>Kendi rolünüzü değiştiremezsiniz.</li>
        </ul>
      </Coupon>
    </div>
  )
}

export default function UserManagementPage() {
  return (
    <ErrorBoundary>
      <RoleGuard requiredRole={ROUTE_ROLES.users}>
        <UserManagementPageContent />
      </RoleGuard>
    </ErrorBoundary>
  )
}

