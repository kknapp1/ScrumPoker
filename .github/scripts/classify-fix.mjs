// Decides whether an agent-written fix may merge without a person.
// This is plain code on purpose: the agent never judges its own change.
// Reads the staged diff against HEAD and prints one reason per line for
// holding the fix. No output means it is safe to merge automatically.
import { execFileSync } from 'node:child_process'
import { basename } from 'node:path'
import { pathToFileURL } from 'node:url'

const REGISTRY = 'https://registry.npmjs.org/'
const DEP_FIELDS = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']

const parse = (version) => version.split(/[-+]/)[0].split('.').map(Number)

function versionProblem(before, after) {
  const [a, b] = [parse(before), parse(after)]
  // Under 1.0, semver treats a minor bump as breaking.
  if (a[0] !== b[0] || (a[0] === 0 && a[1] !== b[1])) return 'breaking version change'
  if (b[1] < a[1] || (b[1] === a[1] && b[2] < a[2])) return 'downgrade'
  return null
}

export function checkManifest(file, before, after) {
  const reasons = []
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (DEP_FIELDS.includes(key)) continue
    if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) {
      reasons.push(`${file}: "${key}" changed`)
    }
  }
  for (const field of DEP_FIELDS) {
    const [was, now] = [before[field] ?? {}, after[field] ?? {}]
    for (const name of new Set([...Object.keys(was), ...Object.keys(now)])) {
      if (!(name in now)) reasons.push(`${file}: ${name} removed from ${field}`)
      else if (!(name in was)) reasons.push(`${file}: ${name} added to ${field}`)
    }
  }
  return reasons
}

export function checkLockfile(file, before, after) {
  const reasons = []
  const [was, now] = [before.packages ?? {}, after.packages ?? {}]
  for (const [path, pkg] of Object.entries(now)) {
    if (path === '') continue
    const name = path.split('node_modules/').pop()
    if (pkg.resolved !== was[path]?.resolved && !pkg.resolved?.startsWith(REGISTRY)) {
      reasons.push(`${file}: ${name} does not come from the npm registry`)
    }
    const old = was[path]
    if (!old?.version || !pkg.version || old.version === pkg.version) continue
    const problem = versionProblem(old.version, pkg.version)
    if (problem) reasons.push(`${file}: ${name} ${old.version} to ${pkg.version} (${problem})`)
  }
  return reasons
}

export function classify(changes) {
  return changes.flatMap(({ status, file, before, after }) => {
    const check = { 'package.json': checkManifest, 'package-lock.json': checkLockfile }[basename(file)]
    if (!check || status !== 'M') return [`${file}: not a plain dependency update`]
    return check(file, JSON.parse(before), JSON.parse(after))
  })
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  const fields = git('diff', '--cached', '--no-renames', '--name-status', '-z', 'HEAD').split('\0')
  const changes = []
  for (let i = 0; i + 1 < fields.length; i += 2) {
    const [status, file] = [fields[i], fields[i + 1]]
    changes.push({
      status,
      file,
      before: status === 'M' ? git('show', `HEAD:${file}`) : '',
      after: status === 'M' ? git('show', `:${file}`) : '',
    })
  }
  for (const reason of classify(changes)) console.log(reason)
}
