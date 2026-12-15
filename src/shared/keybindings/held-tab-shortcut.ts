import { getEffectiveKeybindingsForAction, keybindingIsActiveInContext } from './effective'
import { getKeybindingDefinition } from './definitions'
import { keybindingMatchesInput } from './matching-input'
import { hasModifier, parseKeybinding } from './parser'
import type {
  KeybindingActionId,
  KeybindingInput,
  KeybindingOverrides,
  KeybindingMatchOptions
} from './types'

export type HeldTabModifier = 'control' | 'meta' | 'alt'

function bindingModifier(binding: string, platform: NodeJS.Platform): HeldTabModifier | null {
  const parsed = parseKeybinding(binding)
  if (!parsed || parsed.key !== 'Tab') {
    return null
  }
  if (parsed.control || (parsed.mod && platform !== 'darwin')) {
    return 'control'
  }
  if (parsed.meta || (parsed.mod && platform === 'darwin')) {
    return 'meta'
  }
  return parsed.alt ? 'alt' : null
}

export function matchHeldTabShortcut(
  actionId: KeybindingActionId,
  input: KeybindingInput,
  platform: NodeJS.Platform,
  overrides?: KeybindingOverrides,
  options: KeybindingMatchOptions = {}
): HeldTabModifier | null {
  const definition = getKeybindingDefinition(actionId)
  if (!definition || !keybindingIsActiveInContext(definition, options)) {
    return null
  }
  if (input.code !== 'Tab' && input.key !== 'Tab') {
    return null
  }
  for (const binding of getEffectiveKeybindingsForAction(actionId, platform, overrides)) {
    const modifier = bindingModifier(binding, platform)
    const shift = parseKeybinding(binding)?.shift ?? false
    if (
      modifier &&
      keybindingMatchesInput(
        binding,
        {
          key: input.key,
          code: input.code,
          control: hasModifier(input, 'control'),
          meta: hasModifier(input, 'meta'),
          alt: hasModifier(input, 'alt'),
          shift
        },
        platform
      )
    ) {
      return modifier
    }
  }
  return null
}

export function isHeldTabRelease(
  input: KeybindingInput & { type?: string },
  modifier: HeldTabModifier
): boolean {
  if (input.type !== 'keyUp' && input.type !== 'keyup') {
    return false
  }
  const key = modifier === 'control' ? 'Control' : modifier === 'meta' ? 'Meta' : 'Alt'
  return (
    input.key === key ||
    input.code === key ||
    input.code === `${key}Left` ||
    input.code === `${key}Right` ||
    ((input.key === 'Tab' || input.code === 'Tab') && !hasModifier(input, modifier))
  )
}

export function isHeldTabActionRelease(
  actionId: KeybindingActionId,
  input: KeybindingInput & { type?: string },
  platform: NodeJS.Platform,
  overrides?: KeybindingOverrides
): boolean {
  return getEffectiveKeybindingsForAction(actionId, platform, overrides).some((binding) => {
    const modifier = bindingModifier(binding, platform)
    return modifier !== null && isHeldTabRelease(input, modifier)
  })
}
