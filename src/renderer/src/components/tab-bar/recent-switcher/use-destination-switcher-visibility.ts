import { useLayoutEffect, useRef } from 'react'

export function revealSwitcherRow(list: HTMLElement, row: HTMLElement): void {
  const viewport = list.getBoundingClientRect()
  const bounds = row.getBoundingClientRect()
  const top = viewport.top + list.clientTop
  const bottom = top + list.clientHeight
  const delta = bounds.top < top ? bounds.top - top : Math.max(0, bounds.bottom - bottom)
  if (delta !== 0) {
    list.scrollTop += delta
  }
}

export function useDestinationSwitcherVisibility(value: string, query: string) {
  const listRef = useRef<HTMLDivElement>(null)
  const selectedRowRef = useRef<HTMLDivElement>(null)
  const pointerSelection = useRef(false)
  useLayoutEffect(() => {
    if (!pointerSelection.current && listRef.current && selectedRowRef.current) {
      revealSwitcherRow(listRef.current, selectedRowRef.current)
    }
  }, [value, query])
  return {
    listRef,
    selectedRowRef,
    onPointerMoveCapture: (): void => {
      pointerSelection.current = true
    },
    revealSelection: (): void => {
      pointerSelection.current = false
    }
  }
}
