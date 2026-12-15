import { describe, expect, it } from 'vitest'
import { keybindingRunsInTextField } from './matching'
import { nativeChatPromptClaimsShortcut } from './text-input-shortcut-policy'
import type { KeybindingActionId } from './types'

describe('app switchers from focused text owners', () => {
  it.each([
    ['workspace.switchDestinations', { key: 'Tab', code: 'Tab', control: true }],
    ['tab.previousRecent', { key: 'Tab', code: 'Tab', alt: true }],
    ['workspace.switchDestinations', { key: 'k', code: 'KeyK', meta: true, alt: true }]
  ] as const)(
    'lets the configured modified %s chord leave inputs and Chat without a click',
    (action, input) => {
      expect(keybindingRunsInTextField(action, input, 'darwin')).toBe(true)
      expect(nativeChatPromptClaimsShortcut(input, 'darwin', action, true)).toBe(false)
    }
  )

  it.each(['workspace.switchDestinations', 'tab.previousRecent'] as const)(
    'preserves Tab navigation, submit/cancel and composition for %s',
    (action: KeybindingActionId) => {
      for (const input of [
        { key: 'Tab', code: 'Tab' },
        { key: 'Tab', code: 'Tab', shift: true }
      ]) {
        expect(keybindingRunsInTextField(action, input, 'darwin')).toBe(false)
        expect(nativeChatPromptClaimsShortcut(input, 'darwin', action, true)).toBe(true)
      }
      for (const input of [
        { key: 'Enter', code: 'Enter', control: true },
        { key: 'Escape', code: 'Escape', control: true },
        { key: 'Tab', code: 'Tab', control: true, isComposing: true },
        { key: 'Tab', code: 'Tab', control: true, altGraph: true }
      ]) {
        expect(nativeChatPromptClaimsShortcut(input, 'darwin', action, true)).toBe(true)
      }
      expect(nativeChatPromptClaimsShortcut({ key: 'c', code: 'KeyC', meta: true }, 'darwin')).toBe(
        true
      )
    }
  )
})
