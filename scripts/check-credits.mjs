/** Stops pull requests where a commit, the title or the description credits an AI tool. Run by credits.yml. */

import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const TOOL = /^(?:(?:github |microsoft )?copilot\b.*|claude\b(?: (?:code|opus|sonnet|haiku|fable)\b.*)?|codex|chatgpt|gemini(?: cli)?|cursor(?: agent)?|aider|devin|windsurf|openai|anthropic|.*\[bot\])$/i
const TOOL_EMAIL = /@(?:anthropic|openai)\.com$|\[bot\]@users\.noreply\.github\.com$|^(?:\d+\+)?(?:copilot|claude|codex|cursoragent)@/i
const CREDIT = /^[\s>*_-]*(?:🤖\s*)?(?:generated|made|created|written|assisted) (?:with|by)\b.*(?:claude|copilot|codex|chatgpt|gemini|cursor|aider|devin|windsurf|openai|anthropic|\bai\b)/iu

/** The lines that credit an AI tool. People who wrote something together can still be named. */
export function creditLines(text) {
  return text.split(/\r?\n/).filter((line) => {
    if (CREDIT.test(line)) return true
    const author = line.match(/^\s*co-authored-by:\s*([^<]*)(?:<([^>]*)>)?/i)
    return !!author && (TOOL.test(author[1].trim()) || TOOL_EMAIL.test((author[2] ?? '').trim()))
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { pull_request: pull } = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'))
  const commits = execFileSync('git', ['log', '--format=%an <%ae>%n%B', `${pull.base.sha}..${pull.head.sha}`], { encoding: 'utf8' })
  const found = Object.entries({ commits, title: pull.title, description: pull.body ?? '' })
    .flatMap(([where, text]) => creditLines(text).map((line) => `${where}: ${line}`))
  found.forEach((line) => console.error(line))
  if (found.length) process.exit(1)
  console.log('No AI credit lines.')
}
