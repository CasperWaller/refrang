/** Marks every open pull request as "Blocked" or not, depending on what its issue is waiting for. Run by blocked.yml. */

import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

/** The issues a pull request is for, from "Closes #12" in the description and from a branch such as "feature/12-pause". */
export function issueNumbers(description, branch) {
  const text = description.replace(/<!--[\s\S]*?-->/g, '')
  const closes = [...text.matchAll(/\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?):?\s+#(\d+)\b/gi)].map((found) => Number(found[1]))
  const named = branch.match(/^(?:feature|fix|docs)\/(\d+)-/)
  return [...new Set(named ? [...closes, Number(named[1])] : closes)]
}

export const waitingFor = (blockers) => blockers.filter((one) => one.state === 'open').map((one) => `#${one.number} ${one.title}`)

const gh = (...args) => JSON.parse(execFileSync('gh', ['api', ...args], { encoding: 'utf8' }))
export const api = (path) => gh(`repos/{owner}/{repo}/${path}`)
/** Every page of a list. */
export const list = (path) => gh('--paginate', '--slurp', `repos/{owner}/{repo}/${path}?per_page=100`).flat()
export const blockersOf = (number) => list(`issues/${number}/dependencies/blocked_by`)

/** GitHub allows 140 characters. */
const short = (text) => text.slice(0, 140)

/** What to show on a pull request. If GitHub doesn't answer it's an error, so nothing passes by accident. */
export function verdict(pull, issueOf = (number) => api(`issues/${number}`), blockers = blockersOf) {
  const numbers = issueNumbers(pull.body ?? '', pull.head.ref)
  if (!numbers.length) return { state: 'failure', description: 'No issue found. Write "Closes #12" in the description, with the number of your issue.' }
  try {
    const problems = numbers.flatMap((number) => {
      if (issueOf(number).pull_request) return [`#${number} is a pull request, not an issue`]
      const waiting = waitingFor(blockers(number)).map((one) => one.split(' ')[0])
      return waiting.length ? [`#${number} is waiting for ${waiting.join(', ')}`] : []
    })
    if (problems.length) return { state: 'failure', description: short(problems.join('. ')) }
    return { state: 'success', description: short(`Nothing blocks ${numbers.map((number) => `#${number}`).join(', ')}`) }
  } catch {
    return { state: 'error', description: "Could not look up the issue. It's tried again soon." }
  }
}

/** One mark for each commit. If several pull requests have the same one, it's only green when all of them are. */
export function marks(pulls, verdictOf = verdict) {
  const found = new Map()
  for (const pull of pulls) {
    const next = { ...verdictOf(pull), number: pull.number }
    if ((found.get(pull.head.sha)?.state ?? 'success') === 'success') found.set(pull.head.sha, next)
  }
  return found
}

/** The mark that is there now. If GitHub doesn't say, the new one is set anyway, so an old green one never stays by accident. */
export function markOn(commit, statusOf = (sha) => api(`commits/${sha}/status`)) {
  try {
    return statusOf(commit).statuses.find((one) => one.context === 'Blocked')
  } catch {
    return undefined
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let failed = false
  for (const [commit, { state, description, number }] of marks(list('pulls'))) {
    try {
      console.log(`Pull request #${number}: ${state}. ${description}`)
      // Only when it's new, because GitHub takes at most 1000 for each commit.
      const now = markOn(commit)
      if (now?.state === state && now.description === description) continue
      gh('-X', 'POST', `repos/{owner}/{repo}/statuses/${commit}`, '-f', 'context=Blocked', '-f', `state=${state}`, '-f', `description=${description}`)
    } catch (error) {
      console.error(`Pull request #${number} could not be marked: ${error.message}`)
      failed = true
    }
  }
  if (failed) process.exit(1)
}
