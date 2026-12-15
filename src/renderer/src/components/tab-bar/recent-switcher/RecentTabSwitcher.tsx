import React, { useCallback, useEffect, useRef, useState } from 'react'
import { lazyWithRetry } from '@/app-shell/startup/lazy-with-retry'
import { useAppStore } from '../../../store/index'
import { getShortcutPlatform } from '../../../lib/keyboard/shortcut-platform'
import { FLOATING_TERMINAL_WORKTREE_ID } from '../../../../../shared/workspace/identity/floating-workspace-id'
import { isFloatingWorkspacePanelFocused } from '@/components/floating-terminal/workspace/floating-workspace-terminal-actions'
import {
  isRecentTabSwitcherCommitRelease,
  matchesRecentTabSwitcherChord
} from '../../../../../shared/keybindings/window-shortcut-policy'
import type { WindowWorkspaceRef } from '../../../../../shared/window-ownership/window-claims'
import type { OtherWindowTabOverview } from '../../../../../shared/window-ownership/window-ownership-contracts'
import {
  splitWindowsElsewhere,
  workspaceRefForRenderer
} from '@/lib/workspace/ownership/window-ownership-client'
import {
  buildRecentTabSwitcherModel,
  getNextRecentTabSwitcherIndex,
  normalizeCtrlTabOrderMode,
  type RecentTabSwitcherItem
} from './recent-tab-switching'
import { commitRecentTabItem } from './recent-tab-navigation'
import { addAppKeyListener, removeAppKeyListener } from '@/lib/keyboard/app-keyboard-router'
import { isModalBackdropShown } from '@/lib/overlay-interaction/visible-overlay'

const LazyRecentTabSwitcherOverlay = lazyWithRetry(
  () =>
    import('./RecentTabSwitcherOverlay').then((module) => ({
      default: module.RecentTabSwitcherOverlay
    })),
  { reloadKey: 'recent-tab-switcher-overlay' }
)

type SwitcherState = {
  items: RecentTabSwitcherItem[]
  selectedIndex: number
  targetWorktreeId: string
  targetRef: WindowWorkspaceRef | null
  otherWindowTabs: readonly OtherWindowTabOverview[]
}

type PendingLookup = {
  generation: number
  targetWorktreeId: string
  targetRef: WindowWorkspaceRef
  directions: (1 | -1)[]
  released: boolean
  fallbackItem?: RecentTabSwitcherItem
}

function sameWorkspaceRef(a: WindowWorkspaceRef, b: WindowWorkspaceRef): boolean {
  return a.hostId === b.hostId && a.workspaceKey === b.workspaceKey
}

function isLiveWorkspaceRef(targetRef: WindowWorkspaceRef): boolean {
  const liveState = useAppStore.getState()
  if (liveState.activeView !== 'terminal' || !liveState.activeWorktreeId) {
    return false
  }
  const liveRef = workspaceRefForRenderer(
    liveState.activeWorktreeId,
    liveState.activeWorkspaceExecutionHostId
  )
  return sameWorkspaceRef(liveRef, targetRef)
}

function consumeKeyboardEvent(event: KeyboardEvent): void {
  event.preventDefault()
  event.stopPropagation()
}

