import React, { createContext, useContext, useState, useCallback, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X, Loader2 } from 'lucide-react';
import { clsx } from 'clsx';
import { Stamp, type StampTone } from '@/components/ui/Coupon';

// Toast types
export type ToastType = 'success' | 'error' | 'warning' | 'info' | 'loading' | 'offline';

export interface Toast {
  id: string;
  type: ToastType;
  title: string;
  message?: string;
  duration?: number;
  persistent?: boolean;
  action?: {
    label: string;
    onClick: () => void;
  };
  metadata?: Record<string, any>;
}

// Toast configuration: square white slips, a stamp says what kind of slip it is
const TOAST_CONFIG: Record<ToastType, { label: string; tone: StampTone; border: string; defaultDuration: number }> = {
  success: { label: 'Tamam', tone: 'green', border: 'border-navy-900', defaultDuration: 4000 },
  error: { label: 'Hata', tone: 'red', border: 'border-stamp-500', defaultDuration: 6000 },
  warning: { label: 'Uyarı', tone: 'ochre', border: 'border-navy-900', defaultDuration: 5000 },
  info: { label: 'Bilgi', tone: 'navy', border: 'border-navy-900', defaultDuration: 4000 },
  loading: { label: 'Bekleyin', tone: 'muted', border: 'border-navy-900', defaultDuration: 0 }, // Persistent by default
  offline: { label: 'Çevrimdışı', tone: 'ochre', border: 'border-navy-900', defaultDuration: 0 }, // Persistent by default
};

// Toast context
interface ToastContextType {
  toasts: Toast[];
  addToast: (toast: Omit<Toast, 'id'>) => string;
  removeToast: (id: string) => void;
  clearToasts: () => void;
  updateToast: (id: string, updates: Partial<Toast>) => void;
}

const ToastContext = createContext<ToastContextType | undefined>(undefined);

// Toast item component
interface ToastItemProps {
  toast: Toast;
  onRemove: (id: string) => void;
}

