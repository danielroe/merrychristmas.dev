/** 32-bit string hash (MurmurHash3 x86 mixing). */
export function hashString(input: string, seed = 0): number {
  let h = seed >>> 0
  for (let i = 0; i < input.length; i++) {
    let k = input.charCodeAt(i)
    k = Math.imul(k, 0xCC9E2D51)
    k = (k << 15) | (k >>> 17)
    k = Math.imul(k, 0x1B873593)
    h ^= k
    h = (h << 13) | (h >>> 19)
    h = (Math.imul(h, 5) + 0xE6546B64) | 0
  }
  return mix32(h ^ input.length)
}

/** Final avalanche step of MurmurHash3. */
export function mix32(value: number): number {
  let h = value >>> 0
  h ^= h >>> 16
  h = Math.imul(h, 0x85EBCA6B)
  h ^= h >>> 13
  h = Math.imul(h, 0xC2B2AE35)
  h ^= h >>> 16
  return h >>> 0
}

export interface Random {
  /** Float in [0, 1). */
  next: () => number
  /** Integer in [min, max], inclusive. */
  int: (min: number, max: number) => number
  pick: <T>(items: readonly T[]) => T
  chance: (probability: number) => boolean
}

/** Seeded PRNG (sfc32), stable across platforms. */
export function createRandom(seed: number): Random {
  let a = seed >>> 0
  let b = mix32(seed ^ 0x9E3779B9)
  let c = mix32(seed ^ 0x7F4A7C15)
  let d = 1
  const next = () => {
    a >>>= 0
    b >>>= 0
    c >>>= 0
    d >>>= 0
    const t = (a + b + d) >>> 0
    d = (d + 1) >>> 0
    a = b ^ (b >>> 9)
    b = (c + (c << 3)) >>> 0
    c = (c << 21) | (c >>> 11)
    c = (c + t) >>> 0
    return t / 4294967296
  }
  for (let i = 0; i < 12; i++) next()
  return {
    next,
    int: (min, max) => min + Math.floor(next() * (max - min + 1)),
    pick: items => items[Math.floor(next() * items.length)]!,
    chance: probability => next() < probability,
  }
}

/** Seeded PRNG for one gift. Presents and ornaments with the same ID get unrelated streams. */
export function giftRandom(id: string, kind: string, stream: string): Random {
  return createRandom(hashString(`${kind}:${stream}:${id}`))
}
