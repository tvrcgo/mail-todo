import { connect, waitFor } from './cdp.mjs'

const page = await connect()
const steps = []

function step(name, detail = '') {
  steps.push(`${name}${detail ? ' :: ' + detail : ''}`)
  console.log(`[PASS] ${name}${detail ? ' :: ' + detail : ''}`)
}

const SET_VALUE = `
(function setValue(selector, value) {
  const el = document.querySelector(selector)
  if (!el) return false
  const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype
  el.focus()
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
  el.dispatchEvent(new Event('change', { bubbles: true }))
  return true
})
`

const getState = async () => JSON.parse(await page.evaluate('window.todo.getState().then((s) => JSON.stringify(s))'))
const q = (expr) => page.evaluate(expr)
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const today = new Date().toLocaleDateString('sv-SE')
const yesterday = new Date(Date.now() - 86_400_000).toLocaleDateString('sv-SE')

const clickNav = (label) =>
  q(`(() => {
    const item = [...document.querySelectorAll('.sidebar__nav .nav-item')].find(b => b.textContent.includes('${label}'))
    if (!item) return false
    item.click()
    return true
  })()`)

const clickList = async (name) => {
  // 列表创建后状态先到、DOM 后到，先等侧栏出现该项再点
  await waitFor(
    async () => q(`[...document.querySelectorAll('.sidebar__lists .nav-item')].some(b => b.textContent.includes(${JSON.stringify(name)}))`),
    { label: `侧栏出现列表 ${name}`, timeout: 20000 },
  )
  const clicked = await q(`(() => {
    const item = [...document.querySelectorAll('.sidebar__lists .nav-item')].find(b => b.textContent.includes('${name}'))
    if (!item) return false
    item.click()
    return true
  })()`)
  if (!clicked) throw new Error(`侧栏里找不到列表：${name}`)
}

async function openListMenu() {
  if (await q(`!!document.querySelector('.list-menu__panel')`)) return
  await q(`document.querySelector('.list-menu__trigger').click()`)
  await waitFor(async () => q(`!!document.querySelector('.list-menu__panel')`), { label: '列表操作菜单' })
}

// 用例会产生若干固定标题的任务，按标题全删，保证可重复运行
const FIXTURE_TITLES = [
  '周会纪要',
  '补交报销',
  '今天新建的',
  '今天手选日期的',
  '重要新建的',
  '只在工作列表里的任务',
  '普通新建的',
  '重命名要保留的任务',
  '改名后新增的任务',
  '拖拽用任务',
]

async function deleteFixtures() {
  const leftovers = (await getState()).tasks.filter((task) => FIXTURE_TITLES.includes(task.title))
  for (const task of leftovers) {
    await q(`window.todo.deleteTask({ taskId: ${JSON.stringify(task.id)} })`)
  }
  if (leftovers.length > 0) {
    await waitFor(
      async () => (await getState()).tasks.every((task) => !FIXTURE_TITLES.includes(task.title)),
      { label: '清理同名用例任务', timeout: 60000 },
    )
  }
}

async function openRowMenu(title) {
  const box = JSON.parse(
    await q(`(() => {
      const row = [...document.querySelectorAll('.task-row')].find(r => r.textContent.includes(${JSON.stringify(title)}))
      if (!row) return 'null'
      const b = row.getBoundingClientRect()
      return JSON.stringify({ x: Math.round(b.left + 60), y: Math.round(b.top + b.height / 2) })
    })()`),
  )
  if (box === null) throw new Error(`找不到任务行：${title}`)
  await q(`(() => {
    const row = [...document.querySelectorAll('.task-row')].find(r => r.textContent.includes(${JSON.stringify(title)}))
    row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: ${box.x}, clientY: ${box.y} }))
  })()`)
  await waitFor(async () => q(`!!document.querySelector('.context-menu')`), { label: '右键菜单出现', timeout: 10000 })
}

const clickMenuItem = async (text) => {
  const clicked = await q(`(() => {
    const item = [...document.querySelectorAll('.context-menu__item')].find(b => b.textContent.trim().includes(${JSON.stringify(text)}))
    if (!item) return false
    item.click()
    return true
  })()`)
  if (!clicked) throw new Error(`菜单里找不到：${text}`)
}

// 拖拽用合成 DragEvent 驱动真实 handler；落点坐标只有「离开侧栏」用例需要
const navItemExpr = (scope, text) =>
  `[...document.querySelectorAll('.sidebar__${scope} .nav-item')].find(b => b.textContent.trim().includes(${JSON.stringify(text)}))`

async function startDrag(title) {
  const info = JSON.parse(
    await q(`(() => {
      const row = [...document.querySelectorAll('.task-row')].find(r => r.textContent.includes(${JSON.stringify(title)}))
      if (!row) return JSON.stringify({ found: false })
      const transfer = new DataTransfer()
      row.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: transfer }))
      return JSON.stringify({ found: true, data: transfer.getData('text/plain'), types: [...transfer.types] })
    })()`),
  )
  if (!info.found) throw new Error(`找不到任务行：${title}`)
  await waitFor(async () => q(`!!document.querySelector('.task-row--dragging')`), { label: '行进入拖拽态', timeout: 5000 })
  return info
}

async function hoverDrop(scope, text) {
  const info = JSON.parse(
    await q(`(() => {
      const item = ${navItemExpr(scope, text)}
      if (!item) return JSON.stringify({ found: false })
      const event = new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: new DataTransfer() })
      item.dispatchEvent(event)
      return JSON.stringify({ found: true, prevented: event.defaultPrevented })
    })()`),
  )
  if (!info.found) throw new Error(`侧栏找不到：${text}`)
  return info
}

async function dropOn(scope, text) {
  const info = JSON.parse(
    await q(`(() => {
      const item = ${navItemExpr(scope, text)}
      if (!item) return JSON.stringify({ found: false })
      const event = new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: new DataTransfer() })
      item.dispatchEvent(event)
      return JSON.stringify({ found: true, prevented: event.defaultPrevented })
    })()`),
  )
  if (!info.found) throw new Error(`侧栏找不到：${text}`)
  return info
}

async function endDrag(title) {
  await q(`(() => {
    const row = [...document.querySelectorAll('.task-row')].find(r => r.textContent.includes(${JSON.stringify(title)}))
    row?.dispatchEvent(new DragEvent('dragend', { bubbles: true }))
  })()`)
}

const highlightCount = () => q(`document.querySelectorAll('.nav-item--drop').length`)

async function setSearch(text) {
  await q(`(() => { const el = document.querySelector('.sidebar__search input'); el.focus(); el.select() })()`)
  if (text) {
    await page.send('Input.insertText', { text })
  } else {
    await page.send('Input.dispatchKeyEvent', { type: 'keyDown', windowsVirtualKeyCode: 8, key: 'Backspace' })
    await page.send('Input.dispatchKeyEvent', { type: 'keyUp', windowsVirtualKeyCode: 8, key: 'Backspace' })
  }
  await waitFor(async () => (await q(`document.querySelector('.sidebar__search input').value`)) === text, {
    label: `搜索框值为「${text}」`,
  })
}

async function addTask(title, due) {
  if (due) {
    await q(`document.querySelector('.quick-add button[title="设置截止日期"]')?.click()`)
    await waitFor(async () => q(`!!document.querySelector('.quick-add__date')`), { label: '展开日期输入' })
    await q(`${SET_VALUE}('.quick-add__date', '${due}')`)
  }
  await q(`${SET_VALUE}('.quick-add__input', ${JSON.stringify(title)})`)
  await q(`document.querySelector('.quick-add__input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))`)
}

