import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

const root = fileURLToPath(new URL('../..', import.meta.url))
const releaseMajor = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).version.split('.')[0]

function runVersion(env: Record<string, string>) {
  return spawnSync(process.execPath, ['scripts/ci-version.mjs'], {
    cwd: root,
    encoding: 'utf8',
    env: {
      ...process.env,
      CI_RELEASE: 'false',
      GITHUB_RUN_NUMBER: '1',
      CI_VERSION_NOW: '2026-11-30T03:00:00Z',
      ...env,
    },
  })
}

describe('ci-version', () => {
  it('debug 版本 major 固定为 0', () => {
    const result = runVersion({ GITHUB_RUN_NUMBER: '7' })

    expect(result.status).toBe(0)
    expect(result.stdout.trim()).toBe('0.2611.7')
  })

  it('release 版本取 package.json 的 major', () => {
    const result = runVersion({ CI_RELEASE: 'true', GITHUB_RUN_NUMBER: '8' })

    expect(result.status).toBe(0)
    expect(result.stdout.trim()).toBe(`${releaseMajor}.2611.8`)
  })

  it('东八区跨月后算新月份', () => {
    const result = runVersion({ GITHUB_RUN_NUMBER: '9', CI_VERSION_NOW: '2026-11-30T16:30:00Z' })

    expect(result.status).toBe(0)
    expect(result.stdout.trim()).toBe('0.2612.9')
  })

  it('东八区月末最后一分钟仍算当月', () => {
    const result = runVersion({ GITHUB_RUN_NUMBER: '9', CI_VERSION_NOW: '2026-11-30T15:59:59Z' })

    expect(result.status).toBe(0)
    expect(result.stdout.trim()).toBe('0.2611.9')
  })

  it('缺少 build_id 时报错退出', () => {
    const result = runVersion({ GITHUB_RUN_NUMBER: '' })

    expect(result.status).toBe(1)
    expect(result.stderr).toContain('GITHUB_RUN_NUMBER')
  })
})
