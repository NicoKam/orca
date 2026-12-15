// @vitest-environment happy-dom
import { EventEmitter } from 'node:events'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAppStore } from '@/store'
import { makeFolderWorkspace } from '@/store/folder-workspaces/folder-workspace.test-fixture'
import { getDefaultSettings } from '../../../../../shared/orca-profiles/constants'
import { useGlobalKeybindings } from '@/hooks/app-commands/use-global-keybindings'
import { registerTabLifecycleIpcBridge } from '@/hooks/ipc-events/session-tabs/tab-lifecycle-ipc-bridge'
import { onWorkspaceActivation } from '@/lib/workspace/activation/workspace-activation-signal'
import { setupGuestShortcutForwarding } from '../../../../../main/browser/guest-lifecycle/input/shortcuts/browser-guest-shortcut-forwarding'
import type { BrowserPageTabShortcut } from '../../../../../shared/browser/guest-lifecycle/browser-page-command-target'
import DestinationSwitcher from './DestinationSwitcher'
import RecentTabSwitcher from './RecentTabSwitcher'

const native = vi.hoisted(() => ({ focused: 'guest', active: true, handoff: true }))
vi.mock('electron', () => ({
  BrowserWindow: { fromWebContents: () => ({ isFocused: () => native.active }) }
}))

function Harness(): React.JSX.Element {
  const open = useAppStore((state) => state.activeModal === 'destination-switcher')
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: these are the chrome fields read by the two switcher commands.
  useGlobalKeybindings({
    layout: { activeView: 'terminal', creationLayoutActive: false, workspaceChromeActive: true },
    floatingWorkspace: { open: false, visibleTabCount: 0 }
  } as Parameters<typeof useGlobalKeybindings>[0])
  return (
    <>
      <RecentTabSwitcher />
      {open ? <DestinationSwitcher /> : null}
    </>
  )
}

const initial = useAppStore.getState()
let originalApi: typeof window.api
let guest: EventEmitter
let stop: () => void
let unsubs: (() => void)[]
let activations: number
let focusRequests: number
const activity = new Set<(active: boolean) => void>()

beforeEach(() => {
  native.focused = 'guest'
  native.active = true
  native.handoff = true
  activations = 0
  focusRequests = 0
  activity.clear()
  originalApi = window.api
  let shortcut: ((input: BrowserPageTabShortcut) => void) | undefined
  window.api = {
    ...originalApi,
    ui: {
      ...originalApi?.ui,
      onBrowserPageTabShortcut: (callback) => {
        shortcut = callback
        return () => {
          shortcut = undefined
        }
      },
      onCloseActiveTab: () => () => {},
      onSelectFloatingIndex: () => () => {},
      onSwitchRecentTab: () => () => {},
      onCtrlTabKeyDown: () => () => {},
      onCtrlTabKeyUp: () => () => {},
      onWindowActiveChanged: (callback) => {
        activity.add(callback)
        return () => activity.delete(callback)
      }
    }
  }
  unsubs = [
    onWorkspaceActivation(() => {
      activations += 1
    })
  ]
  registerTabLifecycleIpcBridge(unsubs)
  useAppStore.setState(useAppStore.getInitialState(), true)
  useAppStore.setState({
    folderWorkspaces: ['Alpha', 'Beta', 'Gamma'].map((name) =>
      makeFolderWorkspace({ id: name.toLowerCase(), name, executionHostId: 'local' })
    ),
    settings: { ...getDefaultSettings('/tmp'), ctrlTabOrderMode: 'sequential' },
    keybindings: {
      'workspace.switchDestinations': ['Ctrl+Tab'],
      'tab.previousRecent': ['Alt+Tab']
    },
    activeWorktreeId: 'folder:alpha',
    activeWorkspaceExecutionHostId: 'local',
    activeView: 'terminal'
  })
  const state = useAppStore.getState()
  state.createUnifiedTab('folder:alpha', 'agent-session', {
    entityId: 'source',
    label: 'Source',
    activate: true
  })
  state.createUnifiedTab('folder:beta', 'agent-session', {
    entityId: 'destination',
    label: 'Destination',
    activate: false
  })
  guest = new EventEmitter()
  const source = Object.assign(guest, { isFocused: () => native.focused === 'guest' })
  const renderer = {
    isFocused: () => native.focused === 'renderer',
    isDestroyed: () => false,
    focus: () => {
      focusRequests += 1
      if (native.handoff) {
        native.focused = 'renderer'
        guest.emit('blur')
      }
    },
    send: (channel: string, payload: BrowserPageTabShortcut) => {
      if (channel === 'ui:browserPageTabShortcut') {
        shortcut?.(payload)
      }
    }
  }
  stop = setupGuestShortcutForwarding({
    browserTabId: 'browser-alpha',
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the native boundary uses EventEmitter and isFocused on this source.
    guest: source as unknown as Electron.WebContents,
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: this host implements the focus/liveness/send methods used by the native route.
    resolveRenderer: () => renderer as unknown as Electron.WebContents,
    getKeybindings: () => useAppStore.getState().keybindings
  })
})

