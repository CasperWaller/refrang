/** Stops pull requests for an issue that is waiting for another one. Run by blocked.yml. */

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

/** Asks GitHub. An error stops the script, so nothing passes just because GitHub didn't answer. */
export const api = (path) => JSON.parse(execFileSync('gh', ['api', `repos/{owner}/{repo}/${path}`], { encoding: 'utf8' }))
export const blockersOf = (number) => api(`issues/${number}/dependencies/blocked_by?per_page=100`)

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // Read now and not from the event, so a check that is run again sees the latest description.
  const pull = api(`pulls/${Number(process.env.PULL)}`)
  const numbers = issueNumbers(pull.body ?? '', pull.head.ref)
  const problems = numbers.length ? [] : ['No issue found. Write "Closes #12" in the description, with the number of your issue.']
  for (const number of numbers) {
    if (api(`issues/${number}`).pull_request) problems.push(`#${number} is a pull request, not an issue.`)
    else for (const blocker of waitingFor(blockersOf(number))) problems.push(`#${number} is waiting for ${blocker}`)
  }
  problems.forEach((problem) => console.error(problem))
  if (problems.length) process.exit(1)
  console.log(`Not blocked: ${numbers.map((number) => `#${number}`).join(', ')}`)
}
