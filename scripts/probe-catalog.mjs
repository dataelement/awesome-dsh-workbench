#!/usr/bin/env node
import fs from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { loadEntries, ROOT } from './catalog-lib.mjs'
import { readBounded } from './media-lib.mjs'
import { probeAll } from './probe-lib.mjs'
import { enrichMetrics } from './metrics-lib.mjs'
import { buildPublishedCatalog, validatePublishedCatalog } from './published-catalog.mjs'

const publishedIndex = 'https://market.dshdesktop.com/index.json'

// Only the publication job can fall back. Submission and review gates stay strict.
export async function preparePublication(results, categories, fetchImpl) {
  const failed = results.filter(result => result.error)
  const passed = results.filter(result => !result.error)
  if (failed.length && !passed.length) {
    for (const { record, error } of failed) console.error(`${record.owner}/${record.repository}: ${error.code}`)
    throw new Error('全部探测失败，保留已有目录')
  }
  const catalog = await buildPublishedCatalog(passed, categories)
  const retained = []
  if (!failed.length) return { catalog, retained }

  const response = await fetchImpl(publishedIndex, {
    redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(30000)
  })
  if (!response.ok) throw new Error(`读取已发布目录失败 HTTP ${response.status}`)
  const bytes = await readBounded(response, 2 * 1024 * 1024, '已发布目录')
  const previous = await validatePublishedCatalog(JSON.parse(bytes.toString('utf8')))
  const byId = new Map(previous.workbenches.map(item => [item.id, item]))
  for (const { record, error } of failed) {
    // Match only the current YAML's exact identity. Never follow redirects,
    // merge unverified fields, or revive entries removed by maintainers.
    const id = `${record.owner}/${record.repository}`.toLowerCase()
    const old = byId.get(id)
    if (old) retained.push(old)
    const action = old ? `沿用已发布版本 ${old.version}` : '无已发布版本，本次暂缓上架'
    console.warn(`::warning::${id} [${error.status}] ${error.code}，${action}`)
  }
  return { catalog, retained }
}

export async function probeCatalog({ root = ROOT, fetchImpl = authenticatedFetch } = {}) {
  const records = await loadEntries({ directory: path.join(root, 'data/workbenches') })
  const results = await probeAll(records, { fetchImpl })
  const categories = JSON.parse(await fs.readFile(path.join(root, 'data/categories.json'), 'utf8'))
  const { catalog, retained } = await preparePublication(results, categories, fetchImpl)
  const cachePath = path.join(root, '.cache/metrics.json')
  let previous = {}
  try { previous = JSON.parse(await fs.readFile(cachePath, 'utf8')) } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  const cache = await enrichMetrics(catalog, { previous, fetchImpl, force: process.env.METRICS_FORCE === '1' })
  // Never refresh metadata or metrics from a repository that failed this run.
  catalog.workbenches.push(...retained)
  catalog.workbenches.sort((a, b) => a.id.localeCompare(b.id, 'en'))
  await validatePublishedCatalog(catalog)
  const output = path.join(root, 'data/index.json')
  const temporary = `${output}.${process.pid}.tmp`
  await fs.writeFile(temporary, `${JSON.stringify(catalog, null, 2)}\n`, { flag: 'wx' })
  await fs.rename(temporary, output)
  await fs.mkdir(path.dirname(cachePath), { recursive: true })
  const cacheTemporary = `${cachePath}.${process.pid}.tmp`
  await fs.writeFile(cacheTemporary, `${JSON.stringify(cache, null, 2)}\n`, { flag: 'wx' })
  await fs.rename(cacheTemporary, cachePath)
  console.log(`发布 ${catalog.workbenches.length} 项，沿用 ${retained.length} 项，暂缓 ${records.length - catalog.workbenches.length} 项`)
}

const token = process.env.GITHUB_TOKEN
const authenticatedFetch = (url, options = {}) => fetch(url, {
  ...options,
  headers: token && url.startsWith('https://api.github.com/')
    ? { ...options.headers, Authorization: `Bearer ${token}` }
    : options.headers
})

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await probeCatalog()
}
