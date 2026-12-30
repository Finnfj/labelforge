import { afterEach, describe, expect, it } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { LabelEditor } from '../useLabelEditor'
import type { ImageElement, ShapeElement, TextElement } from '../../model/labelDoc'
import { Inspector } from './Inspector'

let root: Root | null = null
let host: HTMLDivElement | null = null

afterEach(async () => {
  await act(async () => {
    root?.unmount()
  })
  host?.remove()
  root = null
  host = null
})

async function renderSelected(selected: TextElement | ShapeElement | ImageElement) {
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  await act(async () => {
    root!.render(
      <Inspector
        editor={
          {
            selected,
            updateElement: () => {},
          } as unknown as LabelEditor
        }
      />,
    )
  })
}

function hasHeightField() {
  return [...host!.querySelectorAll('.field span')].some((span) => span.textContent === 'Height')
}

describe('the element inspector', () => {
  it('does not offer a manual height field for text', async () => {
    await renderSelected({
      id: 'text',
      kind: 'text',
      text: 'Text',
      fontFamily: 'Fira Sans',
      fontSizePt: 10,
      align: 'left',
      x: 1,
      y: 1,
      widthMm: 24,
      heightMm: 6,
      rotation: 0,
      z: 1,
    })

    expect(hasHeightField()).toBe(false)
  })

  it('keeps the manual height field for shapes', async () => {
    await renderSelected({
      id: 'shape',
      kind: 'shape',
      shape: 'rect',
      filled: false,
      strokeMm: 0.3,
      x: 1,
      y: 1,
      widthMm: 24,
      heightMm: 6,
      rotation: 0,
      z: 1,
    })

    expect(hasHeightField()).toBe(true)
  })

  it('keeps the manual height field for images', async () => {
    await renderSelected({
      id: 'image',
      kind: 'image',
      assetId: 'asset',
      mode: 'photo',
      fit: 'contain',
      x: 1,
      y: 1,
      widthMm: 24,
      heightMm: 6,
      rotation: 0,
      z: 1,
    })

    expect(hasHeightField()).toBe(true)
  })
})
