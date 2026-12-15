import { toast } from 'sonner'
import { useAppStore } from '@/store'
import { translate } from '@/i18n/i18n'
import { openBotFromSidebar } from '@/components/bots/BotRow'
import {
  activeTabOf,
  readListedBot,
  requestOpenedChatFocus
} from '@/components/bots/bot-palette-open-focus'
import {
  advanceBotPaletteGeneration,
  revealBotSidebarRowAfterOpen
} from '@/components/bots/reveal-bot-sidebar-row'
import { botSidebarEntryKey } from '@/components/bots/bot-sidebar-entry-keys'
import { readHostBots } from '@/lib/bot-catalog-snapshot'
import { activateAndRevealWorkspace } from '@/lib/workspace/activation/worktree-activation'
import { queueWorkspaceActivationTerminalFocus } from '@/lib/workspace/activation/workspace-activation-terminal-focus'
import { routeWorkspaceSelectionToOwner } from '@/lib/workspace/ownership/window-ownership-client'
import { folderWorkspaceKey } from '../../../../../shared/workspace/identity/workspace-scope'
import type { RecentSwitcherDestination } from './recent-switcher-targets'

export function commitSwitcherItem(selected: RecentSwitcherDestination): void {
  const generation = advanceBotPaletteGeneration()
  if (selected.kind === 'bot') {
    const bot = readHostBots(selected.hostId).find((candidate) => candidate.id === selected.bot.id)
    if (!bot) {
      toast.error(translate('bots.notFound', 'Bot no longer exists'))
      return
    }
    openBotFromSidebar(bot, () => {
      const tabId = activeTabOf(folderWorkspaceKey(bot.folderWorkspaceId))
      if (tabId) {
        revealBotSidebarRowAfterOpen({
          sidebarKey: botSidebarEntryKey(bot),
          readEntry: () => readListedBot(bot),
          generation,
          destinationTabId: tabId
        })
      }
    })
    return
  }
  if (selected.kind === 'workspace') {
    const state = useAppStore.getState()
    if (!state.getKnownWorktreeById(selected.workspaceId, selected.hostId)) {
      toast.error(
        translate('auto.components.WorktreeJumpPalette.2c38630a01', 'Workspace no longer exists')
      )
      return
    }
    if (routeWorkspaceSelectionToOwner(selected.workspaceId, selected.hostId)) {
      return
    }
    const activation = activateAndRevealWorkspace(selected.workspaceId, {
      executionHostId: selected.hostId,
      navigationIntent: 'user-open'
    })
    if (activation) {
      queueWorkspaceActivationTerminalFocus(selected.workspaceId, activation)
      requestOpenedChatFocus(activeTabOf(selected.workspaceId))
    }
  }
}
