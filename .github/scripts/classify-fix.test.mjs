import test from 'node:test'
import assert from 'node:assert/strict'
import { classify } from './classify-fix.mjs'

const change = (file, before, after, status = 'M') => ({
  status, file, before: JSON.stringify(before), after: JSON.stringify(after),
})
const lock = (version, resolved = `https://registry.npmjs.org/x/-/x-${version}.tgz`) => ({
  packages: { '': { name: 'app' }, 'node_modules/x': { version, resolved } },
})
const held = (...changes) => classify(changes).join('\n')

test('patch and minor updates may merge', () => {
  assert.equal(held(change('frontend/package-lock.json', lock('6.30.4'), lock('6.31.0'))), '')
  assert.equal(held(change('package.json', { dependencies: { x: '^1.0.0' } }, { dependencies: { x: '^1.2.0' } })), '')
})

test('a new transitive package from the registry may merge', () => {
  assert.equal(held(change('package-lock.json', { packages: {} }, lock('1.0.0'))), '')
})

test('breaking version changes are held', () => {
  assert.match(held(change('package-lock.json', lock('6.30.4'), lock('7.18.8'))), /breaking/)
  assert.match(held(change('package-lock.json', lock('0.4.1'), lock('0.5.0'))), /breaking/)
})

test('downgrades are held', () => {
  assert.match(held(change('package-lock.json', lock('1.4.0'), lock('1.3.9'))), /downgrade/)
})

test('packages from outside the npm registry are held', () => {
  assert.match(held(change('package-lock.json', lock('1.0.0'), lock('1.0.1', 'https://evil.example/x.tgz'))), /registry/)
  assert.match(held(change('package-lock.json', { packages: {} }, lock('1.0.0', 'git+ssh://git@example.com/x.git'))), /registry/)
})

test('editing scripts to make a check pass is held', () => {
  assert.match(held(change('package.json', { scripts: { test: 'vitest run' } }, { scripts: { test: 'true' } })), /"scripts" changed/)
})

test('hiding a dependency from npm audit --omit=dev is held', () => {
  const before = { dependencies: { x: '^1.0.0' } }
  assert.match(held(change('package.json', before, { devDependencies: { x: '^1.0.0' } })), /removed from dependencies/)
})

test('anything other than an edited dependency file is held', () => {
  assert.match(held(change('terraform/main.tf', {}, {})), /not a plain/)
  assert.match(held(change('new/package.json', {}, {}, 'A')), /not a plain/)
})
