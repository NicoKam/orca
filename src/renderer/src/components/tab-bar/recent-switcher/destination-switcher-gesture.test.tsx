// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAppStore } from '@/store'
import { makeFolderWorkspace } from '@/store/folder-workspaces/folder-workspace.test-fixture'
import { getDefaultSettings } from '../../../../../shared/orca-profiles/constants'
import { useGlobalKeybindings } from '@/hooks/app-commands/use-global-keybindings'
import { getShortcutPlatform } from '@/lib/keyboard/shortcut-platform'
import { onWorkspaceActivation } from '@/lib/workspace/activation/workspace-activation-signal'
import { activateAndRevealWorkspace } from '@/lib/workspace/activation/worktree-activation'
import { buildRecentSwitcherDestinations } from './recent-switcher-targets'
import DestinationSwitcher from './DestinationSwitcher'
import RecentTabSwitcher from './RecentTabSwitcher'

function Harness(): React.JSX.Element {
  const visible = useAppStore((state) => state.activeModal === 'destination-switcher')
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only these chrome fields are used by the exercised global shortcuts.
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

const initial = useAppStore.getState()
let originalApi: typeof window.api
let activationCount = 0
let unregister: () => void
const windowActivity = new Set<(active: boolean) => void>()

beforeEach(() => {
  const getModifierState = KeyboardEvent.prototype.getModifierState
  // happy-dom incorrectly reports every Alt press as AltGraph, unlike native Chromium.
  vi.spyOn(KeyboardEvent.prototype, 'getModifierState').mockImplementation(function (
    this: KeyboardEvent,
    key
  ) {
    return key === 'AltGraph' ? false : getModifierState.call(this, key)
  })
  originalApi = window.api
  windowActivity.clear()
  window.api = {
    ...originalApi,
    ui: {
      ...originalApi?.ui,
      onCtrlTabKeyDown: () => () => {},
      onCtrlTabKeyUp: () => () => {},
      onWindowActiveChanged: (callback) => {
        windowActivity.add(callback)
        return () => windowActivity.delete(callback)
      }
    }
  }
  useAppStore.setState(useAppStore.getInitialState(), true)
  useAppStore.setState({
    folderWorkspaces: ['Alpha', 'Beta', 'Gamma'].map((name) =>
      makeFolderWorkspace({
        id: name.toLowerCase(),
        name,
        executionHostId: 'local'
      })
    ),
    settings: { ...getDefaultSettings('/tmp'), ctrlTabOrderMode: 'sequential' },
    keybindings: { 'workspace.switchDestinations': ['Ctrl+Tab'], 'tab.previousRecent': ['Alt+Tab'] }
  })
  const state = useAppStore.getState()
  const first = state.createUnifiedTab('folder:alpha', 'agent-session', {
    entityId: 'first',
    label: 'First',
    activate: true
  })
  state.createUnifiedTab('folder:alpha', 'agent-session', {
    entityId: 'second',
    label: 'Second',
    activate: false
  })
  state.createUnifiedTab('folder:beta', 'agent-session', {
    entityId: 'beta',
    label: 'Beta chat',
    activate: false
  })
  useAppStore.setState({
    activeWorktreeId: 'folder:alpha',
    activeWorkspaceExecutionHostId: 'local',
    activeView: 'terminal',
    activeTabId: first.id
  })
  activationCount = 0
  unregister = onWorkspaceActivation(() => {
    activationCount += 1
  })
})
afterEach(() => {
  cleanup()
  unregister()
  useAppStore.setState(initial, true)
  window.api = originalApi
  vi.restoreAllMocks()
})

function tab(target: Element | Window = window, shiftKey = false, flags = { ctrlKey: true }): void {
  fireEvent.keyDown(target, { key: 'Tab', code: 'Tab', shiftKey, ...flags })
}
function release(): void {
  fireEvent.keyUp(window, { key: 'Control', code: 'ControlLeft' })
}
function selected(): string | null {
  return (
    screen.getAllByRole('option').find((row) => row.getAttribute('aria-selected') === 'true')
      ?.textContent ?? null
  )
}

describe('destination visit MRU', () => {
  function visit(id: string): void {
    expect(
      activateAndRevealWorkspace(`folder:${id}`, {
        executionHostId: 'local',
        navigationIntent: 'user-open'
      })
    ).not.toBe(false)
  }
  function labels(): string[] {
    return buildRecentSwitcherDestinations(useAppStore.getState()).map((item) => item.label)
  }
  function rows(): (string | null)[] {
    return screen.getAllByRole('option').map((row) => row.textContent)
  }

  it('ranks real A→B→C visits as C,B,A, freezes cycling, and records only confirmed A for the next open', async () => {
    let time = 100
    vi.spyOn(Date, 'now').mockImplementation(() => time++)
    visit('alpha')
    visit('beta')
    visit('gamma')
    expect(labels()).toEqual(['Gamma', 'Beta', 'Alpha'])
    const visits = useAppStore.getState().lastVisitedAtByWorktreeId
    render(<Harness />)
    act(() => tab())
    const input = await screen.findByRole('combobox')
    expect(rows()).toEqual(['GammaWorkspace', 'BetaWorkspace', 'AlphaWorkspace'])
    expect(selected()).toBe('BetaWorkspace')
    for (const name of ['AlphaWorkspace', 'GammaWorkspace', 'BetaWorkspace', 'AlphaWorkspace']) {
      act(() => tab(input))
      expect(selected()).toBe(name)
      expect(rows()).toEqual(['GammaWorkspace', 'BetaWorkspace', 'AlphaWorkspace'])
      expect(useAppStore.getState().lastVisitedAtByWorktreeId).toBe(visits)
    }
    act(release)
    expect(useAppStore.getState().activeWorktreeId).toBe('folder:alpha')
    expect(labels()).toEqual(['Alpha', 'Gamma', 'Beta'])
    const confirmedVisits = useAppStore.getState().lastVisitedAtByWorktreeId
    act(release)
    expect(useAppStore.getState().lastVisitedAtByWorktreeId).toBe(confirmedVisits)
    act(() => tab())
    await screen.findByRole('combobox')
    expect(rows()).toEqual(['AlphaWorkspace', 'GammaWorkspace', 'BetaWorkspace'])
    expect(selected()).toBe('GammaWorkspace')
  })

  it('cancels without recording highlights and leaves recency intact after failed navigation', async () => {
    let time = 100
    vi.spyOn(Date, 'now').mockImplementation(() => time++)
    visit('alpha')
    visit('beta')
    visit('gamma')
    const visits = useAppStore.getState().lastVisitedAtByWorktreeId
    render(<Harness />)
    act(() => tab())
    const input = await screen.findByRole('combobox')
    act(() => tab(input))
    expect(selected()).toBe('AlphaWorkspace')
    act(() => fireEvent.keyDown(input, { key: 'Escape', code: 'Escape' }))
    act(release)
    expect(useAppStore.getState().lastVisitedAtByWorktreeId).toBe(visits)
    expect(labels()).toEqual(['Gamma', 'Beta', 'Alpha'])
    act(() => tab())
    await screen.findByRole('combobox')
    expect(selected()).toBe('BetaWorkspace')
    act(() => {
      useAppStore.setState({
        folderWorkspaces: useAppStore.getState().folderWorkspaces.filter((row) => row.id !== 'beta')
      })
    })
    expect(rows()).toEqual(['GammaWorkspace', 'BetaWorkspace', 'AlphaWorkspace'])
    act(release)
    act(release)
    expect(useAppStore.getState().activeWorktreeId).toBe('folder:gamma')
    expect(useAppStore.getState().lastVisitedAtByWorktreeId).toBe(visits)
  })

  it('reverses from current to the last candidate on the opening press and wraps through current', async () => {
    render(<Harness />)
    act(() => tab(window, true))
    const input = await screen.findByRole('combobox')
    expect(selected()).toBe('GammaWorkspace')
    act(() => tab(input, true))
    expect(selected()).toBe('BetaWorkspace')
    act(() => tab(input, true))
    expect(selected()).toBe('AlphaWorkspace')
    act(() => tab(input, true))
    expect(selected()).toBe('GammaWorkspace')
    act(release)
    expect(useAppStore.getState().activeWorktreeId).toBe('folder:gamma')
  })

  it('starts at a valid first candidate when current is absent, including filtered and single-target lists', async () => {
    useAppStore.setState({ activeWorktreeId: 'folder:not-listed' })
    render(<Harness />)
    act(() => tab())
    const input = await screen.findByRole('combobox')
    expect(selected()).toBe('AlphaWorkspace')
    act(() => fireEvent.change(input, { target: { value: 'beta' } }))
    expect(selected()).toBe('BetaWorkspace')
    act(() => tab(input, true))
    expect(selected()).toBe('BetaWorkspace')
    act(release)
    expect(useAppStore.getState().activeWorktreeId).toBe('folder:beta')
    act(() => {
      useAppStore.setState({
        folderWorkspaces: useAppStore.getState().folderWorkspaces.filter((row) => row.id === 'beta')
      })
    })
    act(() => tab())
    const single = await screen.findByRole('combobox')
    expect(selected()).toBe('BetaWorkspace')
    act(() => tab(single))
    act(() => tab(single, true))
    expect(selected()).toBe('BetaWorkspace')
    act(release)
    expect(useAppStore.getState().activeWorktreeId).toBe('folder:beta')
  })
})

describe('configured destination held gesture', () => {
  it.each(['input', 'textarea', 'chat'] as const)(
    'reopens after navigation and cancellation from the current %s owner without a new click',
    async (kind) => {
      render(<Harness />)
      const owner = render(
        kind === 'chat' ? (
          <div
            role="textbox"
            contentEditable
            data-native-chat-prompt-editor=""
            data-native-chat-root=""
          />
        ) : kind === 'input' ? (
          <input />
        ) : (
          <textarea />
        )
      )
      const field = owner.getByRole('textbox')
      field.focus()
      act(() => tab(field))
      await screen.findByRole('combobox')
      expect(selected()).toBe('BetaWorkspace')
      act(release)
      expect(useAppStore.getState().activeWorktreeId).toBe('folder:beta')
      expect(activationCount).toBe(1)
      act(() => tab(field))
      const reopened = await screen.findByRole('combobox')
      act(() => fireEvent.keyDown(reopened, { key: 'Escape', code: 'Escape' }))
      act(release)
      act(() => tab(field))
      await screen.findByRole('combobox')
      expect(selected()).toBe('AlphaWorkspace')
      expect(activationCount).toBe(1)
    }
  )
  it('advances second/third presses exactly once, reverses, and confirms one real navigation on Ctrl release', async () => {
    render(<Harness />)
    act(() => tab())
    const input = await screen.findByRole('combobox')
    expect(selected()).toBe('BetaWorkspace')
    act(() => tab(input))
    expect(selected()).toBe('GammaWorkspace')
    act(() => tab(input))
    expect(selected()).toBe('AlphaWorkspace')
    act(() => tab(input, true))
    expect(selected()).toBe('GammaWorkspace')
    act(() => tab(input, true))
    expect(selected()).toBe('BetaWorkspace')
    act(release)
    expect(useAppStore.getState().activeWorktreeId).toBe('folder:beta')
    expect(activationCount).toBe(1)
    act(release)
    expect(activationCount).toBe(1)
    expect(screen.queryByRole('combobox')).toBeNull()
  })

  it('cycles only filtered candidates without clearing the query, wraps and preserves ordinary focus/IME keys', async () => {
    render(<Harness />)
    act(() => tab())
    const input = await screen.findByRole('combobox')
    act(() => fireEvent.change(input, { target: { value: 'm' } }))
    expect(screen.getAllByRole('option').map((row) => row.textContent)).toEqual(['GammaWorkspace'])
    act(() => tab(input))
    expect(selected()).toBe('GammaWorkspace')
    expect(input instanceof HTMLInputElement ? input.value : null).toBe('m')
    act(() => fireEvent.change(input, { target: { value: 'a' } }))
    act(() => {
      tab(input)
      tab(input)
    })
    expect(selected()).toBe('GammaWorkspace')
    const plain = new KeyboardEvent('keydown', {
      key: 'Tab',
      code: 'Tab',
      bubbles: true,
      cancelable: true
    })
    const ime = new KeyboardEvent('keydown', {
      key: 'Tab',
      code: 'Tab',
      ctrlKey: true,
      isComposing: true,
      bubbles: true,
      cancelable: true
    })
    act(() => {
      input.dispatchEvent(plain)
      input.dispatchEvent(ime)
    })
    expect(selected()).toBe('GammaWorkspace')
    expect(ime.defaultPrevented).toBe(false)
    act(() => fireEvent.change(input, { target: { value: 'no matching destination' } }))
    act(release)
    expect(screen.queryByRole('combobox')).toBeNull()
    expect(useAppStore.getState().activeWorktreeId).toBe('folder:alpha')
  })

  it.each(['escape', 'background', 'blur', 'enter', 'mouse'] as const)(
    'disarms %s before late modifier release',
    async (kind) => {
      render(<Harness />)
      act(() => tab())
      const input = await screen.findByRole('combobox')
      expect(selected()).toBe('BetaWorkspace')
      act(() => {
        if (kind === 'escape') {
          fireEvent.keyDown(input, { key: 'Escape', code: 'Escape' })
        } else if (kind === 'background') {
          fireEvent.click(document.querySelector('[data-slot="dialog-overlay"]')!)
        } else if (kind === 'blur') {
          for (const listener of windowActivity) {
            listener(false)
          }
        } else if (kind === 'enter') {
          fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' })
        } else {
          fireEvent.click(screen.getByRole('option', { name: 'Beta Workspace' }))
        }
      })
      act(() => {
        release()
        release()
      })
      const confirms = kind === 'enter' || kind === 'mouse'
      expect(useAppStore.getState().activeWorktreeId).toBe(
        confirms ? 'folder:beta' : 'folder:alpha'
      )
      expect(activationCount).toBe(confirms ? 1 : 0)
      expect(screen.queryByRole('combobox')).toBeNull()
    }
  )

  it('isolates user Ctrl+Tab destinations from Alt+Tab TopTabs, including a late Ctrl release', async () => {
    render(<Harness />)
    act(() => tab())
    const input = await screen.findByRole('combobox')
    act(() => tab(input))
    act(() => fireEvent.keyDown(input, { key: 'Tab', code: 'Tab', altKey: true }))
    await screen.findByRole('listbox', { name: 'Switch tabs' })
    expect(screen.getAllByRole('option').map((row) => row.textContent)).toEqual([
      'FirstTab',
      'SecondTab'
    ])
    expect(screen.queryByRole('combobox')).toBeNull()
    act(() => fireEvent.keyUp(window, { key: 'Alt', code: 'AltLeft' }))
    act(release)
    expect(useAppStore.getState().getActiveTab('folder:alpha')?.label).toBe('Second')
    expect(useAppStore.getState().activeWorktreeId).toBe('folder:alpha')
    expect(activationCount).toBe(0)
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it.each([
    ['Alt+Tab', { altKey: true }, 'Alt'],
    [
      'Mod+Tab',
      getShortcutPlatform() === 'darwin' ? { metaKey: true } : { ctrlKey: true },
      getShortcutPlatform() === 'darwin' ? 'Meta' : 'Control'
    ],
    ['Ctrl+Alt+Tab', { ctrlKey: true, altKey: true }, 'Control']
  ] as const)(
    'uses the effective %s modifier instead of a Ctrl-only default',
    async (binding, flags, modifier) => {
      useAppStore.setState({
        keybindings: {
          'workspace.switchDestinations': [binding],
          'tab.previousRecent': ['Ctrl+Shift+K']
        }
      })
      render(<Harness />)
      act(() => fireEvent.keyDown(window, { key: 'Tab', code: 'Tab', ...flags }))
      await screen.findByRole('combobox')
      expect(selected()).toBe('BetaWorkspace')
      act(() => fireEvent.keyUp(window, { key: modifier, code: `${modifier}Left` }))
      expect(useAppStore.getState().activeWorktreeId).toBe('folder:beta')
      expect(activationCount).toBe(1)
    }
  )

  it('keeps default Mod+Alt+K persistent on release and makes repeated invocation cycle visible rows', async () => {
    useAppStore.setState({ keybindings: {} })
    const mac = getShortcutPlatform() === 'darwin'
    const key = { key: 'k', code: 'KeyK', metaKey: mac, ctrlKey: !mac, altKey: true }
    render(<Harness />)
    act(() => fireEvent.keyDown(window, key))
    const input = await screen.findByRole('combobox')
    act(() => fireEvent.keyDown(input, key))
    expect(selected()).toBe('BetaWorkspace')
    act(() => {
      release()
      fireEvent.keyUp(window, { key: 'Meta', code: 'MetaLeft' })
      fireEvent.keyUp(window, { key: 'Alt', code: 'AltLeft' })
    })
    expect(screen.getByRole('combobox')).toBe(input)
    expect(activationCount).toBe(0)
    act(() => fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' }))
    expect(activationCount).toBe(1)
  })
})
