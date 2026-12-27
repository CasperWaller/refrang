/** Finds the 30 second preview of a song in Apple's open catalogue. */

export interface Wanted {
  title: string
  artist: string
}
export interface Track {
  trackName: string
  artistName: string
  collectionName?: string
  previewUrl?: string
}

const NOT_ORIGINAL = /karaoke|instrumental|\blive\b|remix|tribute|cover|re-?record|acoustic|sped|slowed|demo|orchestra|reprise|medley|\bmix\b|version\b|edit\b/i
const NEVER = /karaoke|instrumental|\blive\b|remix|tribute|cover|acoustic|sped|slowed|demo/i

export const simple = (text: string): string =>
  text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/&/g, 'and')
    .replace(/\(.*?\)|\[.*?\]/g, ' ').replace(/ - .*$/, '').replace(/^the /, '').replace(/[^a-z0-9]+/g, '')

/** Picks the original recording, not a cover, a remix or a live version. */
export function pick(song: Wanted, tracks: Track[]): Track | undefined {
  const artist = simple(song.artist)
  const title = simple(song.title) || simple(song.title.replace(/[()]/g, ''))
  const hits = tracks.filter((track) => {
    const by = simple(track.artistName)
    const name = simple(track.trackName)
    return track.previewUrl && by && (by.includes(artist) || (by.length > 3 && artist.includes(by)))
      && (name === title || (title.length > 5 && name.startsWith(title)))
  })
  const extra = (track: Track) => track.trackName.toLowerCase().replace(song.title.toLowerCase(), '')
  const original = hits.filter((track) => !NOT_ORIGINAL.test(extra(track)) && !/karaoke|tribute|\blive\b/i.test(track.collectionName ?? ''))
  return original.find((track) => simple(track.trackName) === title) ?? original[0] ?? hits.find((track) => !NEVER.test(extra(track)))
}

/** Asked for right before the song is played, because Apple moves the files now and then. Never waits for long. */
export async function findPreview(song: Wanted): Promise<string | undefined> {
  const words = encodeURIComponent(`${song.artist} ${song.title}`)
  const response = await fetch(`https://itunes.apple.com/search?country=SE&entity=song&limit=25&term=${words}`, { signal: AbortSignal.timeout(8000) })
  if (!response.ok) throw new Error(`Apple answered ${response.status}`)
  return pick(song, ((await response.json()) as { results: Track[] }).results)?.previewUrl
}
