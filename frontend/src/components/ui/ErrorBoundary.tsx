import React, { Component, ErrorInfo, ReactNode } from 'react';
import { RefreshCw, Home } from 'lucide-react';
import { Stamp } from '@/components/ui/Coupon';

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
  onError?: (error: Error, errorInfo: ErrorInfo) => void;
}

interface State {
  hasError: boolean;
  error: Error | null;
  errorInfo: ErrorInfo | null;
  errorId: string;
}

export class ErrorBoundary extends Component<Props, State> {
  private retryTimeoutId: NodeJS.Timeout | null = null;

  constructor(props: Props) {
    super(props);
    this.state = {
      hasError: false,
      error: null,
      errorInfo: null,
      errorId: '',
    };
  }

  static getDerivedStateFromError(error: Error): Partial<State> {
    // Generate unique error ID for tracking
    const errorId = `err_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    
    return {
      hasError: true,
      error,
      errorId,
    };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    this.setState({
      errorInfo,
    });

    // Log error details
    console.error('Error Boundary caught an error:', {
      error: error.message,
      stack: error.stack,
      errorInfo,
      errorId: this.state.errorId,
      url: window.location.href,
      userAgent: navigator.userAgent,
      timestamp: new Date().toISOString(),
    });

    // Call custom error handler if provided
    this.props.onError?.(error, errorInfo);

    // Report error to monitoring service (e.g., Sentry, LogRocket)
    this.reportError(error, errorInfo);
  }

  private reportError = (error: Error, errorInfo: ErrorInfo) => {
    // No error-collection endpoint exists on the backend: log to the console only
    console.error('UI error', {
      message: error.message,
      stack: error.stack,
      componentStack: errorInfo.componentStack,
      errorId: this.state.errorId,
      url: window.location.href,
      timestamp: new Date().toISOString(),
    });
  };

  private handleRetry = () => {
    this.setState({
      hasError: false,
      error: null,
      errorInfo: null,
      errorId: '',
    });
  };

  private handleGoHome = () => {
    window.location.href = '/dashboard';
  };

  private handleReload = () => {
    window.location.reload();
  };

  private getErrorCategory = (error: Error): string => {
    if (error.message.includes('ChunkLoadError') || error.message.includes('Loading chunk')) {
      return 'chunk_load';
    }
    if (error.message.includes('Network Error') || error.message.includes('fetch')) {
      return 'network';
    }
    if (error.message.includes('Permission') || error.message.includes('Unauthorized')) {
      return 'permission';
    }
    if (error.name === 'TypeError') {
      return 'type_error';
    }
    return 'unknown';
  };

  private getErrorSuggestion = (category: string): string => {
    switch (category) {
      case 'chunk_load':
        return 'Bu genellikle uygulama güncellendiğinde oluşur. Sayfayı yenileyin.';
      case 'network':
        return 'İnternet bağlantınızı kontrol edin ve tekrar deneyin.';
      case 'permission':
        return 'Bu işlem için yetkiniz bulunmuyor. Oturum açın veya yöneticinizle iletişime geçin.';
      case 'type_error':
        return 'Beklenmedik bir veri hatası oluştu. Lütfen sayfayı yenileyin.';
      default:
        return 'Beklenmedik bir hata oluştu. Sorun devam ederse lütfen destek ekibi ile iletişime geçin.';
    }
  };

  componentWillUnmount() {
    if (this.retryTimeoutId) {
      clearTimeout(this.retryTimeoutId);
    }
  }

  render() {
    if (this.state.hasError && this.state.error) {
      // Use custom fallback if provided
      if (this.props.fallback) {
        return this.props.fallback;
      }

      const errorCategory = this.getErrorCategory(this.state.error);
      const suggestion = this.getErrorSuggestion(errorCategory);
      const isDevelopment = process.env.NODE_ENV === 'development';

      return (
        <div role="alert" className="flex min-h-[60vh] items-center justify-center px-4 py-6">
          <section className="coupon w-full max-w-xl p-5 sm:p-7">
            <Stamp tone="red" tilt size="lg" className="mb-4">
              Hata
            </Stamp>
            <h1 className="font-cond font-extrabold uppercase text-2xl leading-tight">Bir Hata Oluştu</h1>
            <p className="mt-1.5 text-stock-700">{suggestion}</p>

            <div className="mt-5 border-y border-dashed border-navy-900 py-3">
              <p className="text-sm text-stock-700">
                <span className="field-label inline mr-2">Hata kodu</span>
                <span className="figure text-[15px] break-all">{this.state.errorId}</span>
              </p>
              <p className="mt-1 text-sm text-stock-600">
                Sorun devam ederse bu kodu yöneticinize iletin.
              </p>
            </div>

            {isDevelopment && (
              <details className="mt-4 text-sm">
                <summary className="cursor-pointer label-caps text-navy-700">
                  Teknik ayrıntılar (geliştirme)
                </summary>
                <div className="mt-2 space-y-2">
                  <p><strong>Mesaj:</strong> {this.state.error.message}</p>
                  <p><strong>Kategori:</strong> {errorCategory}</p>
                  {this.state.error.stack && (
                    <pre className="p-2 border border-stock-300 bg-stock-50 text-xs overflow-x-auto">
                      {this.state.error.stack}
                    </pre>
                  )}
                  {this.state.errorInfo?.componentStack && (
                    <pre className="p-2 border border-stock-300 bg-stock-50 text-xs overflow-x-auto">
                      {this.state.errorInfo.componentStack}
                    </pre>
                  )}
                </div>
              </details>
            )}

            <div className="mt-5 flex flex-col gap-2 sm:flex-row">
              <button type="button" onClick={this.handleRetry} className="btn-primary h-11 sm:flex-1">
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                Tekrar dene
              </button>
              <button type="button" onClick={this.handleReload} className="btn-secondary h-11 sm:flex-1">
                Sayfayı yenile
              </button>
              <button type="button" onClick={this.handleGoHome} className="btn-ghost h-11 sm:flex-1">
                <Home className="h-4 w-4" aria-hidden="true" />
                Ana sayfa
              </button>
            </div>
          </section>
        </div>
      );
    }

    return this.props.children;
  }
}

// Higher-order component for easier usage
export const withErrorBoundary = <P extends object>(
  Component: React.ComponentType<P>,
  errorBoundaryProps?: Partial<Props>
) => {
  const WrappedComponent = (props: P) => (
    <ErrorBoundary {...errorBoundaryProps}>
      <Component {...props} />
    </ErrorBoundary>
  );

  WrappedComponent.displayName = `withErrorBoundary(${Component.displayName || Component.name})`;
  return WrappedComponent;
};

// Hook for error reporting in functional components
export const useErrorHandler = () => {
  const reportError = React.useCallback((error: Error, errorInfo?: any) => {
    console.error('Manual error report:', {
      error: error.message,
      stack: error.stack,
      errorInfo,
      url: window.location.href,
      timestamp: new Date().toISOString(),
    });

  }, []);

  return { reportError };
};