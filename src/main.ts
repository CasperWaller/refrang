/** Opens the right screen: phones join a game, and bigger screens show it. */

import '@fontsource/funnel-display/latin-500.css'
import '@fontsource/funnel-display/latin-600.css'
import '@fontsource/funnel-display/latin-ext-500.css'
import '@fontsource/funnel-display/latin-ext-600.css'
import './styles.css'
import { find } from './dom'
import { paint } from './theme'

const app = find('#app')
const code = location.pathname.match(/^\/(\d{4})\/?$/)?.[1] ?? ''
const isPhone = Math.min(innerWidth, innerHeight) < 600

const openScreen = async () => (await import('./tv')).startTv(app, openPhone)
const openPhone = async () => (await import('./phone')).startPhone(app, code, openScreen)

paint()
void (code || isPhone ? openPhone() : openScreen())
