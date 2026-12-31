/** The shared screen: opens the room, plays the songs, and shows the year and the scores. */

import qrcode from 'qrcode-generator'
import { findPreview } from './apple'
import { allowed, DEFAULTS, draw, songKey, toSongs, unplayed, type Settings, type Song, type SongRow } from './deck'
import { calm, find, findAll, Later, LOGO, NO_CONTACT, safe, stayAwake, watchContact } from './dom'
import { Effects } from './effects'
import { signIn } from './firebase'
import { addPlayer, firstSlot, MAX_STARS, named, namedWords, newRoom, nextTurn, removePlayer, reveal, rightSlot, score, SECONDS, settle, startRound, stars, whose, winner, type Card, type Room, type Said } from './game'
import * as music from './music'
import * as rooms from './rooms'
import { pose, speaker, type Mood } from './speaker'

/** The next song starts by itself this long after a guess, if nobody presses the button first. */
const NEXT_AFTER = 9000
/** How wide the timeline is on the stage. */
const TRACK = 1432
const AGAIN_KEY = 'refrang.host'
const PLAYED_KEY = 'refrang.played'
const SETTINGS_KEY = 'refrang.settings'

interface Ready {
  song: Song
  sound: music.Loaded
}

const read = <T,>(key: string, fallback: T): T => {
  try {
    return JSON.parse(localStorage.getItem(key) ?? '') as T
  } catch {
    return fallback
  }
}
const write = (key: string, value: unknown) => localStorage.setItem(key, JSON.stringify(value))

const NUMBERS = ['noll', 'en', 'två', 'tre', 'fyra', 'fem', 'sex', 'sju', 'åtta', 'nio', 'tio']

