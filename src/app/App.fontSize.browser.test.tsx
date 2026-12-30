import { act, StrictMode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import App from './App'
import '../index.css'

const AUTOSAVE_KEY = 'labelforge.doc.v1'

let root: Root
let host: HTMLDivElement

beforeEach(async () => {
  localStorage.removeItem(AUTOSAVE_KEY)
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  await act(async () => {
    root.render(
      <StrictMode>
        <App />
      </StrictMode>,
    )
  })
})

afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  localStorage.removeItem(AUTOSAVE_KEY)
})

function storedDocument() {
  return JSON.parse(localStorage.getItem(AUTOSAVE_KEY) ?? 'null') as {
    elements: Array<{ fontSizePt: number }>
  } | null
}

function sizeField() {
  return page.getByRole('spinbutton', { name: 'Size' })
}

async function addText() {
  await act(async () => page.getByRole('button', { name: 'Text', exact: true }).click())
  await expect.poll(() => storedDocument()?.elements[0]?.fontSizePt).toBe(10)
}

it('keeps an empty Size draft out of the document until Enter commits it', async () => {
  await addText()
  const size = sizeField()

  await size.fill('')
  expect((size.element() as HTMLInputElement).value).toBe('')
  expect(storedDocument()?.elements[0]?.fontSizePt).toBe(10)

  await size.fill('12')
  expect(storedDocument()?.elements[0]?.fontSizePt).toBe(10)
  await act(async () => userEvent.keyboard('{Enter}'))
  await expect.poll(() => storedDocument()?.elements[0]?.fontSizePt).toBe(12)

  await act(async () => page.getByRole('button', { name: 'Undo', exact: true }).click())
  await expect.poll(() => storedDocument()?.elements[0]?.fontSizePt).toBe(10)
})

it('restores the previous Size when a blank draft is blurred', async () => {
  await addText()
  const size = sizeField()

  await size.fill('')
  await page.getByRole('heading', { name: 'Design', exact: true }).click()
  expect((size.element() as HTMLInputElement).value).toBe('10')
  expect(storedDocument()?.elements[0]?.fontSizePt).toBe(10)
})

it('commits a valid Size draft when the field is blurred', async () => {
  await addText()
  const size = sizeField()

  await size.fill('12')
  expect(storedDocument()?.elements[0]?.fontSizePt).toBe(10)
  await page.getByRole('heading', { name: 'Design', exact: true }).click()
  await expect.poll(() => storedDocument()?.elements[0]?.fontSizePt).toBe(12)
})

it('discards a Size draft on Escape without adding an undo step', async () => {
  await addText()
  const size = sizeField()

  await size.fill('6')
  await act(async () => userEvent.keyboard('{Escape}'))
  expect((size.element() as HTMLInputElement).value).toBe('10')
  expect(storedDocument()?.elements[0]?.fontSizePt).toBe(10)

  await act(async () => page.getByRole('button', { name: 'Undo', exact: true }).click())
  await expect.poll(() => storedDocument()?.elements.length).toBe(0)
})

it('clamps a Size below 4pt when the draft is committed', async () => {
  await addText()
  const size = sizeField()

  await size.fill('2')
  expect(storedDocument()?.elements[0]?.fontSizePt).toBe(10)
  await act(async () => userEvent.keyboard('{Enter}'))
  await expect.poll(() => storedDocument()?.elements[0]?.fontSizePt).toBe(4)
})
