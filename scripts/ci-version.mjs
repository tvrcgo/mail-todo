import { readFileSync } from 'node:fs'

const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000
const packageJson = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))

const release = process.env.CI_RELEASE === 'true'
const runNumber = process.env.GITHUB_RUN_NUMBER
const now = process.env.CI_VERSION_NOW ? new Date(process.env.CI_VERSION_NOW) : new Date()

if (Number.isNaN(now.getTime())) {
  console.error(`CI_VERSION_NOW 不是合法时间：${process.env.CI_VERSION_NOW}`)
  process.exit(1)
}

if (!/^\d+$/.test(runNumber ?? '')) {
  console.error('GITHUB_RUN_NUMBER 未设置或不是整数，无法生成 build_id')
  process.exit(1)
}

// runner 的时钟是 UTC，版本号里的年月按东八区算，避免月初凌晨的构建落到上个月
const shanghai = new Date(now.getTime() + SHANGHAI_OFFSET_MS)
const yy = String(shanghai.getUTCFullYear()).slice(-2)
const mm = String(shanghai.getUTCMonth() + 1).padStart(2, '0')
const major = release ? packageJson.version.split('.')[0] : '0'

process.stdout.write(`${major}.${yy}${mm}.${runNumber}\n`)
