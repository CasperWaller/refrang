---
name: write-issue
description: Write a GitHub issue for this repo that someone else can solve without asking. Use when asked to report a bug, plan a feature or create issues, or when a task has no issue yet.
---

# Write an issue

1. Look for an existing one: `gh issue list --state all --search "<words>"`. Fill in what's missing there instead of
   opening a duplicate.
2. Read the code it's about. Describe what happens today and why, with file and function names. Say if a cause is a
   guess or hasn't been reproduced.
3. Fill in every section of `.github/ISSUE_TEMPLATE/task.md`. Acceptance criteria are things you can check, and cover
   reloads, slow internet and players who leave where they matter.
4. Split it if it doesn't fit in one small pull request.
5. Create it with a type (`bug`, `enhancement` or `documentation`), every `area:` label that fits, and the milestone:

```sh
gh label list
gh api 'repos/{owner}/{repo}/milestones' --jq '.[].title'
gh issue create --title "<what>" --body-file <file> --label bug --label "area: phone" --milestone "<title>"
```

6. If it can't start before another issue is done, link them:

```sh
id=$(gh api 'repos/{owner}/{repo}/issues/<blocker>' --jq .id)
gh api -X POST 'repos/{owner}/{repo}/issues/<n>/dependencies/blocked_by' -F issue_id=$id
```

7. Ask the developer if they want it assigned to them. Leave it unassigned until they answer.

Write in English, in short plain sentences, with the Swedish words that are on screen in quotes. No AI credit lines.
