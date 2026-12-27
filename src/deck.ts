/** Chooses which songs to play: spread over the decades, and new ones until all have been played. */

export interface Song {
  year: number
  title: string
  artist: string
  swedish: boolean
}
export interface Settings {
  swedish: 'mix' | 'without' | 'only'
  from: number
  goal: number
}
export const DEFAULTS: Settings = { swedish: 'mix', from: 1950, goal: 10 }

/** songs.json keeps each song as a short list, to stay small. */
export type SongRow = [year: number, title: string, artist: string, swedish: 0 | 1]
export const toSongs = (rows: SongRow[]): Song[] =>
  rows.map(([year, title, artist, swedish]) => ({ year, title, artist, swedish: swedish === 1 }))

export const songKey = (song: Song): string => `${song.artist}|${song.title}`

export const allowed = (songs: Song[], settings: Settings): Song[] =>
  songs.filter((song) => song.year >= settings.from && (settings.swedish === 'mix' || song.swedish === (settings.swedish === 'only')))

/** Decades with many songs come up more often, but not in proportion, so the old ones get their share. */
export function draw(songs: Song[], count: number, random: () => number = Math.random): Song[] {
  const decades = new Map<number, Song[]>()
  for (const song of songs) {
    const decade = Math.floor(song.year / 10)
    if (!decades.has(decade)) decades.set(decade, [])
    decades.get(decade)!.push(song)
  }
  const weights = new Map([...decades].map(([decade, list]) => [decade, Math.sqrt(list.length)]))
  const chosen: Song[] = []
  while (chosen.length < count && decades.size) {
    let point = random() * [...decades.keys()].reduce((sum, decade) => sum + weights.get(decade)!, 0)
    const decade = [...decades.keys()].find((key) => (point -= weights.get(key)!) <= 0) ?? [...decades.keys()][0]
    const list = decades.get(decade)!
    chosen.push(...list.splice(Math.floor(random() * list.length), 1))
    if (!list.length) decades.delete(decade)
  }
  return chosen
}

/** Songs nobody has heard yet in this browser. When too few are left, the ones heard longest ago come back. */
export function unplayed(songs: Song[], played: string[], atLeast: number): Song[] {
  const heard = new Map(played.map((key, when) => [key, when]))
  const timed = songs.map((song) => ({ song, when: heard.get(songKey(song)) ?? -1 }))
  const fresh = timed.filter(({ when }) => when < 0)
  const left = fresh.length >= atLeast ? fresh : timed.sort((a, b) => a.when - b.when).slice(0, Math.max(atLeast, Math.ceil(songs.length / 2)))
  return left.map(({ song }) => song)
}
