/** Extract a human readable message from an axios / fetch / generic error */
export const getErrorMessage = (error: unknown, fallback = 'Beklenmeyen bir hata oluştu'): string => {
  const err = error as any
  return (
    err?.response?.data?.error ||
    err?.response?.data?.message ||
    err?.message ||
    fallback
  )
}

export const getErrorStatus = (error: unknown): number | undefined =>
  (error as any)?.response?.status

export const getErrorCode = (error: unknown): string | undefined =>
  (error as any)?.response?.data?.code
