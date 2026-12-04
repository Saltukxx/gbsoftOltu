import { useEffect } from 'react'
import { Routes, Route, Navigate } from 'react-router-dom'
import { useAuthStore } from '@/stores/authStore'
import { websocketService } from '@/services/websocketService'
import LoginPage from '@/pages/LoginPage'
import DashboardLayout from '@/components/layout/DashboardLayout'
import DashboardPage from '@/pages/DashboardPage'
import ShiftsPage from '@/pages/ShiftsPage'
import VehiclesPage from '@/pages/VehiclesPage'
import VehicleDetailPage from '@/pages/VehicleDetailPage'
import MessagesPage from '@/pages/MessagesPage'
import SettingsPage from '@/pages/SettingsPage'
import TasksPage from '@/pages/TasksPage'
import UserManagementPage from '@/pages/UserManagementPage'
import AnalysisPage from '@/pages/AnalysisPage'
import WarehousePage from '@/pages/WarehousePage'
import RouteOptimizationPage from '@/pages/RouteOptimizationPage'
import { RoleGuard } from '@/components/guards/RoleGuard'
import { ROUTE_ROLES, getLandingPath } from '@/utils/roleAccess'
import { useTelemetryAlerts } from '@/hooks/useTelemetryAlerts'
import { ErrorBoundary } from '@/components/ui/ErrorBoundary'
import { ToastProvider } from '@/components/ui/Toast'
import { LoadingProvider, PageLoading } from '@/components/ui/LoadingStates'

function AppContent() {
  const { isAuthenticated, isLoading, user } = useAuthStore()
  const landingPath = getLandingPath(user?.role)

  useTelemetryAlerts(isAuthenticated ? user?.role : undefined)

  useEffect(() => {
    // Initialize WebSocket connection when user is authenticated
    if (isAuthenticated) {
      websocketService.connect()
      
      return () => {
        websocketService.disconnect()
      }
    }
  }, [isAuthenticated])

  if (isLoading) {
    return <PageLoading message="Uygulama yükleniyor..." />
  }

  return (
    <ErrorBoundary>
      <Routes>
      {/* Public routes */}
      <Route 
        path="/login" 
        element={
          isAuthenticated ? <Navigate to={landingPath} replace /> : <LoginPage />
        } 
      />
      
      {/* Protected routes */}
      <Route 
        path="/*" 
        element={
          isAuthenticated ? (
            <DashboardLayout>
              <Routes>
                <Route path="/dashboard" element={<RoleGuard requiredRole={ROUTE_ROLES.dashboard}><DashboardPage /></RoleGuard>} />
                <Route path="/shifts" element={<RoleGuard requiredRole={ROUTE_ROLES.shifts}><ShiftsPage /></RoleGuard>} />
                <Route path="/vehicles" element={<RoleGuard requiredRole={ROUTE_ROLES.vehicles}><VehiclesPage /></RoleGuard>} />
                <Route path="/vehicles/:id" element={<RoleGuard requiredRole={ROUTE_ROLES.vehicles}><VehicleDetailPage /></RoleGuard>} />
                <Route path="/messages" element={<RoleGuard requiredRole={ROUTE_ROLES.messages}><MessagesPage /></RoleGuard>} />
                <Route path="/tasks" element={<RoleGuard requiredRole={ROUTE_ROLES.tasks}><TasksPage /></RoleGuard>} />
                <Route path="/analysis" element={<RoleGuard requiredRole={ROUTE_ROLES.analysis}><AnalysisPage /></RoleGuard>} />
                <Route path="/route-optimization" element={<RoleGuard requiredRole={ROUTE_ROLES.routeOptimization}><RouteOptimizationPage /></RoleGuard>} />
                <Route path="/warehouse" element={<RoleGuard requiredRole={ROUTE_ROLES.warehouse}><WarehousePage /></RoleGuard>} />
                <Route path="/settings" element={<RoleGuard requiredRole={ROUTE_ROLES.settings}><SettingsPage /></RoleGuard>} />
                <Route path="/users" element={<RoleGuard requiredRole={ROUTE_ROLES.users}><UserManagementPage /></RoleGuard>} />
                <Route path="/" element={<Navigate to={landingPath} replace />} />
                <Route path="*" element={<Navigate to={landingPath} replace />} />
              </Routes>
            </DashboardLayout>
          ) : (
            <Navigate to="/login" replace />
          )
        } 
      />
      </Routes>
    </ErrorBoundary>
  )
}

function App() {
  return (
    <ErrorBoundary>
      <ToastProvider>
        <LoadingProvider>
          <AppContent />
        </LoadingProvider>
      </ToastProvider>
    </ErrorBoundary>
  )
}

export default App