import React from 'react';
import { Loader2 } from 'lucide-react';
import { clsx } from 'clsx';
import { Stamp, type StampTone } from '@/components/ui/Coupon';

// Loading spinner component
interface LoadingSpinnerProps {
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
  color?: 'primary' | 'secondary' | 'white';
}

export const LoadingSpinner: React.FC<LoadingSpinnerProps> = ({
  size = 'md',
  className,
  color = 'primary'
}) => {
  const sizeClasses = {
    sm: 'w-4 h-4',
    md: 'w-5 h-5',
    lg: 'w-7 h-7',
    xl: 'w-10 h-10',
  };

  const colorClasses = {
    primary: 'text-navy-900',
    secondary: 'text-stock-600',
    white: 'text-white',
  };

  return (
    <Loader2
      aria-hidden="true"
      className={clsx('animate-spin', sizeClasses[size], colorClasses[color], className)}
    />
  );
};

// Page loading: an in-flow coupon slip, never a blurred overlay
interface PageLoadingProps {
  message?: string;
  progress?: number;
  showProgress?: boolean;
}

export const PageLoading: React.FC<PageLoadingProps> = ({
  message = 'Yükleniyor...',
  progress,
  showProgress = false
}) => {
  const hasProgress = showProgress && typeof progress === 'number';
  return (
    <div className="flex min-h-[50vh] w-full items-center justify-center px-4 py-8" role="status" aria-live="polite">
      <div className="coupon w-full max-w-xs">
        <div className="flex items-center gap-3 px-4 py-3.5">
          <LoadingSpinner size="md" />
          <p className="label-caps text-navy-900">{message}</p>
        </div>
        {hasProgress && (
          <div className="flex items-center gap-3 border-t border-dashed border-navy-900 px-4 py-2.5">
            <div className="h-1.5 flex-1 bg-stock-200">
              <div
                className="h-full bg-navy-900 transition-[width] duration-300 ease-out"
                style={{ width: `${progress}%` }}
              />
            </div>
            <span className="figure text-sm">%{Math.round(progress as number)}</span>
          </div>
        )}
      </div>
    </div>
  );
};

// Skeleton loading components: flat stock blocks, square
interface SkeletonProps {
  className?: string;
  variant?: 'text' | 'rectangular' | 'circular';
  width?: string | number;
  height?: string | number;
  animation?: 'pulse' | 'wave' | 'none';
}

export const Skeleton: React.FC<SkeletonProps> = ({
  className,
  variant = 'rectangular',
  width,
  height,
  animation = 'pulse'
}) => {
  const variantClasses = {
    text: 'h-4',
    rectangular: '',
    circular: 'rounded-full',
  };

  return (
    <div
      aria-hidden="true"
      className={clsx(
        'bg-stock-200',
        variantClasses[variant],
        animation !== 'none' && 'animate-pulse',
        className
      )}
      style={{ width, height }}
    />
  );
};

// Card skeleton: a coupon with a caps head and ruled lines
export const CardSkeleton: React.FC = () => (
  <div className="coupon" aria-hidden="true">
    <div className="coupon-head">
      <Skeleton width="40%" height={14} />
    </div>
    <div className="space-y-3 px-4 py-4">
      <Skeleton width="30%" height={36} />
      <Skeleton width="90%" height={12} />
      <Skeleton width="70%" height={12} />
    </div>
  </div>
);

// Table skeleton
export const TableSkeleton: React.FC<{ rows?: number; columns?: number }> = ({
  rows = 5,
  columns = 4
}) => (
  <div aria-hidden="true">
    {Array.from({ length: rows }).map((_, rowIndex) => (
      <div key={rowIndex} className="book-row flex gap-4 px-4 py-3">
        {Array.from({ length: columns }).map((_, colIndex) => (
          <Skeleton key={colIndex} className="flex-1" height={14} />
        ))}
      </div>
    ))}
  </div>
);

// Button loading state
interface LoadingButtonProps {
  loading?: boolean;
  disabled?: boolean;
  children: React.ReactNode;
  variant?: 'primary' | 'secondary' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  className?: string;
  onClick?: () => void;
  type?: 'button' | 'submit' | 'reset';
}

export const LoadingButton: React.FC<LoadingButtonProps> = ({
  loading = false,
  disabled = false,
  children,
  variant = 'primary',
  size = 'md',
  className,
  onClick,
  type = 'button'
}) => {
  const variantClasses = {
    primary: 'btn-primary',
    secondary: 'btn-secondary',
    danger: 'btn-danger',
  };

  const sizeClasses = {
    sm: 'btn-sm',
    md: '',
    lg: 'btn-lg',
  };

  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      onClick={onClick}
      className={clsx(variantClasses[variant], sizeClasses[size], className)}
    >
      {loading && (
        <LoadingSpinner size="sm" color={variant === 'primary' ? 'white' : 'primary'} className="text-current" />
      )}
      {children}
    </button>
  );
};

