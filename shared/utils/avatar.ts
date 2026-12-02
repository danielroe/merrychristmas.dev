/**
 * The `src` and `srcset` for an avatar shown `size` CSS pixels square. A
 * GitHub avatar is asked for at twice and three times that size. Any other
 * URL is used as it is.
 */
export function avatarSources(url: string, size: number): { src: string, srcset?: string } {
  let parsed: URL
  try {
    parsed = new URL(url)
  }
  catch {
    return { src: url }
  }
  if (parsed.protocol !== 'https:' || parsed.hostname !== 'avatars.githubusercontent.com') {
    return { src: url }
  }
  const at = (scale: number) => {
    parsed.searchParams.set('s', String(size * scale))
    return parsed.href
  }
  return { src: at(2), srcset: `${at(2)} 2x, ${at(3)} 3x` }
}
