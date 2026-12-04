import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { RoleGuard, UserRole, checkRolePermission } from '@/components/guards/RoleGuard'
import { LoadingButton, PageLoading } from '@/components/ui/LoadingStates'
import { ErrorBoundary } from '@/components/ui/ErrorBoundary'
import { getLandingPath, ROUTE_ROLES } from '@/utils/roleAccess'
import { useAuthStore } from '@/stores/authStore'

vi.mock('@/stores/authStore', () => ({
  useAuthStore: vi.fn(),
}))

const mockedUseAuthStore = useAuthStore as unknown as ReturnType<typeof vi.fn>

const setUser = (role: string | null) => {
  mockedUseAuthStore.mockReturnValue(
    role
      ? { user: { id: 'u1', role }, isAuthenticated: true }
      : { user: null, isAuthenticated: false }
  )
}

describe('Component Unit Tests', () => {
  beforeEach(() => {
    mockedUseAuthStore.mockReset()
  })

  describe('checkRolePermission', () => {
    it('single role uses the hierarchy', () => {
      expect(checkRolePermission(UserRole.PRESIDENT, UserRole.SUPERVISOR)).toBe(true)
      expect(checkRolePermission(UserRole.OPERATOR, UserRole.SUPERVISOR)).toBe(false)
    })

    it('array means exact membership', () => {
      const warehouse = [UserRole.DEPO_KULLANICISI, UserRole.ADMIN, UserRole.PRESIDENT]
      expect(checkRolePermission(UserRole.DEPO_KULLANICISI, warehouse)).toBe(true)
      // SUPERVISOR outranks DEPO_KULLANICISI but is not in the list
      expect(checkRolePermission(UserRole.SUPERVISOR, warehouse)).toBe(false)
    })
  })

  describe('role access policy', () => {
    it('lands each role on a page it may open', () => {
      expect(getLandingPath('MESSENGER')).toBe('/messages')
      expect(getLandingPath('DEPO_KULLANICISI')).toBe('/warehouse')
      expect(getLandingPath('OPERATOR')).toBe('/dashboard')
      expect(ROUTE_ROLES.dashboard).not.toContain(UserRole.MESSENGER)
      expect(ROUTE_ROLES.warehouse).not.toContain(UserRole.SUPERVISOR)
    })
  })

  describe('RoleGuard', () => {
    it('renders children when the user has the required role', () => {
      setUser('ADMIN')
      render(
        <RoleGuard requiredRole={UserRole.ADMIN}>
          <div>Protected Content</div>
        </RoleGuard>
      )
      expect(screen.getByText('Protected Content')).toBeInTheDocument()
    })

    it('shows access denied when the user lacks the required role', () => {
      setUser('MESSENGER')
      render(
        <RoleGuard requiredRole={UserRole.ADMIN}>
          <div>Protected Content</div>
        </RoleGuard>
      )
      expect(screen.queryByText('Protected Content')).not.toBeInTheDocument()
      expect(screen.getByText('Erişim Reddedildi')).toBeInTheDocument()
    })

    it('denies roles outside an explicit list', () => {
      setUser('SUPERVISOR')
      render(
        <RoleGuard requiredRole={[UserRole.DEPO_KULLANICISI, UserRole.ADMIN, UserRole.PRESIDENT]}>
          <div>Warehouse</div>
        </RoleGuard>
      )
      expect(screen.queryByText('Warehouse')).not.toBeInTheDocument()
    })

    it('asks for login when not authenticated', () => {
      setUser(null)
      render(
        <RoleGuard requiredRole={UserRole.ADMIN}>
          <div>Protected Content</div>
        </RoleGuard>
      )
      expect(screen.getByText('Oturum Açmanız Gerekiyor')).toBeInTheDocument()
    })
  })

  describe('LoadingStates', () => {
    it('renders page loading with a message', () => {
      render(<PageLoading message="Veriler alınıyor..." />)
      expect(screen.getByText('Veriler alınıyor...')).toBeInTheDocument()
    })

    it('renders a clickable loading button', () => {
      const handleClick = vi.fn()
      render(
        <LoadingButton onClick={handleClick} loading={false}>
          Click Me
        </LoadingButton>
      )
      const button = screen.getByRole('button')
      expect(button).toHaveTextContent('Click Me')
      fireEvent.click(button)
      expect(handleClick).toHaveBeenCalledOnce()
    })

    it('disables the button while loading', () => {
      const handleClick = vi.fn()
      render(
        <LoadingButton onClick={handleClick} loading={true}>
          Click Me
        </LoadingButton>
      )
      const button = screen.getByRole('button')
      expect(button).toBeDisabled()
      fireEvent.click(button)
      expect(handleClick).not.toHaveBeenCalled()
    })
  })

  describe('ErrorBoundary', () => {
    it('renders children when no error occurs', () => {
      render(
        <ErrorBoundary>
          <div>Working Component</div>
        </ErrorBoundary>
      )
      expect(screen.getByText('Working Component')).toBeInTheDocument()
    })

    it('catches render errors without posting them anywhere', () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch' as any)
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
      const BadComponent = () => {
        throw new Error('Test error')
      }

      render(
        <ErrorBoundary>
          <BadComponent />
        </ErrorBoundary>
      )

      expect(screen.queryByText('Working Component')).not.toBeInTheDocument()
      expect(fetchSpy).not.toHaveBeenCalled()
      consoleSpy.mockRestore()
      fetchSpy.mockRestore()
    })
  })
})
