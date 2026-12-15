import { useAppStore } from '@/store'
import { activateCyclableTab } from '@/lib/workspace/tabs/ipc-tab-switch'
import { activateFloatingWorkspaceCyclableTab } from '@/components/floating-terminal/workspace/floating-workspace-terminal-actions'
import { focusWindowByKey } from '@/lib/workspace/ownership/window-ownership-client'
import { FLOATING_TERMINAL_WORKTREE_ID } from '../../../../../shared/workspace/identity/floating-workspace-id'
import type { WindowWorkspaceRef } from '../../../../../shared/window-ownership/window-claims'
import type { RecentTabSwitcherItem } from './recent-tab-switching'

export function commitRecentTabItem(
  tab: RecentTabSwitcherItem,
  targetWorktreeId: string,
  targetRef: WindowWorkspaceRef | null
): void {
  if (tab.ownerWindowKey) {
    const ref =
      tab.ownerHostId && tab.ownerWorkspaceKey
        ? { hostId: tab.ownerHostId, workspaceKey: tab.ownerWorkspaceKey }
        : targetRef
    const select = typeof window !== 'undefined' ? window.api?.ownership?.select : undefined
    if (select && ref) {
      void select(ref, { focus: true, ...(tab.tabId ? { tabId: tab.tabId } : {}) })
    } else {
      void focusWindowByKey(tab.ownerWindowKey)
    }
    return
  }
  const store = useAppStore.getState()
  if (targetWorktreeId === FLOATING_TERMINAL_WORKTREE_ID) {
    activateFloatingWorkspaceCyclableTab(store, tab)
  } else {
    activateCyclableTab(store, tab)
  }
}
