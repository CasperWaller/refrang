/** The shared screen: opens the room, plays the songs, and shows the year and the scores. */

import qrcode from 'qrcode-generator'
import { findPreview } from './apple'
import { allowed, DEFAULTS, draw, songKey, toSongs, unplayed, type Settings, type Song, type SongRow } from './deck'
import { calm, find, findAll, Later, LOGO, safe, stayAwake } from './dom'
import { Effects } from './effects'
import { signIn } from './firebase'
import { addPlayer, names, newRoom, removePlayer, reveal, score, SECONDS, settle, startRound, winners, type Room } from './game'
import * as music from './music'
import * as rooms from './rooms'
import { pose, speaker, type Mood } from './speaker'

/** Time for the last answers to arrive once the time is up. */
const GRACE = 1500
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
    <section class="message on" id="m-closed"><h1>Refräng</h1><p>Hör låten. Placera den rätt i tiden.</p><button class="big" id="open">Öppna ett spel</button><button class="quiet" id="to-phone">Gå med i ett spel</button></section>
    <section class="message" id="m-lobby"><p>Skanna, eller gå in på <b>${safe(location.host)}</b></p><div id="join"><div id="qr"></div><div id="code"></div></div></section>
    <section class="message" id="m-play"><h1 id="question"></h1><div id="bar"><i></i></div><p id="waiting"></p></section>
    <section class="message" id="m-reveal"><div id="year"></div><div id="song"></div></section>
    <section class="message" id="m-win"><div id="winner"></div><p id="won"></p></section>
    <div id="dock"></div><canvas id="effects" width="1600" height="900"></canvas>
  </div>
  <div id="controls"><button id="next"></button><button id="skip">Byt låt</button><button id="settings-open">Inställningar</button><button id="full">Helskärm</button><button id="end">Avsluta</button></div>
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
  let answers: Record<string, number> = {}
  /** Phones that didn't even answer when the time ran out: closed, or joined twice. Nobody waits for them. */
  const away = new Set<string>()
  let coming: Promise<Ready> | null = null
  let current: Ready | null = null
  let busy = false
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
      findAll('.player.in b').forEach((name) => name.animate([{ transform: 'none' }, { transform: 'translateY(-7px)', offset: 0.35 }, { transform: 'none' }], 260))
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

  function setPhase(phase: Room['phase'] | 'closed'): void {
    later.clear()
    findAll('.flying').forEach((note) => note.remove())
    shake = false
    tv.dataset.phase = phase
    tv.classList.remove('lit')
    find('#next').textContent = { closed: '', lobby: 'Starta spelet', play: 'Visa året', reveal: winners(room).length ? 'Visa vinnaren' : 'Nästa låt', win: 'Spela igen' }[phase]
  }

  function dock(): void {
    const longest = Math.max(4, ...room.order.map((id) => room.players[id].name.length))
    const size = Math.min(40, 1432 / Math.max(1, room.order.length) / (longest * 0.62))
    find('#dock').style.setProperty('--name', `${size}px`)
    find('#dock').innerHTML = room.order.map((id) => `<div class="player" data-player="${safe(id)}"><b>${safe(room.players[id].name)}</b><span>${room.phase === 'lobby' ? '' : room.players[id].cards.length}</span></div>`).join('')
  }

  function lobby(): void {
    room = { ...room, phase: 'lobby', goal: settings.goal, song: null, results: {}, closing: false, players: Object.fromEntries(room.order.map((id) => [id, { ...room.players[id], cards: [] }])) }
    music.stop()
    effects.clear()
    current = null
    look = [0, 0]
    setPhase('lobby')
    mood('sleep')
    show('m-lobby')
    dock()
    findAll('.player').forEach((player) => player.classList.add('in'))
    save()
  }

  // ---- saving to the phones
  const save = () =>
    void rooms.saveRoom(code, room).then(() => notice(''), () => notice('Ingen kontakt med internet. Spelet fortsätter när den är tillbaka.'))

  async function open(): Promise<void> {
    if (busy) return
    busy = true
    music.unlock()
    stayAwake()
    notice('')
    find('#open').textContent = 'Öppnar …'
    try {
      const me = await signIn()
      const before = read<{ code: string } | null>(AGAIN_KEY, null)
      const old = before && (await rooms.findRoom(before.code))
      if (before && old && old.host === me && old.order.length) {
        // The page was reloaded in the middle of a game, so carry on with the same phones.
        const { phase, round, goal, order, players, song, results, closing } = old
        room = { phase, round, goal, order, players, song, results, closing }
        code = before.code
        game = old.game
      } else {
        room = newRoom(settings.goal)
        ;({ code, game } = await rooms.openRoom(me, room))
        write(AGAIN_KEY, { code })
      }
      songs = toSongs((await import('./songs.json')).default as SongRow[])
    } catch {
      notice('Kunde inte öppna spelet. Kolla internet och försök igen.')
      find('#open').textContent = 'Öppna ett spel'
      busy = false
      return
    }
    busy = false
    const address = `${location.origin}/${code}`
    const qr = qrcode(0, 'M')
    qr.addData(address)
    qr.make()
    find('#qr').innerHTML = qr.createSvgTag({ cellSize: 8, margin: 0, scalable: true })
    find('#code').textContent = code
    stopWatching = [rooms.watchPlayers(code, game, onPlayers), rooms.watchAnswers(code, game, onAnswers)]
    if (room.phase === 'win' || winners(room).length) win()
    else if (room.phase !== 'lobby') void nextRound()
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
    joined = next
    for (const id of room.order) if (!next.has(id)) {
      room = removePlayer(room, id)
      delete answers[id]
      away.delete(id)
    }
    for (const [id, { name }] of next) room = addPlayer(room, id, name, room.phase === 'lobby' ? [] : firstCards(1)[0])
    if (room.order.join() !== before) {
      const seated = new Set(before.split(','))
      const answered = new Set(findAll('.player.in').map((player) => player.dataset.player))
      dock()
      for (const id of room.order) {
        if (room.phase === 'lobby' || answered.has(id)) seat(id).classList.add('in')
        if (!seated.has(id)) seat(id).animate([{ transform: 'translateY(50px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 600, easing: 'cubic-bezier(.3,1.6,.5,1)' })
      }
      save()
      if (room.phase === 'play') checkAnswers()
    }
    if (room.phase === 'play') for (const [id, player] of joined) if (player.press === rooms.here(room.round) && away.delete(id)) showWaiting()
    // Any player can move the game on from their phone, but only from the step they were looking at.
    if ([...joined.values()].some((player) => player.press === rooms.step(room))) moveOn()
  }

  /** The time isn't up, but nobody is left to wait for. */
  const allDone = () => !!current && Object.keys(answers).length > 0 && !waitingFor().length
  const waitingFor = () => room.order.filter((id) => !(id in answers) && !away.has(id))

  function showWaiting(): void {
    const done = Object.keys(answers).length
    const left = waitingFor()
    find('#waiting').textContent = !current || !left.length ? '' : !done ? 'Gissa på mobilen' : left.length > 2 ? `${done} av ${done + left.length} har gissat` : `Väntar på ${names(left.map((id) => room.players[id].name))}`
  }

  function onAnswers(next: Map<string, { round: number; slot: number }>): void {
    if (room.phase !== 'play') return
    for (const [id, { round, slot }] of next) {
      if (round !== room.round || !room.players[id] || id in answers) continue
      answers[id] = slot
      away.delete(id)
      seat(id).classList.add('in')
      look = [room.order.indexOf(id) < room.order.length / 2 ? -0.3 : 0.9, 1]
      later.do(() => (look = [0.8, 0.1]), 900)
    }
    checkAnswers()
  }
  function checkAnswers(): void {
    showWaiting()
    // Checked again when the pause is over, because a phone may come back in the meantime.
    if (allDone()) later.do(() => allDone() && showYear(), 500)
  }

  // ---- songs
  function refill(): void {
    if (deck.length > 5) return
    const list = allowed(songs, settings)
    const played = new Set(read<string[]>(PLAYED_KEY, []))
    const used = new Set(room.order.flatMap((id) => room.players[id].cards.map((card) => card.title)))
    deck = draw(unplayed(list, played, 40), 40).filter((song) => !used.has(song.title))
  }
  function remember(song: Song): void {
    write(PLAYED_KEY, [...new Set([...read<string[]>(PLAYED_KEY, []), songKey(song)])].slice(-5000))
  }

  /** Gets the next song ready while the last one is still being talked about. */
  async function prepare(): Promise<Ready> {
    for (let attempt = 0; attempt < 6; attempt++) {
      refill()
      const song = deck.shift()!
      try {
        const url = await findPreview(song)
        if (url) return { song, sound: await music.load(url) }
      } catch {
        await new Promise((done) => setTimeout(done, 1000))
      }
    }
    throw new Error('No song could be loaded')
  }

  /** Everyone starts with one song each on their timeline. */
  function firstCards(count: number): { year: number; title: string }[][] {
    refill()
    return deck.splice(-count).map(({ year, title }) => [{ year, title }])
  }

  // ---- the game
  async function startGame(): Promise<void> {
    if (!room.order.length) return notice('Minst en spelare behöver vara med.')
    notice('')
    deck = []
    const cards = firstCards(room.order.length)
    room = { ...room, goal: settings.goal, players: Object.fromEntries(room.order.map((id, i) => [id, { ...room.players[id], cards: cards[i] }])) }
    mood('wide')
    hit = 1.8
    await nextRound('Nu kör vi!')
  }

  /** The round only ever goes up, also between games, so an old press or answer can't count again. */
  async function nextRound(title = 'Ny låt …'): Promise<void> {
    if (busy) return
    busy = true
    current = null
    answers = {}
    timeStarted = 0
    room = startRound(settle(room))
    setPhase('play')
    find('#question').textContent = title
    showWaiting()
    show('m-play')
    dock()
    try {
      current = await (coming ?? prepare())
    } catch {
      busy = false
      coming = null
      notice('Kunde inte hämta låten. Kolla internet, så försöker spelet igen.')
      later.do(() => void nextRound(title), 4000)
      return
    }
    coming = null
    busy = false
    notice('')
    save()
    music.play(current.sound)
    remember(current.song)
    timeStarted = performance.now()
    find('#question').textContent = 'Vilket år?'
    look = [0.8, 0.1]
    later.do(() => mood('awake'), room.round === 1 ? 900 : 0)
    later.do(() => {
      room = { ...room, closing: true }
      save()
      later.do(showYear, GRACE)
    }, SECONDS * 1000)
    checkAnswers()
  }

  function showYear(): void {
    if (room.phase !== 'play' || !current) return
    const { year, title, artist } = current.song
    if (room.closing) waitingFor().forEach((id) => away.add(id))
    room = reveal(room, { year, title, artist }, answers)
    save()
    setPhase('reveal')
    music.keepPlaying()
    coming = prepare()
    coming.catch(() => {})
    mood('wide')
    look = [1, 0]
    shake = true
    findAll('.player').forEach((player) => player.classList.add('in'))
    find('#year').innerHTML = [...String(year)].map((digit) => `<i>${digit}</i>`).join('')
    find('#song').textContent = `${title}, ${artist}`
    find('#m-play').animate([0, -1.6, 1.6, -2, 2, -2.4, 2.4, 0].map((turn) => ({ transform: `rotate(${turn}deg)` })), { duration: 900 })

    later.do(() => {
      shake = false
      tv.classList.add('lit')
      show('m-reveal')
      findAll('#year i').forEach((digit, i) => digit.animate([{ transform: 'translateY(90px) scale(.4)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 650, delay: 380 + i * 110, fill: 'backwards', easing: 'cubic-bezier(.3,1.7,.5,1)' }))
    }, 900)
    later.do(() => {
      const right = room.order.filter((id) => room.results[id]?.ok).length
      mood(right ? 'joy' : 'sad')
      hit = 2
      if (right) for (const x of [218, 1382]) effects.confetti(x, 330, 12 + right * 12, 1050)
      look = [0, 0]
    }, 1750)
    room.order.forEach((id, i) => later.do(() => (room.results[id]?.ok ? flyTo(id) : missed(id)), 2350 + i * 190))
  }

  function missed(id: string): void {
    if (!room.players[id]) return
    seat(id).classList.remove('in')
    seat(id).animate([0, -14, 12, -9, 6, 0].map((x) => ({ transform: `translateX(${x}px)` })), 450)
  }

  /** A note flies from the year to everyone who was right, and their score goes up when it lands. */
  function flyTo(id: string): void {
    if (!room.players[id]) return
    const player = seat(id)
    const length = calm ? 1 : 700
    const x = 84 + player.offsetLeft + player.offsetWidth / 2 - 800
    const note = document.createElement('div')
    note.className = 'flying'
    note.innerHTML = '<svg viewBox="0 0 40 44" width="34"><path d="M15 34V6l18-4v26" fill="none" stroke="var(--bg)" stroke-width="5"/><ellipse cx="10" cy="35" rx="8" ry="6.5" fill="var(--bg)"/><ellipse cx="28" cy="30" rx="8" ry="6.5" fill="var(--bg)"/></svg>'
    find('#stage').append(note)
    note.animate([
      { transform: 'scale(0)' },
      { transform: `translate(${x * 0.4}px,-130px) scale(1.25) rotate(${x < 0 ? -30 : 30}deg)`, offset: 0.4 },
      { transform: `translate(${x}px,384px) scale(.6)` },
    ], { duration: length, easing: 'ease-in-out', fill: 'forwards' })
    later.do(() => {
      note.remove()
      player.querySelector('span')!.textContent = String(score(room, id))
      player.animate([{ transform: 'none' }, { transform: 'translateY(-34px) scale(1.25)', offset: 0.35 }, { transform: 'none' }], { duration: 620, easing: 'cubic-bezier(.3,1.4,.5,1)' })
    }, length)
  }

  function win(): void {
    room = settle(room)
    save()
    setPhase('win')
    mood('joy')
    music.keepPlaying()
    const best = winners(room)
    const text = names(best.map((id) => room.players[id].name))
    find('#winner').style.fontSize = `${Math.min(230, 700 / (Math.max(3, text.length) * 0.58))}px`
    find('#winner').innerHTML = [...text].map((letter, i) => `<i style="animation-delay:${-i * 0.18}s">${letter === ' ' ? '&nbsp;' : safe(letter)}</i>`).join('')
    find('#won').textContent = `vann med ${NUMBERS[room.goal]} låtar`
    show('m-win')
    dock()
    best.forEach((id) => seat(id).classList.add('in'))
    for (const x of [218, 1382]) effects.confetti(x, 330, 70, 1250)
  }

  function moveOn(): void {
    if (busy) return
    if (room.phase === 'lobby') void startGame()
    else if (room.phase === 'play' && current) showYear()
    else if (room.phase === 'reveal' && winners(room).length) win()
    else if (room.phase === 'win') lobby()
    else void nextRound()
  }

  // ---- buttons, which hide when nobody touches the mouse
  let hide = 0
  tv.onpointermove = () => {
    tv.classList.add('active')
    clearTimeout(hide)
    hide = window.setTimeout(() => tv.classList.remove('active'), 2500)
  }
  find('#open').onclick = () => void open()
  find('#to-phone').onclick = openPhone
  find('#next').onclick = moveOn
  find('#skip').onclick = () => {
    if (room.phase !== 'play' || busy) return
    music.stop()
    void nextRound()
  }
  find('#full').onclick = () => void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen())
  find('#end').onclick = () => {
    if (confirm('Avsluta spelet för alla?')) void end()
  }
  document.onkeydown = (event) => {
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
  if (read(AGAIN_KEY, null)) find('#open').textContent = 'Fortsätt spelet'
  requestAnimationFrame(frame)
  // Lets the test game answer right on purpose. Not part of the published app.
  if (import.meta.env.DEV) Object.assign(window, { songNow: () => current?.song, listen: music.listen })
}
