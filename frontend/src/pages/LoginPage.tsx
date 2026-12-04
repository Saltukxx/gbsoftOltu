import { useState, useCallback } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useAuthStore } from '@/stores/authStore'
import { LogIn, Eye, EyeOff } from 'lucide-react'
import { LogoSlot } from '@/components/ui/Coupon'
import { ErrorBoundary } from '@/components/ui/ErrorBoundary'
import { LoadingButton } from '@/components/ui/LoadingStates'
import { useToast } from '@/components/ui/Toast'

const loginSchema = z.object({
  email: z.string().email('Geçerli bir e-posta adresi giriniz'),
  password: z.string().min(6, 'Şifre en az 6 karakter olmalıdır'),
})

type LoginFormData = z.infer<typeof loginSchema>

export default function LoginPage() {
  const [showPassword, setShowPassword] = useState(false)
  const { login, isLoading, error, clearError } = useAuthStore()
  const toast = useToast()
  
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginFormData>({
    resolver: zodResolver(loginSchema),
  })

  const onSubmit = useCallback(async (data: LoginFormData) => {
    try {
      clearError()
      await login(data)
      toast.success('Giriş başarılı!', 'Yönlendiriliyor...')
      // Redirect will happen automatically via route guard
    } catch (error: any) {
      const errorMessage = error.message || error.response?.data?.error || 'Bilgilerinizi kontrol edin'
      toast.error('Giriş başarısız', errorMessage)
    }
  }, [login, clearError, toast])

  return (
    <ErrorBoundary>
      <div className="min-h-[100dvh] bg-stock-100 lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        {/* Navy stub: the municipality, nothing else */}
        <header className="bg-navy-900 text-white lg:min-h-[100dvh]">
          <div className="flex items-center gap-4 px-5 py-6 sm:px-8 lg:h-full lg:flex-col lg:items-start lg:justify-between lg:px-12 lg:py-12">
            <LogoSlot inverted className="h-16 w-16 flex-shrink-0 lg:h-28 lg:w-28" />
            <div className="min-w-0">
              <p className="font-cond font-extrabold uppercase leading-[0.92] text-white text-[32px] sm:text-[40px] lg:text-[72px] xl:text-[88px]">
                Oltu
                <br />
                Belediyesi
              </p>
              <p className="mt-2 font-cond font-bold uppercase tracking-[0.08em] text-sm text-navy-200 lg:mt-4 lg:text-base">
                Erzurum
              </p>
            </div>
          </div>
        </header>

        {/* The coupon */}
        <main className="flex items-start justify-center px-4 py-8 sm:px-8 sm:py-12 lg:items-center">
          <form className="coupon w-full max-w-[26rem]" onSubmit={handleSubmit(onSubmit)} noValidate>
            <div className="coupon-head">
              <h1 className="label-caps">Personel girişi</h1>
            </div>

            <div className="space-y-5 px-5 py-6 sm:px-6">
              {error && (
                <div role="alert" className="border border-stamp-500 px-3 py-2.5">
                  <p className="text-[15px] text-stamp-700">{error}</p>
                </div>
              )}

              <div>
                <label htmlFor="email" className="field-label">
                  E-posta
                </label>
                <input
                  {...register('email')}
                  id="email"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  autoCapitalize="none"
                  spellCheck={false}
                  aria-invalid={errors.email ? true : undefined}
                  aria-describedby={errors.email ? 'email-error' : undefined}
                  className={`input h-12 ${errors.email ? 'border-stamp-500' : ''}`}
                  placeholder="ornek@oltubelediyesi.gov.tr"
                />
                {errors.email && (
                  <p id="email-error" className="mt-1.5 text-sm text-stamp-700">{errors.email.message}</p>
                )}
              </div>

              <div>
                <label htmlFor="password" className="field-label">
                  Şifre
                </label>
                <div className="relative">
                  <input
                    {...register('password')}
                    id="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    aria-invalid={errors.password ? true : undefined}
                    aria-describedby={errors.password ? 'password-error' : undefined}
                    className={`input h-12 pr-12 ${errors.password ? 'border-stamp-500' : ''}`}
                  />
                  <button
                    type="button"
                    className="absolute inset-y-0 right-0 flex w-12 items-center justify-center text-navy-700 hover:text-navy-900"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? 'Şifreyi gizle' : 'Şifreyi göster'}
                    aria-pressed={showPassword}
                  >
                    {showPassword ? (
                      <EyeOff className="h-5 w-5" aria-hidden="true" />
                    ) : (
                      <Eye className="h-5 w-5" aria-hidden="true" />
                    )}
                  </button>
                </div>
                {errors.password && (
                  <p id="password-error" className="mt-1.5 text-sm text-stamp-700">{errors.password.message}</p>
                )}
              </div>
            </div>

            <div className="border-t border-dashed border-navy-900 px-5 py-5 sm:px-6">
              <LoadingButton
                type="submit"
                loading={isLoading}
                disabled={isLoading}
                variant="primary"
                className="w-full h-12 text-base"
              >
                {!isLoading && <LogIn className="h-5 w-5" aria-hidden="true" />}
                Giriş Yap
              </LoadingButton>
              <p className="mt-3 text-sm text-stock-600">
                Hesabınız yoksa veya şifrenizi unuttuysanız birim yöneticinize başvurun.
              </p>
            </div>
          </form>
        </main>
      </div>
    </ErrorBoundary>
  )
}
