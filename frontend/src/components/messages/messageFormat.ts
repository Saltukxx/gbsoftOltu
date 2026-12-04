export const ROLE_LABELS: Record<string, string> = {
  PRESIDENT: 'Başkan',
  ADMIN: 'Yönetici',
  SUPERVISOR: 'Amir',
  OPERATOR: 'Operatör',
  MESSENGER: 'Kurye',
  DEPO_KULLANICISI: 'Depo kullanıcısı',
}

export const roleLabel = (role?: string) => (role ? ROLE_LABELS[role] ?? role : '')

/** Today: HH:MM; otherwise day and short month */
export const formatMessageTime = (date: Date | string) => {
  const d = new Date(date)
  const now = new Date()
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const messageDate = new Date(d.getFullYear(), d.getMonth(), d.getDate())

  if (messageDate.getTime() === today.getTime()) {
    return d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })
  }
  return d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' })
}

export const formatDuration = (seconds: number) => {
  const mins = Math.floor(seconds / 60)
  const secs = Math.floor(seconds % 60)
  return `${mins}:${secs.toString().padStart(2, '0')}`
}
