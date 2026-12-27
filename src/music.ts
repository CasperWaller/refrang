/** Plays the song, and tells the screen where the beat is. */

import { findTempo, type Tempo } from './tempo'

export interface Loaded extends Tempo {
  buffer: AudioBuffer
}

let context: AudioContext | null = null
let volume: GainNode | null = null
let source: AudioBufferSourceNode | null = null
let current: { song: Loaded; startedAt: number; beats: number } | null = null

/** Browsers only allow sound after a click, so call this from one. */
export function unlock(): void {
  context ??= new AudioContext()
  if (!volume) {
    volume = context.createGain()
    volume.connect(context.destination)
  }
  void context.resume()
}

export async function load(url: string): Promise<Loaded> {
  const response = await fetch(url, { signal: AbortSignal.timeout(10_000) })
  if (!response.ok) throw new Error(`The preview answered ${response.status}`)
  const buffer = await context!.decodeAudioData(await response.arrayBuffer())
  return { buffer, ...findTempo(buffer.getChannelData(0), buffer.sampleRate) }
}

export function play(song: Loaded): void {
  stop()
  source = context!.createBufferSource()
  source.buffer = song.buffer
  source.connect(volume!)
  volume!.gain.cancelScheduledValues(0)
  volume!.gain.value = 1
  source.start()
  current = { song, startedAt: context!.currentTime, beats: -1 }
}

export function stop(): void {
  source?.stop()
  source?.disconnect()
  source = null
  current = null
}

/** Starts the song over if it's about to end, so the reveal is never silent. */
export function keepPlaying(): void {
  if (current && current.song.buffer.duration - position() < 8) play(current.song)
}

const position = (): number => (current ? context!.currentTime - current.startedAt : 0)

/** Where the music is right now: how strong the bass is, and whether a new beat just came. */
export function listen(): { playing: boolean; bass: number; beat: boolean } {
  const at = position()
  if (!current || at >= current.song.buffer.duration) return { playing: false, bass: 0, beat: false }
  const beats = Math.floor(((at - current.song.first) * current.song.bpm) / 60)
  const beat = beats > current.beats
  current.beats = Math.max(beats, current.beats)
  return { playing: true, bass: current.song.bass[Math.floor(at * current.song.rate)] ?? 0, beat }
}
