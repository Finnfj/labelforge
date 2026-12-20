import { act, StrictMode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { commands, page, server, userEvent } from 'vitest/browser'
import App from './App'
import '../index.css'

declare module 'vitest/browser' {
  interface BrowserCommands {
    grantClipboardPermissions(): Promise<void>
  }
}

let root: Root
let host: HTMLDivElement

beforeEach(async () => {
  localStorage.removeItem('labelforge.doc.v1')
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
  await settle()
})

afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
})

function button(name: string) {
  return host.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)!
}

function inspectorField(label: string) {
  const fields = host.querySelectorAll<HTMLLabelElement>('.inspector label')
  return Array.from(fields).find((field) => field.querySelector('span')?.textContent === label)
    ?.control as HTMLInputElement | HTMLSelectElement | undefined
}

function pngFile() {
  const canvas = document.createElement('canvas')
  canvas.width = 2
  canvas.height = 2
  const ctx = canvas.getContext('2d')!
  ctx.fillRect(0, 0, 2, 2)
  return new Promise<File>((resolve) => {
    canvas.toBlob((blob) => resolve(new File([blob!], 'screenshot.png', { type: 'image/png' })))
  })
}

async function settle() {
  await act(async () => {
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  })
}

function expectPastedImage() {
  return expect
    .poll(async () => {
      await settle()
      return inspectorField('Render')?.value
    })
    .toBe('photo')
}

async function paste(data: DataTransfer, target: EventTarget = document.body) {
  const event = new ClipboardEvent('paste', {
    clipboardData: data,
    bubbles: true,
    cancelable: true,
  })
  await act(async () => {
    target.dispatchEvent(event)
  })
  await settle()
  return event.defaultPrevented
}

async function copyRectangle() {
  await act(async () => button('Rectangle').click())
  await act(async () => {
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'c', ctrlKey: true, bubbles: true }),
    )
  })
}

// Use the Chromium headless shell's in-memory clipboard, not the desktop clipboard.
it.skipIf(server.browser !== 'chromium' || !server.config.browser.headless)(
  'pastes a clipboard image into the editor and only text into the Name field',
  async () => {
    await commands.grantClipboardPermissions()
    const pastedName = 'Shipping label'
    const pasteShortcut = '{ControlOrMeta>}v{/ControlOrMeta}'
    const png = await pngFile()

    // Chromium requires a focused document for clipboard writes even if the
    // loopback origin already has permission.
    await page.getByRole('heading', { name: 'Design', exact: true }).click()
    await navigator.clipboard.write([
      new ClipboardItem({
        'text/plain': new Blob([pastedName], { type: 'text/plain' }),
        'image/png': png,
      }),
    ])
    await act(async () => userEvent.keyboard(pasteShortcut))
    await expectPastedImage()
    await act(async () => button('Undo').click())

    const name = page.getByRole('textbox', { name: 'Name', exact: true })
    const originalName = (name.element() as HTMLInputElement).value
    await name.click()
    await act(async () => {
      await userEvent.keyboard('{ControlOrMeta>}a{/ControlOrMeta}')
      await userEvent.keyboard(pasteShortcut)
    })
    await expect.element(name).toHaveValue(pastedName)
    expect(inspectorField('Render')).toBeUndefined()

    await act(async () => button('Undo').click())
    await expect.element(name).toHaveValue(originalName)
    expect(button('Undo').disabled).toBe(true)
  },
)

it('reports a corrupt first image without inserting another image or the copied element', async () => {
  await copyRectangle()
  const data = new DataTransfer()
  data.items.add(new File(['not a PNG'], 'broken.png', { type: 'image/png' }))
  data.items.add(await pngFile())

  expect(await paste(data)).toBe(true)
  await expect
    .poll(async () => {
      await settle()
      return host.querySelector('[role="alert"]')?.textContent ?? ''
    })
    .toContain('Image could not be loaded')
  expect(host.querySelector('.inspector h3')?.textContent).toBe('shape')

  await act(async () => button('Undo').click())
  expect(button('Undo').disabled).toBe(true)
})

