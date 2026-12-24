import assert from 'node:assert/strict'
import test from 'node:test'
import { contractDistribution, contractSource } from '../scripts/contract-transfer.mjs'
import { probeEntry } from '../scripts/probe-lib.mjs'

const name = 'dsh-contract-review-studio'
const legacy = 'gjz18342624299-arch/' + name
const current = 'dataelement/' + name
const source = { id: 1451131771, full_name: current }
const entry = { tarball: `https://github.com/${legacy}/releases/latest/download/${name}.tgz` }
const pkg = { name, version: '0.10.6' }
const checked = { version: pkg.version, sha256: 'a'.repeat(64), bytes: 1024 }
const suffix = `/releases/download/v${pkg.version}/${name}.tgz`
const asset = { name: name + '.tgz', browser_download_url: 'https://github.com/' + current + suffix,
  digest: 'sha256:' + checked.sha256, size: checked.bytes }
const release = { draft: false, prerelease: false, tag_name: 'v' + pkg.version, assets: [asset] }
const inspect = async (url, expected) => {
  assert.equal(url, 'https://github.com/' + legacy + suffix)
  assert.deepEqual(expected, { expectedName: name, expectedVersion: pkg.version })
  return checked
}

test('the registered contract listing stays bound to its original repository number', () => {
  assert.equal(contractSource(legacy, source, entry), current)
  assert.equal(contractSource('other/repo', source, entry), null)
  assert.throws(() => contractSource(current, source, entry))
  assert.throws(() => contractSource(legacy, { ...source, id: 7 }, entry))
  assert.throws(() => contractSource(legacy, { ...source, full_name: legacy }, entry))
  assert.throws(() => contractSource(legacy, source, { tarball: 'https://example.com/x' }))
})

test('both the old and the new GitHub endpoints must attest the same repository', async () => {
  const calls = []
  await assert.rejects(probeEntry({ owner: legacy.split('/')[0], repository: name, entry }, {
    fetchImpl: async url => {
      calls.push(url)
      return Response.json(calls.length === 1 ? source : { ...source, id: 7 })
    }
  }), /仓库编号/)
  assert.deepEqual(calls, [legacy, current].map(id => 'https://api.github.com/repos/' + id))
})

test('the URL served to Desktop is inspected and matches the official release digest', async () => {
  assert.deepEqual(await contractDistribution({ release, pkg, inspect }),
    { ...checked, type: 'github-release', url: 'https://github.com/' + legacy + suffix })
})

test('do not publish a draft, mismatched tag, unrelated URL, missing hash or duplicate asset', async () => {
  for (const change of [{ draft: true }, { prerelease: true }, { tag_name: 'v0.10.5' },
    { assets: [asset, asset] }, { assets: [] }, { assets: [{ ...asset, digest: null }] },
    { assets: [{ ...asset, browser_download_url: 'https://example.com/' + name }] }]) {
    await assert.rejects(contractDistribution({ release: { ...release, ...change }, pkg, inspect }), /合同工作台/)
  }
})

test('fail closed when the legacy download differs in hash or size', async () => {
  for (const change of [{ sha256: 'b'.repeat(64) }, { bytes: 1 }]) {
    await assert.rejects(contractDistribution({ release, pkg, inspect: async () => ({ ...checked, ...change }) }), /不一致/)
  }
})