export default function RecentTabSwitcher(): React.JSX.Element | null {
  const [switcher, setSwitcher] = useState<SwitcherState | null>(null)
  const switcherRef = useRef<SwitcherState | null>(null)
  const pendingRef = useRef<PendingLookup | null>(null)
  const openGenerationRef = useRef(0)

  const setSwitcherState = useCallback((next: SwitcherState | null): void => {
    switcherRef.current = next
    setSwitcher(next)
  }, [])

  const openOrAdvance = useCallback(
    (direction: 1 | -1): void => {
      const current = switcherRef.current
      if (pendingRef.current) {
        if (!pendingRef.current.released) {
          pendingRef.current.directions.push(direction)
          if (!current) {
            return
          }
        } else {
          // A new Ctrl+Tab supersedes a released pending lookup before its reply arrives.
          openGenerationRef.current += 1
          pendingRef.current = null
        }
      }
      if (current) {
        setSwitcherState({
          ...current,
          selectedIndex: getNextRecentTabSwitcherIndex(
            current.items.length,
            current.selectedIndex,
            direction
          )
        })
        return
      }
      const store = useAppStore.getState()
      const switchingChannel = store.activeModal === 'destination-switcher'
      if (switchingChannel) {
        store.closeModal()
      } else if (store.activeModal !== 'none' || (!current && isModalBackdropShown())) {
        return
      }
      const targetWorktreeId = isFloatingWorkspacePanelFocused()
        ? FLOATING_TERMINAL_WORKTREE_ID
        : store.activeWorktreeId
      const isFloating = targetWorktreeId === FLOATING_TERMINAL_WORKTREE_ID
      if ((!isFloating && store.activeView !== 'terminal') || !targetWorktreeId) {
        return
      }
      const targetRef = isFloating
        ? null
        : workspaceRefForRenderer(targetWorktreeId, store.activeWorkspaceExecutionHostId)

      const mode = normalizeCtrlTabOrderMode(store.settings?.ctrlTabOrderMode)
      const otherWindowTabs: readonly OtherWindowTabOverview[] = []
      const model = buildRecentTabSwitcherModel(
        store,
        targetWorktreeId,
        mode,
        otherWindowTabs,
        targetRef?.hostId
      )
      const items = model?.items ?? []
      const activeIndex = model?.activeIndex ?? -1
      if (items.length > 1) {
        setSwitcherState({
          items,
          selectedIndex: getNextRecentTabSwitcherIndex(items.length, activeIndex, direction),
          targetWorktreeId,
          targetRef,
          otherWindowTabs
        })
      }

      // First open on a split workspace: append tabs held by other windows once fetched.
      if (
        !current &&
        !isFloating &&
        targetRef &&
        splitWindowsElsewhere(targetRef.workspaceKey, targetRef.hostId).length > 0 &&
        typeof window !== 'undefined' &&
        typeof window.api?.ownership?.listOtherWindowTabs === 'function'
      ) {
        const generation = (openGenerationRef.current += 1)
        pendingRef.current = {
          generation,
          targetWorktreeId,
          targetRef,
          directions: [direction],
          released: false
        }
        const commitFallback = (pending: PendingLookup | null): void => {
          if (pending?.released && pending.fallbackItem && isLiveWorkspaceRef(targetRef)) {
            openGenerationRef.current += 1
            commitRecentTabItem(pending.fallbackItem, targetWorktreeId, targetRef)
          }
        }
        void window.api.ownership
          .listOtherWindowTabs()
          .then((entries) => {
            if (openGenerationRef.current !== generation) {
              if (pendingRef.current?.generation === generation) {
                pendingRef.current = null
              }
              return
            }
            const pending =
              pendingRef.current?.generation === generation ? pendingRef.current : null
            if (pending) {
              pendingRef.current = null
            }
            const matching = entries.filter(
              (entry) =>
                entry.hostId === targetRef.hostId && entry.workspaceKey === targetRef.workspaceKey
            )
            if (matching.length === 0) {
              commitFallback(pending)
              return
            }
            const liveState = useAppStore.getState()
            const activeSwitcher = switcherRef.current
            if (activeSwitcher) {
              if (
                !activeSwitcher.targetRef ||
                !sameWorkspaceRef(activeSwitcher.targetRef, targetRef)
              ) {
                return
              }
            } else if (!isLiveWorkspaceRef(targetRef)) {
              return
            }
            const nextModel = buildRecentTabSwitcherModel(
              liveState,
              targetWorktreeId,
              normalizeCtrlTabOrderMode(liveState.settings?.ctrlTabOrderMode),
              matching,
              targetRef.hostId
            )
            if (!nextModel) {
              commitFallback(pending)
              return
            }
            const nextItems = nextModel.items
            let nextIndex = nextModel.activeIndex
            for (const step of pending?.directions ?? [direction]) {
              nextIndex = getNextRecentTabSwitcherIndex(nextItems.length, nextIndex, step)
            }
            if (pending?.released) {
              openGenerationRef.current += 1
              const selected = nextItems[nextIndex]
              if (selected) {
                commitRecentTabItem(selected, targetWorktreeId, targetRef)
              }
              return
            }
            setSwitcherState({
              items: nextItems,
              selectedIndex: nextIndex,
              targetWorktreeId,
              targetRef,
              otherWindowTabs: matching
            })
          })
          .catch(() => {
            if (pendingRef.current?.generation === generation) {
              const pending = pendingRef.current
              pendingRef.current = null
              if (openGenerationRef.current === generation) {
                commitFallback(pending)
              }
            }
          })
      }
    },
    [setSwitcherState]
  )

  const commit = useCallback((): void => {
    if (isModalBackdropShown()) {
      openGenerationRef.current += 1
      pendingRef.current = null
      setSwitcherState(null)
      return
    }
    const current = switcherRef.current
    if (pendingRef.current) {
      if (!pendingRef.current.released) {
        pendingRef.current.released = true
        if (current) {
          pendingRef.current.fallbackItem = current.items[current.selectedIndex]
          setSwitcherState(null)
        }
      }
      return
    }
    if (current) {
      openGenerationRef.current += 1
      setSwitcherState(null)
      const selected = current.items[current.selectedIndex]
      if (selected) {
        commitRecentTabItem(selected, current.targetWorktreeId, current.targetRef)
      }
    }
  }, [setSwitcherState])

  const cancel = useCallback((): void => {
    openGenerationRef.current += 1
    pendingRef.current = null
    setSwitcherState(null)
  }, [setSwitcherState])

  const selectItem = useCallback(
    (key: string): void => {
      const current = switcherRef.current
      const selected = current?.items.find((item) => item.key === key)
      if (!current || !selected) {
        return
      }
      openGenerationRef.current += 1
      pendingRef.current = null
      setSwitcherState(null)
      commitRecentTabItem(selected, current.targetWorktreeId, current.targetRef)
    },
    [setSwitcherState]
  )

  useEffect(
    () =>
      useAppStore.subscribe((state) => {
        if (state.activeModal !== 'none' && (switcherRef.current || pendingRef.current)) {
          cancel()
        }
      }),
    [cancel]
  )

  useEffect(() => {
    const unsubscribeKeyDown = window.api.ui.onCtrlTabKeyDown(({ shiftKey }) => {
      openOrAdvance(shiftKey ? -1 : 1)
    })
    const unsubscribeKeyUp = window.api.ui.onCtrlTabKeyUp(commit)
    return () => {
      unsubscribeKeyDown()
      unsubscribeKeyUp()
    }
  }, [commit, openOrAdvance])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.isComposing || event.defaultPrevented) {
        return
      }
      const store = useAppStore.getState()
      if (matchesRecentTabSwitcherChord(event, getShortcutPlatform(), store.keybindings)) {
        // Respect configured bindings for renderer-dispatched keys that bypass Electron’s native input path.
        consumeKeyboardEvent(event)
        openOrAdvance(event.shiftKey ? -1 : 1)
        return
      }
      if (!switcherRef.current && !pendingRef.current) {
        return
      }
      if (event.key === 'Escape') {
        consumeKeyboardEvent(event)
        cancel()
      } else if (switcherRef.current && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
        consumeKeyboardEvent(event)
        openOrAdvance(event.key === 'ArrowDown' ? 1 : -1)
      }
    }
    const onKeyUp = (event: KeyboardEvent): void => {
      const awaitingRelease = Boolean(
        switcherRef.current || (pendingRef.current && !pendingRef.current.released)
      )
      if (
        !awaitingRelease ||
        !isRecentTabSwitcherCommitRelease(
          event,
          getShortcutPlatform(),
          useAppStore.getState().keybindings
        )
      ) {
        return
      }
      consumeKeyboardEvent(event)
      commit()
    }
    addAppKeyListener('keydown', onKeyDown)
    addAppKeyListener('keyup', onKeyUp)
    const unsubscribeWindowActive = window.api?.ui?.onWindowActiveChanged?.((active) => {
      if (!active) {
        cancel()
      }
    })
    return () => {
      removeAppKeyListener('keydown', onKeyDown)
      removeAppKeyListener('keyup', onKeyUp)
      unsubscribeWindowActive?.()
    }
  }, [cancel, commit, openOrAdvance])

  if (!switcher) {
    return null
  }

  return (
    <React.Suspense fallback={null}>
      <LazyRecentTabSwitcherOverlay
        items={switcher.items}
        selectedIndex={switcher.selectedIndex}
        onSelect={selectItem}
        onCancel={cancel}
      />
    </React.Suspense>
  )
}
