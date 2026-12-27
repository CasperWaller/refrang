/** All colours in the game. To change the look, change CURRENT to another name in SCHEMES. */

const CURRENT: SchemeName = 'Vitt'

/** bg background, page behind it, deep quiet surfaces, soft quiet text, text, song the song's own colour,
 *  ink text on top of it. a and b are the two speakers and ad and bd their shadows. The rest is speaker parts. */
const KEYS = ['bg', 'page', 'frame', 'deep', 'soft', 'text', 'song', 'ink', 'a', 'ad', 'b', 'bd', 'cone', 'cone2', 'eye', 'rim', 'lid'] as const

const SCHEMES = {
  Vitt: '#ffffff #e6e9f0 #14151c #e1e4ec #5b6176 #14151c #2447ff #ffffff #14151c #000000 #ff4338 #c3261c #ffffff #dfe3ee #14151c #4a4e5e #c9cddb',
  Midnatt: '#0c1022 #05070f #1d2340 #232a4a #a3add0 #ffffff #ff5a2b #210900 #2f6bff #1c48bb #bfe0ff #86b2dc #ffffff #d5def2 #0c1022 #2c3560 #a3add0',
  Kobolt: '#1b36e0 #0f2196 #0a1766 #1226a4 #cbd3ff #ffffff #ff6038 #260a02 #ffffff #bcc6f2 #8fd0ff #5b9fd4 #ffffff #d9e0ff #0f1f7a #4a60d8 #cbd3ff',
  Svartvitt: '#0e0e10 #000000 #2c2c31 #2a2a2f #a8a8b0 #ffffff #ff3b30 #1c0200 #f5f5f6 #b9b9bf #6a6b75 #484952 #ffffff #dcdce0 #0e0e10 #35353b #c9c9d0',
  Skog: '#0f4030 #08261c #051a13 #0a2f23 #b9d8c9 #fdf7ec #ff9ec7 #3a0d22 #f5edda #c9bea2 #f2603c #b63d1d #ffffff #f4dfd0 #0a2a20 #2f6450 #b9d8c9',
  Himmel: '#d3e8ff #a8cff8 #0f2447 #b2d3f7 #35527d #0f2447 #ff6a3d #2a0c02 #1f55e0 #143a9e #ffffff #a9c3e6 #ffffff #dbe7f7 #0f2447 #5b7bb0 #c5d6ee',
}
type SchemeName = keyof typeof SCHEMES
type Key = (typeof KEYS)[number]

const values = SCHEMES[CURRENT].split(' ')
export const colours = Object.fromEntries(KEYS.map((key, i) => [key, values[i]])) as Record<Key, string>

export function paint(): void {
  for (const key of KEYS) document.documentElement.style.setProperty(`--${key}`, colours[key])
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', colours.bg)
}
