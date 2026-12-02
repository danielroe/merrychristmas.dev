/** A sentence to show for a failed request, from the server's message when it sent one. */
export function useAccountErrorMessage(error: unknown, fallback: string): string {
  const data = (error as { data?: { message?: unknown } } | null)?.data
  return typeof data?.message === 'string' && data.message ? data.message : fallback
}
