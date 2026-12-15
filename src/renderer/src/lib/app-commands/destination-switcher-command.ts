import { useAppStore } from '@/store'
import { hasVisibleOverlay } from '@/lib/overlay-interaction/visible-overlay'
import type { KeybindingActionId, KeybindingInput } from '../../../../shared/keybindings/types'
import {
  matchHeldTabShortcut,
  type HeldTabModifier
} from '../../../../shared/keybindings/held-tab-shortcut'
import { getShortcutPlatform } from '@/lib/keyboard/shortcut-platform'

export const DESTINATION_SWITCHER_ADVANCE = 'orca:destination-switcher-advance'
let openingModifier: HeldTabModifier | null = null
let openingDirection: 1 | -1 = 1

export function readDestinationSwitcherModifier(): HeldTabModifier | null {
  return openingModifier
}

export function readDestinationSwitcherDirection(): 1 | -1 {
  return openingDirection
}

export function dispatchDestinationSwitcher(
  claim: (actionId: KeybindingActionId, run: () => void) => boolean,
  input?: KeybindingInput
): boolean {
  const store = useAppStore.getState()
  const modifier = input
    ? matchHeldTabShortcut(
        'workspace.switchDestinations',
        input,
        getShortcutPlatform(),
        store.keybindings
      )
    : null
  if (store.activeModal === 'destination-switcher') {
    return claim('workspace.switchDestinations', () => {
      window.dispatchEvent(
        new CustomEvent(DESTINATION_SWITCHER_ADVANCE, {
          detail: { direction: input?.shiftKey ? -1 : 1, modifier }
        })
      )
    })
  }
  if (
    store.activeModal !== 'none' ||
    hasVisibleOverlay({ ignoreMatches: '[role="listbox"], [role="menu"]' })
  ) {
    return false
  }
  return claim('workspace.switchDestinations', () => {
    openingModifier = modifier
    openingDirection = input?.shiftKey ? -1 : 1
    store.openModal('destination-switcher')
  })
}
