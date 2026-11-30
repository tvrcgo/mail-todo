import { useLayoutEffect, useRef, useState } from 'react'

import { CalendarIcon, PlusIcon } from './Icons'

interface Props {
  placeholder: string
  onAdd: (title: string, due: string | null) => void
}

export function QuickAdd({ placeholder, onAdd }: Props) {
  const [title, setTitle] = useState('')
  const [due, setDue] = useState<string | null>(null)
  const [showDue, setShowDue] = useState(false)
  const dateRef = useRef<HTMLInputElement>(null)

  // 展开日期输入后就地弹原生面板，省掉「先聚焦再点小日历」这一步
  useLayoutEffect(() => {
    if (!showDue) return
    const input = dateRef.current
    if (!input) return
    // 刚插入的节点尚未布局，不先强制一次会把面板锚到窗口左上角
    input.getBoundingClientRect()
    try {
      input.showPicker()
    } catch {
      input.focus()
    }
  }, [showDue])

  const submit = () => {
    const value = title.trim()
    if (!value) return
    onAdd(value, due)
    setTitle('')
    setDue(null)
    setShowDue(false)
  }

  return (
    <div className="quick-add">
      <PlusIcon size={18} className="quick-add__icon" />
      <input
        className="quick-add__input"
        placeholder={placeholder}
        value={title}
        onChange={(event) => setTitle(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') submit()
          if (event.key === 'Escape') {
            setTitle('')
            setShowDue(false)
          }
        }}
      />
      {showDue ? (
        <input
          ref={dateRef}
          className="quick-add__date"
          type="date"
          value={due ?? ''}
          onChange={(event) => {
            const value = event.target.value || null
            setDue(value)
            // 清空日期后收回输入框，回到只有日历按钮的形态
            if (!value) setShowDue(false)
          }}
        />
      ) : (
        <button className="icon-button" title="设置截止日期" onClick={() => setShowDue(true)}>
          <CalendarIcon size={16} />
        </button>
      )}

    </div>
  )
}
