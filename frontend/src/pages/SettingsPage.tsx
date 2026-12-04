import { useState, type FormEvent, type ClipboardEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuthStore } from '@/stores/authStore'
import { authService } from '@/services/authService'
import { Lock, Eye, EyeOff, Loader2 } from 'lucide-react'
import { Coupon, PageHeader, Stamp } from '@/components/ui/Coupon'
import { ErrorBoundary } from '@/components/ui/ErrorBoundary'
import { RoleGuard } from '@/components/guards/RoleGuard'
import { ROUTE_ROLES } from '@/utils/roleAccess'

const ROLE_LABELS: Record<string, string> = {
  PRESIDENT: 'Başkan',
  ADMIN: 'Yönetici',
  SUPERVISOR: 'Amir',
  OPERATOR: 'Operatör',
  MESSENGER: 'Kurye',
  DEPO_KULLANICISI: 'Depo kullanıcısı',
}

function SettingsPageContent() {
  const { user, logout } = useAuthStore()
  const navigate = useNavigate()
  
  // Password change form state
  const [passwordForm, setPasswordForm] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  })
  const [showPasswords, setShowPasswords] = useState({
    current: false,
    new: false,
    confirm: false,
  })
  const [passwordErrors, setPasswordErrors] = useState<Record<string, string>>({})
  const [isChangingPassword, setIsChangingPassword] = useState(false)
  const [passwordChangeSuccess, setPasswordChangeSuccess] = useState(false)

  const handlePasswordSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setPasswordErrors({})
    setIsChangingPassword(true)

    // Client-side validation
    const errors: Record<string, string> = {}
    if (!passwordForm.currentPassword) {
      errors.currentPassword = 'Mevcut şifre gereklidir'
    }
    if (!passwordForm.newPassword) {
      errors.newPassword = 'Yeni şifre gereklidir'
    } else if (passwordForm.newPassword.length < 8) {
      errors.newPassword = 'Yeni şifre en az 8 karakter olmalıdır'
    } else if (!/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/.test(passwordForm.newPassword)) {
      errors.newPassword = 'Yeni şifre en az bir büyük harf, bir küçük harf ve bir rakam içermelidir'
    }
    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      errors.confirmPassword = 'Şifre onayı eşleşmiyor'
    }

    if (Object.keys(errors).length > 0) {
      setPasswordErrors(errors)
      setIsChangingPassword(false)
      return
    }

    try {
      await authService.changePassword({
        currentPassword: passwordForm.currentPassword,
        newPassword: passwordForm.newPassword,
        confirmPassword: passwordForm.confirmPassword,
      })
      
      setPasswordChangeSuccess(true)
      
      // Logout user and redirect to login after a short delay
      setTimeout(() => {
        logout()
        navigate('/login', { 
          state: { message: 'Şifreniz güncellendi, lütfen tekrar giriş yapın' } 
        })
      }, 2000)
    } catch (error: any) {
      const errorMessage = error.response?.data?.error || 'Şifre değiştirme başarısız oldu'
      const errorDetails = error.response?.data?.errors
      
      if (errorDetails && Array.isArray(errorDetails)) {
        const fieldErrors: Record<string, string> = {}
        errorDetails.forEach((err: any) => {
          if (err.param) {
            fieldErrors[err.param] = err.msg || errorMessage
          }
        })
        setPasswordErrors(fieldErrors)
      } else {
        setPasswordErrors({ submit: errorMessage })
      }
    } finally {
      setIsChangingPassword(false)
    }
  }

  const passwordField = (
    id: 'currentPassword' | 'newPassword' | 'confirmPassword',
    key: 'current' | 'new' | 'confirm',
    label: string,
    extra?: { hint?: string; onPaste?: (e: ClipboardEvent<HTMLInputElement>) => void; autoComplete: string }
  ) => {
    const errorId = `${id}-error`
    const hintId = extra?.hint ? `${id}-hint` : undefined
    const describedBy = [passwordErrors[id] ? errorId : null, hintId].filter(Boolean).join(' ') || undefined
    return (
      <div>
        <label htmlFor={id} className="field-label">
          {label}
        </label>
        <div className="relative">
          <input
            id={id}
            type={showPasswords[key] ? 'text' : 'password'}
            autoComplete={extra?.autoComplete}
            value={passwordForm[id]}
            onChange={(e) => {
              setPasswordForm({ ...passwordForm, [id]: e.target.value })
              setPasswordErrors({ ...passwordErrors, [id]: '' })
            }}
            onPaste={extra?.onPaste}
            aria-invalid={passwordErrors[id] ? true : undefined}
            aria-describedby={describedBy}
            className={`input h-11 pr-12 ${passwordErrors[id] ? 'border-stamp-500' : ''}`}
            disabled={isChangingPassword}
          />
          <button
            type="button"
            onClick={() => setShowPasswords({ ...showPasswords, [key]: !showPasswords[key] })}
            className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-navy-700 hover:text-navy-900"
            aria-label={showPasswords[key] ? `${label} gizle` : `${label} göster`}
            aria-pressed={showPasswords[key]}
            disabled={isChangingPassword}
          >
            {showPasswords[key] ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
          </button>
        </div>
        {passwordErrors[id] && (
          <p id={errorId} className="mt-1.5 text-sm text-stamp-700">{passwordErrors[id]}</p>
        )}
        {extra?.hint && (
          <p id={hintId} className="mt-1.5 text-sm text-stock-600">{extra.hint}</p>
        )}
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Ayarlar" meta="Hesap bilgileriniz ve şifreniz" />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <div className="space-y-6 xl:col-span-7">
          <Coupon title="Hesap">
            <dl className="grid grid-cols-1 sm:grid-cols-2">
              <div className="book-row px-4 py-3 sm:border-b">
                <dt className="field-label mb-0.5">Ad soyad</dt>
                <dd className="font-semibold">
                  {user?.firstName} {user?.lastName}
                </dd>
              </div>
              <div className="book-row px-4 py-3 sm:border-b sm:border-l sm:border-dashed sm:border-l-stock-300">
                <dt className="field-label mb-0.5">E-posta</dt>
                <dd className="break-all">{user?.email}</dd>
              </div>
              <div className="book-row px-4 py-3 sm:border-b-0">
                <dt className="field-label mb-1">Rol</dt>
                <dd>{user?.role ? <Stamp tone="navy">{ROLE_LABELS[user.role] ?? user.role}</Stamp> : '—'}</dd>
              </div>
              <div className="book-row px-4 py-3 sm:border-l sm:border-dashed sm:border-l-stock-300">
                <dt className="field-label mb-0.5">Kullanıcı no</dt>
                <dd className="figure text-[15px] break-all">{user?.id}</dd>
              </div>
            </dl>
          </Coupon>

          <Coupon title="Şifre değiştir">
            {passwordChangeSuccess ? (
              <div className="px-4 py-5" role="status">
                <Stamp tone="green" tilt size="lg">Güncellendi</Stamp>
                <p className="mt-3 text-[15px]">Şifreniz güncellendi. Oturumunuz kapatılıyor; yeni şifrenizle tekrar giriş yapın.</p>
              </div>
            ) : (
              <form onSubmit={handlePasswordSubmit} noValidate>
                <div className="space-y-4 px-4 py-4 sm:max-w-md">
                  {passwordField('currentPassword', 'current', 'Mevcut şifre', { autoComplete: 'current-password' })}
                  {passwordField('newPassword', 'new', 'Yeni şifre', {
                    autoComplete: 'new-password',
                    hint: 'En az 8 karakter; en az bir büyük harf, bir küçük harf ve bir rakam.',
                  })}
                  {passwordField('confirmPassword', 'confirm', 'Yeni şifre (tekrar)', {
                    autoComplete: 'new-password',
                    onPaste: (e) => {
                      e.preventDefault()
                      setPasswordErrors({ ...passwordErrors, confirmPassword: 'Lütfen şifreyi yapıştırmayın, manuel olarak girin' })
                    },
                  })}

                  {passwordErrors.submit && (
                    <p role="alert" className="border border-stamp-500 px-3 py-2.5 text-[15px] text-stamp-700">
                      {passwordErrors.submit}
                    </p>
                  )}
                </div>
                <div className="flex justify-end border-t border-dashed border-navy-900 px-4 py-3">
                  <button type="submit" disabled={isChangingPassword} className="btn-primary h-11 w-full sm:w-auto">
                    {isChangingPassword ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        Güncelleniyor...
                      </>
                    ) : (
                      <>
                        <Lock className="h-4 w-4" aria-hidden="true" />
                        Şifreyi Değiştir
                      </>
                    )}
                  </button>
                </div>
              </form>
            )}
          </Coupon>
        </div>

        <div className="space-y-6 xl:col-span-5">
          <Coupon title="Bildirimler" aside={<Stamp tone="muted">Yakında</Stamp>} bodyClassName="px-4 py-3">
            <p className="text-[15px] text-stock-700">Bildirim ayarları yakında eklenecek.</p>
          </Coupon>

          <Coupon title="Dil ve bölge" aside={<Stamp tone="muted">Yakında</Stamp>} bodyClassName="px-4 py-3">
            <p className="text-[15px] text-stock-700">Dil ve bölge ayarları yakında eklenecek. Arayüz şu an Türkçe.</p>
          </Coupon>

          <Coupon title="Sistem">
            <dl>
              <div className="book-row px-4 py-3">
                <dt className="field-label mb-0.5">Ortam</dt>
                <dd>{import.meta.env.MODE === 'development' ? 'Geliştirme' : 'Üretim'}</dd>
              </div>
              <div className="book-row px-4 py-3">
                <dt className="field-label mb-0.5">API adresi</dt>
                <dd className="figure text-[15px] break-all">{import.meta.env.VITE_API_URL || window.location.origin}</dd>
              </div>
            </dl>
          </Coupon>
        </div>
      </div>
    </div>
  )
}

export default function SettingsPage() {
  return (
    <ErrorBoundary>
      <RoleGuard requiredRole={ROUTE_ROLES.settings}>
        <SettingsPageContent />
      </RoleGuard>
    </ErrorBoundary>
  )
}

