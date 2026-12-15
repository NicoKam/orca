// @vitest-environment happy-dom
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type * as BotCatalog from '@/lib/bot-catalog'
import {
  publishBots,
  readBotHostIds,
  readBotHostState,
  readHostBots,
  setBotHostListing
} from '@/lib/bot-catalog-snapshot'
import { useAppStore } from '@/store'
import { makeFolderWorkspace } from '@/store/folder-workspaces/folder-workspace.test-fixture'
import type { Bot } from '../../../../../shared/bot-types'
import { getDefaultSettings } from '../../../../../shared/orca-profiles/constants'
import DestinationSwitcher from './DestinationSwitcher'
import { RecentTabSwitcherOverlay } from './RecentTabSwitcherOverlay'

vi.mock('@/lib/bot-catalog', async (importOriginal) => ({
  ...(await importOriginal<typeof BotCatalog>()),
  readBotAvatarPng: async (bot: { id: string; hostId: string }) =>
    bot.id === 'missing-upload'
      ? null
      : bot.hostId === 'local'
        ? 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGN4VqHxHwAGVAKGyGjYMQAAAABJRU5ErkJggg=='
        : 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwarr0HwAE9gKGjhzv/AAAAABJRU5ErkJggg=='
}))

const REMOTE = 'runtime:avatar-isolation'
const initial = useAppStore.getState()
const hosts = readBotHostIds().map((hostId) => ({
  hostId,
  state: readBotHostState(hostId)!,
  bots: readHostBots(hostId)
}))

afterEach(() => {
  cleanup()
  useAppStore.setState(initial, true)
  setBotHostListing({ hosts, updateNeeded: [] })
  for (const host of hosts) {
    publishBots(host.bots, undefined, host.hostId)
  }
})

it('shows each same-id bot’s own configured picture, uses the bot fallback for absent pictures, and leaves workspace/tab icons intact', async () => {
  const bot: Bot = {
    id: 'avatar-isolation',
    name: 'Twin',
    hostId: 'local',
    folder: 'twin',
    folderWorkspaceId: 'twin-home',
    agent: 'claude',
    avatar: 'upload:avatar-isolation-v1',
    paused: false,
    createdAt: 1,
    updatedAt: 1,
    notifications: { needsPermission: false, taskComplete: false, couldNotFinish: false },
    members: [],
    slack: null,
    linear: null,
    github: null,
    chatSessionId: null
  }
  useAppStore.setState(useAppStore.getInitialState(), true)
  useAppStore.setState({
    settings: getDefaultSettings('/fixture'),
    activeModal: 'destination-switcher',
    folderWorkspaces: [
      makeFolderWorkspace({ id: 'ordinary-avatar', name: 'Workspace', executionHostId: 'local' })
    ]
  })
  setBotHostListing({
    hosts: [
      { hostId: 'local', state: 'live' },
      { hostId: REMOTE, state: 'live' }
    ],
    updateNeeded: []
  })
  publishBots([
    bot,
    { ...bot, id: 'no-avatar', name: 'No picture', avatar: null },
    { ...bot, id: 'missing-upload', name: 'Missing picture' }
  ])
  publishBots([bot], undefined, REMOTE)
  render(<DestinationSwitcher />)
  const rows = screen.getAllByRole('option')
  const local = rows.find(
    (row) => row.getAttribute('data-value') === 'bot:local\0avatar-isolation'
  )!
  const remote = rows.find(
    (row) => row.getAttribute('data-value') === `bot:${REMOTE}\0avatar-isolation`
  )!
  await waitFor(() => {
    expect(local.querySelector('img')?.getAttribute('src')).toBe(
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGN4VqHxHwAGVAKGyGjYMQAAAABJRU5ErkJggg=='
    )
    expect(remote.querySelector('img')?.getAttribute('src')).toBe(
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwarr0HwAE9gKGjhzv/AAAAABJRU5ErkJggg=='
    )
  })
  for (const name of ['No picture', 'Missing picture']) {
    const row = rows.find((candidate) => candidate.textContent === `${name}Bot`)!
    expect(row.querySelector('img')).toBeNull()
    expect(row.querySelector('svg.lucide-bot')).not.toBeNull()
  }
  const workspace = rows.find(
    (row) => row.getAttribute('data-value') === 'workspace:local|folder:ordinary-avatar'
  )!
  expect(workspace.querySelector('img')).toBeNull()
  expect(workspace.querySelector('svg.lucide-folder')).not.toBeNull()
  cleanup()
  render(
    <RecentTabSwitcherOverlay
      items={[
        {
          type: 'terminal',
          id: 'terminal',
          key: 'terminal',
          label: 'Terminal',
          contentType: 'terminal'
        },
        { type: 'browser', id: 'browser', key: 'browser', label: 'Browser', contentType: 'browser' }
      ]}
      selectedIndex={0}
      onSelect={() => {}}
      onCancel={() => {}}
    />
  )
  const tabs = screen.getAllByRole('option')
  expect(tabs[0]!.querySelector('svg[class*="terminal"]')).not.toBeNull()
  expect(tabs[1]!.querySelector('svg.lucide-earth')).not.toBeNull()
  expect(tabs.flatMap((row) => Array.from(row.querySelectorAll('img')))).toEqual([])
})