try {
  await waitFor(async () => q(`!!document.querySelector('.app')`), { label: '主界面', timeout: 30000 })
  step('主界面已就绪')

  await deleteFixtures()

  // 清理上一轮遗留的列表
  for (const leftover of (await getState()).lists.filter((item) => ['工作', '改名前', '改名后'].includes(item.name))) {
    await q(`window.todo.deleteList({ path: ${JSON.stringify(leftover.path)} })`)
    await waitFor(async () => !(await getState()).lists.some((item) => item.name === leftover.name), {
      label: `清理遗留列表 ${leftover.name}`,
      timeout: 40000,
    })
  }

  const existing = (await getState()).lists.find((list) => list.name === '工作')
  if (existing) {
    await q(`window.todo.deleteList({ path: ${JSON.stringify(existing.path)} })`)
    await waitFor(async () => !(await getState()).lists.some((list) => list.name === '工作'), { label: '清理遗留列表' })
    step('清理上一轮遗留列表')
  }

  // 新建列表：入口在侧栏底部的 + 号
  await q(`document.querySelector('.sidebar__footer .icon-button').click()`)
  await waitFor(async () => q(`!!document.querySelector('.dialog-input')`), { label: '新建列表对话框' })
  await q(`${SET_VALUE}('.dialog-input', '工作')`)
  await q(`[...document.querySelectorAll('.modal button')].find(b => b.textContent.trim() === '创建').click()`)

  const created = await waitFor(
    async () => {
      const state = await getState()
      return state.lists.find((list) => list.name === '工作') ?? null
    },
    { label: '列表创建并同步', timeout: 40000 },
  )
  step('新建列表「工作」', `邮箱文件夹 = ${created.path}`)

  // 非法名称
  await q(`document.querySelector('.sidebar__footer .icon-button').click()`)
  await waitFor(async () => q(`!!document.querySelector('.dialog-input')`), { label: '新建列表对话框' })
  await q(`${SET_VALUE}('.dialog-input', 'a/b')`)
  await q(`[...document.querySelectorAll('.modal button')].find(b => b.textContent.trim() === '创建').click()`)

  const rejected = await waitFor(
    async () => {
      const toast = await q(`document.querySelector('.toast')?.textContent ?? null`)
      return toast && toast.includes('不能包含') ? toast : null
    },
    { label: '非法名称被拒绝', timeout: 15000 },
  )
  if ((await getState()).lists.some((list) => list.name === 'a/b')) throw new Error('非法名称竟然创建成功了')
  step('非法列表名被拒绝', rejected)


  // 在该列表下建两条任务（一条今天到期，一条昨天到期）
  await clickList('工作')
  await waitFor(async () => q(`document.querySelector('.list-pane__title')?.textContent === '工作'`), { label: '进入工作列表' })

  await addTask('周会纪要', today)
  await waitFor(async () => (await getState()).tasks.some((task) => task.title === '周会纪要'), { label: '任务1 写入', timeout: 40000 })
  step('在列表内新建任务', `截止 ${today}`)

  await addTask('补交报销', yesterday)
  await waitFor(async () => (await getState()).tasks.some((task) => task.title === '补交报销'), { label: '任务2 写入', timeout: 40000 })
  step('新建逾期任务', `截止 ${yesterday}`)

  // 今天视图：两条都应出现，逾期的标红
  await clickNav('今天')
  await waitFor(async () => q(`document.querySelector('.list-pane__title')?.textContent === '今天'`), { label: '进入今天视图' })

  const todayView = await q(`JSON.stringify({
    titles: [...document.querySelectorAll('.task-row__title')].map(e => e.textContent),
    overdue: [...document.querySelectorAll('.task-row__due--overdue')].map(e => e.textContent.trim()),
  })`)
  const parsed = JSON.parse(todayView)
  if (!parsed.titles.includes('周会纪要') || !parsed.titles.includes('补交报销')) {
    throw new Error(`今天视图缺任务：${todayView}`)
  }
  if (!parsed.overdue.some((text) => text.includes('昨天'))) {
    throw new Error(`逾期任务没有标红：${todayView}`)
  }
  step('今天视图聚合与逾期标红', todayView)

  // 搜索：入口在侧栏顶部
  await setSearch('报销')
  await waitFor(
    async () => {
      const titles = await q(`JSON.stringify([...document.querySelectorAll('.task-row__title')].map(e => e.textContent))`)
      const list = JSON.parse(titles)
      return list.length === 1 && list[0] === '补交报销'
    },
    { label: '搜索过滤', timeout: 10000 },
  )
  step('本地搜索过滤', '只剩「补交报销」')

  await setSearch('')

  // 搜索是跨列表的：先在工作列表放一条无截止的任务，再回到今天视图搜它
  await clickList('工作')
  await waitFor(async () => q(`document.querySelector('.list-pane__title')?.textContent === '工作'`), { label: '回到工作列表' })
  await addTask('只在工作列表里的任务')
  await waitFor(async () => (await getState()).tasks.some((task) => task.title === '只在工作列表里的任务'), {
    label: '跨列表搜索用的任务写入',
    timeout: 40000,
  })

  await clickNav('今天')
  await waitFor(async () => q(`document.querySelector('.list-pane__title')?.textContent === '今天'`), { label: '进入今天视图' })
  const todayBeforeSearch = await q(`document.querySelector('.list-pane__title')?.textContent`)

  await setSearch('只在工作')
  const searched = await waitFor(
    async () => {
      const rows = JSON.parse(await q(`JSON.stringify([...document.querySelectorAll('.task-row__title')].map(e => e.textContent))`))
      return rows.includes('只在工作列表里的任务') ? rows : null
    },
    { label: '跨列表搜索命中', timeout: 15000 },
  )
  if (searched.length !== 1) throw new Error(`跨列表搜索结果异常：${JSON.stringify(searched)}`)
  const searchTitle = await q(`document.querySelector('.list-pane__title')?.textContent`)
  if (searchTitle !== '搜索') throw new Error(`搜索态标题应为「搜索」，实际 ${searchTitle}`)
  step('搜索跨列表', `在「今天」视图搜到工作列表的任务，标题「${searchTitle}」`)

  await setSearch('')
  const backTitle = await waitFor(
    async () => {
      const title = await q(`document.querySelector('.list-pane__title')?.textContent ?? null`)
      return title === todayBeforeSearch ? title : null
    },
    { label: '清空搜索回到原视图', timeout: 10000 },
  )
  step('清空关键词回到原视图', backTitle)

  // ---------- 视图新建标记 ----------
  const findTask = async (title) => (await getState()).tasks.find((task) => task.title === title) ?? null

  await clickNav('今天')
  await waitFor(async () => q(`document.querySelector('.list-pane__title')?.textContent === '今天'`), { label: '进入今天视图' })
  await addTask('今天新建的')
  const todayTask = await waitFor(
    async () => {
      const task = await findTask('今天新建的')
      return task && task.due === today ? task : null
    },
    { label: '今天视图新建带截止', timeout: 40000 },
  )
  if (todayTask.important) throw new Error('今天视图新建不该带重要标记')
  step('今天视图新建 → 截止为今天', `due=${todayTask.due}`)

  const in3days = new Date(Date.now() + 3 * 86_400_000).toLocaleDateString('sv-SE')
  await addTask('今天手选日期的', in3days)
  const pickedTask = await waitFor(
    async () => {
      const task = await findTask('今天手选日期的')
      return task && task.due === in3days ? task : null
    },
    { label: '手选日期优先', timeout: 40000 },
  )
  step('今天视图手选日期优先', `due=${pickedTask.due}（期望 ${in3days}）`)

  await clickNav('重要')
  await waitFor(async () => q(`document.querySelector('.list-pane__title')?.textContent === '重要'`), { label: '进入重要视图' })
  await addTask('重要新建的')
  const importantTask = await waitFor(
    async () => {
      const task = await findTask('重要新建的')
      return task && task.important ? task : null
    },
    { label: '重要视图新建带标记', timeout: 40000 },
  )
  if (importantTask.due !== null) throw new Error(`重要视图新建不该自带截止：${importantTask.due}`)
  const importantShown = await waitFor(
    async () => (await q(`JSON.stringify([...document.querySelectorAll('.task-row__title')].map(e => e.textContent))`)).includes('重要新建的'),
    { label: '重要视图可见', timeout: 10000 },
  )
  step('重要视图新建 → 带重要标记', `important=${importantTask.important}`)

  await clickList('工作')
  await waitFor(async () => q(`document.querySelector('.list-pane__title')?.textContent === '工作'`), { label: '回到工作列表' })
  await addTask('普通新建的')
  const plainTask = await waitFor(
    async () => {
      const task = await findTask('普通新建的')
      return task && task.folder === 'Todo-工作' ? task : null
    },
    { label: '普通列表新建', timeout: 40000 },
  )
  if (plainTask.due !== null || plainTask.important) {
    throw new Error(`普通列表新建带了标记：due=${plainTask.due} important=${plainTask.important}`)
  }
  step('普通列表新建无附加标记', `due=null important=false`)

  // 截图
  const shot = await page.send('Page.captureScreenshot', { format: 'png' })
  const { writeFileSync } = await import('node:fs')
  writeFileSync(new URL('./_ui.png', import.meta.url), Buffer.from(shot.data, 'base64'))

  // ---------- 重命名列表 ----------
  await q(`document.querySelector('.sidebar__footer .icon-button').click()`)
  await waitFor(async () => q(`!!document.querySelector('.dialog-input')`), { label: '新建列表对话框' })
  await q(`${SET_VALUE}('.dialog-input', '改名前')`)
  await q(`[...document.querySelectorAll('.modal button')].find(b => b.textContent.trim() === '创建').click()`)
  const beforeRename = await waitFor(
    async () => (await getState()).lists.find((list) => list.name === '改名前') ?? null,
    { label: '改名用列表创建', timeout: 40000 },
  )

  await clickList('改名前')
  await waitFor(async () => q(`document.querySelector('.list-pane__title')?.textContent === '改名前'`), { label: '进入改名前列表' })
  await addTask('重命名要保留的任务')
  await waitFor(async () => (await getState()).tasks.some((task) => task.title === '重命名要保留的任务'), {
    label: '改名用任务写入',
    timeout: 40000,
  })
  // 先标重要（行不移动），再勾完成（行会移入已完成区）
  await q(`document.querySelector('.task-row__star').click()`)
  await waitFor(
    async () => {
      const task = (await getState()).tasks.find((item) => item.title === '重命名要保留的任务')
      return task?.important ? task : null
    },
    { label: '任务标为重要', timeout: 30000 },
  )
  await q(`document.querySelector('.task-row__check').click()`)
  await waitFor(
    async () => {
      const task = (await getState()).tasks.find((item) => item.title === '重命名要保留的任务')
      return task && task.done && task.important ? task : null
    },
    { label: '任务标记完成与重要', timeout: 30000 },
  )

  await openListMenu()
  await q(`[...document.querySelectorAll('.list-menu__item')].find(b => b.textContent.includes('重命名列表')).click()`)
  await waitFor(async () => q(`!!document.querySelector('.dialog-input')`), { label: '重命名对话框' })
  const prefilled = await q(`document.querySelector('.dialog-input').value`)
  if (prefilled !== '改名前') throw new Error(`对话框没有预填当前名字：${prefilled}`)
  await q(`${SET_VALUE}('.dialog-input', '改名后')`)
  await q(`[...document.querySelectorAll('.modal button')].find(b => b.textContent.trim() === '保存').click()`)

  const renamed = await waitFor(
    async () => {
      const state = await getState()
      const target = state.lists.find((list) => list.name === '改名后')
      return target && !state.lists.some((list) => list.name === '改名前') ? target : null
    },
    { label: '列表重命名完成', timeout: 40000 },
  )
  step('重命名列表', `${beforeRename.path} → ${renamed.path}`)

  const kept = (await getState()).tasks.find((task) => task.title === '重命名要保留的任务')
  if (!kept) throw new Error('重命名后任务丢失')
  if (!kept.done || !kept.important) throw new Error(`重命名后状态丢失：done=${kept.done} important=${kept.important}`)
  if (kept.folder !== renamed.path) throw new Error(`任务仍指向旧文件夹：${kept.folder}`)
  step('重命名后任务与状态保留', `done=${kept.done} important=${kept.important} folder=${kept.folder}`)

  const titleAfterRename = await waitFor(
    async () => {
      const title = await q(`document.querySelector('.list-pane__title')?.textContent ?? null`)
      return title === '改名后' ? title : null
    },
    { label: '视图切到新列表', timeout: 10000 },
  )
  step('重命名后视图跟随新路径', titleAfterRename)

  // 改名后继续写入，落点应是新文件夹
  await addTask('改名后新增的任务')
  const written = await waitFor(
    async () => {
      const task = (await getState()).tasks.find((item) => item.title === '改名后新增的任务')
      return task && task.folder === renamed.path ? task : null
    },
    { label: '改名后新建任务落点', timeout: 40000 },
  )
  step('改名后继续写入', `落点 ${written.folder}`)

  // 重名被拒
  await openListMenu()
  await q(`[...document.querySelectorAll('.list-menu__item')].find(b => b.textContent.includes('重命名列表')).click()`)
  await waitFor(async () => q(`!!document.querySelector('.dialog-input')`), { label: '重命名对话框' })
  await q(`${SET_VALUE}('.dialog-input', '工作')`)
  await q(`[...document.querySelectorAll('.modal button')].find(b => b.textContent.trim() === '保存').click()`)
  const duplicate = await waitFor(
    async () => {
      const toast = await q(`document.querySelector('.toast')?.textContent ?? null`)
      return toast && toast.includes('已存在') ? toast : null
    },
    { label: '重名被拒绝', timeout: 15000 },
  )
  const stillTwo = (await getState()).lists.map((list) => list.name).sort().join(',')
  if (!stillTwo.includes('改名后') || !stillTwo.includes('工作')) throw new Error(`重名后列表异常：${stillTwo}`)
  step('重命名的重名被拒绝', duplicate)

  // 非法字符
  await openListMenu()
  await q(`[...document.querySelectorAll('.list-menu__item')].find(b => b.textContent.includes('重命名列表')).click()`)
  await waitFor(async () => q(`!!document.querySelector('.dialog-input')`), { label: '重命名对话框' })
  await q(`${SET_VALUE}('.dialog-input', 'a/b')`)
  await q(`[...document.querySelectorAll('.modal button')].find(b => b.textContent.trim() === '保存').click()`)
  const badName = await waitFor(
    async () => {
      const toast = await q(`document.querySelector('.toast')?.textContent ?? null`)
      return toast && toast.includes('不能包含') ? toast : null
    },
    { label: '非法改名被拒绝', timeout: 15000 },
  )
  step('重命名的非法字符被拒绝', badName)

  // 收件箱不可改名
  await clickNav('任务')
  await waitFor(async () => q(`document.querySelector('.list-pane__title')?.textContent === '任务'`), { label: '进入任务视图' })
  await openListMenu()
  const menuState = JSON.parse(
    await q(`JSON.stringify([...document.querySelectorAll('.list-menu__item')].map(b => ({ text: b.textContent.trim(), disabled: b.disabled })))`),
  )
  if (!menuState.every((item) => item.disabled)) throw new Error(`收件箱菜单未禁用：${JSON.stringify(menuState)}`)
  step('收件箱不可改名', JSON.stringify(menuState))
  await q(`document.querySelector('.list-menu__trigger').click()`)

  // 导航与列表图标
  const icons = JSON.parse(
    await q(`JSON.stringify({
      navInbox: document.querySelectorAll('.sidebar__nav .nav-item')[2].querySelector('svg')?.innerHTML.includes('<rect') ?? false,
      listHasIcon: !!document.querySelector('.sidebar__lists .nav-item svg'),
      dotGone: !document.querySelector('.nav-item__dot'),
    })`),
  )
  if (!icons.navInbox) throw new Error('「任务」没有用收件箱图标')
  if (!icons.listHasIcon) throw new Error('列表项没有图标')
  if (!icons.dotGone) throw new Error('列表项仍在用圆点')
  step('导航与列表图标', JSON.stringify(icons))

  // 清理改名相关数据
  for (const item of (await getState()).lists.filter((list) => list.name === '改名后')) {
    await q(`window.todo.deleteList({ path: ${JSON.stringify(item.path)} })`)
    await waitFor(async () => !(await getState()).lists.some((list) => list.name === '改名后'), {
      label: '清理改名列表',
      timeout: 40000,
    })
  }
  step('清理改名用例数据')

  // ---------- 布局与圆角 ----------
  const shell = JSON.parse(
    await q(`JSON.stringify({
      firstChild: document.querySelector('.sidebar').firstElementChild?.className ?? '',
      brand: !!document.querySelector('.sidebar__brand'),
      paneSearch: !!document.querySelector('.list-pane__search'),
      titleIcon: !!document.querySelector('.titlebar__icon'),
      titleName: document.querySelector('.titlebar__title')?.textContent ?? null,
      titleDrag: getComputedStyle(document.querySelector('.titlebar')).webkitAppRegion,
    })`),
  )
  if (shell.firstChild !== 'sidebar__search') throw new Error(`侧栏首元素不是搜索框：${shell.firstChild}`)
  if (shell.brand) throw new Error('侧栏仍在显示 logo 与名称')
  if (shell.paneSearch) throw new Error('任务区标题行仍有搜索框')
  if (!shell.titleIcon || shell.titleName !== 'Todo') throw new Error(`标题栏缺少图标或名称：${JSON.stringify(shell)}`)
  if (shell.titleDrag !== 'drag') throw new Error(`标题栏不可拖拽：${shell.titleDrag}`)
  step('侧栏与标题栏结构', `首元素 ${shell.firstChild}，标题栏「${shell.titleName}」可拖拽`)

  // ---------- 右键菜单 ----------
  await clickList('工作')
  await waitFor(async () => q(`document.querySelector('.list-pane__title')?.textContent === '工作'`), { label: '回到工作列表' })
  const menuTarget = await q(`document.querySelector('.task-row__title')?.textContent ?? null`)

  await openRowMenu(menuTarget)
  const menuItems = JSON.parse(
    await q(`JSON.stringify([...document.querySelectorAll('.context-menu > .context-menu__item, .context-menu__row > .context-menu__item')].map(b => b.textContent.trim().replace(/\s*›$/, '')))`),
  )
  const expectedItems = ['添加到「今天」', '添加到「重要」', '选择日期', '移动到列表', '删除任务']
  if (JSON.stringify(menuItems) !== JSON.stringify(expectedItems)) {
    throw new Error(`菜单项不符：${JSON.stringify(menuItems)}`)
  }
  step('右键菜单五项', menuItems.join(' / '))

  // 悬停「移动到列表」展开二级菜单
  const hoverTarget = JSON.parse(
    await q(`(() => {
      const item = [...document.querySelectorAll('.context-menu__item')].find(b => b.textContent.includes('移动到列表'))
      const b = item.getBoundingClientRect()
      return JSON.stringify({ x: Math.round(b.left + b.width / 2), y: Math.round(b.top + b.height / 2) })
    })()`),
  )
  await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: hoverTarget.x, y: hoverTarget.y, button: 'none' })
  await waitFor(async () => q(`!!document.querySelector('.context-menu__submenu')`), { label: '悬停展开二级菜单', timeout: 10000 })
  const submenuInfo = JSON.parse(
    await q(`(() => {
      const sub = document.querySelector('.context-menu__submenu')
      const panel = document.querySelector('.context-menu').getBoundingClientRect()
      const box = sub.getBoundingClientRect()
      return JSON.stringify({
        names: [...sub.querySelectorAll('.context-menu__item')].map(b => b.textContent.trim()),
        gap: Math.round(box.left - panel.right),
      })
    })()`),
  )
  if (submenuInfo.names.length === 0) throw new Error('二级菜单为空')
  // 二级菜单左边界贴着一级菜单右边界：不留缝也不重叠
  if (submenuInfo.gap !== 0) throw new Error(`二级菜单与一级菜单间距异常：${submenuInfo.gap}`)
  step('悬停展开二级菜单', `${submenuInfo.names.join(' / ')}（贴合间距 ${submenuInfo.gap}px）`)

  // 有二级菜单时右侧显示箭头
  const moveArrow = await q(`(() => {
    const item = [...document.querySelectorAll('.context-menu__item')].find(b => b.textContent.includes('移动到列表'))
    return !!(item && item.querySelector('.context-menu__arrow'))
  })()`)
  if (!moveArrow) throw new Error('「移动到列表」缺少子菜单箭头')
  step('二级菜单箭头', '移动到列表 ›')

  // 指针从一级菜单缓慢移向二级菜单时，中途停顿也不应收起
  const gapX = await q(`Math.round(document.querySelector('.context-menu').getBoundingClientRect().right) + 2`)
  await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: gapX, y: hoverTarget.y, button: 'none' })
  await wait(160)
  if (!(await q(`!!document.querySelector('.context-menu__submenu')`))) {
    throw new Error('指针经过两菜单间隙时二级菜单被收起')
  }
  const subBox = JSON.parse(
    await q(`(() => {
      const box = document.querySelector('.context-menu__submenu')?.getBoundingClientRect()
      return box ? JSON.stringify({ x: Math.round(box.left + 40), y: Math.round(box.top + 18) }) : 'null'
    })()`),
  )
  if (subBox !== null) {
    await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: subBox.x, y: subBox.y, button: 'none' })
    await wait(300)
    if (!(await q(`!!document.querySelector('.context-menu__submenu')`))) {
      throw new Error('指针进入二级菜单后菜单被收起')
    }
  }
  step('慢速移动不收起二级菜单', '经过间隙 160ms 仍保持展开')

  // 点外部关闭
  await q(`document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))`)
  await waitFor(async () => !(await q(`!!document.querySelector('.context-menu')`)), { label: '点外部关闭菜单' })
  step('点外部关闭菜单')

  // 添加到「今天」
  await openRowMenu(menuTarget)
  await clickMenuItem('添加到「今天」')
  const addedToday = await waitFor(
    async () => {
      const task = (await getState()).tasks.find((item) => item.title === menuTarget)
      return task && task.due === today ? task : null
    },
    { label: '右键添加到今天', timeout: 20000 },
  )
  step('右键添加到「今天」', `due=${addedToday.due}`)

  // 添加到「重要」
  await openRowMenu(menuTarget)
  await clickMenuItem('添加到「重要」')
  const addedImportant = await waitFor(
    async () => {
      const task = (await getState()).tasks.find((item) => item.title === menuTarget)
      return task && task.important ? task : null
    },
    { label: '右键添加到重要', timeout: 20000 },
  )
  step('右键添加到「重要」', `important=${addedImportant.important}`)

  // 选择日期
  await openRowMenu(menuTarget)
  await clickMenuItem('选择日期')
  await waitFor(async () => q(`!!document.querySelector('.context-menu__date')`), { label: '菜单内日期输入框' })
  await q(`${SET_VALUE}('.context-menu__date', '2026-12-30')`)
  const pickedDate = await waitFor(
    async () => {
      const task = (await getState()).tasks.find((item) => item.title === menuTarget)
      return task && task.due === '2026-12-30' ? task : null
    },
    { label: '右键选择日期', timeout: 20000 },
  )
  step('右键选择日期', `due=${pickedDate.due}`)

  // 移动到列表（点击展开二级菜单，避免依赖指针位置）
  await openRowMenu(menuTarget)
  await clickMenuItem('移动到列表')
  await waitFor(async () => q(`document.querySelectorAll('.context-menu__submenu .context-menu__item').length > 0`), {
    label: '移动二级菜单展开',
    timeout: 10000,
  })
  await q(`[...document.querySelectorAll('.context-menu__submenu .context-menu__item')].find(b => b.textContent.trim() === '任务').click()`)
  const moved = await waitFor(
    async () => {
      const task = (await getState()).tasks.find((item) => item.title === menuTarget)
      return task && task.folder === 'INBOX' ? task : null
    },
    { label: '移动到收件箱', timeout: 40000 },
  )
  step('右键移动到列表', `${moved.folder} uid=${moved.uid}`)

  // 移回工作列表，恢复用例数据（任务已不在当前视图，需切到收件箱）
  await clickNav('任务')
  await waitFor(async () => q(`document.querySelector('.list-pane__title')?.textContent === '任务'`), { label: '进入任务视图' })
  await openRowMenu(menuTarget)
  await clickMenuItem('移动到列表')
  await waitFor(async () => q(`document.querySelectorAll('.context-menu__submenu .context-menu__item').length > 0`), {
    label: '移动子菜单展开',
  })
  await q(`[...document.querySelectorAll('.context-menu__submenu .context-menu__item')].find(b => b.textContent.trim() === '工作').click()`)
  await waitFor(
    async () => {
      const task = (await getState()).tasks.find((item) => item.title === menuTarget)
      return task && task.folder === 'Todo-工作' ? task : null
    },
    { label: '移回工作列表', timeout: 40000 },
  )

  // 删除任务
  await clickList('工作')
  await waitFor(async () => q(`document.querySelector('.list-pane__title')?.textContent === '工作'`), { label: '回到工作列表' })
  await openRowMenu(menuTarget)
  await clickMenuItem('删除任务')
  await waitFor(async () => !(await getState()).tasks.some((task) => task.title === menuTarget), {
    label: '右键删除任务',
    timeout: 40000,
  })
  step('右键删除任务')

  // 拖拽移动：工作列表 → 收件箱「任务」
  await addTask('拖拽用任务', null)
  const dragTask = await waitFor(
    async () => (await getState()).tasks.find((task) => task.title === '拖拽用任务' && task.folder === 'Todo-工作') ?? null,
    { label: '创建拖拽用例任务', timeout: 30000 },
  )
  const started = await startDrag('拖拽用任务')
  if (started.data !== dragTask.id) throw new Error(`拖拽载荷不是任务 id：${started.data}`)
  if (!started.types.includes('text/plain')) throw new Error(`拖拽载荷类型缺失：${started.types}`)

  const inboxHover = await hoverDrop('nav', '任务')
  if (!inboxHover.prevented) throw new Error('收件箱没有接受 dragover')
  await waitFor(async () => (await highlightCount()) === 1, { label: '收件箱落点高亮' })

  const sourceHover = await hoverDrop('lists', '工作')
  if (sourceHover.prevented) throw new Error('源列表错误地接受了投放')
  await waitFor(async () => (await highlightCount()) === 0, { label: '源列表不高亮' })

  const importantHover = await hoverDrop('nav', '重要')
  if (importantHover.prevented) throw new Error('「重要」错误地接受了投放')

  await hoverDrop('nav', '任务')
  await waitFor(async () => (await highlightCount()) === 1, { label: '再次高亮收件箱' })
  await q(`(() => {
    const side = document.querySelector('.sidebar')
    const box = side.getBoundingClientRect()
    side.dispatchEvent(new DragEvent('dragleave', { bubbles: true, clientX: Math.round(box.right + 40), clientY: 200, dataTransfer: new DataTransfer() }))
  })()`)
  await waitFor(async () => (await highlightCount()) === 0, { label: '离开侧栏清高亮' })

  await hoverDrop('nav', '任务')
  await waitFor(async () => (await highlightCount()) === 1, { label: '落下前高亮收件箱' })
  const dropped = await dropOn('nav', '任务')
  if (!dropped.prevented) throw new Error('drop 没有被接受')
  await endDrag('拖拽用任务')
  const dragMoved = await waitFor(
    async () => {
      const task = (await getState()).tasks.find((item) => item.title === '拖拽用任务')
      return task && task.folder === 'INBOX' ? task : null
    },
    { label: '拖拽移动到收件箱', timeout: 40000 },
  )
  if ((await highlightCount()) !== 0) throw new Error('落下后仍残留高亮')
  if (await q(`!!document.querySelector('.task-row--dragging')`)) throw new Error('落下后仍残留拖拽态')
  step('拖拽到收件箱', `${dragMoved.folder} uid=${dragMoved.uid}`)

  // 取消拖动：只 dragstart + dragend，任务不动且不留状态
  await clickNav('任务')
  await waitFor(async () => q(`document.querySelector('.list-pane__title')?.textContent === '任务'`), { label: '进入任务视图' })
  await startDrag('拖拽用任务')
  await endDrag('拖拽用任务')
  await waitFor(async () => !(await q(`!!document.querySelector('.task-row--dragging')`)), { label: '取消后清拖拽态' })
  const afterCancel = (await getState()).tasks.find((item) => item.title === '拖拽用任务')
  if (!afterCancel || afterCancel.folder !== dragMoved.folder) throw new Error('取消拖动后任务位置变化')
  step('拖动取消不留状态', afterCancel.folder)

  // 搜索态的行可拖
  await setSearch('拖拽用任务')
  await waitFor(async () => (await q(`document.querySelectorAll('.task-row').length`)) === 1, { label: '搜索结果行' })
  if (!(await q(`document.querySelector('.task-row').draggable === true`))) throw new Error('搜索结果行不可拖')
  await setSearch('')
  step('搜索态任务行可拖')

  // 「今天」是标签视图，其中的行不可拖
  await q(`window.todo.updateTask({ taskId: ${JSON.stringify(dragTask.id)}, patch: { due: '${today}' } })`)
  await clickNav('今天')
  await waitFor(async () => q(`document.querySelector('.list-pane__title')?.textContent === '今天'`), { label: '进入今天视图' })
  const todayDraggable = await q(`(() => {
    const row = [...document.querySelectorAll('.task-row')].find(r => r.textContent.includes('拖拽用任务'))
    return row ? row.draggable : null
  })()`)
  if (todayDraggable !== false) throw new Error(`「今天」视图任务行不应可拖：${todayDraggable}`)
  step('「今天」视图任务行不可拖')

  // 已完成区可拖
  await clickNav('任务')
  await waitFor(async () => q(`document.querySelector('.list-pane__title')?.textContent === '任务'`), { label: '回到任务视图' })
  await q(`(() => {
    const row = [...document.querySelectorAll('.task-row')].find(r => r.textContent.includes('拖拽用任务'))
    row?.querySelector('.task-row__check').click()
  })()`)
  await waitFor(
    async () => {
      const task = (await getState()).tasks.find((item) => item.title === '拖拽用任务')
      return task && task.done ? true : null
    },
    { label: '标记完成', timeout: 30000 },
  )
  await q(`(() => { const t = document.querySelector('.completed__toggle'); if (t && t.textContent.trim() !== '收起') t.click() })()`)
  await waitFor(async () => q(`!!document.querySelector('.completed .task-row')`), { label: '已完成区展开' })
  if (!(await q(`document.querySelector('.completed .task-row').draggable === true`))) throw new Error('已完成行不可拖')
  await startDrag('拖拽用任务')
  await endDrag('拖拽用任务')
  await waitFor(async () => (await highlightCount()) === 0, { label: '已完成行拖拽收尾' })
  step('已完成任务行可拖')

  // 抽屉遮罩挡住任务行，无法从行上拖起
  await q(`document.querySelector('.completed .task-row')?.click()`)
  await waitFor(async () => q(`!!document.querySelector('.drawer')`), { label: '打开抽屉' })
  const covered = await q(`(() => {
    const row = document.querySelector('.completed .task-row')
    if (!row) return 'no-row'
    const box = row.getBoundingClientRect()
    const hit = document.elementFromPoint(Math.round(box.left + box.width / 2), Math.round(box.top + box.height / 2))
    return hit ? hit.className : 'none'
  })()`)
  if (!String(covered).includes('drawer')) throw new Error(`任务行没有被抽屉遮住：${covered}`)
  await q(`document.querySelector('.drawer-scrim')?.click()`)
  await waitFor(async () => !(await q(`!!document.querySelector('.drawer')`)), { label: '关闭抽屉' })
  step('抽屉开启时任务行不可拖', String(covered).slice(0, 30))

  // 回到工作列表，保持后续用例的视图前提
  await clickList('工作')
  await waitFor(async () => q(`document.querySelector('.list-pane__title')?.textContent === '工作'`), { label: '回到工作列表' })

  // 视觉参数：搜索框留白、激活底色、任务行距、对勾线宽、占位符
  const visuals = JSON.parse(
    await q(`(() => {
      const side = document.querySelector('.sidebar').getBoundingClientRect()
      const search = document.querySelector('.sidebar__search')
      const searchBox = search.getBoundingClientRect()
      const nav = document.querySelector('.sidebar__nav').getBoundingClientRect()
      const active = [...document.querySelectorAll('.sidebar .nav-item')].find(b => b.className.split(/\\s+/).includes('nav-item--active'))
      const rows = [...document.querySelectorAll('.task-row')]
      const list = document.querySelector('.task-list')
      const check = document.querySelector('.task-row__check svg')
      const gap = rows.length >= 2 ? Math.round(rows[1].getBoundingClientRect().top - rows[0].getBoundingClientRect().bottom) : null
      return JSON.stringify({
        searchTop: Math.round(searchBox.top - side.top),
        searchBottom: Math.round(nav.top - searchBox.bottom),
        activeBg: active ? getComputedStyle(active).backgroundColor : null,
        rowGap: list ? getComputedStyle(list).rowGap : null,
        measuredGap: gap,
        checkStroke: check ? getComputedStyle(check).strokeWidth : null,
        placeholder: document.querySelector('.quick-add__input')?.placeholder ?? null,
      })
    })()`),
  )
  if (visuals.searchTop !== 8 || visuals.searchBottom !== 12) {
    throw new Error(`搜索框留白不符：${visuals.searchTop}/${visuals.searchBottom}`)
  }
  if (visuals.activeBg !== 'rgba(0, 0, 0, 0.06)') throw new Error(`激活底色不符：${visuals.activeBg}`)
  if (visuals.rowGap !== '3px') throw new Error(`任务行距不符：${visuals.rowGap}`)
  if (visuals.checkStroke !== '2.4px') throw new Error(`对勾线宽不符：${visuals.checkStroke}`)
  if (visuals.placeholder !== '添加任务') throw new Error(`占位符不符：${visuals.placeholder}`)
  step('视觉参数', `留白 ${visuals.searchTop}/${visuals.searchBottom}，激活 ${visuals.activeBg}，行距 ${visuals.rowGap}，勾 ${visuals.checkStroke}`)

  // 日期按钮：真实点击应直接弹面板，且锚在输入框位置（不是窗口左上角）
  await q(`(() => {
    window.__picker = 'not-called'
    window.__rect = null
    const orig = HTMLInputElement.prototype.showPicker
    HTMLInputElement.prototype.showPicker = function () {
      const box = this.getBoundingClientRect()
      window.__rect = { x: Math.round(box.left), y: Math.round(box.top) }
      try {
        const result = orig.call(this)
        window.__picker = 'ok'
        return result
      } catch (error) {
        window.__picker = 'throw:' + error.name
        throw error
      }
    }
  })()`)
  const calendarButton = JSON.parse(
    await q(`(() => {
      const button = document.querySelector('.quick-add button[title="设置截止日期"]')
      if (!button) return 'null'
      const box = button.getBoundingClientRect()
      return JSON.stringify({ x: box.left + box.width / 2, y: box.top + box.height / 2 })
    })()`),
  )
  if (calendarButton !== null) {
    await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: calendarButton.x, y: calendarButton.y, button: 'left', clickCount: 1 })
    await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: calendarButton.x, y: calendarButton.y, button: 'left', clickCount: 1 })
    const picker = await waitFor(
      async () => {
        const state = await q(`JSON.stringify({ result: window.__picker, rect: window.__rect })`)
        const parsed = JSON.parse(state)
        return parsed.result !== 'not-called' ? parsed : null
      },
      { label: '日期面板被调用', timeout: 15000 },
    )
    if (picker.result !== 'ok') throw new Error(`showPicker 未成功：${picker.result}`)
    if (!picker.rect || picker.rect.x <= 0 || picker.rect.y <= 0) {
      throw new Error(`面板锚点异常：${JSON.stringify(picker.rect)}`)
    }
    step('日期按钮直接弹面板', `showPicker=${picker.result}，锚点 ${picker.rect.x},${picker.rect.y}`)

    // 关掉原生面板并收起日期输入框
    await page.send('Input.dispatchKeyEvent', { type: 'keyDown', windowsVirtualKeyCode: 27, key: 'Escape' })
    await page.send('Input.dispatchKeyEvent', { type: 'keyUp', windowsVirtualKeyCode: 27, key: 'Escape' })
    await q(`document.querySelector('.quick-add__input')?.focus()`)
    await q(`document.querySelector('.quick-add__input')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`)
    await waitFor(async () => !(await q(`!!document.querySelector('.quick-add__date')`)), { label: '收起日期输入框', timeout: 10000 })
  }

  // 清空日期后应收回输入框，只留日历按钮
  await q(`document.querySelector('.quick-add button[title="设置截止日期"]').click()`)
  await waitFor(async () => q(`!!document.querySelector('.quick-add__date')`), { label: '日期输入框展开' })
  await q(`${SET_VALUE}('.quick-add__date', '2026-12-15')`)
  await waitFor(async () => (await q(`document.querySelector('.quick-add__date')?.value ?? null`)) === '2026-12-15', {
    label: '日期写入输入框',
  })
  await q(`${SET_VALUE}('.quick-add__date', '')`)
  await waitFor(async () => !(await q(`!!document.querySelector('.quick-add__date')`)), { label: '清空后收回输入框' })
  const calendarBack = await q(`!!document.querySelector('.quick-add button[title="设置截止日期"]')`)
  if (!calendarBack) throw new Error('清空日期后日历按钮没回来')
  step('清空日期后收回输入框')

  // 抽屉默认宽度
  await q(`(() => { const row = document.querySelector('.task-row'); if (row) row.click() })()`)
  await waitFor(async () => q(`!!document.querySelector('.drawer')`), { label: '抽屉打开' })
  await q(`(() => { const rs = document.querySelectorAll('.resizer'); rs[rs.length - 1].dispatchEvent(new MouseEvent('dblclick', { bubbles: true })) })()`)
  const drawerWidth = await waitFor(
    async () => {
      const value = await q(`Math.round(document.querySelector('.drawer').getBoundingClientRect().width)`)
      return value === 280 ? value : null
    },
    { label: '抽屉默认宽度 280', timeout: 5000 },
  )
  const titleSpacing = JSON.parse(
    await q(`(() => {
      const title = document.querySelector('.detail__title')
      const prev = title.previousElementSibling
      const next = title.nextElementSibling
      const box = title.getBoundingClientRect()
      return JSON.stringify({
        above: Math.round(box.top - prev.getBoundingClientRect().bottom),
        below: Math.round(next.getBoundingClientRect().top - box.bottom),
      })
    })()`),
  )
  if (titleSpacing.above !== 20 || titleSpacing.below !== 20) {
    throw new Error(`详情标题留白不符：上 ${titleSpacing.above} 下 ${titleSpacing.below}`)
  }
  await q(`document.querySelector('.drawer-scrim')?.click()`)
  await waitFor(async () => !(await q(`!!document.querySelector('.drawer')`)), { label: '关闭抽屉' })
  step('详情标题上下留白', `${titleSpacing.above} / ${titleSpacing.below}`)
  step('抽屉默认宽度', String(drawerWidth))

  // 已完成按钮与完成项之间留有间隙（切到用例自己的列表，避免动到用户任务）
  await clickList('工作')
  await waitFor(async () => q(`document.querySelector('.list-pane__title')?.textContent === '工作'`), { label: '进入工作列表' })
  const completedTarget = await q(`document.querySelector('.task-row__title')?.textContent ?? null`)
  await q(`document.querySelector('.task-row__check')?.click()`)
  await waitFor(
    async () => {
      const task = (await getState()).tasks.find((item) => item.title === completedTarget)
      return task && task.done ? true : null
    },
    { label: '任务标记完成', timeout: 30000 },
  )
  // 已完成区默认为收起，展开后再量间距
  await q(`(() => { const t = document.querySelector('.completed__toggle'); if (t && t.textContent.trim() !== '收起') t.click() })()`)
  await waitFor(async () => q(`document.querySelectorAll('.completed .task-row').length > 0`), { label: '已完成区展开', timeout: 15000 })
  const completedSpacing = await waitFor(
    async () => {
      const metrics = await q(`(() => {
        const toggle = document.querySelector('.completed__toggle')
        const row = document.querySelector('.completed .task-row')
        if (!toggle || !row) return null
        return String(Math.round(row.getBoundingClientRect().top - toggle.getBoundingClientRect().bottom))
      })()`)
      return metrics === '6' ? metrics : null
    },
    { label: '已完成区间距', timeout: 15000 },
  )
  step('已完成按钮与完成项间距', `${completedSpacing}px`)

  await q(`document.querySelector('.completed .task-row__check')?.click() ?? null`)
  await waitFor(
    async () => {
      const task = (await getState()).tasks.find((item) => item.title === completedTarget)
      return task && !task.done ? true : null
    },
    { label: '恢复未完成', timeout: 30000 },
  )
  const dividerShown = await q(`!!document.querySelector('.sidebar__divider')`)
  if (!dividerShown) throw new Error('有列表时缺少分隔线')
  const sectionTitleGone = await q(`!document.querySelector('.sidebar__section-title')`)
  if (!sectionTitleGone) throw new Error('「列表」标题仍在')
  step('侧栏分隔线', `有列表时分隔线存在，标题已移除`)

  const radius = JSON.parse(
    await q(`JSON.stringify({
      quickAdd: getComputedStyle(document.querySelector('.quick-add')).borderRadius,
      navItem: getComputedStyle(document.querySelector('.nav-item')).borderRadius,
    })`),
  )
  if (radius.quickAdd !== '4px' || radius.navItem !== '4px') throw new Error(`控件圆角不是 4px：${JSON.stringify(radius)}`)
  await q(`document.querySelector('.sidebar__footer .icon-button').click()`)
  await waitFor(async () => q(`!!document.querySelector('.modal__card')`), { label: '弹出对话框' })
  const modalRadius = await q(`getComputedStyle(document.querySelector('.modal__card')).borderRadius`)
  await q(`document.querySelector('.modal')?.click()`)
  await waitFor(async () => !(await q(`!!document.querySelector('.modal')`)), { label: '关闭对话框' })
  if (modalRadius !== '8px') throw new Error(`弹窗圆角不是 8px：${modalRadius}`)
  step('圆角对齐 Material', `控件 ${radius.quickAdd} / 弹窗 ${modalRadius}`)

  // 输入框贴底：底边间距与左右一致，且滚动不移动
  await clickList('工作')
  await waitFor(async () => q(`document.querySelector('.list-pane__title')?.textContent === '工作'`), { label: '回到工作列表' })
  const gapBefore = JSON.parse(
    await q(`(() => {
      const b = document.querySelector('.quick-add').getBoundingClientRect()
      return JSON.stringify({ bottom: Math.round(window.innerHeight - b.bottom), left: Math.round(b.left) })
    })()`),
  )
  await q(`(() => { const body = document.querySelector('.list-pane__body'); if (body) body.scrollTop = body.scrollHeight })()`)
  await wait(200)
  const gapAfter = JSON.parse(
    await q(`(() => {
      const b = document.querySelector('.quick-add').getBoundingClientRect()
      return JSON.stringify({ bottom: Math.round(window.innerHeight - b.bottom), left: Math.round(b.left) })
    })()`),
  )
  const paneLeft = await q(`Math.round(document.querySelector('.list-pane').getBoundingClientRect().left)`)
  if (gapBefore.bottom !== gapAfter.bottom) throw new Error(`滚动后输入框位置变化：${gapBefore.bottom} → ${gapAfter.bottom}`)
  if (gapBefore.bottom !== gapBefore.left - paneLeft) {
    throw new Error(`底边间距与左右不一致：bottom=${gapBefore.bottom} left=${gapBefore.left - paneLeft}`)
  }
  step('输入框贴底且间距一致', `距底 ${gapBefore.bottom}, 距左 ${gapBefore.left - paneLeft}`)

  // 遮罩只盖任务区，侧栏仍可点
  await q(`(() => { const row = document.querySelector('.task-row'); if (row) row.click() })()`)
  await waitFor(async () => q(`!!document.querySelector('.drawer-layer')`), { label: '抽屉打开' })
  const scrim = JSON.parse(
    await q(`(() => {
      const layer = document.querySelector('.drawer-layer').getBoundingClientRect()
      const side = document.querySelector('.sidebar').getBoundingClientRect()
      return JSON.stringify({ layerLeft: Math.round(layer.left), sidebarRight: Math.round(side.right), layerRight: Math.round(layer.right), win: window.innerWidth })
    })()`),
  )
  if (scrim.layerLeft < scrim.sidebarRight) throw new Error(`遮罩盖住了侧栏：${JSON.stringify(scrim)}`)
  if (scrim.layerRight < scrim.win - 2) throw new Error(`遮罩没盖到右缘：${JSON.stringify(scrim)}`)
  await clickNav('今天')
  const switched = await waitFor(async () => {
    const title = await q(`document.querySelector('.list-pane__title')?.textContent ?? null`)
    return title === '今天' ? title : null
  }, { label: '抽屉开启时侧栏可点' })
  step('遮罩只覆盖任务区', `左界 ${scrim.layerLeft} / 侧栏右缘 ${scrim.sidebarRight}，可点侧栏切到「${switched}」`)

  // 清理本轮新建的任务
  await deleteFixtures()
  step('清理视图用例数据')

  // 删除当前列表：先切回该列表（非列表视图下删除项是禁用的），再走 ⋯ 菜单 → 确认对话框
  await clickList('工作')
  await waitFor(async () => q(`document.querySelector('.list-pane__title')?.textContent === '工作'`), { label: '回到工作列表' })
  await openListMenu()
  await q(`[...document.querySelectorAll('.list-menu__item')].find(b => b.textContent.includes('删除列表')).click()`)
  await waitFor(async () => q(`!!document.querySelector('.modal')`), { label: '删除确认对话框' })
  await q(`[...document.querySelectorAll('.modal button')].find(b => b.textContent.trim() === '删除').click()`)

  await waitFor(async () => !(await getState()).lists.some((list) => list.name === '工作'), {
    label: '列表被删除',
    timeout: 40000,
  })
  step('删除列表 → 邮箱文件夹一并移除')

  // 分隔线跟随列表数：有列表才画线，不假设邮箱为空（用户可能自己建了列表）
  const remainingLists = (await getState()).lists.length
  const dividerNow = await waitFor(
    async () => {
      const shown = await q(`!!document.querySelector('.sidebar__divider')`)
      return shown === remainingLists > 0 ? { shown } : null
    },
    { label: '分隔线与列表数量一致', timeout: 15000 },
  ).catch(() => null)
  if (dividerNow === null) throw new Error(`分隔线状态与列表数不符：剩余 ${remainingLists}`)
  const hintGone = !(await q(`!!document.querySelector('.sidebar__hint')`))
  if (!hintGone) throw new Error('空列表提示本应移除')
  step('分隔线随列表数显示', `剩余列表 ${remainingLists}，分隔线 ${dividerNow.shown}`)

  // 没有可移动的列表时，「移动到列表」应当置灰
  await clickNav('任务')
  await waitFor(async () => q(`document.querySelector('.list-pane__title')?.textContent === '任务'`), { label: '进入任务视图' })
  const inboxTask = await q(`document.querySelector('.task-row__title')?.textContent ?? null`)
  await openRowMenu(inboxTask)
  const otherLists = (await getState()).lists.length
  const moveState = JSON.parse(
    await q(`(() => {
      const item = [...document.querySelectorAll('.context-menu__item')].find(b => b.textContent.includes('移动到列表'))
      return JSON.stringify({ disabled: item ? item.disabled : null })
    })()`),
  )
  if (moveState.disabled !== (otherLists === 0)) {
    throw new Error(`置灰状态与可移动目标数不符：${JSON.stringify({ moveState, otherLists })}`)
  }
  await q(`document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))`)
  await waitFor(async () => !(await q(`!!document.querySelector('.context-menu')`)), { label: '关闭菜单' })
  step('移动到列表置灰跟随目标数', `可移动列表 ${otherLists}，disabled=${moveState.disabled}`)

  // 布局：左右两栏可拖拽调宽，双击恢复默认
  const widthOf = (selector) =>
    q(`(() => { const el = document.querySelector('${selector}'); return el ? Math.round(el.getBoundingClientRect().width) : null })()`)

  // 先复位到默认宽度，避免上一轮遗留的自定义宽度干扰断言
  await q(`document.querySelectorAll('.resizer')[0].dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`)
  await waitFor(async () => (await widthOf('.sidebar')) !== null, { label: '布局就绪' })
  const before = await widthOf('.sidebar')
  await q(`(() => {
    const r = document.querySelectorAll('.resizer')[0]
    const b = r.getBoundingClientRect()
    const x = b.left + 2, y = b.top + 100
    r.dispatchEvent(new MouseEvent('mousedown', { clientX: x, clientY: y, bubbles: true }))
    window.dispatchEvent(new MouseEvent('mousemove', { clientX: x + 80, clientY: y, bubbles: true }))
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
  })()`)
  const after = await waitFor(async () => {
    const value = await widthOf('.sidebar')
    return value > before ? value : null
  }, { label: '侧栏被拖宽' })
  step('拖动调整侧栏宽度', `${before} → ${after}`)

  await q(`document.querySelectorAll('.resizer')[0].dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`)
  const restored = await waitFor(async () => {
    const value = await widthOf('.sidebar')
    return value === before ? value : null
  }, { label: '双击恢复默认宽度' })
  step('双击恢复默认宽度', String(restored))

  console.log('\n=== 全部通过 ===')
} catch (error) {
  console.error('\n=== 失败 ===')
  console.error(error.message)
  try {
    const snapshot = await q(`JSON.stringify({
      title: document.querySelector('.list-pane__title')?.textContent ?? null,
      lists: [...document.querySelectorAll('.sidebar__lists .nav-item')].map(b => b.textContent.trim()),
      toast: document.querySelector('.toast')?.textContent ?? null,
      modal: !!document.querySelector('.modal'),
      menuOpen: !!document.querySelector('.list-menu__panel'),
      search: document.querySelector('.sidebar__search input')?.value ?? null,
    })`)
    console.error('现场:', snapshot)
  } catch {
    console.error('现场: 无法读取')
  }
  const shot = await page.send('Page.captureScreenshot', { format: 'png' }).catch(() => null)
  if (shot) {
    const { writeFileSync } = await import('node:fs')
    writeFileSync(new URL('./_fail.png', import.meta.url), Buffer.from(shot.data, 'base64'))
  }
  process.exitCode = 1
} finally {
  console.log('\n已执行步骤：')
  console.log(steps.join('\n'))
  page.close()
}