const ToastItem: React.FC<ToastItemProps> = ({ toast, onRemove }) => {
  const [isVisible, setIsVisible] = useState(false);
  const [isRemoving, setIsRemoving] = useState(false);
  const [progress, setProgress] = useState(100);

  const config = TOAST_CONFIG[toast.type];

  // Auto-dismiss timer
  useEffect(() => {
    if (toast.persistent || toast.duration === 0) return;

    const duration = toast.duration || config.defaultDuration;
    const interval = 100;
    const decrementAmount = (interval / duration) * 100;

    const timer = setInterval(() => {
      setProgress(prev => {
        const newProgress = prev - decrementAmount;
        if (newProgress <= 0) {
          clearInterval(timer);
          handleRemove();
          return 0;
        }
        return newProgress;
      });
    }, interval);

    return () => clearInterval(timer);
  }, [toast.persistent, toast.duration, config.defaultDuration]);

  // Show animation
  useEffect(() => {
    const timer = setTimeout(() => setIsVisible(true), 50);
    return () => clearTimeout(timer);
  }, []);

  const handleRemove = () => {
    if (isRemoving) return;
    
    setIsRemoving(true);
    setIsVisible(false);
    
    setTimeout(() => {
      onRemove(toast.id);
    }, 200);
  };

  const handleMouseEnter = () => {
    if (!toast.persistent) {
      setProgress(100);
    }
  };

  const handleMouseLeave = () => {
    if (!toast.persistent && toast.duration !== 0) {
      // Resume countdown
    }
  };

  return (
    <div
      className={clsx(
        'toast-item transition-[transform,opacity] duration-200 ease-out',
        isVisible ? 'translate-x-0 opacity-100' : 'translate-x-4 opacity-0'
      )}
      role={toast.type === 'error' ? 'alert' : 'status'}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
    >
      <div
        className={clsx(
          'relative w-full sm:w-[22rem] border bg-coupon shadow-lg pointer-events-auto overflow-hidden',
          config.border
        )}
      >
        <div className="flex items-start gap-3 py-3 pl-4 pr-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <Stamp tone={config.tone}>{config.label}</Stamp>
              {toast.type === 'loading' && <Loader2 className="h-4 w-4 animate-spin text-navy-700" aria-hidden="true" />}
            </div>
            <p className="mt-1.5 font-semibold leading-snug text-navy-900">{toast.title}</p>
            {toast.message && <p className="mt-0.5 text-sm text-stock-700">{toast.message}</p>}
            {toast.action && (
              <button
                type="button"
                onClick={toast.action.onClick}
                className="btn-secondary btn-sm mt-2.5"
              >
                {toast.action.label}
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={handleRemove}
            aria-label="Bildirimi kapat"
            className="inline-flex h-9 w-9 flex-shrink-0 items-center justify-center text-navy-700 hover:bg-navy-50 hover:text-navy-900"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Remaining time: a hairline along the tear edge */}
        {!toast.persistent && toast.duration !== 0 && (
          <div className="h-0.5 border-t border-dashed border-stock-300" aria-hidden="true">
            <div
              className={clsx('h-0.5 -mt-px transition-[width] duration-100 ease-linear', toast.type === 'error' ? 'bg-stamp-500' : 'bg-navy-900')}
              style={{ width: `${progress}%` }}
            />
          </div>
        )}
      </div>
    </div>
  );
};

// Toast container component
interface ToastContainerProps {
  toasts: Toast[];
  onRemove: (id: string) => void;
}

const ToastContainer: React.FC<ToastContainerProps> = ({ toasts, onRemove }) => {
  if (toasts.length === 0) return null;

  return createPortal(
    <div className="fixed inset-0 pointer-events-none z-50" aria-live="polite">
      <div className="absolute top-3 left-3 right-3 sm:left-auto sm:top-4 sm:right-4 max-h-screen overflow-hidden">
        <div className="flex flex-col gap-2">
          {toasts.map(toast => (
            <ToastItem
              key={toast.id}
              toast={toast}
              onRemove={onRemove}
            />
          ))}
        </div>
      </div>
    </div>,
    document.body
  );
};

// Bridge so non-React code (e.g. the global QueryCache onError) can raise toasts
type ToastBridge = (toastData: Omit<Toast, 'id'>) => string;
let toastBridge: ToastBridge | null = null;

export const showGlobalToast = (toastData: Omit<Toast, 'id'>): void => {
  if (toastBridge) {
    toastBridge(toastData);
  } else {
    console.warn('[toast]', toastData.title, toastData.message ?? '');
  }
};

// Toast provider component
export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const addToast = useCallback((toastData: Omit<Toast, 'id'>): string => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    
    const newToast: Toast = {
      ...toastData,
      id,
    };

    setToasts(prev => {
      // Remove existing toast of same type if loading or offline
      if (newToast.type === 'loading' || newToast.type === 'offline') {
        const filtered = prev.filter(t => t.type !== newToast.type);
        return [...filtered, newToast];
      }
      
      // Limit total toasts to prevent overflow
      const maxToasts = 5;
      const updated = [newToast, ...prev.slice(0, maxToasts - 1)];
      return updated;
    });

    return id;
  }, []);

  const removeToast = useCallback((id: string) => {
    setToasts(prev => prev.filter(toast => toast.id !== id));
  }, []);

  const clearToasts = useCallback(() => {
    setToasts([]);
  }, []);

  const updateToast = useCallback((id: string, updates: Partial<Toast>) => {
    setToasts(prev => prev.map(toast => 
      toast.id === id ? { ...toast, ...updates } : toast
    ));
  }, []);

  useEffect(() => {
    toastBridge = addToast;
    return () => {
      if (toastBridge === addToast) toastBridge = null;
    };
  }, [addToast]);

  const value = {
    toasts,
    addToast,
    removeToast,
    clearToasts,
    updateToast,
  };

  return (
    <ToastContext.Provider value={value}>
      {children}
      <ToastContainer toasts={toasts} onRemove={removeToast} />
    </ToastContext.Provider>
  );
};