it('pastes an image upright in the turned editor and removes it with one Undo', async () => {
  const editorOrientation = host.querySelector<HTMLSelectElement>(
    '.views select:has([value="vertical"])',
  )!
  await act(async () => {
    editorOrientation.value = 'vertical'
    editorOrientation.dispatchEvent(new Event('change', { bubbles: true }))
  })

  // Turning can resize the stage. Let its ResizeObserver update fit zoom before pasting.
  await settle()

  const data = new DataTransfer()
  data.items.add(await pngFile())
  expect(await paste(data)).toBe(true)
  await expectPastedImage()
  expect(inspectorField('Fit')?.value).toBe('contain')
  expect(inspectorField('X')?.value).toBe('2')
  expect(inspectorField('Y')?.value).toBe('8')
  expect(inspectorField('Width')?.value).toBe('20')
  expect(inspectorField('Height')?.value).toBe('20')
  expect(inspectorField('Rotation')?.value).toBe('270')

  const canvas = host.querySelector<HTMLCanvasElement>('canvas.lower-canvas')!
  const imageCenter = Math.floor((canvas.width * 12) / 30)
  await expect
    .poll(async () => {
      await settle()
      return canvas.getContext('2d')!.getImageData(imageCenter, imageCenter, 1, 1).data[0]
    })
    .toBe(0)

  await act(async () => button('Undo').click())
  expect(inspectorField('Render')).toBeUndefined()
  expect(button('Undo').disabled).toBe(true)
})

it('gives a clipboard image priority over a copied element, then falls back for text-only Paste', async () => {
  await copyRectangle()
  const shortcut = new KeyboardEvent('keydown', {
    key: 'v',
    ctrlKey: true,
    bubbles: true,
    cancelable: true,
  })
  await act(async () => {
    document.body.dispatchEvent(shortcut)
  })
  // Preventing the shortcut would stop the browser from dispatching Paste.
  expect(shortcut.defaultPrevented).toBe(false)
  const data = new DataTransfer()
  data.setData('text/plain', 'https://example.com/image.png')
  data.items.add(await pngFile())
  expect(await paste(data)).toBe(true)
  await expectPastedImage()

  const textOnly = new DataTransfer()
  textOnly.setData('text/plain', 'https://example.com/image.png')
  expect(await paste(textOnly)).toBe(true)
  expect(host.querySelector('.inspector h3')?.textContent).toBe('shape')
  expect(inspectorField('X')?.value).toBe('4')
})

it('leaves Paste alone in a field and during a canvas text edit', async () => {
  await copyRectangle()
  const data = new DataTransfer()
  data.setData('text/plain', 'Plain text')
  data.items.add(await pngFile())

  const name = host.querySelector<HTMLInputElement>('input:not([type])')!
  name.focus()
  expect(await paste(data, name)).toBe(false)

  await act(async () => button('Text').click())
  const canvas = host.querySelector<HTMLCanvasElement>('canvas.upper-canvas')!
  await settle()
  await act(async () => {
    const { width } = canvas.getBoundingClientRect()
    const inset = width / 10
    await userEvent.dblClick(canvas, { position: { x: inset, y: inset } })
  })
  const textarea = document.querySelector<HTMLTextAreaElement>('textarea[data-fabric]')
  expect(textarea).toBeTruthy()
  expect(document.activeElement).toBe(textarea)
  expect(await paste(data, textarea!)).toBe(false)

  // Fabric can keep the editing session open when the textarea loses DOM focus.
  textarea!.blur()
  expect(await paste(data)).toBe(false)
  expect(host.querySelector('.inspector h3')?.textContent).toBe('text')

  await act(async () => {
    textarea!.focus()
    await userEvent.keyboard('{Escape}')
  })
  expect(document.querySelector('textarea[data-fabric]')).toBeNull()
  expect(await paste(data)).toBe(true)
  await expectPastedImage()
})