export function startTv(app: HTMLElement, openPhone: () => void): void {
  app.innerHTML = `
  <main id="tv" data-phase="closed"><div id="wash"></div><div id="stage">
    <div id="logo">${LOGO}Refräng</div>
    ${speaker('s0', 'sleep')}${speaker('s1', 'sleep', 'b')}
    <section class="message on" id="m-closed"><h1>Refräng</h1><p>Hör låten. Placera den rätt i tiden.</p><button class="big" id="open">Öppna ett spel</button><button class="quiet" id="open-new" hidden>Börja ett nytt spel</button><button class="quiet" id="to-phone">Gå med i ett spel</button></section>
    <section class="message" id="m-lobby"><p>Skanna, eller gå in på <b>${safe(location.host)}</b></p><div id="join"><div id="qr"></div><div id="code"></div></div></section>
    <section class="message" id="m-play"><h1 id="question"></h1><div id="bar"><i></i></div><p id="waiting"></p></section>
    <section class="message" id="m-reveal"><div id="year"></div><div id="song"></div><p id="named"></p></section>
    <section class="message" id="m-win"><div id="winner"></div><p id="won"></p></section>
    <div id="dock"></div><div id="track"></div><canvas id="effects" width="1600" height="900"></canvas>
  </div>
  <div id="controls"><button id="next"></button><button id="pause">Paus</button><button id="skip">Byt låt</button><button id="settings-open">Inställningar</button><button id="full">Helskärm</button><button id="end">Avsluta</button></div>
  <dialog id="settings"><form method="dialog"><h2>Inställningar</h2>
    <fieldset><legend>Låtar</legend><label><input type="radio" name="swedish" value="mix">Blandat</label><label><input type="radio" name="swedish" value="without">Utan svenska</label><label><input type="radio" name="swedish" value="only">Bara svenska</label></fieldset>
    <fieldset><legend>Från</legend>${[1950, 1960, 1970, 1980, 1990, 2000].map((year) => `<label><input type="radio" name="from" value="${year}">${year}</label>`).join('')}</fieldset>
    <fieldset><legend>Först till</legend>${[5, 7, 10].map((goal) => `<label><input type="radio" name="goal" value="${goal}">${goal} låtar</label>`).join('')}</fieldset>
    <p id="amount"></p><button class="big">Klar</button></form></dialog>
  <div id="notice" role="status"></div></main>`

  const tv = find('#tv')
  const effects = new Effects(find<HTMLCanvasElement>('#effects'))
  const later = new Later()
  let settings: Settings = { ...DEFAULTS, ...read<Partial<Settings>>(SETTINGS_KEY, {}) }
  let songs: Song[] = []
  let deck: Song[] = []
  let room = newRoom(settings.goal)
  let code = ''
  let game = ''
  let joined = new Map<string, rooms.Joined>()
  /** Where the card is now, and where the player has put it. That's null until they have moved it or guessed. */
  let slot = 0
  let placed: number | null = null
  let sure = false
  /** What the player whose turn it is has written for the artist and the title. */
  let said: Said = { artist: '', title: '' }
  let coming: Promise<Ready> | null = null
  let current: Ready | null = null
  let opening = false
  let pauseRequested = false
  let paused = false
  let moveTimer = 0
  /** Goes up with every new song, so one that arrives after someone pressed "Byt låt" is dropped. */
  let attempt = 0
  let stopWatching: (() => void)[] = []

  // ---- what the speakers are up to
  let look: [number, number] = [0, 0]
  let gaze: [number, number] = [0, 0]
  let shake = false
  let hit = 0
  let bass = 0
  let beats = 0
  let lastBeat = 0
  let lastFrame = 0
  let timeStarted = 0
  const mood = (next: Mood) => findAll<SVGElement>('#stage > .speaker').forEach((one) => (one.dataset.mood = next))

  function onBeat(now: number): void {
    lastBeat = now
    hit = 1
    beats++
    if (room.phase === 'play' && current) {
      effects.note((beats % 2) as 0 | 1)
      find('#card').animate([{ translate: '0 0' }, { translate: '0 -9px', offset: 0.35 }, { translate: '0 0' }], 260)
    }
    if (room.phase === 'win' && beats % 3 === 0) effects.confetti(beats % 2 ? 220 : 1380, 300, 16, 900)
  }

  function frame(now: number): void {
    const seconds = Math.min(0.05, (now - lastFrame) / 1000)
    lastFrame = now
    const heard = music.listen()
    if (heard.beat || (!heard.playing && room.phase === 'win' && now - lastBeat > 535)) onBeat(now)
    bass += ((heard.playing ? heard.bass : 0) - bass) * Math.min(1, seconds * 16)
    hit *= Math.exp(-seconds * 7.5)
    const beat = (hit * 0.62 + bass * 0.42) * (room.phase === 'reveal' ? 0.55 : 1)
    gaze = [gaze[0] + (look[0] - gaze[0]) * 0.12, gaze[1] + (look[1] - gaze[1]) * 0.12]
    const doing = room.phase === 'win' ? 'dance' : room.phase === 'play' ? 'listen' : 'rest'
    findAll('#stage > .speaker').forEach((one, side) => pose(one, { beat, now, side: side as 0 | 1, look: gaze, doing, shake }))
    effects.draw(seconds)
    if (room.phase === 'play') find('#bar i').style.transform = `scaleX(${timeStarted ? Math.max(0, 1 - (now - timeStarted) / (SECONDS * 1000)) : 1})`
    if (calm) setTimeout(() => frame(performance.now()), 200)
    else requestAnimationFrame(frame)
  }

  // ---- the screen
  const show = (id: string) => findAll('.message').forEach((message) => message.classList.toggle('on', message.id === id))
  const seat = (id: string) => find(`[data-player="${CSS.escape(id)}"]`)
  const notice = (text: string): void => {
    find('#notice').textContent = text
  }
  const sending = watchContact((lost) => {
    if (lost && code) notice(NO_CONTACT)
    else if (find('#notice').textContent === NO_CONTACT) notice('')
  })

  function setPhase(phase: Room['phase'] | 'closed'): void {
    later.clear()
    clearTimeout(moveTimer)
    moveTimer = 0
    if (phase !== 'reveal') paused = false
    if (phase === 'play') {
      pauseRequested = false
      notice('')
    }
    if (phase !== 'play') {
      attempt++
      tv.classList.remove('loading')
    }
    tv.classList.toggle('track', phase === 'play' || phase === 'reveal')
    findAll('.flying').forEach((note) => note.remove())
    shake = false
    tv.dataset.phase = phase
    tv.classList.remove('lit')
    find('#next').textContent = { closed: '', lobby: 'Starta spelet', play: 'Visa året', reveal: winner(room) ? 'Visa vinnaren' : 'Nästa låt', win: 'Spela igen' }[phase]
    find('#pause').textContent = paused ? 'Fortsätt' : 'Paus'
  }

  const starsText = (count: number): string => '★'.repeat(Math.min(MAX_STARS, count))

  function dock(): void {
    const longest = Math.max(4, ...room.order.map((id) => room.players[id].name.length))
    // Many people get two rows, with the score beside the name, so the names can stay large.
    const many = room.order.length > 6
    const columns = Math.max(1, many ? Math.ceil(room.order.length / 2) : room.order.length)
    const size = many ? Math.min(34, (1432 / columns - 84) / (longest * 0.6)) : Math.min(40, 1432 / columns / (longest * 0.62))
    find('#dock').classList.toggle('many', many)
    find('#dock').style.setProperty('--name', `${size}px`)
    find('#dock').style.setProperty('--columns', String(columns))
    find('#dock').innerHTML = room.order.map((id) => `<div class="player${room.phase === 'lobby' || id === (winner(room) ?? room.turn) ? ' in' : ''}" data-player="${safe(id)}"><b>${safe(room.players[id].name)}</b><span>${room.phase === 'lobby' ? '' : room.players[id].cards.length}</span><em>${starsText(room.phase === 'lobby' ? 0 : room.players[id].stars ?? 0)}</em></div>`).join('')
  }

  function lobby(): void {
    room = { ...room, phase: 'lobby', goal: settings.goal, turn: '', song: null, result: null, players: Object.fromEntries(room.order.map((id) => [id, { ...room.players[id], cards: [], stars: 0 }])) }
    music.stop()
    effects.clear()
    notice('')
    current = null
    look = [0, 0]
    setPhase('lobby')
    mood('sleep')
    show('m-lobby')
    dock()
    save()
  }

  // ---- saving to the phones
  const save = () => void sending(rooms.saveRoom(code, room)).catch(() => notice(NO_CONTACT))

  /** The game this browser had open last, unless it's so old that the code may belong to someone else. */
  const lastGame = () => {
    const last = read<{ code: string; opened?: number } | null>(AGAIN_KEY, null)
    return last && { ...last, over: Date.now() - (last.opened ?? 0) > rooms.HOURS * 3600_000 }
  }

  async function open(startOver = false): Promise<void> {
    if (opening) return
    opening = true
    music.unlock()
    stayAwake()
    notice('')
    const button = find(startOver ? '#open-new' : '#open')
    const label = button.textContent
    button.textContent = 'Öppnar …'
    try {
      const me = await signIn()
      const before = lastGame()
      const old = before && !before.over && !startOver ? await rooms.findRoom(before.code) : null
      if (before && old && old.host === me && old.order.length) {
        // The page was reloaded in the middle of a game, so carry on with the same phones.
        const { phase, round, goal, order, players, turn = '', song, result = null } = old
        room = { phase, round, goal, order, players, turn, song, result }
        code = before.code
        game = old.game
      } else {
        if (before) await rooms.closeRoom(before.code).catch(() => {})
        room = newRoom(settings.goal)
        ;({ code, game } = await rooms.openRoom(me, room))
        write(AGAIN_KEY, { code, opened: Date.now() })
      }
      songs = toSongs((await import('./songs.json')).default as SongRow[])
    } catch {
      notice('Kunde inte öppna spelet. Kolla internet och försök igen.')
      button.textContent = label
      opening = false
      return
    }
    opening = false
    const address = `${location.origin}/${code}`
    const qr = qrcode(0, 'M')
    qr.addData(address)
    qr.make()
    find('#qr').innerHTML = qr.createSvgTag({ cellSize: 8, margin: 0, scalable: true })
    find('#code').textContent = code
    stopWatching = [rooms.watchPlayers(code, game, onPlayers), rooms.watchAnswers(code, game, onAnswers)]
    if (room.phase === 'win' || winner(room)) win()
    else if (room.phase !== 'lobby') void nextRound(room.phase === 'play')
    else lobby()
  }

  async function end(): Promise<void> {
    stopWatching.forEach((stop) => stop())
    localStorage.removeItem(AGAIN_KEY)
    await rooms.closeRoom(code).catch(() => {})
    location.reload()
  }

  // ---- people
  function onPlayers(next: Map<string, rooms.Joined>): void {
    const before = room.order.join()
    const lostTurn = room.phase === 'play' && !next.has(room.turn)
    joined = next
    for (const id of room.order) if (!next.has(id)) room = removePlayer(room, id)
    for (const [id, { name }] of next) room = addPlayer(room, id, name)
    if (!room.order.length && room.phase !== 'lobby') return lobby()
    if (lostTurn) {
      music.stop()
      return void nextRound()
    }
    if (room.order.join() !== before) {
      const seated = new Set(before.split(','))
      const numbers = new Map(findAll('.player').map((player) => [player.dataset.player, player.querySelector('span')!.textContent]))
      const starred = new Map(findAll('.player').map((player) => [player.dataset.player, player.querySelector('em')!.textContent]))
      dock()
      for (const id of room.order) {
        // At the reveal a new point may already be on screen, but it isn't on the timeline yet.
        if (room.phase === 'reveal' && numbers.has(id)) {
          seat(id).querySelector('span')!.textContent = numbers.get(id)!
          seat(id).querySelector('em')!.textContent = starred.get(id)!
        }
        if (!seated.has(id)) seat(id).animate([{ transform: 'translateY(50px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 600, easing: 'cubic-bezier(.3,1.6,.5,1)' })
      }
      // While a song is loading, the phones hear about it when the song starts.
      if (room.phase !== 'play' || current) save()
    }
    // Any player can move the game on from their phone, but only from the step they were looking at.
    if ([...joined.values()].some((player) => player.press === rooms.step(room))) moveOn()
  }

  /** Every phone writes something with the round in it when a song starts, so one that hasn't is closed or asleep. */
  const isHere = (id: string) => !!joined.get(id)?.press.endsWith(`:${room.round}`)

  // ---- the timeline of the player whose turn it is, with the card where they have it on their phone right now
  function drawTrack(): void {
    const { cards } = room.players[room.turn]
    find('#track').innerHTML = `${cards.map((card) => `<div class="stop">${card.year}</div>`).join('')}<div id="card">?</div>`
    slot = firstSlot(cards)
    arrangeTrack()
  }
  function arrangeTrack(): void {
    const stops = findAll('.stop')
    const cell = Math.min(200, TRACK / (stops.length + 1))
    const at = (place: number) => `translateX(${(TRACK - cell * (stops.length + 1)) / 2 + cell * place}px)`
    find('#track').style.setProperty('--cell', `${cell}px`)
    stops.forEach((stop, i) => (stop.style.transform = at(i + (i >= slot ? 1 : 0))))
    find('#card').style.transform = at(slot)
    look = [stops.length ? (slot / stops.length) * 1.6 - 0.8 : 0, 1]
  }

  function onAnswers(next: Map<string, rooms.Answer>): void {
    const answer = next.get(room.turn)
    if (room.phase !== 'play' || !current || sure || answer?.round !== room.round) return
    said = { artist: answer.artist ?? '', title: answer.title ?? '' }
    placed = slot = answer.slot
    arrangeTrack()
    if (!answer.sure) return
    sure = true
    find('#waiting').textContent = `${room.players[room.turn].name} har gissat`
    later.do(showYear, 700)
  }

  // ---- songs
  function refill(needed: number): void {
    if (deck.length >= needed) return
    const used = new Set(room.order.flatMap((id) => room.players[id].cards.map((card) => card.title)))
    deck = draw(unplayed(allowed(songs, settings), read<string[]>(PLAYED_KEY, []), 40), 40).filter((song) => !used.has(song.title))
  }
  /** The song heard last is last in the list. */
  function remember(song: Song): void {
    write(PLAYED_KEY, [...read<string[]>(PLAYED_KEY, []).filter((key) => key !== songKey(song)), songKey(song)].slice(-5000))
  }

  /** Gets the next song ready while the last one is still being talked about. */
  async function prepare(): Promise<Ready> {
    for (let attempt = 0; attempt < 5; attempt++) {
      refill(1)
      const song = deck.shift()!
      try {
        const url = await findPreview(song)
        if (!url) continue
        const sound = await music.load(url)
        remember(song)
        return { song, sound }
      } catch {
        await new Promise((done) => setTimeout(done, 1000))
      }
    }
    throw new Error('No song could be loaded')
  }

  /** Everyone starts with one song on their timeline. It isn't played. */
  function firstCard(): Card[] {
    refill(2)
    const { year, title } = deck.pop()!
    return [{ year, title }]
  }

  // ---- the game
  async function startGame(): Promise<void> {
    if (!room.order.length) return notice('Minst en spelare behöver vara med.')
    notice('')
    deck = []
    // Someone at random begins, and then it goes round in the order people joined.
    const turn = room.order[Math.floor(Math.random() * room.order.length)]
    room = { ...room, goal: settings.goal, turn, players: Object.fromEntries(room.order.map((id) => [id, { ...room.players[id], cards: firstCard(), stars: 0 }])) }
    mood('wide')
    hit = 1.8
    await nextRound()
  }

  /**
   * Plays a new song for the next player, or for the same one again if the last song was dropped.
   * The round only ever goes up, also between games, so an old press or answer can't count again.
   */
  async function nextRound(sameTurn = false): Promise<void> {
    const mine = ++attempt
    const first = room.phase === 'lobby'
    current = null
    placed = null
    said = { artist: '', title: '' }
    sure = false
    timeStarted = 0
    room = settle(room)
    room = startRound(room, sameTurn && room.players[room.turn] ? room.turn : nextTurn(room, first ? () => true : isHere))
    setPhase('play')
    const { name } = room.players[room.turn]
    const text = first ? `${name} börjar` : `${whose(name)} tur`
    find('#question').textContent = text
    find('#question').style.fontSize = `${Math.min(172, 780 / (text.length * 0.54))}px`
    find('#waiting').textContent = ''
    show('m-play')
    dock()
    drawTrack()
    tv.classList.add('loading')
    later.do(() => notice('Låten laddar långsamt. Kolla internet, eller tryck på Byt låt.'), 7000)
    let song: Ready
    try {
      song = await (coming ?? prepare())
    } catch {
      if (mine !== attempt) return
      coming = null
      later.clear()
      notice('Kunde inte hämta låten. Kolla internet, så försöker spelet igen.')
      later.do(() => void nextRound(true), 4000)
      return
    }
    if (mine !== attempt) return
    current = song
    coming = null
    later.clear()
    tv.classList.remove('loading')
    notice('')
    save()
    music.play(current.sound)
    timeStarted = performance.now()
    find('#waiting').textContent = 'När kom låten? Gissa på mobilen.'
    later.do(() => mood('awake'), first ? 900 : 0)
    later.do(showYear, SECONDS * 1000)
  }

  function showYear(): void {
    if (room.phase !== 'play' || !current) return
    const { year, title, artist } = current.song
    const { turn } = room
    if (pauseRequested) paused = true
    pauseRequested = false
    room = reveal(room, { year, title, artist }, placed, said)
    const ok = room.result!.ok
    save()
    setPhase('reveal')
    music.keepPlaying()
    coming = prepare()
    coming.catch(() => {})
    mood('wide')
    look = [1, 0]
    shake = true
    find('#year').innerHTML = [...String(year)].map((digit) => `<i>${digit}</i>`).join('')
    find('#song').textContent = `${title}, ${artist}`
    const words = namedWords(room.result!)
    const gained = named(room.result) && stars(room, turn) > (room.players[turn].stars ?? 0)
    find('#named').textContent = words && `${words}${gained ? ' – en stjärna!' : ''}`
    find('#m-play').animate([0, -1.6, 1.6, -2, 2, -2.4, 2.4, 0].map((turn) => ({ transform: `rotate(${turn}deg)` })), { duration: 900 })

    later.do(() => {
      shake = false
      tv.classList.add('lit')
      show('m-reveal')
      findAll('#year i').forEach((digit, i) => digit.animate([{ transform: 'translateY(90px) scale(.4)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 650, delay: 380 + i * 110, fill: 'backwards', easing: 'cubic-bezier(.3,1.7,.5,1)' }))
    }, 900)
    later.do(() => {
      mood(ok ? 'joy' : 'sad')
      hit = 2
      if (ok) for (const x of [218, 1382]) effects.confetti(x, 330, 26, 1050)
      look = [0, 0]
    }, 1750)
    // The card turns over where the player put it. If that was wrong, it moves to where it belongs.
    later.do(() => {
      find('#card').textContent = String(year)
      find('#card').classList.add(ok ? 'right' : 'wrong')
      find('#card').animate([{ scale: '0 1' }, { scale: '1.18', offset: 0.6 }, { scale: '1' }], 420)
    }, 1500)
    if (!ok) later.do(() => {
      slot = rightSlot(room.players[turn]?.cards ?? [], year)
      if (room.players[turn]) arrangeTrack()
    }, 2300)
    // Then the scores take the place of the timeline.
    later.do(() => tv.classList.remove('track'), 3700)
    later.do(() => (ok ? flyTo(turn) : missed(turn)), 4000)
    if (gained) later.do(() => starTo(turn), 4300)
    // Without a guess the player may be gone, so then the game waits for someone to press the button.
    if (placed !== null && !paused) moveTimer = window.setTimeout(moveOn, NEXT_AFTER)
    if (paused) notice('Pausat. Tryck på Nästa låt, mellanslag eller Fortsätt.')
  }

  function missed(id: string): void {
    if (!room.players[id]) return
    seat(id).classList.remove('in')
    seat(id).animate([0, -14, 12, -9, 6, 0].map((x) => ({ transform: `translateX(${x}px)` })), 450)
  }

  /** The star is added to the score where the player's name is. */
  function starTo(id: string): void {
    if (!room.players[id]) return
    seat(id).querySelector('em')!.textContent = starsText(stars(room, id))
    seat(id).animate([{ transform: 'none' }, { transform: 'translateY(-26px) scale(1.2)', offset: 0.35 }, { transform: 'none' }], { duration: 620, easing: 'cubic-bezier(.3,1.4,.5,1)' })
  }

  /** A note flies from the year to everyone who was right, and their score goes up when it lands. */
  function flyTo(id: string): void {
    if (!room.players[id]) return
    const player = seat(id)
    const length = calm ? 1 : 700
    // From the middle of the year to the player's number, measured on the stage and not on the scaled screen.
    const stage = find('#stage').getBoundingClientRect()
    const number = player.querySelector('span')!.getBoundingClientRect()
    const x = ((number.x + number.width / 2 - stage.x) / stage.width) * 1600 - 800
    const y = ((number.y + number.height / 2 - stage.y) / stage.width) * 1600 - 416
    const note = document.createElement('div')
    note.className = 'flying'
    note.innerHTML = '<svg viewBox="0 0 40 44" width="34"><path d="M15 34V6l18-4v26" fill="none" stroke="var(--bg)" stroke-width="5"/><ellipse cx="10" cy="35" rx="8" ry="6.5" fill="var(--bg)"/><ellipse cx="28" cy="30" rx="8" ry="6.5" fill="var(--bg)"/></svg>'
    find('#stage').append(note)
    note.animate([
      { transform: 'scale(0)' },
      { transform: `translate(${x * 0.4}px,-130px) scale(1.25) rotate(${x < 0 ? -30 : 30}deg)`, offset: 0.4 },
      { transform: `translate(${x}px,${y}px) scale(.6)` },
    ], { duration: length, easing: 'ease-in-out', fill: 'forwards' })
    later.do(() => {
      note.remove()
      if (!room.players[id]) return
      seat(id).querySelector('span')!.textContent = String(score(room, id))
      seat(id).animate([{ transform: 'none' }, { transform: 'translateY(-34px) scale(1.25)', offset: 0.35 }, { transform: 'none' }], { duration: 620, easing: 'cubic-bezier(.3,1.4,.5,1)' })
    }, length)
  }

  function win(): void {
    room = settle(room)
    const best = winner(room)
    if (!best) return lobby()
    save()
    setPhase('win')
    mood('joy')
    music.keepPlaying()
    const text = room.players[best].name
    find('#winner').style.fontSize = `${Math.min(230, 700 / (Math.max(3, text.length) * 0.58))}px`
    find('#winner').innerHTML = [...text].map((letter, i) => `<i style="animation-delay:${-i * 0.18}s">${letter === ' ' ? '&nbsp;' : safe(letter)}</i>`).join('')
    find('#won').textContent = `vann med ${NUMBERS[room.goal]} låtar`
    show('m-win')
    dock()
    for (const x of [218, 1382]) effects.confetti(x, 330, 70, 1250)
  }

  function moveOn(): void {
    clearTimeout(moveTimer)
    moveTimer = 0
    paused = false
    pauseRequested = false
    notice('')
    if (room.phase === 'lobby') void startGame()
    else if (room.phase === 'play') showYear()
    else if (room.phase === 'reveal' && winner(room)) win()
    else if (room.phase === 'win') lobby()
    else void nextRound()
  }

  // ---- buttons, which hide when nobody touches the mouse
  let hide = 0
  // A tap counts too, because a touch screen has no pointer to move.
  tv.onpointermove = tv.onclick = () => {
    tv.classList.add('active')
    clearTimeout(hide)
    hide = window.setTimeout(() => tv.classList.remove('active'), 2500)
  }
  // Otherwise the button just clicked keeps them all on screen, and gets the next press of the space bar.
  find('#controls').addEventListener('click', (event) => {
    if (event.detail) (document.activeElement as HTMLElement).blur()
  })
  find('#open').onclick = () => void open()
  find('#open-new').onclick = () => void open(true)
  find('#to-phone').onclick = openPhone
  find('#next').onclick = moveOn
  function togglePause(): void {
    if (room.phase === 'play') {
      pauseRequested = !pauseRequested
      find('#pause').textContent = pauseRequested ? 'Ångra paus' : 'Paus'
      notice(pauseRequested ? 'Paus efter denna låt.' : '')
      return
    }
    if (room.phase === 'reveal') {
      paused = !paused
      clearTimeout(moveTimer)
      moveTimer = 0
      find('#pause').textContent = paused ? 'Fortsätt' : 'Paus'
      if (paused) notice('Pausat. Tryck på Nästa låt, mellanslag eller Fortsätt.')
      else {
        notice('')
        if (placed !== null) moveTimer = window.setTimeout(moveOn, NEXT_AFTER)
      }
    }
  }
  find('#pause').onclick = togglePause
  find('#skip').onclick = () => {
    if (room.phase !== 'play') return
    music.stop()
    coming = null
    void nextRound(true)
  }
  find('#full').onclick = () => void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen())
  find('#end').onclick = () => {
    if (confirm('Avsluta spelet för alla?')) void end()
  }
  document.onkeydown = (event) => {
    if (event.key.toLowerCase() === 'p' && event.target === document.body && code) {
      event.preventDefault()
      togglePause()
    }
    if ((event.key === ' ' || event.key === 'Enter') && event.target === document.body && code) {
      event.preventDefault()
      moveOn()
    }
  }

  // Someone whose phone is gone can be taken out by clicking their name.
  find('#dock').onclick = (event) => {
    const id = (event.target as Element).closest<HTMLElement>('.player')?.dataset.player
    if (id && confirm(`Ta bort ${room.players[id].name} från spelet?`)) void rooms.leave(code, id).catch(() => {})
  }

  // ---- settings
  const dialog = find<HTMLDialogElement>('#settings')
  const form = dialog.querySelector('form')!
  const showAmount = () => (find('#amount').textContent = `${allowed(songs, settings).length} låtar att spela med`)
  find('#settings-open').onclick = () => {
    form.swedish.value = settings.swedish
    form.from.value = String(settings.from)
    form.goal.value = String(settings.goal)
    showAmount()
    dialog.showModal()
  }
  form.onchange = () => {
    settings = { swedish: form.swedish.value, from: Number(form.from.value), goal: Number(form.goal.value) }
    write(SETTINGS_KEY, settings)
    showAmount()
    deck = []
    coming = null
  }

  const fit = () => (find('#stage').style.transform = `translate(-50%,-50%) scale(${Math.min(innerWidth / 1600, innerHeight / 900)})`)
  addEventListener('resize', fit)
  fit()
  setPhase('closed')
  const last = lastGame()
  if (last && !last.over) {
    find('#open').textContent = 'Fortsätt spelet'
    find('#open-new').hidden = false
  }
  requestAnimationFrame(frame)
  // Lets the test game answer right on purpose. Not part of the published app.
  if (import.meta.env.DEV) Object.assign(window, { songNow: () => current?.song, turnNow: () => room.players[room.turn]?.name, listen: music.listen })
}
