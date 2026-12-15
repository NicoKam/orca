// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { useAppStore } from '@/store'
import { makeFolderWorkspace } from '@/store/folder-workspaces/folder-workspace.test-fixture'
import { makeWorktree } from '@/store/slices/worktrees/worktree.test-fixture'
import { TEST_REPO } from '@/store/repos/repo.test-fixture'
import { getDefaultSettings } from '../../../../../shared/orca-profiles/constants'
import type { Bot } from '../../../../../shared/bot-types'
import type { ExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import {
  publishBots,
  readHostBots,
  readBotHostIds,
  readBotHostState,
  setBotHostListing
} from '@/lib/bot-catalog-snapshot'
import { setWindowOwnershipSnapshot } from '@/lib/workspace/ownership/window-ownership-client'
import { workspaceIdentityOf } from '../../../../../shared/window-ownership/window-claims'
import { buildRecentTabSwitcherModel } from './recent-tab-switching'
import { buildRecentSwitcherDestinations } from './recent-switcher-targets'
import DestinationSwitcher from './DestinationSwitcher'
import { useGlobalKeybindings } from '@/hooks/app-commands/use-global-keybindings'
import { getShortcutPlatform } from '@/lib/keyboard/shortcut-platform'
import { getEffectiveKeybindingsForAction } from '../../../../../shared/keybindings/effective'
import RecentTabSwitcher from './RecentTabSwitcher'
import { registerNativeChatComposerReclaim } from '@/components/native-chat/composer/focus/native-chat-composer-focus-intent'
import { openBotFromSidebar } from '@/components/bots/BotRow'
import { getWorktreeVisitKey } from '@/lib/workspace/activation/worktree-visit-recency'

const REMOTE = 'runtime:switcher-test' as const
const WORKSPACE = 'repo1::/tmp/source'
const BOT: Bot = {
  id: 'same-id',
  name: 'Alpha',
  hostId: 'local',
  folder: 'alpha',
  folderWorkspaceId: 'bot-home',
  agent: 'claude',
  avatar: null,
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

function seedTabs(): void {
  const state = useAppStore.getState()
  const first = state.createUnifiedTab(WORKSPACE, 'agent-session', {
    entityId: 'first',
    label: 'First',
    activate: true
  })
  state.createUnifiedTab(WORKSPACE, 'agent-session', {
    entityId: 'second',
    label: 'Second',
    activate: false
  })
  useAppStore.setState({
    activeWorktreeId: WORKSPACE,
    activeWorkspaceExecutionHostId: 'local',
    activeView: 'terminal',
    activeTabType: 'agent-session',
    activeTabId: first.id,
    settings: { ...getDefaultSettings('/tmp'), ctrlTabOrderMode: 'sequential' }
  })
}

function SwitcherHarness(): React.JSX.Element {
  const visible = useAppStore((state) => state.activeModal === 'destination-switcher')
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: global dispatch reads only these layout/panel fields; no floating shortcut is exercised.
  useGlobalKeybindings({
    layout: { activeView: 'terminal', creationLayoutActive: false, workspaceChromeActive: true },
    floatingWorkspace: { open: false, visibleTabCount: 0 }
  } as Parameters<typeof useGlobalKeybindings>[0])
  return (
    <>
      <RecentTabSwitcher />
      {visible ? <DestinationSwitcher /> : null}
    </>
  )
}

function openDestinations(): void {
  const mac = getShortcutPlatform() === 'darwin'
  fireEvent.keyDown(window, { key: 'k', code: 'KeyK', metaKey: mac, ctrlKey: !mac, altKey: true })
}

const initialState = useAppStore.getState()
const initialHosts = readBotHostIds().map((hostId) => ({
  hostId,
  state: readBotHostState(hostId)!,
  bots: readHostBots(hostId)
}))
let originalApi: typeof window.api
let down: ((payload: { shiftKey: boolean }) => void) | undefined
let up: (() => void) | undefined
const windowActivity = new Set<(active: boolean) => void>()

beforeEach(() => {
  originalApi = window.api
  windowActivity.clear()
  useAppStore.setState(useAppStore.getInitialState(), true)
  setBotHostListing({ hosts: [{ hostId: 'local', state: 'live' }], updateNeeded: [] })
  publishBots([])
  down = undefined
  up = undefined
  window.api = {
    ...originalApi,
    ui: {
      ...originalApi?.ui,
      onWindowActiveChanged: (callback) => {
        windowActivity.add(callback)
        return () => windowActivity.delete(callback)
      },
      onCtrlTabKeyDown: (callback) => {
        down = callback
        return () => {
          down = undefined
        }
      },
      onCtrlTabKeyUp: (callback) => {
        up = callback
        return () => {
          up = undefined
        }
      }
    }
  }
})

afterEach(() => {
  cleanup()
  setWindowOwnershipSnapshot({ claims: [], ownerByWorkspace: {} })
  setBotHostListing({ hosts: initialHosts, updateNeeded: [] })
  for (const host of initialHosts) {
    publishBots(host.bots, undefined, host.hostId)
  }
  useAppStore.setState(initialState, true)
  window.api = originalApi
})

describe('recent switcher destinations', () => {
  it('keeps same-name same-id bots and workspaces on both hosts, hides only their own Home and retains working folders', () => {
    setBotHostListing({
      hosts: [
        { hostId: 'local', state: 'live' },
        { hostId: REMOTE, state: 'offline' }
      ],
      updateNeeded: []
    })
    publishBots([BOT])
    publishBots([BOT], undefined, REMOTE)
    const hosts: readonly ExecutionHostId[] = ['local', REMOTE]
    useAppStore.setState({
      folderWorkspaces: hosts.flatMap((executionHostId) => [
        makeFolderWorkspace({
          id: 'bot-home',
          name: 'Alpha Home',
          executionHostId: executionHostId
        }),
        makeFolderWorkspace({
          id: 'working',
          name: 'Working',
          executionHostId: executionHostId,
          botOwner: { botId: BOT.id, installationId: 'test-installation', how: 'created' }
        })
      ]),
      repos: [TEST_REPO, { ...TEST_REPO, executionHostId: REMOTE }],
      worktreesByRepo: {
        repo1: hosts.map((hostId) =>
          makeWorktree({
            id: WORKSPACE,
            repoId: 'repo1',
            hostId: hostId,
            displayName: 'Source'
          })
        )
      }
    })
    const targets = buildRecentSwitcherDestinations(useAppStore.getState())
    expect(targets.map((target) => [target.kind, target.hostId, target.label])).toEqual([
      ['bot', 'local', 'Alpha'],
      ['bot', REMOTE, 'Alpha'],
      ['workspace', 'local', 'Source'],
      ['workspace', REMOTE, 'Source'],
      ['workspace', 'local', 'Working'],
      ['workspace', REMOTE, 'Working']
    ])
    expect(new Set(targets.map((target) => target.key)).size).toBe(6)
    expect(targets[1]).toMatchObject({ kind: 'bot', status: 'offline' })
  })

  it('uses host-qualified Home visits for bots, current first and stable fallback, not catalog activity', async () => {
    setBotHostListing({
      hosts: [
        { hostId: 'local', state: 'live' },
        { hostId: REMOTE, state: 'live' }
      ],
      updateNeeded: []
    })
    publishBots([BOT])
    publishBots([BOT], undefined, REMOTE)
    const hosts: readonly ExecutionHostId[] = ['local', REMOTE]
    useAppStore.setState({
      folderWorkspaces: hosts.flatMap((hostId) => [
        makeFolderWorkspace({ id: 'bot-home', name: 'Home', executionHostId: hostId }),
        makeFolderWorkspace({ id: 'ordinary', name: 'Ordinary', executionHostId: hostId })
      ]),
      activeWorktreeId: 'folder:ordinary',
      activeWorkspaceExecutionHostId: 'local',
      activeView: 'terminal',
      lastVisitedAtByWorktreeId: {
        [getWorktreeVisitKey('folder:bot-home', 'local')]: 1,
        [getWorktreeVisitKey('folder:bot-home', REMOTE)]: 3,
        [getWorktreeVisitKey('folder:ordinary', REMOTE)]: 2
      }
    })
    const state = useAppStore.getState()
    state.createUnifiedTab('folder:bot-home', 'agent-session', {
      entityId: 'home',
      label: 'Home',
      activate: false
    })
    const identities = () =>
      buildRecentSwitcherDestinations(useAppStore.getState()).map((item) => [
        item.kind,
        item.hostId
      ])
    expect(identities()).toEqual([
      ['workspace', 'local'],
      ['bot', REMOTE],
      ['workspace', REMOTE],
      ['bot', 'local']
    ])
    const visits = useAppStore.getState().lastVisitedAtByWorktreeId
    publishBots([{ ...BOT, updatedAt: Date.now() + 10_000 }])
    expect(identities()).toEqual([
      ['workspace', 'local'],
      ['bot', REMOTE],
      ['workspace', REMOTE],
      ['bot', 'local']
    ])
    expect(useAppStore.getState().lastVisitedAtByWorktreeId).toBe(visits)
    await act(async () => {
      openBotFromSidebar(BOT, () => {})
    })
    expect(useAppStore.getState().activeWorktreeId).toBe('folder:bot-home')
    expect(identities()).toEqual([
      ['bot', 'local'],
      ['bot', REMOTE],
      ['workspace', REMOTE],
      ['workspace', 'local']
    ])
    expect(
      useAppStore.getState().lastVisitedAtByWorktreeId[
        getWorktreeVisitKey('folder:bot-home', REMOTE)
      ]
    ).toBe(3)
  })

  it('keeps unvisited fallback name order independent of TopTabs', () => {
    seedTabs()
    publishBots([{ ...BOT, name: 'Zulu' }])
    useAppStore.setState({
      folderWorkspaces: [
        makeFolderWorkspace({ id: 'ordinary', name: 'Alpha', executionHostId: 'local' })
      ]
    })
    const identities = () =>
      buildRecentSwitcherDestinations(useAppStore.getState()).map((item) => [item.kind, item.key])
    const original = identities()
    expect(original.map(([kind]) => kind)).toEqual(['workspace', 'bot'])
    publishBots([{ ...BOT, name: 'Alpha' }])
    expect(
      buildRecentSwitcherDestinations(useAppStore.getState()).map((item) => item.kind)
    ).toEqual(['bot', 'workspace'])
    publishBots([{ ...BOT, name: 'Zulu' }])
    const state = useAppStore.getState()
    const tabs = buildRecentTabSwitcherModel(state, WORKSPACE, 'sequential')!
    const group = state.groupsByWorktree[WORKSPACE]![0]!
    useAppStore.setState({
      groupsByWorktree: {
        [WORKSPACE]: [
          {
            ...group,
            activeTabId: tabs.items[1]!.tabId!,
            recentTabIds: [tabs.items[0]!.tabId!, tabs.items[1]!.tabId!]
          }
        ]
      },
      activeTabId: tabs.items[1]!.tabId!
    })
    expect(identities()).toEqual(original)
    useAppStore.setState({
      groupsByWorktree: { [WORKSPACE]: [{ ...group, tabOrder: [tabs.items[0]!.tabId!] }] },
      unifiedTabsByWorktree: { [WORKSPACE]: state.unifiedTabsByWorktree[WORKSPACE]!.slice(0, 1) }
    })
    expect(buildRecentTabSwitcherModel(useAppStore.getState(), WORKSPACE, 'sequential')).toBeNull()
    expect(identities()).toEqual(original)
    state.createUnifiedTab(WORKSPACE, 'agent-session', {
      entityId: 'third',
      label: 'Third',
      activate: true
    })
    expect(identities()).toEqual(original)
  })

  it('resolves a legacy local workspace from its repo, never from an ambiguous or missing host', () => {
    const legacy = makeWorktree({ id: WORKSPACE, repoId: 'repo1', displayName: 'Legacy' })
    useAppStore.setState({ repos: [TEST_REPO], worktreesByRepo: { repo1: [legacy] } })
    expect(buildRecentSwitcherDestinations(useAppStore.getState())).toMatchObject([
      { kind: 'workspace', hostId: 'local', workspaceId: WORKSPACE }
    ])
    useAppStore.setState({ repos: [TEST_REPO, { ...TEST_REPO, executionHostId: REMOTE }] })
    expect(buildRecentSwitcherDestinations(useAppStore.getState())).toEqual([])
    useAppStore.setState({ repos: [] })
    expect(buildRecentSwitcherDestinations(useAppStore.getState())).toEqual([])
  })
})

describe('recent switcher confirmation state', () => {
  it.each(['escape', 'blur', 'background'] as const)(
    'cancels by %s and ignores both native and renderer modifier release',
    async (kind) => {
      seedTabs()
      const first = useAppStore.getState().activeTabId
      render(<RecentTabSwitcher />)
      act(() => down?.({ shiftKey: false }))
      const list = await screen.findByRole('listbox')
      act(() => {
        if (kind === 'escape') {
          fireEvent.keyDown(window, { key: 'Escape' })
        } else if (kind === 'blur') {
          for (const listener of windowActivity) {
            listener(false)
          }
        } else {
          fireEvent.mouseDown(list.parentElement!)
        }
        up?.()
        fireEvent.keyUp(window, { key: 'Control', code: 'ControlLeft' })
      })
      expect(screen.queryByRole('listbox')).toBeNull()
      expect(useAppStore.getState().activeTabId).toBe(first)
      expect(useAppStore.getState().activeWorktreeId).toBe(WORKSPACE)
    }
  )

  it('confirms a bot once with Enter, not modifier release, preserving its last non-Home chat and composer focus', async () => {
    seedTabs()
    publishBots([BOT])
    useAppStore.setState({
      folderWorkspaces: [
        makeFolderWorkspace({ id: 'bot-home', name: 'Alpha', executionHostId: 'local' })
      ]
    })
    const state = useAppStore.getState()
    const home = state.createUnifiedTab('folder:bot-home', 'agent-session', {
      entityId: 'home-chat',
      label: 'Home',
      activate: false
    })
    const thread = state.createUnifiedTab('folder:bot-home', 'agent-session', {
      entityId: 'thread-chat',
      label: 'Thread',
      activate: true
    })
    useAppStore.setState({
      activeWorktreeId: WORKSPACE,
      activeTabId: state.getActiveTab(WORKSPACE)?.id ?? null
    })
    let homeFocus = 0
    let threadFocus = 0
    const unregisterHome = registerNativeChatComposerReclaim(
      home.id,
      () => {
        homeFocus += 1
      },
      null
    )
    const unregisterThread = registerNativeChatComposerReclaim(
      thread.id,
      () => {
        threadFocus += 1
      },
      null
    )
    try {
      render(<SwitcherHarness />)
      act(openDestinations)
      const input = await screen.findByRole('combobox')
      act(() => {
        up?.()
        fireEvent.keyUp(window, { key: 'Control', code: 'ControlLeft' })
        fireEvent.keyUp(window, { key: 'Meta', code: 'MetaLeft' })
      })
      expect(useAppStore.getState().activeWorktreeId).toBe(WORKSPACE)
      expect(screen.getByRole('combobox')).toBe(input)
      await act(async () => {
        fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' })
      })
      expect(useAppStore.getState().activeWorktreeId).toBe('folder:bot-home')
      expect(useAppStore.getState().getActiveTab('folder:bot-home')?.id).toBe(thread.id)
      expect(threadFocus).toBe(1)
      expect(homeFocus).toBe(0)
      expect(screen.queryByRole('listbox')).toBeNull()
    } finally {
      unregisterHome()
      unregisterThread()
    }
  })

  it('filters a frozen destination snapshot and selects a workspace through its real activation chain', async () => {
    seedTabs()
    publishBots([BOT])
    useAppStore.setState({
      folderWorkspaces: [
        makeFolderWorkspace({ id: 'ordinary', name: 'Ordinary', executionHostId: 'local' })
      ]
    })
    const destination = useAppStore
      .getState()
      .createUnifiedTab('folder:ordinary', 'agent-session', {
        entityId: 'ordinary-chat',
        label: 'Workspace chat',
        activate: false
      })
    render(<SwitcherHarness />)
    act(openDestinations)
    const input = await screen.findByRole('combobox')
    expect(screen.getAllByRole('option').map((row) => row.textContent)).toEqual([
      'AlphaBot',
      'OrdinaryWorkspace'
    ])
    publishBots([{ ...BOT, name: 'Renamed while open' }])
    await act(async () => {
      fireEvent.change(input, { target: { value: 'ordinary' } })
    })
    expect(screen.getAllByRole('option').map((row) => row.textContent)).toEqual([
      'OrdinaryWorkspace'
    ])
    await act(async () => {
      fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' })
    })
    expect(useAppStore.getState().activeWorktreeId).toBe('folder:ordinary')
    expect(useAppStore.getState().getActiveTab('folder:ordinary')?.id).toBe(destination.id)
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it.each(['escape', 'blur', 'background'] as const)(
    'cancels the destination panel by %s without late keyup navigation',
    async (kind) => {
      seedTabs()
      publishBots([BOT])
      const first = useAppStore.getState().activeTabId
      render(<SwitcherHarness />)
      act(openDestinations)
      await screen.findByRole('combobox')
      act(() => {
        if (kind === 'escape') {
          fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Escape', code: 'Escape' })
        } else if (kind === 'blur') {
          for (const listener of windowActivity) {
            listener(false)
          }
        } else {
          const backdrop = document.querySelector('[data-slot="dialog-overlay"]')!
          fireEvent.pointerDown(backdrop, { pointerType: 'mouse', button: 0 })
          fireEvent.mouseDown(backdrop, { button: 0 })
          fireEvent.pointerUp(backdrop, { pointerType: 'mouse', button: 0 })
          fireEvent.mouseUp(backdrop, { button: 0 })
          fireEvent.click(backdrop, { button: 0 })
        }
        up?.()
        fireEvent.keyUp(window, { key: 'Control', code: 'ControlLeft' })
      })
      expect(screen.queryByRole('combobox')).toBeNull()
      expect(useAppStore.getState().activeWorktreeId).toBe(WORKSPACE)
      expect(useAppStore.getState().activeTabId).toBe(first)
    }
  )

  it('switches channels without confirming the other pending selection, and keeps single-tab Ctrl+Tab closed', async () => {
    seedTabs()
    publishBots([BOT])
    render(<SwitcherHarness />)
    const first = useAppStore.getState().activeTabId
    act(() => down?.({ shiftKey: false }))
    await screen.findByRole('listbox', { name: 'Switch tabs' })
    expect(screen.getAllByRole('option').map((row) => row.textContent)).toEqual([
      'FirstTab',
      'SecondTab'
    ])
    act(openDestinations)
    await screen.findByRole('combobox')
    expect(screen.getAllByRole('option').map((row) => row.textContent)).toEqual(['AlphaBot'])
    act(() => up?.())
    expect(useAppStore.getState().activeTabId).toBe(first)
    act(() => down?.({ shiftKey: false }))
    await screen.findByRole('listbox', { name: 'Switch tabs' })
    expect(screen.queryByRole('combobox')).toBeNull()
    act(() => fireEvent.keyDown(window, { key: 'Escape' }))
    const state = useAppStore.getState()
    const group = state.groupsByWorktree[WORKSPACE]![0]!
    act(() => {
      useAppStore.setState({
        groupsByWorktree: { [WORKSPACE]: [{ ...group, tabOrder: [first!] }] },
        unifiedTabsByWorktree: { [WORKSPACE]: state.unifiedTabsByWorktree[WORKSPACE]!.slice(0, 1) }
      })
      down?.({ shiftKey: false })
      up?.()
    })
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(useAppStore.getState().activeTabId).toBe(first)
  })

  it('uses arrow selection and mouse confirmation without invoking Tab navigation', async () => {
    seedTabs()
    publishBots([BOT])
    useAppStore.setState({
      folderWorkspaces: [
        makeFolderWorkspace({ id: 'ordinary', name: 'Ordinary', executionHostId: 'local' })
      ]
    })
    const tab = useAppStore.getState().createUnifiedTab('folder:ordinary', 'agent-session', {
      entityId: 'ordinary-chat',
      label: 'Existing',
      activate: false
    })
    render(<SwitcherHarness />)
    act(openDestinations)
    const input = await screen.findByRole('combobox')
    await act(async () => {
      fireEvent.keyDown(input, { key: 'ArrowDown', code: 'ArrowDown' })
    })
    expect(
      screen.getByRole('option', { name: 'Ordinary Workspace' }).getAttribute('aria-selected')
    ).toBe('true')
    await act(async () => {
      fireEvent.click(screen.getByRole('option', { name: 'Ordinary Workspace' }))
    })
    act(() => up?.())
    expect(useAppStore.getState().activeWorktreeId).toBe('folder:ordinary')
    expect(useAppStore.getState().getActiveTab('folder:ordinary')?.id).toBe(tab.id)
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it('preserves saved bindings and yields the new default to an existing global override on every platform', () => {
    for (const platform of ['darwin', 'linux', 'win32'] as const) {
      expect(getEffectiveKeybindingsForAction('workspace.switchDestinations', platform)).toEqual([
        'Mod+Alt+K'
      ])
      expect(
        getEffectiveKeybindingsForAction('workspace.switchDestinations', platform, {
          'worktree.palette': ['Mod+Alt+K']
        })
      ).toEqual([])
      expect(
        getEffectiveKeybindingsForAction('workspace.switchDestinations', platform, {
          'terminal.search': ['Mod+Alt+K']
        })
      ).toEqual([])
      expect(
        getEffectiveKeybindingsForAction('workspace.switchDestinations', platform, {
          'workspace.switchDestinations': ['Mod+Shift+K'],
          'worktree.palette': ['Mod+Alt+K']
        })
      ).toEqual(['Mod+Shift+K'])
    }
  })

  it('selects a tab by mouse once, preserves original tab action, and ignores the subsequent release', async () => {
    seedTabs()
    const second = buildRecentTabSwitcherModel(useAppStore.getState(), WORKSPACE, 'sequential')!
      .items[1]!.tabId
    render(<RecentTabSwitcher />)
    act(() => down?.({ shiftKey: false }))
    await screen.findByRole('listbox')
    fireEvent.click(screen.getByRole('option', { name: 'Second Tab' }))
    act(() => {
      up?.()
      fireEvent.keyUp(window, { key: 'Control', code: 'ControlLeft' })
    })
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(useAppStore.getState().getActiveTab(WORKSPACE)?.id).toBe(second)
    expect(useAppStore.getState().activeWorktreeId).toBe(WORKSPACE)
  })

  it('cancels an unresolved owner lookup without late navigation after release or reply', async () => {
    seedTabs()
    const first = useAppStore.getState().activeTabId
    const { promise: pending, resolve } = Promise.withResolvers<[]>()
    Object.defineProperty(window, 'api', {
      configurable: true,
      writable: true,
      value: {
        ...window.api,
        ownership: { ...window.api.ownership, listOtherWindowTabs: () => pending }
      }
    })
    setWindowOwnershipSnapshot({
      claims: [],
      ownerByWorkspace: {},
      splitByWorkspace: {
        [workspaceIdentityOf('local', WORKSPACE)]: [{ windowKey: 'popout', tabIds: ['other'] }]
      }
    })
    render(<RecentTabSwitcher />)
    act(() => {
      down?.({ shiftKey: false })
      fireEvent.keyDown(window, { key: 'Escape' })
      up?.()
    })
    await act(async () => {
      resolve([])
      await pending
    })
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(useAppStore.getState().activeTabId).toBe(first)
  })
})
