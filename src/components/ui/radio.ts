const STEPS: Record<string, number> = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }

// Arrow keys for an element with role="radiogroup" around buttons with role="radio": they move the
// choice, as between native radio buttons, so the whole group is one stop for Tab
export const onRadioKeydown = (event: KeyboardEvent) => {
  const step = STEPS[event.key]
  if (!step) return
  const group = event.currentTarget as HTMLElement
  const radios = [...group.querySelectorAll<HTMLButtonElement>('[role="radio"]')]
  const from = radios.indexOf(event.target as HTMLButtonElement)
  if (from < 0) return
  event.preventDefault()
  const next = radios[(from + step + radios.length) % radios.length]!
  next.click()
  next.focus()
}
