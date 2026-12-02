import { preferredLocale } from '#shared/utils/art/units'

/**
 * The visitor's locale, taken from the request's `Accept-Language` on the
 * server and carried to the client in the payload, so both render the same
 * units and number formats. Undefined when the server had no header.
 */
export function useTreeLocale() {
  const header = import.meta.server ? useRequestHeader('accept-language') : undefined
  return useState<string | undefined>('tree-locale', () => preferredLocale(header))
}
