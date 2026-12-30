/** Creates the branch for an issue, if it can be started: npm run start-issue 12 */

import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { api, blockersOf, issueNumbers, waitingFor } from './check-blocked.mjs'

/** Every reason not to start on the issue. None means go. */
export function whyNot(issue, blockers, me, pulls) {
  if (issue.pull_request) return ['It is a pull request, not an issue.']
  const owners = issue.assignees.map((one) => one.login)
  return [
    ...(issue.state === 'open' ? [] : ['It is closed.']),
    ...waitingFor(blockers).map((blocker) => `It is waiting for ${blocker}`),
    ...(!owners.length || owners.includes(me) ? [] : [`It is assigned to ${owners.join(' and ')}.`]),
    ...pulls.filter((pull) => issueNumbers(pull.body ?? '', pull.head.ref).includes(issue.number)).map((pull) => `It is already in pull request #${pull.number}.`),
  ]
}

/** Such as "fix/2-phones-hang-on-the-reveal". */
export function branchName(issue) {
  const labels = issue.labels.map((label) => label.name)
  const kind = labels.includes('bug') ? 'fix' : labels.includes('documentation') ? 'docs' : 'feature'
  const words = issue.title.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f']/g, '').match(/[a-z0-9]+/g) ?? ['issue']
  return `${kind}/${issue.number}-${words.slice(0, 5).join('-')}`
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()
  const stop = (...lines) => {
    lines.forEach((line) => console.error(line))
    process.exit(1)
  }
  const number = Number(process.argv[2]?.replace('#', ''))
  if (!Number.isInteger(number) || number < 1) stop('Say which issue: npm run start-issue 12')

  const issue = api(`issues/${number}`)
  const me = execFileSync('gh', ['api', 'user', '--jq', '.login'], { encoding: 'utf8' }).trim()
  const reasons = whyNot(issue, issue.pull_request ? [] : blockersOf(number), me, api('pulls?state=open&per_page=100'))
  if (reasons.length) stop(`#${number} ${issue.title}`, "can't be started:", ...reasons.map((reason) => `- ${reason}`))
  if (git('status', '--porcelain')) stop("You have changes that aren't committed. Commit or stash them first.")

  const branch = branchName(issue)
  if (git('branch', '--all', '--list', branch, `origin/${branch}`)) stop(`The branch ${branch} is already there. Go on with: git switch ${branch}`)
  git('fetch', 'origin', 'main')
  git('switch', '--no-track', '-c', branch, 'origin/main')
  console.log(`#${number} ${issue.title}\nYou are on ${branch}, from the latest main.`)
  if (!issue.assignees.length) console.log('Nobody is assigned to it yet.')
}
