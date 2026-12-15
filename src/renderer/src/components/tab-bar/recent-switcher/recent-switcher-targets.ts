import type { ExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import type { Bot } from '../../../../../shared/bot-types'
import type { Worktree } from '../../../../../shared/worktree/types'
import { folderWorkspaceKey } from '../../../../../shared/workspace/identity/workspace-scope'
import { getFolderWorkspaceWorktree } from '../../../../../shared/folder-workspaces/folder-workspace-worktree'
import { isWorktreeRetiredByRemoval } from '../../../../../shared/worktree/removal/removal-visibility'
import { readBots, readBotHostState, readBotWaits } from '@/lib/bot-catalog-snapshot'
import { selectBotsEnabled } from '@/lib/bots-enabled'
import { botRefKey } from '@/lib/bot-hosts'
import { selectBotComputerLabel } from '@/components/bots/use-bot-host-label'
import { resolveQualifiedIndexedFolderWorkspace } from '@/store/folder-workspaces/folder-workspace-record-index'
import { getIndexedReposById } from '@/store/repos/repository-catalog-index'
import { withoutUnlistedSessionWorkspaces } from '@/store/terminals/hydration/unlisted-session-workspaces'
import {
  selectFolderWorkspaces,
  selectWorktreesByRepo
} from '@/store/workspaces/catalog/workspace-record-fields'
import {
  readHiddenVmCheckouts,
  withoutHiddenVmWorktreesByRepo
} from '@/runtime/ephemeral-vm/vm-create-hidden-checkouts'
import {
  dedupePaletteWorktrees,
  getPaletteWorktreeExecutionHostId
} from '@/lib/workspace/search/palette-repo-resolution'
import { getIndexedRepoExecutionHostLookup } from '@/lib/workspace/ownership/repo-owner-index'
import { getWorktreeVisitTimestamp } from '@/lib/workspace/activation/worktree-visit-recency'
import { resolveWorktreeExecutionHost } from '../../../../../shared/execution-host/worktree-execution-host-resolution'
import type { AppState } from '@/store/types'

export type RecentSwitcherDestination = {
  key: string
  label: string
  hostId: ExecutionHostId
  hostLabel: string | null
  isCurrent: boolean
} & (
  | { kind: 'bot'; bot: Bot; status: 'offline' | 'connecting' | 'paused' | 'needs-you' | null }
  | { kind: 'workspace'; workspaceId: string }
)

function compareDestinations(a: RecentSwitcherDestination, b: RecentSwitcherDestination): number {
  return (
    a.label.localeCompare(b.label) ||
    a.kind.localeCompare(b.kind) ||
    a.hostId.localeCompare(b.hostId) ||
    a.key.localeCompare(b.key)
  )
}

export function buildRecentSwitcherDestinations(state: AppState): RecentSwitcherDestination[] {
  const bots = selectBotsEnabled(state) ? readBots() : []
  const homes = new Set(
    bots.map((bot) => `${bot.hostId}|${folderWorkspaceKey(bot.folderWorkspaceId)}`)
  )
  const isCurrent = (workspaceId: string, hostId: ExecutionHostId): boolean =>
    state.activeView === 'terminal' &&
    state.activeWorktreeId === workspaceId &&
    state.activeWorkspaceExecutionHostId === hostId
  const botTargets: RecentSwitcherDestination[] = bots.map((bot) => {
    const hostState = readBotHostState(bot.hostId)
    return {
      kind: 'bot',
      key: `bot:${botRefKey(bot)}`,
      label: bot.name,
      bot,
      hostId: bot.hostId,
      hostLabel: selectBotComputerLabel(state, bot.hostId),
      isCurrent: isCurrent(folderWorkspaceKey(bot.folderWorkspaceId), bot.hostId),
      status:
        hostState === 'offline' || hostState === 'connecting'
          ? hostState
          : bot.paused
            ? 'paused'
            : readBotWaits(bot).length > 0
              ? 'needs-you'
              : null
    }
  })
  const folders: Worktree[] = []
  for (const folder of selectFolderWorkspaces(state)) {
    const resolved = resolveQualifiedIndexedFolderWorkspace(
      state,
      folder.id,
      folder.executionHostId ?? undefined
    )
    if (resolved.kind === 'selected' && resolved.value.workspace === folder) {
      folders.push(getFolderWorkspaceWorktree(folder, resolved.value))
    }
  }
  const worktrees = withoutUnlistedSessionWorkspaces(
    Object.values(
      withoutHiddenVmWorktreesByRepo(selectWorktreesByRepo(state), readHiddenVmCheckouts())
    ).flat(),
    (repoId) => getIndexedReposById(state.repos, repoId)
  )
  const workspaceTargets: RecentSwitcherDestination[] = []
  const seen = new Set<string>()
  const repoOwners = getIndexedRepoExecutionHostLookup(state.repos)
  for (const workspace of dedupePaletteWorktrees([...worktrees, ...folders])) {
    const owner = resolveWorktreeExecutionHost(repoOwners, {
      repoId: workspace.repoId,
      hostId: getPaletteWorktreeExecutionHostId(workspace)
    })
    if (
      owner.kind !== 'resolved' ||
      workspace.isArchived ||
      isWorktreeRetiredByRemoval(workspace)
    ) {
      continue
    }
    const hostId = owner.hostId
    const identity = `${hostId}|${workspace.id}`
    if (homes.has(identity) || seen.has(identity)) {
      continue
    }
    seen.add(identity)
    workspaceTargets.push({
      kind: 'workspace',
      key: `workspace:${identity}`,
      label: workspace.displayName || workspace.branch || workspace.path,
      workspaceId: workspace.id,
      hostId,
      hostLabel: selectBotComputerLabel(state, hostId),
      isCurrent: isCurrent(workspace.id, hostId)
    })
  }
  const targets = [...botTargets, ...workspaceTargets]
  const visits = new Map(
    targets.map((target) => [
      target.key,
      getWorktreeVisitTimestamp(state.lastVisitedAtByWorktreeId, {
        id:
          target.kind === 'bot'
            ? folderWorkspaceKey(target.bot.folderWorkspaceId)
            : target.workspaceId,
        hostId: target.hostId
      }) ?? 0
    ])
  )
  return targets.sort(
    (a, b) =>
      Number(b.isCurrent) - Number(a.isCurrent) ||
      visits.get(b.key)! - visits.get(a.key)! ||
      compareDestinations(a, b)
  )
}
