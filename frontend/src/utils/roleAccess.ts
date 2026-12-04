import { UserRole } from '@/components/guards/RoleGuard'

const ALL_ROLES: UserRole[] = [
  UserRole.MESSENGER,
  UserRole.OPERATOR,
  UserRole.DEPO_KULLANICISI,
  UserRole.SUPERVISOR,
  UserRole.ADMIN,
  UserRole.PRESIDENT,
]

const SUPERVISOR_PLUS: UserRole[] = [UserRole.SUPERVISOR, UserRole.ADMIN, UserRole.PRESIDENT]

/**
 * Page access policy (contract C9). Arrays mean exact membership.
 */
export const ROUTE_ROLES = {
  dashboard: [UserRole.OPERATOR, ...SUPERVISOR_PLUS],
  shifts: ALL_ROLES,
  vehicles: [UserRole.OPERATOR, ...SUPERVISOR_PLUS],
  messages: ALL_ROLES,
  tasks: ALL_ROLES,
  analysis: SUPERVISOR_PLUS,
  routeOptimization: SUPERVISOR_PLUS,
  warehouse: [UserRole.DEPO_KULLANICISI, UserRole.ADMIN, UserRole.PRESIDENT],
  settings: ALL_ROLES,
  users: [UserRole.PRESIDENT],
} satisfies Record<string, UserRole[]>

/** Shift editing / AI generation */
export const SHIFT_EDIT_ROLES: UserRole[] = SUPERVISOR_PLUS

/** Roles allowed to call /api/employees */
export const EMPLOYEE_LIST_ROLES: UserRole[] = SUPERVISOR_PLUS

/** Roles that receive telemetry:alert events */
export const TELEMETRY_ALERT_ROLES: UserRole[] = SUPERVISOR_PLUS

export const hasAnyRole = (role: string | undefined | null, roles: UserRole[]): boolean =>
  !!role && roles.includes(role as UserRole)

/** Where a user lands after login / on unknown routes */
export const getLandingPath = (role: string | undefined | null): string => {
  switch (role) {
    case UserRole.MESSENGER:
      return '/messages'
    case UserRole.DEPO_KULLANICISI:
      return '/warehouse'
    default:
      return '/dashboard'
  }
}