afterEach(() => {
  cleanup()
  stop()
  for (const unsubscribe of unsubs) {
    unsubscribe()
  }
  useAppStore.setState(initial, true)
  window.api = originalApi
})

function press(shift = false): void {
  act(() => {
    if (native.focused === 'guest') {
      guest.emit(
        'before-input-event',
        { preventDefault: () => {} },
        { type: 'keyDown', key: 'Tab', code: 'Tab', control: true, shift }
      )
    } else {
      fireEvent.keyDown(document.activeElement ?? window, {
        key: 'Tab',
        code: 'Tab',
        ctrlKey: true,
        shiftKey: shift
      })
    }
  })
}
function release(): void {
  act(() => {
    if (native.focused === 'guest') {
      guest.emit(
        'before-input-event',
        { preventDefault: () => {} },
        { type: 'keyUp', key: 'Control', code: 'ControlLeft' }
      )
    } else {
      fireEvent.keyUp(window, { key: 'Control', code: 'ControlLeft' })
    }
  })
}
function selected(): string | null {
  return (
    screen.getAllByRole('option').find((row) => row.getAttribute('aria-selected') === 'true')
      ?.textContent ?? null
  )
}

describe('focused guest to real renderer owners', () => {
  it('receives a modifier release through trusted IPC when the native handoff has not yet completed', async () => {
    native.handoff = false
    render(<Harness />)
    press()
    await screen.findByRole('combobox')
    expect(selected()).toBe('BetaWorkspace')
    release()
    release()
    expect(useAppStore.getState().activeWorktreeId).toBe('folder:beta')
    expect(activations).toBe(1)
    expect(focusRequests).toBe(1)
    expect(screen.queryByRole('combobox')).toBeNull()
  })
  it('hands off once and preserves repeated/reverse keys and one navigation without an intervening click', async () => {
    render(<Harness />)
    press()
    await screen.findByRole('combobox')
    expect(native.focused).toBe('renderer')
    expect(selected()).toBe('BetaWorkspace')
    press()
    expect(selected()).toBe('GammaWorkspace')
    press()
    expect(selected()).toBe('AlphaWorkspace')
    press(true)
    expect(selected()).toBe('GammaWorkspace')
    press(true)
    expect(selected()).toBe('BetaWorkspace')
    release()
    release()
    expect(useAppStore.getState().activeWorktreeId).toBe('folder:beta')
    expect(activations).toBe(1)
    press()
    await screen.findByRole('combobox')
    expect(selected()).toBe('AlphaWorkspace')
    expect(activations).toBe(1)
  })

  it('does not mistake renderer blur for app deactivation, then cancels before late release', async () => {
    render(<Harness />)
    press()
    const input = await screen.findByRole('combobox')
    act(() => fireEvent(window, new Event('blur')))
    expect(screen.getByRole('combobox')).toBe(input)
    expect(selected()).toBe('BetaWorkspace')
    native.active = false
    act(() => {
      for (const callback of activity) {
        callback(false)
      }
    })
    release()
    expect(screen.queryByRole('combobox')).toBeNull()
    expect(useAppStore.getState().activeWorktreeId).toBe('folder:alpha')
    expect(activations).toBe(0)
  })

  it('keeps another legitimate modal above a guest-forwarded app shortcut', () => {
    render(<Harness />)
    useAppStore.getState().openModal('feature-tips')
    press()
    expect(useAppStore.getState().activeModal).toBe('feature-tips')
    expect(screen.queryByRole('combobox')).toBeNull()
    expect(useAppStore.getState().activeWorktreeId).toBe('folder:alpha')
    expect(activations).toBe(0)
  })
  it.each(['inactive', 'composition'] as const)(
    'keeps %s guest keys from opening an app action or moving native focus',
    (kind) => {
      render(<Harness />)
      native.active = kind !== 'inactive'
      act(() =>
        guest.emit(
          'before-input-event',
          { preventDefault: () => {} },
          {
            type: 'keyDown',
            key: 'Tab',
            code: 'Tab',
            control: true,
            isComposing: kind === 'composition'
          }
        )
      )
      expect(native.focused).toBe('guest')
      expect(useAppStore.getState().activeModal).toBe('none')
      expect(activations).toBe(0)
    }
  )
})
