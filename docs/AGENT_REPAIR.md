# Agent repair

When the weekly Security Scan fails, Claude reads the logs, writes a fix, and
opens a PR. The pipeline then tests the fix, merges it if it is low risk, and
alerts the repo owner. The same building block works for other pipelines.

## How it works

```
Security Scan fails on main
  └─ security-autofix.yml           trigger, tests, merge, and alert
       ├─ agent-repair.yml          reusable, knows nothing about security
       │    ├─ fix                  Claude edits files, read-only token
       │    └─ publish              applies the patch, opens the PR
       ├─ pr-validation.yml         lint, tests, build, terraform validate
       ├─ security-scan.yml         the check that failed, on the fix
       ├─ merge                     squash merge, then start deploy-sandbox
       └─ alert                     PR comment, or an issue if there is no PR
```

| Stage | Who decides |
| --- | --- |
| What broke and how to fix it | Claude |
| Whether the fix works | The existing test and scan workflows |
| Whether it can merge unreviewed | `.github/scripts/classify-fix.mjs`, plain code |

Claude never holds a token that can push, and never judges its own change.

## What merges by itself

A fix merges without review only if every check passes and it does nothing but
update npm dependencies within their current major version. Anything else stops
at a tested PR with the reasons listed: major versions, downgrades, package
scripts, added or removed dependencies, packages from outside the npm registry,
Terraform, and application code. A fix that touches `.github/`, `.claude/` or
`CLAUDE.md` is rejected.

To merge every fix that passes, set the repository variable `AUTOFIX_MERGE_ALL`
to `true`.

## Setup

1. Add one repository secret under Settings > Secrets and variables > Actions:
   - `CLAUDE_CODE_OAUTH_TOKEN`, from running `claude setup-token`. Uses your
     Claude subscription.
   - or `ANTHROPIC_API_KEY`, from the Claude Console. Billed per use.
2. Under Settings > Actions > General > Workflow permissions, tick "Allow GitHub
   Actions to create and approve pull requests".
3. Merge these workflows to `main`. GitHub only runs `workflow_run` and
   `workflow_dispatch` workflows that are on the default branch.

## Try it on an old failure

```
gh workflow run security-autofix.yml -f run-id=52236227608
```

That run failed on react-router. Its log suggests `npm audit fix`, but the 6.x
line has no patched release, so the working fix is a major upgrade to 7.18.8.
Expect a tested PR that is held for review.

## Add another pipeline

Copy `security-autofix.yml` and change four things:

1. `workflows:` to the name of the pipeline to watch.
2. `name:` and `instructions:` passed to `agent-repair.yml`. The instructions
   are where pipeline knowledge goes.
3. The jobs that prove the fix. Always include the check that failed. A workflow
   becomes callable by adding `workflow_call` with a `ref` input, as
   `pr-validation.yml` does.
4. The merge rule. Start with PRs only (delete the `merge` job) and add merging
   once you trust the results.

Claude's commands run in a sandbox that can only reach the npm registry. For
another toolchain, extend `--allowedTools` and `allowedDomains` in
`agent-repair.yml`.

## Taking this to an organization

- **Share it:** move `agent-repair.yml` and the script to a central repository
  and call it as `org/repo/.github/workflows/agent-repair.yml@<sha>`. The
  `publish` job must then check out that repository to find the script.
- **Credentials:** a personal token stops working when its owner leaves. Use
  workload identity federation, or Amazon Bedrock, Google Cloud or Microsoft
  Foundry through OIDC, so no Claude key is stored.
- **Bot identity:** use your own GitHub App token for `publish` and `merge`.
  Its PRs and merges start other workflows normally, so the explicit test and
  deploy steps are no longer needed.
- **Branch protection:** require the checks and code owner review on sensitive
  paths. The merge job then cannot bypass your policy.
- **Supply chain:** pin third-party actions to commit SHAs.
- **Alerts:** replace the comment in the `alert` job with Slack, Teams or a
  ticket.

References: [Claude Code GitHub Actions](https://code.claude.com/docs/en/github-actions),
[cloud providers](https://code.claude.com/docs/en/github-actions-cloud-providers),
[action security](https://github.com/anthropics/claude-code-action/blob/main/docs/security.md).
