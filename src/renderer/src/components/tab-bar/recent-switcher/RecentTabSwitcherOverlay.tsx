import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { FileText, GitCompare, GitGraph, Globe2, MessageSquare, TerminalSquare } from 'lucide-react'
import { WindowMarkerBadge } from '@/components/window-ownership/WindowMarkerBadge'
import { useTranslate } from '@/i18n/use-translate'
import type { RecentTabSwitcherItem } from './recent-tab-switching'

function TabIcon({ item }: { item: RecentTabSwitcherItem }): React.JSX.Element {
  const className = 'size-3.5 shrink-0 text-muted-foreground'
  if (item.type === 'terminal') {
    return <TerminalSquare className={className} />
  }
  if (item.type === 'browser') {
    return <Globe2 className={className} />
  }
  if (item.contentType === 'agent-session') {
    return <MessageSquare className={className} />
  }
  if (item.contentType === 'git-graph') {
    return <GitGraph className={className} />
  }
  if (
    item.contentType === 'diff' ||
    item.contentType === 'conflict-review' ||
    item.contentType === 'check-details'
  ) {
    return <GitCompare className={className} />
  }
  return <FileText className={className} />
}

export function RecentTabSwitcherOverlay({
  items,
  selectedIndex,
  onSelect,
  onCancel
}: {
  items: readonly RecentTabSwitcherItem[]
  selectedIndex: number
  onSelect: (key: string) => void
  onCancel: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const listRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' })
  }, [selectedIndex])
  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-start justify-center pt-[12vh]"
      onMouseDown={onCancel}
    >
      <div
        className="w-[min(22.5rem,calc(100vw-3rem))] overflow-hidden rounded-lg border border-border bg-popover text-popover-foreground shadow-floating"
        role="listbox"
        aria-label={t('quickSwitcher.tabsTitle', 'Switch tabs')}
        onMouseDown={(event) => {
          event.stopPropagation()
          event.preventDefault()
        }}
      >
        <div className="border-b border-border px-2 py-1 text-2xs font-semibold text-muted-foreground">
          {t('quickSwitcher.tabsTitle', 'Switch tabs')}
        </div>
        <div
          ref={listRef}
          className="scrollbar-sleek max-h-[min(24rem,60vh)] overflow-y-auto py-0.5"
        >
          {items.map((item, index) => {
            const selected = index === selectedIndex
            return (
              <button
                key={item.key}
                type="button"
                role="option"
                tabIndex={-1}
                aria-selected={selected}
                data-selected={selected}
                onClick={() => onSelect(item.key)}
                className="jump-palette-item flex h-7 w-full items-center gap-1.5 px-2 text-left text-xs text-foreground"
              >
                <TabIcon item={item} />
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
                <span className="shrink-0 text-2xs text-muted-foreground">
                  {t('quickSwitcher.tab', 'Tab')}
                </span>
                {item.ownerWindowKey ? <WindowMarkerBadge windowKey={item.ownerWindowKey} /> : null}
                {item.isDirty === true ? (
                  <span className="size-1.5 shrink-0 rounded-full bg-muted-foreground" />
                ) : null}
              </button>
            )
          })}
        </div>
      </div>
    </div>,
    document.body
  )
}
