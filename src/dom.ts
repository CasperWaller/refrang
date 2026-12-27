/** Small helpers for both screens. */

export const find = <T extends Element = HTMLElement>(selector: string): T => document.querySelector<T>(selector)!
export const findAll = <T extends Element = HTMLElement>(selector: string): T[] => [...document.querySelectorAll<T>(selector)]

/** Names and song titles are text, never HTML. */
export const safe = (text: string): string =>
  text.replace(/[&<>"']/g, (sign) => `&#${sign.charCodeAt(0)};`)

export const calm = matchMedia('(prefers-reduced-motion: reduce)').matches

/** Things that happen a moment later. Cleared together when the screen changes. */
export class Later {
  private timers: number[] = []
  do(action: () => void, ms: number): void {
    this.timers.push(window.setTimeout(action, ms))
  }
  clear(): void {
    this.timers.forEach((timer) => clearTimeout(timer))
    this.timers = []
  }
}

/** Keeps the screen on. Phones release it when you switch app, so it's taken again when you're back. */
export function stayAwake(): void {
  const take = () => {
    if (document.visibilityState === 'visible') navigator.wakeLock?.request('screen').catch(() => {})
  }
  take()
  document.addEventListener('visibilitychange', take)
}

export const NO_CONTACT = 'Ingen kontakt med internet. Spelet fortsätter när den är tillbaka.'

/**
 * Tells when the internet is gone. The browser often knows at once. Otherwise it shows as a message that never
 * arrives, because Firestore keeps trying for ever without saying so. Wrap every message in what this returns.
 */
export function watchContact(show: (lost: boolean) => void): <T>(message: Promise<T>) => Promise<T> {
  addEventListener('offline', () => show(true))
  addEventListener('online', () => show(false))
  return (message) => {
    const slow = setTimeout(() => show(true), 5000)
    void message.then(() => show(false), () => {}).finally(() => clearTimeout(slow))
    return message
  }
}

export const LOGO = '<svg viewBox="4 0 30 40" aria-hidden="true"><path d="M6 0h7v40H6zM17 0h3v40h-3z" fill="var(--text)"/><g fill="var(--song)"><circle cx="28" cy="13" r="4.4"/><circle cx="28" cy="27" r="4.4"/></g></svg>'