// Connection status: a flat stamp
interface ConnectionStatusProps {
  status: 'online' | 'offline' | 'connecting' | 'error';
  showText?: boolean;
  className?: string;
}

export const ConnectionStatus: React.FC<ConnectionStatusProps> = ({
  status,
  showText = true,
  className
}) => {
  const statusConfig: Record<ConnectionStatusProps['status'], { tone: StampTone; text: string; short: string }> = {
    online: { tone: 'green', text: 'Çevrimiçi', short: 'Açık' },
    offline: { tone: 'red', text: 'Çevrimdışı', short: 'Kapalı' },
    connecting: { tone: 'ochre', text: 'Bağlanıyor...', short: '…' },
    error: { tone: 'red', text: 'Bağlantı hatası', short: 'Hata' },
  };

  const config = statusConfig[status];

  return (
    <span className={clsx('inline-flex', className)} role="status" title={config.text}>
      <Stamp tone={config.tone}>{showText ? config.text : config.short}</Stamp>
    </span>
  );
};

// Progress bar component
interface ProgressBarProps {
  value: number;
  max?: number;
  size?: 'sm' | 'md' | 'lg';
  color?: 'primary' | 'success' | 'warning' | 'danger';
  showValue?: boolean;
  label?: string;
  className?: string;
}

export const ProgressBar: React.FC<ProgressBarProps> = ({
  value,
  max = 100,
  size = 'md',
  color = 'primary',
  showValue = true,
  label,
  className
}) => {
  const percentage = Math.round((value / max) * 100);

  const sizeClasses = {
    sm: 'h-1.5',
    md: 'h-2',
    lg: 'h-3',
  };

  const colorClasses = {
    primary: 'bg-navy-900',
    success: 'bg-field-500',
    warning: 'bg-ochre-500',
    danger: 'bg-stamp-500',
  };

  return (
    <div className={clsx('space-y-1', className)}>
      {(label || showValue) && (
        <div className="flex justify-between items-center text-sm">
          {label && <span className="field-label mb-0">{label}</span>}
          {showValue && <span className="figure">%{percentage}</span>}
        </div>
      )}
      <div className={clsx('w-full bg-stock-200 overflow-hidden', sizeClasses[size])}>
        <div
          className={clsx('h-full transition-[width] duration-300 ease-out', colorClasses[color])}
          style={{ width: `${percentage}%` }}
        />
      </div>
    </div>
  );
};

// Loading state provider and hook
interface LoadingState {
  [key: string]: boolean;
}

interface LoadingContextType {
  loadingStates: LoadingState;
  setLoading: (key: string, loading: boolean) => void;
  isLoading: (key: string) => boolean;
  isAnyLoading: () => boolean;
}

const LoadingContext = React.createContext<LoadingContextType | undefined>(undefined);

export const LoadingProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [loadingStates, setLoadingStates] = React.useState<LoadingState>({});

  const setLoading = React.useCallback((key: string, loading: boolean) => {
    setLoadingStates(prev => ({ ...prev, [key]: loading }));
  }, []);

  const isLoading = React.useCallback((key: string) => {
    return Boolean(loadingStates[key]);
  }, [loadingStates]);

  const isAnyLoading = React.useCallback(() => {
    return Object.values(loadingStates).some(Boolean);
  }, [loadingStates]);

  const value = React.useMemo(
    () => ({
      loadingStates,
      setLoading,
      isLoading,
      isAnyLoading,
    }),
    [loadingStates, setLoading, isLoading, isAnyLoading]
  );

  return (
    <LoadingContext.Provider value={value}>
      {children}
    </LoadingContext.Provider>
  );
};

export const useLoading = () => {
  const context = React.useContext(LoadingContext);
  if (context === undefined) {
    throw new Error('useLoading must be used within a LoadingProvider');
  }
  return context;
};

// Async operation hook with loading state
export const useAsyncOperation = () => {
  const { setLoading } = useLoading();

  const executeAsync = React.useCallback(<T,>(
    operation: () => Promise<T>,
    loadingKey: string
  ): Promise<T> => {
    const runner = async () => {
      try {
        setLoading(loadingKey, true);
        const result = await operation();
        return result;
      } finally {
        setLoading(loadingKey, false);
      }
    };

    return runner();
  }, [setLoading]);

  return { executeAsync };
};
