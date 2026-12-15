import { useLayoutEffect, useRef } from 'react'
import { useAppStore } from '@/store'
import { addAppKeyListener, removeAppKeyListener } from '@/lib/keyboard/app-keyboard-router'
import { getShortcutPlatform } from '@/lib/keyboard/shortcut-platform'
import {
  DESTINATION_SWITCHER_ADVANCE,
  readDestinationSwitcherModifier
} from '@/lib/app-commands/destination-switcher-command'
import { keybindingMatchesAction } from '../../../../../shared/keybindings/matching'
import {
  isHeldTabRelease,
  matchHeldTabShortcut,
  type HeldTabModifier
} from '../../../../../shared/keybindings/held-tab-shortcut'
import { textInputOwnsComposition } from '../../../../../shared/keybindings/text-input-shortcut-policy'

type Advance = { direction: 1 | -1; modifier: HeldTabModifier | null }

export function useDestinationSwitcherKeys(args: {
  keys: readonly string[]
  value: string
  highlight: (key: string) => void
  select: (key: string) => void
  close: () => void
}): void {
  const modifier = useRef(readDestinationSwitcherModifier())
  const current = useRef(args)
  const selected = useRef(args.value)
  useLayoutEffect(() => {
    current.current = args
    selected.current = args.value
  })
  useLayoutEffect(() => {
    const active = (): boolean => useAppStore.getState().activeModal === 'destination-switcher'
    const advance = (step: Advance): void => {
      if (!active()) {
        return
      }
      modifier.current = step.modifier
      const { keys, highlight } = current.current
      const index = keys.indexOf(selected.current)
      if (!keys.length) {
        return
      }
      selected.current = keys[(index + step.direction + keys.length) % keys.length]!
      highlight(selected.current)
    }
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: this app event is emitted only by the destination command with Advance detail.
    const onAdvance = (event: Event): void => advance((event as CustomEvent<Advance>).detail)
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!active() || event.defaultPrevented || textInputOwnsComposition(event)) {
        return
      }
      const state = useAppStore.getState()
      const platform = getShortcutPlatform()
      const held = matchHeldTabShortcut(
        'workspace.switchDestinations',
        event,
        platform,
        state.keybindings
      )
      if (
        !held &&
        !keybindingMatchesAction('workspace.switchDestinations', event, platform, state.keybindings)
      ) {
        return
      }
      event.preventDefault()
      event.stopImmediatePropagation()
      advance({ direction: event.shiftKey ? -1 : 1, modifier: held })
    }
    const onKeyUp = (event: KeyboardEvent): void => {
      if (!active() || !modifier.current || !isHeldTabRelease(event, modifier.current)) {
        return
      }
      modifier.current = null
      event.preventDefault()
      event.stopImmediatePropagation()
      if (selected.current) {
        current.current.select(selected.current)
      } else {
        current.current.close()
      }
    }
    addAppKeyListener('keydown', onKeyDown, { first: true })
    addAppKeyListener('keyup', onKeyUp, { first: true })
    window.addEventListener(DESTINATION_SWITCHER_ADVANCE, onAdvance)
    return () => {
      removeAppKeyListener('keydown', onKeyDown)
      removeAppKeyListener('keyup', onKeyUp)
      window.removeEventListener(DESTINATION_SWITCHER_ADVANCE, onAdvance)
    }
  }, [])
}
