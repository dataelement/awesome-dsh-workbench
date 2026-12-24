// Desktop 0.15/0.16 bind sessions to owner/repo. Keep the installed ID until
// clients can migrate it. This mapping is controlled by maintainers, never YAML.
const legacy = 'gjz18342624299-arch/dsh-contract-review-studio'
const current = 'dataelement/dsh-contract-review-studio'
const repositoryId = 1451131771
const packageName = 'dsh-contract-review-studio'
const filename = packageName + '.tgz'

export function contractSource(id, repo, entry) {
  if (id === current) throw new Error('合同版本审查台已按原身份收录，迁移前不可重复登记')
  if (id !== legacy) return null
  if (repo.id !== repositoryId || repo.full_name !== current ||
      entry.tarball !== `https://github.com/${legacy}/releases/latest/download/${filename}`) {
    throw new Error('合同版本审查台的仓库编号、转移目标或安装来源不匹配')
  }
  return current
}

export async function contractDistribution({ release, pkg, inspect }) {
  const tag = 'v' + pkg.version
  const assets = release.assets?.filter(asset => asset.name === filename)
  if (pkg.name !== packageName || release.tag_name !== tag || release.draft !== false ||
      release.prerelease !== false || assets?.length !== 1) throw new Error('合同工作台正式版本或安装包不匹配')
  const asset = assets[0]
  const suffix = `/releases/download/${tag}/${filename}`
  if (asset.browser_download_url !== 'https://github.com/' + current + suffix ||
      !/^sha256:[a-f0-9]{64}$/.test(asset.digest)) throw new Error('合同工作台正式包缺少可信地址或摘要')
  // Verify the actual URL served to existing clients against the new owner's digest.
  const url = 'https://github.com/' + legacy + suffix
  const checked = await inspect(url, { expectedName: packageName, expectedVersion: pkg.version })
  if (asset.digest !== 'sha256:' + checked.sha256 || asset.size !== checked.bytes) {
    throw new Error('合同工作台下载内容与公司正式包不一致')
  }
  return { type: 'github-release', url, ...checked }
}
