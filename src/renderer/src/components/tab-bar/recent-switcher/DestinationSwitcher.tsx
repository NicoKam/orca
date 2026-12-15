import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Bot, Check, Folder } from 'lucide-react'
import {
  CommandDialog,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList
} from '@/components/ui/command'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { BotAvatar } from '@/components/bots/BotAvatar'
import { parseBotAvatar } from '../../../../../shared/bot-avatar'
import { buildRecentSwitcherDestinations } from './recent-switcher-targets'
import { commitSwitcherItem } from './recent-switcher-navigation'
import { useDestinationSwitcherKeys } from './use-destination-switcher-keys'
import { useDestinationSwitcherVisibility } from './use-destination-switcher-visibility'
import {
  readDestinationSwitcherDirection,
  readDestinationSwitcherModifier
} from '@/lib/app-commands/destination-switcher-command'

export default function DestinationSwitcher(): React.JSX.Element {
  const t = useTranslate()
  const [items] = useState(() => buildRecentSwitcherDestinations(useAppStore.getState()))
  const [query, setQuery] = useState('')
  const [selectedKey, setSelectedKey] = useState(() => {
    const current = items.findIndex((item) => item.isCurrent)
    const index =
      readDestinationSwitcherModifier() && current !== -1
        ? (current + readDestinationSwitcherDirection() + items.length) % items.length
        : 0
    return items[index]?.key ?? ''
  })
  const closed = useRef(false)
  const committed = useRef(false)
  const filtered = useMemo(() => {
    const tokens = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean)
    return tokens.length
      ? items.filter((item) => {
          const text =
            `${item.label} ${item.kind} ${item.hostLabel ?? ''} ${item.hostId}`.toLocaleLowerCase()
          return tokens.every((token) => text.includes(token))
        })
      : items
  }, [items, query])
  const keys = useMemo(() => filtered.map((item) => item.key), [filtered])
  const value = filtered.some((item) => item.key === selectedKey)
    ? selectedKey
    : (filtered[0]?.key ?? '')
  const visibility = useDestinationSwitcherVisibility(value, query)
  const close = useCallback((): void => {
    closed.current = true
    const store = useAppStore.getState()
    if (store.activeModal === 'destination-switcher') {
      store.closeModal()
    }
  }, [])
  useEffect(
    () =>
      window.api?.ui?.onWindowActiveChanged?.((active) => {
        if (!active) {
          close()
        }
      }),
    [close]
  )
  const select = (key: string): void => {
    if (closed.current || useAppStore.getState().activeModal !== 'destination-switcher') {
      return
    }
    const item = filtered.find((candidate) => candidate.key === key)
    if (!item) {
      return
    }
    committed.current = true
    close()
    commitSwitcherItem(item)
  }
  useDestinationSwitcherKeys({
    keys,
    value,
    highlight: (key) => {
      visibility.revealSelection()
      setSelectedKey(key)
    },
    select,
    close
  })
  const title = t('quickSwitcher.destinationsTitle', 'Switch bots and workspaces')
  return (
    <CommandDialog
      open
      onOpenChange={(open) => !open && close()}
      overlayProps={{
        onClick: (event) => {
          if (event.target === event.currentTarget) {
            close()
          }
        }
      }}
      onCloseAutoFocus={(event) => {
        if (committed.current) {
          event.preventDefault()
        }
      }}
      title={title}
      description={t('quickSwitcher.search', 'Search bots and workspaces...')}
      shouldFilter={false}
      contentClassName="top-[12vh] w-[min(32rem,calc(100vw-3rem))]"
      commandProps={{
        label: title,
        loop: true,
        value,
        onValueChange: setSelectedKey,
        onKeyDownCapture: visibility.revealSelection,
        onPointerMoveCapture: visibility.onPointerMoveCapture,
        className: 'jump-palette-command'
      }}
    >
      <CommandInput
        variant="switcher"
        placeholder={t('quickSwitcher.search', 'Search bots and workspaces...')}
        value={query}
        onValueChange={(next) => {
          visibility.revealSelection()
          setQuery(next)
          setSelectedKey('')
        }}
      />
      <CommandList
        ref={visibility.listRef}
        className="max-h-[min(24rem,60vh)] scroll-pt-0 scroll-pb-0"
      >
        {filtered.length === 0 ? (
          <CommandEmpty>{t('quickSwitcher.noResults', 'No matching destinations')}</CommandEmpty>
        ) : null}
        {filtered.map((item) => (
          <CommandItem
            key={item.key}
            value={item.key}
            ref={item.key === value ? visibility.selectedRowRef : undefined}
            onSelect={() => select(item.key)}
            data-current={item.isCurrent || undefined}
            aria-current={item.isCurrent ? 'location' : undefined}
            selection="palette"
            density="workspace"
          >
            {item.kind === 'bot' ? (
              <BotAvatar
                bot={item.bot}
                className="size-4 rounded text-3xs"
                fallback={
                  parseBotAvatar(item.bot.avatar)?.kind === 'emoji' ? undefined : (
                    <Bot className="size-3.5 text-muted-foreground" />
                  )
                }
              />
            ) : (
              <Folder className="size-3.5 shrink-0 text-muted-foreground" />
            )}
            <span className="min-w-0 flex-1 truncate">{item.label}</span>
            {item.isCurrent ? (
              <Check
                className="size-3.5 shrink-0 text-muted-foreground"
                aria-label={t('quickSwitcher.current', 'Current')}
              />
            ) : null}
            <span className="text-2xs text-muted-foreground">
              {item.kind === 'bot'
                ? t('quickSwitcher.bot', 'Bot')
                : t('quickSwitcher.workspace', 'Workspace')}
            </span>
            {item.hostLabel ? (
              <span className="max-w-24 truncate text-2xs text-muted-foreground">
                {item.hostLabel}
              </span>
            ) : null}
            {item.kind === 'bot' && item.status ? (
              <span className="text-2xs text-muted-foreground">
                {item.status === 'offline'
                  ? t('quickSwitcher.offline', 'Offline')
                  : item.status === 'connecting'
                    ? t('quickSwitcher.connecting', 'Connecting')
                    : item.status === 'paused'
                      ? t('quickSwitcher.paused', 'Paused')
                      : t('quickSwitcher.needsYou', 'Needs you')}
              </span>
            ) : null}
          </CommandItem>
        ))}
      </CommandList>
    </CommandDialog>
  )
}