// Toast hook
export const useToast = () => {
  const context = useContext(ToastContext);
  if (context === undefined) {
    throw new Error('useToast must be used within a ToastProvider');
  }

  const { addToast, removeToast, clearToasts, updateToast } = context;

  // Helper methods for different toast types
  const success = useCallback((title: string, message?: string, options?: Partial<Toast>) => {
    return addToast({ ...options, type: 'success', title, message });
  }, [addToast]);

  const error = useCallback((title: string, message?: string, options?: Partial<Toast>) => {
    return addToast({ ...options, type: 'error', title, message });
  }, [addToast]);

  const warning = useCallback((title: string, message?: string, options?: Partial<Toast>) => {
    return addToast({ ...options, type: 'warning', title, message });
  }, [addToast]);

  const info = useCallback((title: string, message?: string, options?: Partial<Toast>) => {
    return addToast({ ...options, type: 'info', title, message });
  }, [addToast]);

  const loading = useCallback((title: string, message?: string, options?: Partial<Toast>) => {
    return addToast({ 
      ...options, 
      type: 'loading', 
      title, 
      message,
      persistent: true 
    });
  }, [addToast]);

  const offline = useCallback((message?: string) => {
    return addToast({
      type: 'offline',
      title: 'İnternet bağlantısı yok',
      message: message || 'İnternet bağlantınızı kontrol edin',
      persistent: true,
    });
  }, [addToast]);

  // Generic promise handler - extracted to avoid JSX parsing issues with inline generics
  const promise = useCallback(
    function promiseHandler<T>(
      promiseFunc: Promise<T> | (() => Promise<T>),
      options: {
        loading: string;
        success: string | ((data: T) => string);
        error: string | ((error: any) => string);
      }
    ): Promise<T> {
      const runner = async () => {
        const loadingId = loading(options.loading);

        try {
          const promise = typeof promiseFunc === 'function' ? promiseFunc() : promiseFunc;
          const data = await promise;
          
          removeToast(loadingId);
          
          const successMessage = typeof options.success === 'function' 
            ? options.success(data) 
            : options.success;
          success(successMessage);
          
          return data;
        } catch (err) {
          removeToast(loadingId);
          
          const errorMessage = typeof options.error === 'function' 
            ? options.error(err) 
            : options.error;
          error(errorMessage);
          
          throw err;
        }
      };

      return runner();
    },
    [loading, success, error, removeToast]
  );

  return {
    success,
    error,
    warning,
    info,
    loading,
    offline,
    promise,
    remove: removeToast,
    clear: clearToasts,
    update: updateToast,
  };
};

// Network status hook with toast integration
export const useNetworkStatus = () => {
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const toast = useToast();

  useEffect(() => {
    let offlineToastId: string | null = null;

    const handleOnline = () => {
      setIsOnline(true);
      if (offlineToastId) {
        toast.remove(offlineToastId);
        offlineToastId = null;
      }
      toast.success('İnternet bağlantısı geri geldi');
    };

    const handleOffline = () => {
      setIsOnline(false);
      offlineToastId = toast.offline();
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    // Check initial state
    if (!navigator.onLine) {
      handleOffline();
    }

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [toast]);

  return { isOnline };
};

// Auto-save hook with toast feedback
export const useAutoSave = <T,>(
  data: T,
  saveFunction: (data: T) => Promise<void>,
  delay = 2000
) => {
  const [isSaving, setIsSaving] = useState(false);
  const [lastSaved, setLastSaved] = useState<Date | null>(null);
  const toast = useToast();

  useEffect(() => {
    const timer = setTimeout(async () => {
      if (!data) return;

      try {
        setIsSaving(true);
        await saveFunction(data);
        setLastSaved(new Date());
        toast.success('Otomatik kaydedildi', '', { duration: 2000 });
      } catch (error) {
        toast.error('Otomatik kaydetme başarısız', 'Değişiklikleriniz kaybolabilir');
      } finally {
        setIsSaving(false);
      }
    }, delay);

    return () => clearTimeout(timer);
  }, [data, saveFunction, delay, toast]);

  return { isSaving, lastSaved };
};
