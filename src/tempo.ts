/** Finds the beat of a song, so the speakers can move in time with it. */

const HOP = 512

export interface Tempo {
  bpm: number
  /** Seconds until the first beat. */
  first: number
  /** How loud the bass is through the song, 0 to 1, and how many values there are per second. */
  bass: Float32Array
  rate: number
}

export function findTempo(samples: Float32Array, sampleRate: number): Tempo {
  const count = Math.floor(samples.length / HOP)
  const onset = new Float32Array(count)
  const bass = new Float32Array(count)
  const smoothing = 1 - Math.exp((-2 * Math.PI * 160) / sampleRate)
  let low = 0
  let lastBass = 0
  let lastAll = 0
  for (let i = 0; i < count; i++) {
    let bassSum = 0
    let allSum = 0
    for (let j = i * HOP; j < (i + 1) * HOP; j++) {
      low += smoothing * (samples[j] - low)
      bassSum += low * low
      allSum += samples[j] * samples[j]
    }
    bass[i] = Math.sqrt(bassSum / HOP)
    const bassNow = Math.log(1e-4 + bassSum / HOP)
    const allNow = Math.log(1e-4 + allSum / HOP)
    // A beat is where the sound suddenly gets louder.
    if (i) onset[i] = Math.max(0, bassNow - lastBass) + Math.max(0, allNow - lastAll)
    lastBass = bassNow
    lastAll = allNow
  }
  const soft = onset.map((value, i) => value + 0.5 * ((onset[i - 1] || 0) + (onset[i + 1] || 0)))
  const mean = soft.reduce((sum, value) => sum + value, 0) / Math.max(1, count)
  const rate = sampleRate / HOP

  // Try every tempo and starting point, and keep the one whose beats land on the most sudden sounds.
  let best = { score: -Infinity, bpm: 120, first: 0 }
  for (let bpm = 72; bpm <= 184; bpm += 0.25) {
    const step = (rate * 60) / bpm
    const usual = Math.exp(-0.5 * (Math.log2(bpm / 122) / 0.55) ** 2)
    for (let start = 0; start < step; start++) {
      let sum = 0
      let beats = 0
      for (let at = start; at < count; at += step) {
        sum += soft[Math.round(at)] || 0
        beats++
      }
      const score = (sum / beats - mean) * usual
      if (score > best.score) best = { score, bpm, first: start / rate }
    }
  }
  const loudest = bass.reduce((max, value) => Math.max(max, value), 0.001)
  return { bpm: best.bpm, first: best.first, bass: bass.map((value) => value / loudest), rate }
}
