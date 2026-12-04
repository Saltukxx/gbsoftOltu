import React from 'react';
import { useAuthStore } from '@/stores/authStore';
import { Stamp } from '@/components/ui/Coupon';

// User roles enum matching backend
export enum UserRole {
  PRESIDENT = 'PRESIDENT',
  ADMIN = 'ADMIN',
  SUPERVISOR = 'SUPERVISOR',
  OPERATOR = 'OPERATOR',
  MESSENGER = 'MESSENGER',
  DEPO_KULLANICISI = 'DEPO_KULLANICISI'
}

// Role hierarchy for permission checking
const roleHierarchy: Record<UserRole, number> = {
  [UserRole.PRESIDENT]: 5,
  [UserRole.ADMIN]: 4,
  [UserRole.SUPERVISOR]: 3,
  [UserRole.OPERATOR]: 2,
  [UserRole.MESSENGER]: 1,
  [UserRole.DEPO_KULLANICISI]: 2.5, // Between OPERATOR and SUPERVISOR for warehouse access
};

// Role display names in Turkish
const roleDisplayNames: Record<UserRole, string> = {
  [UserRole.PRESIDENT]: 'Başkan',
  [UserRole.ADMIN]: 'Yönetici',
  [UserRole.SUPERVISOR]: 'Amir',
  [UserRole.OPERATOR]: 'Operatör',
  [UserRole.MESSENGER]: 'Kurye',
  [UserRole.DEPO_KULLANICISI]: 'Depo Kullanıcısı',
};

interface RoleGuardProps {
  children: React.ReactNode;
  requiredRole: UserRole | UserRole[];
  fallback?: React.ReactNode;
  showFallback?: boolean;
  redirectTo?: string;
  strict?: boolean; // Single role only: if true, requires exact role match (arrays always mean exact membership)
}

interface PermissionDeniedProps {
  requiredRole: UserRole | UserRole[];
  currentRole: UserRole;
  reason?: string;
  redirectTo?: string;
}

// Landing page per role (kept here to avoid a circular import with utils/roleAccess)
const landingPathForRole = (role: UserRole): string => {
  if (role === UserRole.MESSENGER) return '/messages';
  if (role === UserRole.DEPO_KULLANICISI) return '/warehouse';
  return '/dashboard';
};

// Permission denied component: a void coupon with a clear next step
const PermissionDenied: React.FC<PermissionDeniedProps> = ({
  requiredRole,
  currentRole,
  reason,
  redirectTo
}) => {
  const requiredRoles = Array.isArray(requiredRole) ? requiredRole : [requiredRole];
  const requiredRoleNames = requiredRoles.map(role => roleDisplayNames[role]).join(', ');

  const handleRedirect = () => {
    if (redirectTo) {
      window.location.href = redirectTo;
    }
  };

  return (
    <GuardCoupon stamp="Yetki yok">
      <h1 className="font-cond font-extrabold uppercase text-2xl leading-tight">Erişim Reddedildi</h1>
      <p className="mt-1.5 text-stock-700">
        {reason || 'Bu sayfayı görüntülemek için yetkiniz bulunmuyor.'}
      </p>

      <dl className="mt-5 grid grid-cols-2 border-y border-dashed border-navy-900">
        <div className="py-3 pr-3">
          <dt className="field-label mb-0.5">Rolünüz</dt>
          <dd className="font-semibold">{roleDisplayNames[currentRole] ?? currentRole}</dd>
        </div>
        <div className="py-3 pl-3 border-l border-dashed border-navy-900">
          <dt className="field-label mb-0.5">Gereken rol</dt>
          <dd className="font-semibold">{requiredRoleNames}</dd>
        </div>
      </dl>

      <div className="mt-5 flex flex-col gap-2 sm:flex-row">
        {redirectTo && (
          <button type="button" onClick={handleRedirect} className="btn-primary h-11 sm:flex-1">
            Ana sayfaya dön
          </button>
        )}
        <button type="button" onClick={() => window.history.back()} className="btn-secondary h-11 sm:flex-1">
          Geri dön
        </button>
      </div>

      <p className="mt-4 text-sm text-stock-600">
        Bu sayfaya erişmeniz gerekiyorsa yöneticinizden rolünüzü güncellemesini isteyin.
      </p>
    </GuardCoupon>
  );
};

// Shared frame for guard screens: one coupon, a tilted stamp in the corner
const GuardCoupon: React.FC<{ stamp: string; tone?: 'red' | 'ochre'; children: React.ReactNode }> = ({
  stamp,
  tone = 'red',
  children
}) => (
  <div className="flex min-h-[60vh] items-center justify-center py-6">
    <section className="coupon relative w-full max-w-md p-5 sm:p-7">
      <Stamp tone={tone} tilt size="lg" className="mb-4">
        {stamp}
      </Stamp>
      {children}
    </section>
  </div>
);

