// Writes src/songs.json: every song whose release year Wikidata, MusicBrainz or Wikipedia confirms.
// Run check-years.mjs and single-years.mjs first.
import fs from 'node:fs'
import { read, load, key } from './lib.mjs'
const years = load('data/.years.json'), missing = new Set(Object.entries(load('data/.tracks.json')).filter(([, t]) => t.miss).map(([k]) => k))
const kept = [], left = []
for (const s of read()) {
  const y = years[key(s)] ?? {}
  if ([y.wiki, y.mb?.[0], y.single].includes(s.year) && !missing.has(key(s))) kept.push([s.year, s.title, s.artist, s.swedish ? 1 : 0])
  else left.push(`${s.year}|${s.title}|${s.artist}  wikidata ${y.wiki ?? '-'}  musicbrainz ${y.mb?.join(',') ?? '-'}`)
}
fs.writeFileSync('src/songs.json', '[\n' + kept.map((k) => JSON.stringify(k)).join(',\n') + '\n]\n')
fs.writeFileSync('data/.left.txt', left.join('\n'))
console.log(`${kept.length} låtar, varav ${kept.filter((k) => k[3]).length} svenska. ${left.length} har inget bekräftat år.`)
