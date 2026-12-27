import { describe, expect, it } from 'vitest'
import { findTempo } from '../src/tempo'

const RATE = 44100
/** A drum on every beat, with some noise over it. */
function drums(bpm: number, first: number): Float32Array {
  const samples = new Float32Array(RATE * 20)
  let seed = 1
  for (let i = 0; i < samples.length; i++) {
    seed = (seed * 16807) % 2147483647
    const since = (i / RATE - first) % (60 / bpm)
    samples[i] = 0.01 * (seed / 2147483647 - 0.5) + (since >= 0 ? Math.sin(2 * Math.PI * 60 * since) * Math.exp(-since * 25) : 0)
  }
  return samples
}

describe('finding the beat', () => {
  it.each([[100, 0.2], [120, 0.1], [140, 0.3]])('hears %i beats a minute', (bpm, first) => {
    const found = findTempo(drums(bpm, first), RATE)
    expect(Math.abs(found.bpm - bpm)).toBeLessThan(1)
    expect(Math.abs(found.first - first)).toBeLessThan(0.05)
  })
  it('copes with silence', () => {
    expect(Number.isFinite(findTempo(new Float32Array(RATE), RATE).bpm)).toBe(true)
  })
})
