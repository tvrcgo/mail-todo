import { useState } from 'react'

import type { ListInfo, ViewId } from '../../shared/types'
import { GearIcon, InboxIcon, ListIcon, PlusIcon, SearchIcon, StarIcon, SunIcon } from './Icons'

interface Props {
  view: ViewId
  inboxPath: string | null
  lists: ListInfo[]
  counts: Record<string, number>
  query: string
  dragFolder: string | null
  onQueryChange: (value: string) => void
  onSelect: (view: ViewId) => void
  onOpenSettings: () => void
  onCreateList: () => void
  onDropTask: (listPath: string) => void
}

export function Sidebar({
  view,
  inboxPath,
  lists,
  counts,
  query,
  dragFolder,
  onQueryChange,
  onSelect,
  onOpenSettings,
  onCreateList,
  onDropTask,
}: Props) {
  const [dropPath, setDropPath] = useState<string | null>(null)
  const taskView: ViewId = inboxPath ? `list:${inboxPath}` : 'all'
  // 拖拽结束后 dragFolder 归零，残留的 dropPath 不应继续点亮任何项
  const highlight = dragFolder === null ? null : dropPath

  // 源列表不接受投放：拖拽开始时任务本来就属于它
  const dropTarget = (event: React.DragEvent): string | null => {
    if (dragFolder === null) return null
    const item = (event.target as HTMLElement).closest('[data-list-path]')
    const path = item?.getAttribute('data-list-path') ?? null
    return path !== null && path !== dragFolder ? path : null
  }

  return (
    <aside
      className="sidebar"
      onDragOver={(event) => {
        const path = dropTarget(event)
        if (!path) {
          setDropPath(null)
          return
        }
        event.preventDefault()
        event.dataTransfer.dropEffect = 'move'
        setDropPath(path)
      }}
      onDragLeave={(event) => {
        // 拖拽事件的 relatedTarget 常为空，用坐标判断是否真的离开了侧栏
        const box = event.currentTarget.getBoundingClientRect()
        if (event.clientX > box.left && event.clientX < box.right && event.clientY > box.top && event.clientY < box.bottom) return
        setDropPath(null)
      }}
      onDrop={(event) => {
        const path = dropTarget(event)
        setDropPath(null)
        if (!path) return
        event.preventDefault()
        onDropTask(path)
      }}
    >
      <label className="sidebar__search">
        <SearchIcon size={14} />
        <input value={query} placeholder="搜索所有任务" onChange={(event) => onQueryChange(event.target.value)} />
      </label>

      <nav className="sidebar__nav">
        <NavItem
          icon={<SunIcon />}
          label="今天"
          count={counts.today}
          active={view === 'today'}
          onClick={() => onSelect('today')}
        />
        <NavItem
          icon={<StarIcon />}
          label="重要"
          count={counts.important}
          active={view === 'important'}
          onClick={() => onSelect('important')}
        />
        <NavItem
          icon={<InboxIcon />}
          label="任务"
          count={counts[taskView] ?? 0}
          active={view === taskView}
          listPath={inboxPath}
          dropping={highlight !== null && highlight === inboxPath}
          onClick={() => onSelect(taskView)}
        />
      </nav>

      <div className="sidebar__section">
        {lists.length > 0 ? <div className="sidebar__divider" /> : null}
        <div className="sidebar__lists">
          {lists.map((list) => (
            <button
              key={list.path}
              className={`nav-item ${view === `list:${list.path}` ? 'nav-item--active' : ''} ${
                highlight === list.path ? 'nav-item--drop' : ''
              }`}
              data-list-path={list.path}
              onClick={() => onSelect(`list:${list.path}`)}
            >
              <span className="nav-item__icon">
                <ListIcon />
              </span>
              <span className="nav-item__label">{list.name}</span>
              {counts[`list:${list.path}`] ? <span className="nav-item__count">{counts[`list:${list.path}`]}</span> : null}
            </button>
          ))}
        </div>
      </div>

      <div className="sidebar__footer">
        <button className="nav-item sidebar__settings" onClick={onOpenSettings}>
          <GearIcon />
          <span className="nav-item__label">设置</span>
        </button>
        <button className="icon-button" title="新建列表" onClick={onCreateList}>
          <PlusIcon size={16} />
        </button>
      </div>
    </aside>
  )
}

interface NavItemProps {
  icon: React.ReactNode
  label: string
  count: number
  active: boolean
  onClick: () => void
  listPath?: string | null
  dropping?: boolean
}

function NavItem({ icon, label, count, active, onClick, listPath, dropping }: NavItemProps) {
  return (
    <button
      className={`nav-item ${active ? 'nav-item--active' : ''} ${dropping ? 'nav-item--drop' : ''}`}
      data-list-path={listPath ?? undefined}
      onClick={onClick}
    >
      <span className="nav-item__icon">{icon}</span>
      <span className="nav-item__label">{label}</span>
      {count ? <span className="nav-item__count">{count}</span> : null}
    </button>
  )
}
