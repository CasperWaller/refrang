import fs from 'node:fs'
import { simple } from '../src/apple.ts'
export { simple as norm }
export const read = () => ['international', 'swedish'].flatMap((set) => fs.readFileSync(new URL(`../data/songs-${set}.txt`, import.meta.url), 'utf8').trim().split('\n').map((line) => { const [year, title, artist] = line.trim().split('|'); return { year: +year, title, artist, swedish: set === 'swedish' } }))
export const wait = (ms) => new Promise((r) => setTimeout(r, ms))
export const load = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return {} } }
export const key = (song) => `${song.title}|${song.artist}`
