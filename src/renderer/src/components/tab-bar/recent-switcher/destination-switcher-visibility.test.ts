// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import { revealSwitcherRow } from './use-destination-switcher-visibility'

afterEach(() => document.body.replaceChildren())

describe('switcher row visibility', () => {
  it('minimally reveals both edges and wrap/filter moves without scrolling the page or taking focus', () => {
    const background = document.createElement('div')
    const input = document.createElement('input')
    const list = document.createElement('div')
    const row = document.createElement('div')
    list.append(row)
    background.append(input, list)
    document.body.append(background)
    input.focus()
    background.scrollTop = 7
    let rowOffset = 0
    Object.defineProperties(list, {
      clientTop: { value: 1 },
      clientHeight: { value: 60 }
    })
    list.getBoundingClientRect = () => new DOMRect(0, 100, 100, 62)
    row.getBoundingClientRect = () => new DOMRect(0, 101 + rowOffset - list.scrollTop, 100, 20)

    const reveal = (offset: number, expected: number): void => {
      rowOffset = offset
      revealSwitcherRow(list, row)
      expect(list.scrollTop).toBe(expected)
      const bounds = row.getBoundingClientRect()
      expect(bounds.top).toBeGreaterThanOrEqual(101)
      expect(bounds.bottom).toBeLessThanOrEqual(161)
      expect(document.activeElement).toBe(input)
      expect(background.scrollTop).toBe(7)
    }
    reveal(0, 0)
    reveal(40, 0)
    reveal(60, 20)
    reveal(60, 20)
    reveal(0, 0)
    reveal(180, 140)
    reveal(0, 0)
    reveal(180, 140)
    reveal(20, 20)
  })
})
