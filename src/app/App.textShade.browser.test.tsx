import { act, StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import '@fontsource/fira-sans/latin-400.css'
import App from './App'
import '../index.css'

it('shows keyboard shade edits in the design and undoes them', async () => {
  localStorage.removeItem('labelforge.doc.v1')
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  const darkestDesignPixel = async () => {
    await act(async () => {
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    })
    const canvas = host.querySelector<HTMLCanvasElement>('canvas.lower-canvas')!
    const pixels = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data
    let darkest = 255
    for (let i = 0; i < pixels.length; i += 4) {
      // The selection outline is blue, not part of the lettering.
      if (pixels[i] === pixels[i + 1] && pixels[i] === pixels[i + 2]) {
        darkest = Math.min(darkest, pixels[i])
      }
    }
    return darkest
  }

  try {
    await act(async () =>
      root.render(
        <StrictMode>
          <App />
        </StrictMode>,
      ),
    )
    await act(async () => page.getByRole('button', { name: 'Text', exact: true }).click())

    const shade = page.getByRole('slider', { name: 'Shade', exact: true })
    await expect.element(shade).toHaveValue('0')
    await expect.poll(darkestDesignPixel).toBe(0)
    ;(shade.element() as HTMLInputElement).focus()
    await act(async () => userEvent.keyboard('{PageUp}'))
    await expect.element(shade).toHaveValue('10')
    await expect.element(page.getByText('10%', { exact: true })).toBeVisible()
    await expect.poll(darkestDesignPixel).toBe(26)

    await act(async () => userEvent.keyboard('{End}'))
    await expect.element(shade).toHaveValue('100')
    await expect.poll(darkestDesignPixel).toBe(255)

    await act(async () => page.getByRole('button', { name: 'Undo', exact: true }).click())
    await expect.poll(darkestDesignPixel).toBe(26)
    await act(async () => page.getByRole('button', { name: 'Undo', exact: true }).click())
    await expect.poll(darkestDesignPixel).toBe(0)
  } finally {
    await act(async () => root.unmount())
    host.remove()
    localStorage.removeItem('labelforge.doc.v1')
  }
})

it('inverts the on-screen lettering and restores its remembered shade when disabled', async () => {
  localStorage.removeItem('labelforge.doc.v1')
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  const darkestDesignPixel = async () => {
    await act(async () => {
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    })
    const canvas = host.querySelector<HTMLCanvasElement>('canvas.lower-canvas')!
    const pixels = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data
    let darkest = 255
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i] === pixels[i + 1] && pixels[i] === pixels[i + 2]) {
        darkest = Math.min(darkest, pixels[i])
      }
    }
    return darkest
  }

  try {
    await act(async () =>
      root.render(
        <StrictMode>
          <App />
        </StrictMode>,
      ),
    )
    await act(async () => page.getByRole('button', { name: 'Text', exact: true }).click())

    const shade = page.getByRole('slider', { name: 'Shade', exact: true })
    ;(shade.element() as HTMLInputElement).focus()
    await act(async () => userEvent.keyboard('{End}'))
    await expect.element(shade).toHaveValue('100')
    await expect.poll(darkestDesignPixel).toBe(255)

    const inverted = page.getByRole('checkbox', { name: 'Inverted', exact: true })
    await act(async () => inverted.click())
    await expect.poll(darkestDesignPixel).toBe(0)
    await expect.element(shade).toHaveValue('100')
    await expect.element(shade).toBeDisabled()

    await act(async () => inverted.click())
    await expect.poll(darkestDesignPixel).toBe(255)
    await expect.element(shade).toHaveValue('100')
  } finally {
    await act(async () => root.unmount())
    host.remove()
    localStorage.removeItem('labelforge.doc.v1')
  }
})
