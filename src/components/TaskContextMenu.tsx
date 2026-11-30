import { useEffect, useLayoutEffect, useRef, useState } from 'react'

import type { ListInfo, Task } from '../../shared/types'
import { CalendarIcon, InboxIcon, ListIcon, StarIcon, SunIcon, TrashIcon } from './Icons'

interface Props {
  task: Task
  x: number
  y: number
  inboxPath: string | null
  lists: ListInfo[]
  onClose: () => void
  onAddToday: () => void
  onAddImportant: () => void
  onPickDate: (due: string) => void
  onMove: (listPath: string) => void
  onDelete: () => void
}

export function TaskContextMenu({
  task,
  x,
  y,
  inboxPath,
  lists,
  onClose,
  onAddToday,
  onAddImportant,
  onPickDate,
  onMove,
  onDelete,
}: Props) {
  const panelRef = useRef<HTMLDivElement>(null)
  const dateRef = useRef<HTMLInputElement>(null)
  const [showDate, setShowDate] = useState(false)
  const [showMove, setShowMove] = useState(false)
  const closeTimer = useRef<number | null>(null)

  // 指针从一级菜单移向二级菜单时会短暂经过两者的间隙，留一点缓冲再收，否则来不及移过去
  const openMove = () => {
    if (closeTimer.current !== null) {
      window.clearTimeout(closeTimer.current)
      closeTimer.current = null
    }
    setShowMove(true)
  }

  const scheduleCloseMove = () => {
    if (closeTimer.current !== null) window.clearTimeout(closeTimer.current)
    closeTimer.current = window.setTimeout(() => setShowMove(false), 220)
  }

  useEffect(() => {
    return () => {
      if (closeTimer.current !== null) window.clearTimeout(closeTimer.current)
    }
  }, [])

  // 超出视口时向内收，避免菜单跑出屏幕
  useLayoutEffect(() => {
    const panel = panelRef.current
    if (!panel) return
    const box = panel.getBoundingClientRect()
    panel.style.left = `${Math.min(x, window.innerWidth - box.width - 8)}px`
    panel.style.top = `${Math.min(y, window.innerHeight - box.height - 8)}px`
  }, [x, y, showMove, showDate])

  useLayoutEffect(() => {
    if (!showDate) return
    const input = dateRef.current
    if (!input) return
    input.getBoundingClientRect()
    try {
      input.showPicker()
    } catch {
      input.focus()
    }
  }, [showDate])


  useEffect(() => {
    const onPointerDown = (event: MouseEvent) => {
      if (panelRef.current?.contains(event.target as Node)) return
      onClose()
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('mousedown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('scroll', onClose, true)
    return () => {
      window.removeEventListener('mousedown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('scroll', onClose, true)
    }
  }, [onClose])

  const targets = [
    ...(inboxPath ? [{ path: inboxPath, name: '任务', inbox: true }] : []),
    ...lists.map((list) => ({ path: list.path, name: list.name, inbox: false })),
  ].filter((target) => target.path !== task.folder)

  return (
    <div className="context-menu" ref={panelRef} style={{ left: x, top: y }}>
      <button className="context-menu__item" onClick={onAddToday}>
        <SunIcon />
        添加到「今天」
      </button>
      <button className="context-menu__item" disabled={task.important} onClick={onAddImportant}>
        <StarIcon filled={task.important} />
        添加到「重要」
      </button>
      <button
        className="context-menu__item"
        onClick={() => {
          setShowMove(false)
          setShowDate((value) => !value)
        }}
      >
        <CalendarIcon />
        选择日期
      </button>
      {showDate ? (
        <input
          ref={dateRef}
          className="context-menu__date"
          type="date"
          defaultValue={task.due ?? ''}
          onChange={(event) => {
            if (event.target.value) onPickDate(event.target.value)
          }}
        />
      ) : null}

      <div className="context-menu__row" onMouseEnter={openMove} onMouseLeave={scheduleCloseMove}>
        <button
          className="context-menu__item context-menu__item--submenu"
          disabled={targets.length === 0}
          onClick={() => setShowMove((value) => !value)}
        >
          <ListIcon />
          移动到列表
          {targets.length > 0 ? <span className="context-menu__arrow">›</span> : null}
        </button>
        {showMove && targets.length > 0 ? (
          <div className="context-menu__submenu" onMouseEnter={openMove} onMouseLeave={scheduleCloseMove}>
            {targets.map((target) => (
              <button key={target.path} className="context-menu__item" onClick={() => onMove(target.path)}>
                {target.inbox ? <InboxIcon /> : <ListIcon />}
                {target.name}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      <div className="context-menu__divider" />
      <button className="context-menu__item context-menu__item--danger" onClick={onDelete}>
        <TrashIcon />
        删除任务
      </button>
    </div>
  )
}
