/** The player's own screen: join with the code, and put each song in the right place on your timeline. */

import { calm, find, findAll, Later, LOGO, safe, stayAwake } from './dom'
import { signIn } from './firebase'
import { guess, MAX_NAME, MAX_PLAYERS, names, place, rightSlot, score, SECONDS, winners, type Card } from './game'
import * as rooms from './rooms'
import { pose, speaker } from './speaker'

const ME_KEY = 'refrang.me'
const PLACES = ['Du vann!', 'Du kom tvåa', 'Du kom trea', 'Du kom fyra', 'Du kom femma', 'Du kom sexa', 'Du kom sjua', 'Du kom åtta', 'Du kom nia', 'Du kom tia']

export function startPhone(app: HTMLElement, linkCode: string, openScreen: () => void): void {
  let saved: { name?: string; code?: string } = {}
  try {
    saved = JSON.parse(localStorage.getItem(ME_KEY) ?? '{}')
  } catch {
    // An unreadable name just means typing it again.
  }
  app.innerHTML = `
  <main id="phone" data-view="join">
    <form class="view" id="v-join"><div class="mark">${LOGO}</div><h1>Gå med i spelet</h1>
      <label>Kod på skärmen<input id="in-code" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" autocomplete="off" required value="${safe(linkCode || saved.code || '')}"></label>
      <label>Ditt namn<input id="in-name" maxlength="${MAX_NAME}" autocomplete="given-name" autocapitalize="words" required value="${safe(saved.name ?? '')}"></label>
      <p id="problem" role="alert"></p><button class="cta">Gå med</button><button type="button" class="quiet" id="to-screen">Öppna ett spel på den här skärmen</button></form>
    <section class="view" id="v-wait">${speaker('p-wait', 'sleep')}<h1 id="hello"></h1><p id="others"></p><button class="cta" id="start">Starta spelet</button><button class="quiet" id="leave">Lämna spelet</button></section>
    <section class="view" id="v-play"><h1 id="head" aria-live="polite"></h1><p id="hint"></p><div id="left"><i></i></div><div id="area"><div id="line"></div><button class="cta" id="lock"></button></div></section>
    <section class="view" id="v-win">${speaker('p-win', 'joy', 'b')}<h1 id="placed"></h1><p id="total"></p><button class="cta" id="again">Spela igen</button></section>
    <div id="flash"></div>
  </main>`

  const phone = find('#phone')
  const line = find('#line')
  const later = new Later()
  let me = ''
  let code = ''
  let room: rooms.SharedRoom | null = null
  let stopWatching = () => {}
  let cards: Card[] = []
  let slot = 0
  let locked = false
  /** The round and phase on screen now, so the same news twice changes nothing. */
  let showing = ''
  let rowHeight = 84
  /** Guesses made so far. The explanation goes away once you know how it works. */
  let guesses = 0
  let moved = false
  /** The last round this phone saw. If it missed the start of a song, it can't know how much time is left. */
  let seen = -1
  let late = false
  let clock: Animation | null = null

  const view = (name: 'join' | 'wait' | 'play' | 'win'): void => {
    phone.dataset.view = name
  }
  const problem = (text: string): void => {
    find('#problem').textContent = text
  }

  // ---- joining
  async function join(event: Event): Promise<void> {
    event.preventDefault()
    const name = find<HTMLInputElement>('#in-name').value.trim()
    const wanted = find<HTMLInputElement>('#in-code').value.trim()
    if (!name) return problem('Skriv ditt namn.')
    problem('')
    const button = find<HTMLButtonElement>('#v-join .cta')
    button.disabled = true
    try {
      me = await signIn()
      const found = await rooms.findRoom(wanted)
      if (!found) return problem(`Det finns inget spel med koden ${wanted}. Kolla koden på skärmen.`)
      if (found.order.length >= MAX_PLAYERS && !found.players[me]) return problem(`Spelet är fullt. Det går att vara ${MAX_PLAYERS} spelare.`)
      await rooms.join(wanted, found.game, me, name)
      localStorage.setItem(ME_KEY, JSON.stringify({ name, code: wanted }))
      enter(wanted, found.game)
    } catch {
      problem('Ingen kontakt med spelet. Kolla internet och försök igen.')
    } finally {
      button.disabled = false
    }
  }

  function enter(joined: string, game: string): void {
    code = joined
    showing = ''
    stayAwake()
    history.replaceState(null, '', `/${code}`)
    let seated = false
    stopWatching()
    stopWatching = rooms.watchRoom(code, (next) => {
      if (!next || next.game !== game || (seated && !next.players[me])) return exit(next?.game === game ? 'Du är inte med i spelet längre.' : 'Spelet är avslutat.')
      room = next
      seated ||= !!next.players[me]
      onRoom()
    })
  }

  function exit(why: string): void {
    stopWatching()
    later.clear()
    room = null
    find('#flash').className = ''
    problem(why)
    view('join')
  }

  /** After a reload, go straight back into the game you were in. */
  async function comeBack(): Promise<void> {
    if (!saved.code || (linkCode && linkCode !== saved.code)) return
    me = await signIn()
    const found = await rooms.findRoom(saved.code)
    if (found?.players[me]) enter(saved.code, found.game)
  }

  // ---- news from the big screen
  function onRoom(): void {
    if (!room) return
    const mine = room.players[me]
    if (!mine) {
      find('#hello').textContent = 'Snart är du med'
      find('#others').textContent = ''
      return view('wait')
    }
    const step = rooms.step(room)
    const isNews = step !== showing
    if (isNews) late = room.round - seen > 1 || !showing
    seen = room.round
    showing = step
    if (room.phase === 'lobby') lobby(mine.name)
    else if (room.phase === 'play') {
      if (isNews) void newSong(mine.cards)
      else if (room.closing) void lockIn()
    } else if (room.phase === 'reveal') {
      if (isNews) showResult(mine.cards)
    } else if (isNews) finish()
  }

  function lobby(name: string): void {
    later.clear()
    find('#flash').className = ''
    const others = room!.order.filter((id) => id !== me).map((id) => room!.players[id].name)
    find('#hello').textContent = `Hej ${name}!`
    find('#others').textContent = others.length ? `${names(others)} är med. Väck högtalarna när alla är redo.` : 'Du är först. Vänta in de andra, och väck sedan högtalarna.'
    ready('#start', 'Starta spelet')
    view('wait')
  }

  async function newSong(mine: Card[]): Promise<void> {
    later.clear()
    find('#flash').className = ''
    cards = mine
    locked = false
    slot = Math.floor(cards.length / 2)
    find('#head').textContent = 'När kom låten?'
    find('#hint').textContent = guesses < 3 ? 'Dra den blå rutan dit du tror, och tryck på Gissa.' : ''
    ready('#lock', '')
    view('play')
    drawLine()
    if (!moved) find('#mine').animate([0, -14, 14, -8, 8, 0].map((y) => ({ translate: `0 ${y}px` })), { duration: 1300, delay: 500, iterations: 2, easing: 'ease-in-out' })
    startClock()
    void rooms.sayHere(code, me, room!.round).catch(() => {})
    // Only matters after a reload: an answer that's already sent can't be changed.
    const { game, round } = room!
    const sent = await rooms.myAnswer(code, game, me, round).catch(() => null)
    if (sent !== null && room?.round === round && room.phase === 'play' && !locked) {
      slot = sent
      arrange()
      showLocked()
    }
  }

  async function lockIn(): Promise<void> {
    if (locked || !room) return
    showLocked()
    guesses++
    const { game, round } = room
    navigator.vibrate?.(15)
    try {
      await rooms.answer(code, game, me, round, slot)
    } catch {
      if (room?.phase !== 'play' || room.round !== round) return
      locked = false
      line.classList.remove('locked')
      find('#head').textContent = 'Gissningen kom inte fram'
      ready('#lock', 'Försök igen')
    }
  }
  function showLocked(): void {
    locked = true
    line.classList.add('locked')
    clock?.pause()
    find('#head').textContent = 'Du har gissat'
    find('#hint').textContent = ''
    wait('#lock', room!.order.length > 1 ? 'Väntar på de andra' : 'Nu kommer året')
  }

  function showResult(mine: Card[]): void {
    later.clear()
    const song = room!.song!
    const result = room!.results[me] ?? { slot: null, ok: false }
    // Joined just now, or reloaded in the middle of the reveal: there's no line on screen yet.
    if (phone.dataset.view !== 'play' || !findAll('#line .row').length) {
      cards = mine
      slot = result.slot ?? rightSlot(cards, song.year)
      view('play')
      drawLine()
    }
    locked = true
    stopClock()
    find('#hint').textContent = ''
    line.classList.add('locked')
    find('#head').textContent = ''
    wait('#lock', 'Nu kommer året')
    later.do(() => {
      const flash = find('#flash')
      flash.innerHTML = `${speaker('p-flash', result.ok ? 'joy' : 'sad')}<b>${result.ok ? 'Rätt!' : result.slot === null ? 'För sent!' : 'Aj då!'}</b><span>${result.ok ? 'Låten är din' : `Det var ${song.year}`}</span>`
      flash.className = result.ok ? 'on' : 'on wrong'
      navigator.vibrate?.(result.ok ? [30, 50, 30] : 90)
      const card = find('#mine')
      card.classList.add('done')
      card.querySelector('b')!.textContent = String(song.year)
      card.querySelector('span')!.textContent = song.title
      slot = rightSlot(cards, song.year)
      arrange()
      find('#head').textContent = result.ok ? 'Rätt!' : 'Den låg här'
    }, calm ? 200 : 1650)
    later.do(() => (find('#flash').className = result.ok ? '' : 'wrong'), 3500)
    later.do(() => ready('#lock', winners(room!).length ? 'Visa vinnaren' : 'Nästa låt'), 3800)
  }

  function finish(): void {
    later.clear()
    find('#flash').className = ''
    const total = score(room!, me)
    const position = place(room!, me)
    find('#placed').textContent = PLACES[position - 1]
    find('#total').textContent = `Du har ${total} ${total === 1 ? 'låt' : 'låtar'} på din tidslinje.`
    find('#p-win').dataset.mood = position <= 3 ? 'joy' : 'awake'
    ready('#again', 'Spela igen')
    view('win')
  }

  // ---- buttons that move the game on for everyone
  function ready(button: string, text: string): void {
    find<HTMLButtonElement>(button).disabled = false
    find(button).textContent = text
  }
  function wait(button: string, text: string): void {
    find<HTMLButtonElement>(button).disabled = true
    find(button).textContent = text
  }
  function moveOn(button: string): void {
    if (!room) return
    const before = find(button).textContent!
    wait(button, 'Ett ögonblick …')
    rooms.press(code, me, room).catch(() => ready(button, before))
  }

  // ---- the time left. Only shown when the phone was there from the start of the song.
  function startClock(): void {
    stopClock()
    if (late) return
    find('#left').classList.add('on')
    clock = find('#left i').animate([{ transform: 'none' }, { transform: 'scaleX(0)' }], { duration: SECONDS * 1000, fill: 'forwards' })
  }
  function stopClock(): void {
    clock?.cancel()
    clock = null
    find('#left').classList.remove('on')
  }

  // ---- the timeline
  function drawLine(): void {
    // The button sits right under the timeline, so there's room for both without scrolling.
    const space = find('#area').clientHeight - find('#lock').offsetHeight - 20
    rowHeight = Math.min(84, Math.floor(space / (cards.length + 1)))
    line.className = ''
    line.style.height = `${rowHeight * (cards.length + 1)}px`
    line.style.setProperty('--row', `${rowHeight}px`)
    line.innerHTML = cards.map((card, i) => `<button class="row" data-row="${i}"><b>${card.year}</b><span>${safe(card.title)}</span></button>`).join('')
      + '<button id="mine" aria-label="Låten som spelas. Flytta med piltangenterna"><b></b><span></span><svg viewBox="0 0 24 36" aria-hidden="true"><path d="M4 13l8-9 8 9M4 23l8 9 8-9" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/></svg></button>'
    findAll('.row').forEach((row, i) => (row.onclick = () => {
      if (!locked) moveTo(i < slot ? i : i + 1)
    }))
    const card = find('#mine')
    let from = 0
    let start = 0
    card.onpointerdown = (event) => {
      if (locked) return
      card.setPointerCapture(event.pointerId)
      from = event.clientY
      start = slot * rowHeight
      card.classList.add('drag')
    }
    card.onpointermove = (event) => {
      if (!card.classList.contains('drag')) return
      const y = Math.max(-10, Math.min(cards.length * rowHeight + 10, start + event.clientY - from))
      card.style.transform = `translateY(${y + 4}px)`
      const over = Math.max(0, Math.min(cards.length, Math.round(y / rowHeight)))
      if (over !== slot && !locked) {
        slot = over
        moved = true
        arrange(true)
        navigator.vibrate?.(8)
      }
    }
    card.onpointerup = card.onpointercancel = () => {
      card.classList.remove('drag')
      arrange()
    }
    card.onkeydown = (event) => {
      const by = { ArrowUp: -1, ArrowDown: 1 }[event.key]
      if (!by || locked) return
      event.preventDefault()
      moveTo(slot + by)
    }
    arrange()
  }
  function moveTo(next: number): void {
    slot = Math.max(0, Math.min(cards.length, next))
    moved = true
    arrange()
  }
  function arrange(dragging = false): void {
    findAll('.row').forEach((row, i) => (row.style.transform = `translateY(${(i + (i >= slot ? 1 : 0)) * rowHeight}px)`))
    if (!dragging) find('#mine').style.transform = `translateY(${slot * rowHeight + 4}px)`
    if (locked) return
    // The card and the button both say what you're about to guess.
    const words = guess(cards, slot)
    find('#mine b').textContent = words[0].toUpperCase() + words.slice(1)
    find('#lock').textContent = `Gissa ${words}`
  }
  addEventListener('resize', () => {
    // The answer may be on its way, or already shown, so the line is only rebuilt while it's being used.
    if (phone.dataset.view === 'play' && !locked) drawLine()
  })

  // ---- the speakers breathe while you wait, and dance at the end
  function frame(now: number): void {
    const which = phone.dataset.view
    if (which === 'wait') pose(find('#p-wait'), { beat: 0, now, side: 0, look: [0, 0], doing: 'rest', shake: false })
    if (which === 'win') pose(find('#p-win'), { beat: 0.5 + 0.5 * Math.sin(now / 85), now, side: 1, look: [0, 0], doing: 'dance', shake: false })
    if (calm) setTimeout(() => frame(performance.now()), 300)
    else requestAnimationFrame(frame)
  }

  find<HTMLFormElement>('#v-join').onsubmit = (event) => void join(event)
  find('#to-screen').onclick = openScreen
  find('#start').onclick = () => moveOn('#start')
  find('#again').onclick = () => moveOn('#again')
  find('#lock').onclick = () => (room?.phase === 'play' ? void lockIn() : moveOn('#lock'))
  find('#leave').onclick = () => {
    void rooms.leave(code, me).catch(() => {})
    exit('')
  }
  requestAnimationFrame(frame)
  void comeBack().catch(() => {})
}