// Role guard component
export const RoleGuard: React.FC<RoleGuardProps> = ({
  children,
  requiredRole,
  fallback,
  showFallback = true,
  redirectTo,
  strict = false
}) => {
  const { user, isAuthenticated } = useAuthStore();

  // Check if user is authenticated
  if (!isAuthenticated || !user) {
    return (
      <GuardCoupon stamp="Oturum yok" tone="ochre">
        <h1 className="font-cond font-extrabold uppercase text-2xl leading-tight">Oturum Açmanız Gerekiyor</h1>
        <p className="mt-1.5 text-stock-700">Bu sayfayı görüntülemek için önce oturum açmalısınız.</p>
        <button
          type="button"
          onClick={() => window.location.href = '/login'}
          className="btn-primary h-11 w-full mt-5"
        >
          Oturum aç
        </button>
      </GuardCoupon>
    );
  }

  const currentRole = user.role as UserRole;
  const hasPermission = checkRolePermission(currentRole, requiredRole, strict);

  if (!hasPermission) {
    if (fallback) {
      return <>{fallback}</>;
    }

    if (showFallback) {
      return (
        <PermissionDenied
          requiredRole={requiredRole}
          currentRole={currentRole}
          redirectTo={redirectTo ?? landingPathForRole(currentRole)}
        />
      );
    }

    return null;
  }

  return <>{children}</>;
};

// Hook for checking permissions
export const usePermission = () => {
  const { user } = useAuthStore();

  const hasRole = (requiredRole: UserRole | UserRole[], strict = false): boolean => {
    if (!user) return false;
    return checkRolePermission(user.role as UserRole, requiredRole, strict);
  };

  const hasAnyRole = (roles: UserRole[]): boolean => {
    if (!user) return false;
    return roles.some(role => checkRolePermission(user.role as UserRole, role, true));
  };

  const hasAllRoles = (roles: UserRole[]): boolean => {
    if (!user) return false;
    return roles.every(role => checkRolePermission(user.role as UserRole, role, true));
  };

  const canAccessResource = (resourcePermissions: {
    read?: UserRole[];
    write?: UserRole[];
    delete?: UserRole[];
  }, action: 'read' | 'write' | 'delete'): boolean => {
    if (!user) return false;
    const requiredRoles = resourcePermissions[action];
    if (!requiredRoles || requiredRoles.length === 0) return true;
    return hasAnyRole(requiredRoles);
  };

  const getRoleLevel = (): number => {
    if (!user) return 0;
    return roleHierarchy[user.role as UserRole] || 0;
  };

  const isAtLeastRole = (minRole: UserRole): boolean => {
    if (!user) return false;
    const currentLevel = roleHierarchy[user.role as UserRole] || 0;
    const requiredLevel = roleHierarchy[minRole];
    return currentLevel >= requiredLevel;
  };

  return {
    hasRole,
    hasAnyRole,
    hasAllRoles,
    canAccessResource,
    getRoleLevel,
    isAtLeastRole,
    currentRole: user?.role as UserRole,
    currentRoleDisplayName: user ? roleDisplayNames[user.role as UserRole] : null,
  };
};

// Helper function to check role permissions
// - single role: hierarchy mode (user level >= required level), or exact match when strict
// - array of roles: exact membership (the user's role must be in the list)
export const checkRolePermission = (
  currentRole: UserRole,
  requiredRole: UserRole | UserRole[],
  strict = false
): boolean => {
  if (Array.isArray(requiredRole)) {
    return requiredRole.includes(currentRole);
  }

  if (strict) {
    return currentRole === requiredRole;
  }

  const currentLevel = roleHierarchy[currentRole] || 0;
  const requiredLevel = roleHierarchy[requiredRole] || 0;
  return currentLevel >= requiredLevel;
};

// Higher-order component for role-based protection
export const withRoleGuard = <P extends object>(
  Component: React.ComponentType<P>,
  requiredRole: UserRole | UserRole[],
  options?: Omit<RoleGuardProps, 'children' | 'requiredRole'>
) => {
  const WrappedComponent = (props: P) => (
    <RoleGuard requiredRole={requiredRole} {...options}>
      <Component {...props} />
    </RoleGuard>
  );

  WrappedComponent.displayName = `withRoleGuard(${Component.displayName || Component.name})`;
  return WrappedComponent;
};

// Component for showing different content based on roles
interface RoleBasedContentProps {
  roles: Partial<Record<UserRole, React.ReactNode>>;
  fallback?: React.ReactNode;
}

export const RoleBasedContent: React.FC<RoleBasedContentProps> = ({
  roles,
  fallback
}) => {
  const { user } = useAuthStore();

  if (!user) {
    return <>{fallback}</>;
  }

  const currentRole = user.role as UserRole;
  const content = roles[currentRole];

  if (content) {
    return <>{content}</>;
  }

  return <>{fallback}</>;
};

// Component for conditional rendering based on permissions
interface ConditionalRenderProps {
  condition: () => boolean;
  children: React.ReactNode;
  fallback?: React.ReactNode;
}

export const ConditionalRender: React.FC<ConditionalRenderProps> = ({
  condition,
  children,
  fallback
}) => {
  const shouldRender = condition();
  return <>{shouldRender ? children : fallback}</>;
};

// Role-based navigation filter
export const filterNavigationByRole = (
  navigation: Array<{ requiredRole?: UserRole | UserRole[]; [key: string]: any }>,
  currentRole: UserRole
) => {
  return navigation.filter(item => {
    if (!item.requiredRole) return true;
    return checkRolePermission(currentRole, item.requiredRole);
  });
};