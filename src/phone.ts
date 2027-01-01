/** The player's own screen: join with the code, and put each song in the right place on your timeline. */

import { calm, find, findAll, Later, LOGO, NO_CONTACT, safe, stayAwake, watchContact } from './dom'
import { signIn } from './firebase'
import { firstSlot, guess, MAX_NAME, MAX_PLAYERS, MAX_STARS, named, namedWords, names, nextTurn, place, rightSlot, score, SECONDS, stars, whose, winner, type Card } from './game'
import * as rooms from './rooms'
import { pose, speaker } from './speaker'

const ME_KEY = 'refrang.me'
/** What was typed for the artist and the title, so a reload doesn't lose it. */
const SAID_KEY = 'refrang.said'
const STARTED = 'Spelet har redan börjat. Du kan gå med när nästa spel börjar.'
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
      <label>Kod på skärmen<input id="in-code" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" autocomplete="off" required value="${safe(linkCode)}"></label>
      <label>Ditt namn<input id="in-name" maxlength="${MAX_NAME}" autocomplete="given-name" autocapitalize="words" required value="${safe(saved.name ?? '')}"></label>
      <p id="problem" role="alert"></p><button class="cta">Gå med</button><button type="button" class="quiet" id="to-screen">Öppna ett spel på den här skärmen</button></form>
    <section class="view" id="v-wait">${speaker('p-wait', 'sleep')}<h1 id="hello"></h1><p id="others"></p><button class="cta" id="start">Starta spelet</button><button class="quiet" data-leave>Lämna spelet</button></section>
    <section class="view" id="v-play"><button class="quiet corner" data-leave>Lämna</button><h1 id="head" aria-live="polite"></h1><p id="hint"></p><p id="named"></p><p id="stars" aria-live="polite"></p><div id="left"><i></i></div>
      <div id="said"><input id="in-artist" placeholder="Artist" maxlength="60" autocomplete="off" autocapitalize="words" enterkeyhint="next" aria-label="Artist, om du vet"><input id="in-title" placeholder="Låt" maxlength="60" autocomplete="off" autocapitalize="words" enterkeyhint="done" aria-label="Låt, om du vet"></div><div id="area"><div id="line"></div><button class="cta" id="lock"></button></div></section>
    <section class="view" id="v-win">${speaker('p-win', 'joy', 'b')}<h1 id="placed"></h1><p id="total"></p><button class="cta" id="again">Spela igen</button><button class="quiet" data-leave>Lämna spelet</button></section>
    <div id="flash"></div><div id="notice" role="status"></div>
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
  /** The last round this phone told the big screen that it's there. */
  let saidHere = -1
  let sharing = 0
  /** The last round this phone saw. If it missed the start of a song, it can't know how much time is left. */
  let seen = -1
  let late = false
  let clock: Animation | null = null
  /** Whether the card has been moved in this turn. Until it has, the phone doesn't tell the big screen anything. */
  let moving = false
  const artistField = find<HTMLInputElement>('#in-artist')
  const titleField = find<HTMLInputElement>('#in-title')
  /** What's written for the artist and the title, left out if empty. */
  const typed = (): { artist?: string; title?: string } => ({
    ...(artistField.value.trim() && { artist: artistField.value.trim() }),
    ...(titleField.value.trim() && { title: titleField.value.trim() }),
  })

  const view = (name: 'join' | 'wait' | 'play' | 'win'): void => {
    phone.dataset.view = name
  }
  /** Decided once for each step, so the screen stays the same if the player leaves and the turn moves. */
  let guessing = false
  const myTurn = () => guessing
  const problem = (text: string): void => {
    find('#problem').textContent = text
  }

  const sending = watchContact((lost) => {
    find('#notice').textContent = lost && room ? NO_CONTACT : ''
  })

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
      if (found.phase !== 'lobby' && !found.players[me]) return problem(STARTED)
      if (found.order.length >= MAX_PLAYERS && !found.players[me]) return problem(`Spelet är fullt. Det går att vara ${MAX_PLAYERS} spelare.`)
      await rooms.join(wanted, found, me, name)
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
      if (!next || next.game !== game || (seated && !next.players[me])) {
        if (next?.game !== game) find<HTMLInputElement>('#in-code').value = ''
        return exit(next?.game === game ? 'Du är inte med i spelet längre.' : 'Spelet är avslutat.')
      }
      seated ||= !!next.players[me]
      if (!seated && next.phase !== 'lobby') {
        // Someone pressed start just before this phone got in.
        void rooms.leave(code, me).catch(() => {})
        return exit(STARTED)
      }
      room = next
      onRoom()
    })
  }

  function exit(why: string): void {
    stopWatching()
    later.clear()
    room = null
    find('#flash').className = ''
    find('#notice').textContent = ''
    problem(why)
    view('join')
  }

  /** After a reload, go straight back into the game you were in. A code from a game that's over is only in the way. */
  async function comeBack(): Promise<void> {
    const last = linkCode || saved.code
    if (!last) return
    me = await signIn()
    const found = await rooms.findRoom(last)
    if (room || !phone.isConnected) return
    if (found?.players[me]) return enter(last, found.game)
    const field = find<HTMLInputElement>('#in-code')
    if (found && !field.value) field.value = last
    if (!found && field.value === last) field.value = ''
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
    if (isNews) guessing = room.turn === me
    seen = room.round
    showing = step
    showStars()
    if (room.phase === 'lobby') lobby(mine.name)
    else if (!isNews) return
    else if (room.phase === 'win') finish()
    else {
      if (saidHere !== room.round) void sending(rooms.sayHere(code, me, room.round)).catch(() => {})
      saidHere = room.round
      if (room.phase === 'reveal') showResult(mine.cards)
      else if (myTurn()) void newSong(mine.cards)
      else watch(mine.cards)
    }
  }

  /** Your own stars, which come from guessing the artist and the title. */
  function showStars(): void {
    if (!room?.players[me]) return
    const have = stars(room, me)
    find('#stars').textContent = have ? `Stjärnor: ${'★'.repeat(have)}${'☆'.repeat(MAX_STARS - have)}` : ''
  }

  function lobby(name: string): void {
    later.clear()
    find('#flash').className = ''
    const others = room!.order.filter((id) => id !== me).map((id) => room!.players[id].name)
    find('#hello').textContent = `Hej ${name}!`
    find('#others').textContent = others.length ? `${names(others)} är med. Starta när alla är här, för sedan kan ingen ny gå med.` : 'Du är först. Vänta in de andra, för ingen kan gå med när spelet har börjat.'
    ready('#start', 'Starta spelet')
    view('wait')
  }

  /** Someone else's turn: nothing to press, but your own timeline to look at. */
  function watch(mine: Card[]): void {
    later.clear()
    find('#flash').className = ''
    stopClock()
    const { name } = room!.players[room!.turn]
    cards = mine
    locked = true
    typing(false)
    find('#said').hidden = true
    find('#named').textContent = ''
    find('#head').textContent = `${whose(name)} tur`
    find('#hint').textContent = nextTurn(room!, () => true) === me ? 'Du är näst på tur. Så här ser din tidslinje ut:' : 'Så här ser din tidslinje ut:'
    wait('#lock', `${name} gissar`)
    view('play')
    drawLine()
  }

  async function newSong(mine: Card[]): Promise<void> {
    later.clear()
    cards = mine
    locked = false
    moving = false
    slot = firstSlot(cards)
    const { round: now } = room!
    const kept = readSaid()
    artistField.value = kept?.round === now ? (kept.artist ?? '') : ''
    titleField.value = kept?.round === now ? (kept.title ?? '') : ''
    find('#said').hidden = false
    find('#named').textContent = ''
    find('#head').textContent = 'När kom låten?'
    find('#hint').textContent = guesses < 3 ? 'Dra den blå rutan dit du tror, och tryck på Gissa.' : ''
    ready('#lock', '')
    view('play')
    drawLine()
    // Hard to miss, also when the phone is lying on the table.
    const flash = find('#flash')
    flash.innerHTML = `${speaker('p-flash', 'wide')}<b>Din tur!</b><span>Lyssna och placera låten</span>`
    flash.className = 'on'
    navigator.vibrate?.([70, 60, 70])
    later.do(() => (flash.className = ''), 1300)
    if (!moved) later.do(() => find('#mine').animate([0, -14, 14, -8, 8, 0].map((y) => ({ translate: `0 ${y}px` })), { duration: 1300, iterations: 2, easing: 'ease-in-out' }), 1700)
    startClock()
    // Only matters after a reload: the card is where you left it, and a guess that's sent can't be changed.
    const { game, round } = room!
    const sent = await rooms.myAnswer(code, game, me, round).catch(() => null)
    if (sent && room?.round === round && room.phase === 'play' && !locked) {
      slot = sent.slot
      moving = true
      arrange()
      if (!sent.sure) return
      lock()
      showSent()
    }
  }

  /** Everyone can follow the card on the big screen while it's being moved. */
  function share(delay = 120): void {
    clearTimeout(sharing)
    if (locked || !room) return
    const { round } = room
    const current = room
    sharing = window.setTimeout(() => void sending(rooms.answer(code, current, me, { round, slot, sure: false, ...typed() })).catch(() => {}), delay)
  }

  async function lockIn(): Promise<void> {
    if (locked || !room || !myTurn()) return
    clearTimeout(sharing)
    lock()
    guesses++
    const { round } = room
    const current = room
    navigator.vibrate?.(15)
    try {
      await sending(rooms.answer(code, current, me, { round, slot, sure: true, ...typed() }))
      if (room?.phase === 'play' && room.round === round) showSent()
    } catch {
      if (room?.phase !== 'play' || room.round !== round) return
      locked = false
      find('#said').hidden = false
      line.classList.remove('locked')
      find('#head').textContent = 'Försök igen'
      find('#hint').textContent = 'Gissningen kom inte fram.'
      arrange()
      find<HTMLButtonElement>('#lock').disabled = false
    }
  }
  function lock(): void {
    locked = true
    typing(false)
    find('#said').hidden = true
    line.classList.add('locked')
    clock?.pause()
    wait('#lock', 'Skickar …')
  }
  /** Only said when the big screen really has the guess. */
  function showSent(): void {
    find('#head').textContent = 'Du har gissat'
    find('#hint').textContent = ''
    wait('#lock', 'Nu kommer året')
  }

  function showResult(mine: Card[]): void {
    later.clear()
    clearTimeout(sharing)
    stopClock()
    const song = room!.song!
    // Games that were open before the artist and title could be guessed have no answer for them.
    const result = { artist: null, title: null, ...(room!.result ?? { slot: null, ok: false }) }
    const mineToShow = myTurn()
    typing(false)
    find('#said').hidden = true
    // Reloaded in the middle of the reveal: there's no line on screen yet.
    if (phone.dataset.view !== 'play' || !findAll('#line .row').length || !!line.querySelector('#mine') !== mineToShow) {
      cards = mine
      locked = true
      view('play')
      drawLine()
    }
    locked = true
    line.classList.add('locked')
    find('#hint').textContent = ''
    wait('#lock', 'Nu kommer året')
    if (mineToShow) {
      find('#flash').className = ''
      find('#head').textContent = ''
      slot = result.slot ?? slot
      arrange()
    }
    later.do(() => {
      find('#hint').textContent = `${song.year}, ${song.title}, ${song.artist}`
      const gained = named(result) && stars(room!, room!.turn) > (room!.players[room!.turn]?.stars ?? 0)
      find('#named').textContent = `${namedWords(result)}${gained && mineToShow ? ' – du fick en stjärna' : ''}`
      if (mineToShow) showMine(result.ok, result.slot === null)
      else {
        const name = room!.players[room!.turn]?.name ?? 'Spelaren'
        find('#head').textContent = `${name} hade ${result.ok ? 'rätt' : 'fel'}`
      }
      measure()
      arrange()
    }, calm ? 200 : 1650)
    later.do(() => (find('#flash').className = result.ok ? '' : 'wrong'), 3500)
    later.do(() => ready('#lock', winner(room!) ? 'Visa vinnaren' : 'Nästa låt'), 3800)
  }

  function showMine(ok: boolean, tooLate: boolean): void {
    const song = room!.song!
    const flash = find('#flash')
    flash.innerHTML = `${speaker('p-flash', ok ? 'joy' : 'sad')}<b>${ok ? 'Rätt!' : tooLate ? 'Tiden är ute!' : 'Aj då!'}</b><span>${ok ? 'Låten är din' : `Det var ${song.year}`}</span>`
    flash.className = ok ? 'on' : 'on wrong'
    navigator.vibrate?.(ok ? [30, 50, 30] : 90)
    const card = find('#mine')
    card.classList.add('done')
    card.querySelector('b')!.textContent = String(song.year)
    card.querySelector('span')!.textContent = song.title
    slot = rightSlot(cards, song.year)
    find('#head').textContent = ok ? 'Rätt!' : 'Den låg här'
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
    sending(rooms.press(code, me, room)).catch(() => ready(button, before))
  }

  // ---- the artist and the title
  function readSaid(): { code: string; round: number; artist?: string; title?: string } | null {
    try {
      return JSON.parse(localStorage.getItem(SAID_KEY) ?? 'null')
    } catch {
      return null
    }
  }

  /**
   * With the keyboard open there is only room for the fields, the timeline and the button, so everything else steps aside
   * and the screen is as high as the part that is left.
   */
  function typing(on: boolean): void {
    const view = window.visualViewport
    const height = on && view ? `${view.height}px` : ''
    find('#v-play').classList.toggle('typing', on)
    phone.style.setProperty('--height', height)
    phone.style.setProperty('--top', on && view ? `${view.offsetTop}px` : '')
    if (phone.dataset.view !== 'play') return
    measure()
    arrange()
  }
  for (const field of [artistField, titleField]) {
    field.onfocus = () => typing(true)
    // Moving from one field to the other shouldn't make the screen jump.
    field.onblur = () => setTimeout(() => document.activeElement !== artistField && document.activeElement !== titleField && typing(false), 50)
    field.oninput = () => {
      if (room) localStorage.setItem(SAID_KEY, JSON.stringify({ code, round: room.round, ...typed() }))
      if (moving) share(400)
    }
  }
  artistField.onkeydown = (event) => {
    if (event.key !== 'Enter') return
    event.preventDefault()
    titleField.focus()
  }
  titleField.onkeydown = (event) => {
    if (event.key !== 'Enter') return
    event.preventDefault()
    titleField.blur()
  }
  window.visualViewport?.addEventListener('resize', () => find('#v-play').classList.contains('typing') && typing(true))
  window.visualViewport?.addEventListener('scroll', () => find('#v-play').classList.contains('typing') && typing(true))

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
  /** The song being played only has a card on the phone of the player who guesses. */
  const rows = () => cards.length + (myTurn() ? 1 : 0)

  /** Makes the rows as high as there's room for, so the timeline and the button fit without scrolling. */
  function measure(): void {
    const play = find('#v-play')
    const { paddingTop, paddingBottom } = getComputedStyle(play)
    // On a phone held sideways the timeline is beside the button. Otherwise the button is right under it.
    const beside = getComputedStyle(find('#area')).display === 'contents'
    const space = beside ? play.clientHeight - parseFloat(paddingTop) - parseFloat(paddingBottom) : find('#area').clientHeight - find('#lock').offsetHeight - 20
    rowHeight = Math.min(84, Math.floor(space / rows()))
    line.style.height = `${rowHeight * rows()}px`
    line.style.setProperty('--row', `${rowHeight}px`)
  }
  function drawLine(): void {
    measure()
    line.className = locked ? 'locked' : ''
    line.innerHTML = cards.map((card, i) => `<button class="row" data-row="${i}"><b>${card.year}</b><span>${safe(card.title)}</span></button>`).join('')
      + (!myTurn() ? '' : '<button id="mine" aria-label="Låten som spelas. Flytta med piltangenterna"><b></b><span></span><svg viewBox="0 0 24 36" aria-hidden="true"><path d="M4 13l8-9 8 9M4 23l8 9 8-9" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/></svg></button>')
    if (!myTurn()) return arrange()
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
        moved = moving = true
        arrange(true)
        share()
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
    moved = moving = true
    arrange()
    share()
  }
  function arrange(dragging = false): void {
    findAll('.row').forEach((row, i) => (row.style.transform = `translateY(${(i + (myTurn() && i >= slot ? 1 : 0)) * rowHeight}px)`))
    if (!myTurn()) return
    if (!dragging) find('#mine').style.transform = `translateY(${slot * rowHeight + 4}px)`
    if (locked) return
    // The card and the button both say what you're about to guess.
    const words = guess(cards, slot)
    find('#mine b').textContent = words[0].toUpperCase() + words.slice(1)
    find('#lock').textContent = `Gissa ${words}`
  }
  addEventListener('resize', () => {
    if (phone.dataset.view !== 'play') return
    measure()
    arrange()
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
  findAll('[data-leave]').forEach((button) => (button.onclick = () => {
    if (room?.phase !== 'lobby' && !confirm('Lämna spelet? Du kan inte komma tillbaka förrän nästa spel.')) return
    void rooms.leave(code, me).catch(() => {})
    exit('')
  }))
  // Typing a new code replaces the old one.
  find('#in-code').onfocus = (event) => (event.target as HTMLInputElement).select()
  requestAnimationFrame(frame)
  void comeBack().catch(() => {})
}
