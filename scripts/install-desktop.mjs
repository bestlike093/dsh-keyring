import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const src = path.resolve(here, '..')
const profile = path.join(os.homedir(), '.dsh', 'profiles', 'desktop')
const pkgPath = path.join(profile, 'package.json')

const backup = `${pkgPath}.bak-${new Date().toISOString().replace(/[:.]/g, '-')}`
fs.copyFileSync(pkgPath, backup)

const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'))
pkg.dependencies = pkg.dependencies || {}
pkg.dependencies['dsh-keyring'] = 'link:' + src.replace(/\\/g, '/')
pkg.dsh = pkg.dsh || {}
pkg.dsh.profile = pkg.dsh.profile || {}
const bundles = Array.isArray(pkg.dsh.profile.bundles) ? pkg.dsh.profile.bundles : []
if (!bundles.includes('dsh-keyring')) bundles.push('dsh-keyring')
pkg.dsh.profile.bundles = bundles
fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n', 'utf8')

const link = path.join(profile, 'node_modules', 'dsh-keyring')
console.log(JSON.stringify({ backup, link, src, exists: fs.existsSync(link) }))
