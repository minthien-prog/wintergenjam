export function createRandomSeed() {
  let seed
  try {
    const values = new Uint32Array(1)
    globalThis.crypto.getRandomValues(values)
    seed = values[0]
  } catch {
    seed = Date.now() >>> 0
  }
  return (seed >>> 0) || 1
}

export function createSeededRandom(seed) {
  let state = Number(seed) >>> 0
  return function nextRandom() {
    state = (state + 0x6D2B79F5) >>> 0
    let value = state
    value = Math.imul(value ^ (value >>> 15), value | 1)
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

export function shuffleWithRng(items, rng) {
  const shuffled = Array.from(items)
  for (let i = shuffled.length - 1; i > 0; i--) {
    const sample = Number(rng())
    const normalized = Number.isFinite(sample) ? Math.max(0, Math.min(0.9999999999999999, sample)) : 0
    const j = Math.floor(normalized * (i + 1))
    ;[shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]]
  }
  return shuffled
}
