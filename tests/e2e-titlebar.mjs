import { connect, waitFor } from './cdp.mjs'

const page = await connect()
const steps = []

function step(name, detail = '') {
  steps.push(`${name}${detail ? ' :: ' + detail : ''}`)
  console.log(`[PASS] ${name}${detail ? ' :: ' + detail : ''}`)
}

const q = (expr) => page.evaluate(expr)

try {
  await waitFor(async () => q(`!!document.querySelector('.app')`), { label: '主界面', timeout: 30000 })
  step('主界面已就绪')

  const platform = await q(`window.todo.platform`)
  const isMac = platform === 'darwin'
  if (!platform) throw new Error('window.todo.platform 未暴露')

  const info = JSON.parse(
    await q(`(() => {
      const bar = document.querySelector('.titlebar')
      const icon = document.querySelector('.titlebar__icon')
      const classes = bar.className.split(/\\s+/)
      return JSON.stringify({
        classes,
        paddingLeft: getComputedStyle(bar).paddingLeft,
        barLeft: Math.round(bar.getBoundingClientRect().left),
        iconLeft: Math.round(icon.getBoundingClientRect().left),
        title: document.querySelector('.titlebar__title')?.textContent ?? null,
      })
    })()`),
  )

  if (info.title !== 'Todo') throw new Error(`标题栏名称异常：${info.title}`)
  if (info.barLeft !== 0) throw new Error(`标题栏没有贴左：${info.barLeft}`)

  if (isMac) {
    if (!info.classes.includes('titlebar--mac')) throw new Error(`macOS 标题栏缺少 titlebar--mac：${info.classes}`)
    if (info.paddingLeft !== '80px') throw new Error(`macOS 标题栏左内边距不是 80px：${info.paddingLeft}`)
    if (info.iconLeft !== 80) throw new Error(`macOS logo 未让出红绿灯区域：left=${info.iconLeft}`)
  } else {
    if (info.classes.includes('titlebar--mac')) throw new Error(`非 macOS 不应挂 titlebar--mac：${info.classes}`)
    if (info.paddingLeft !== '12px') throw new Error(`非 macOS 左内边距不是 12px：${info.paddingLeft}`)
    if (info.iconLeft !== 12) throw new Error(`非 macOS logo 位置变化：left=${info.iconLeft}`)
  }
  step(`标题栏平台分支（${platform}）`, `classes=${info.classes.join(' ')} padding=${info.paddingLeft} iconLeft=${info.iconLeft}`)

  // 不论当前平台，验证 macOS 修饰类的样式规则确实生效
  const macRule = JSON.parse(
    await q(`(() => {
      const el = document.createElement('div')
      el.className = 'titlebar titlebar--mac'
      el.style.cssText = 'position:fixed;left:0;top:0;right:0;opacity:0;pointer-events:none'
      document.body.appendChild(el)
      const padding = getComputedStyle(el).paddingLeft
      el.remove()
      return JSON.stringify({ padding })
    })()`),
  )
  if (macRule.padding !== '80px') throw new Error(`titlebar--mac 规则未生效：${macRule.padding}`)
  step('macOS 修饰类样式规则', `padding-left=${macRule.padding}`)

  console.log(`[DONE] ${steps.length} 项通过`)
} catch (error) {
  console.error(`[FAIL] ${error.message}`)
  process.exitCode = 1
} finally {
  page.close()
}
