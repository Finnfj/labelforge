import { afterEach, describe, expect, it } from 'vitest'
import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { Canvas, FabricObject, Textbox } from 'fabric'
import { EditorCanvas } from './EditorCanvas'
import {
  createEmptyDoc,
  type LabelDoc,
  type LabelElement,
  type TextElement,
} from '../model/labelDoc'
import { mmToDots } from '../model/units'

/** The text's displayed height follows its layout, while its top-left stays put. */

let root: Root | null = null
let host: HTMLDivElement | null = null
let canvas: Canvas | null = null
let updates: Array<Record<string, unknown>> = []
/** The live document, republished by the harness on every render. */
let doc: LabelDoc = createEmptyDoc(40, 30)

afterEach(async () => {
  await act(async () => {
    root?.unmount()
  })
  host?.remove()
  root = null
  host = null
  canvas = null
})

const ZOOM = 2
/** The Text button's own defaults, which is where this was reported. */
const BOX = { x: 2, y: 2, widthMm: 24, heightMm: 6 }

function docWithText(value = 'Text'): LabelDoc {
  const doc = createEmptyDoc(40, 30)
  doc.elements = [
    {
      id: 't1',
      kind: 'text',
      text: value,
      fontFamily: 'Fira Sans',
      fontSizePt: 10,
      align: 'left',
      rotation: 0,
      z: 1,
      ...BOX,
    },
  ]
  return doc
}

/** Two frames, which is what Fabric needs to have painted. */
async function settle() {
  await act(async () => {
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(null))))
  })
}

/**
 * The editor wired to real document state, the way the app wires it.
 *
 * The loop has to be closed for this to mean anything: the drift is a patch
 * leaving `readGeometry`, landing in the document and coming back as a rebuilt
 * object, and a fixed document could not show the second lap.
 */
async function mountLive(value = 'Text'): Promise<void> {
  updates = []
  canvas = null
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  doc = docWithText(value)

  function LiveEditor() {
    const [current, setDoc] = useState(doc)
    doc = current
    return (
      <EditorCanvas
        doc={current}
        selectedId="t1"
        zoom={ZOOM}
        onSelect={() => {}}
        onUpdate={(id, patch) => {
          updates.push(patch as Record<string, unknown>)
          // The same merge as useLabelEditor's updateElement, cast included:
          // spreading a patch over a discriminated union widens `kind`.
          setDoc((d) => ({
            ...d,
            elements: d.elements.map((e) =>
              e.id === id ? ({ ...e, ...patch } as LabelElement) : e,
            ),
          }))
        }}
        onReady={(c) => {
          canvas = c
        }}
      />
    )
  }

  await act(async () => {
    root!.render(<LiveEditor />)
  })
  await settle()
}

function object(): FabricObject {
  const first = canvas!.getObjects()[0]
  expect(first, 'the text element did not reach the canvas').toBeTruthy()
  return first
}

/** The text element as the document now holds it. */
function text(): TextElement {
  return doc.elements[0] as TextElement
}

/** The object's axis-aligned box in scene dots, which is what the user sees selected. */
function box() {
  const points = object().getCoords()
  return {
    top: Math.min(...points.map((p) => p.y)),
    bottom: Math.max(...points.map((p) => p.y)),
    left: Math.min(...points.map((p) => p.x)),
  }
}

/**
 * Drag the element with the pointer, exactly as a user does.
 *
 * Through real mouse events rather than by setting `left` and firing
 * `object:modified` by hand: the handler under test reads whatever Fabric leaves
 * on the object after a transform, so faking the transform would be testing the
 * fake.
 */
async function dragBy(dxDots: number, dyDots = 0) {
  const upper = host!.querySelector('canvas.upper-canvas') as HTMLCanvasElement
  const rect = upper.getBoundingClientRect()
  const from = object().getCenterPoint()
  const at = (x: number, y: number) => ({
    clientX: rect.left + x * ZOOM,
    clientY: rect.top + y * ZOOM,
    bubbles: true,
  })

  await act(async () => {
    upper.dispatchEvent(new MouseEvent('mousedown', at(from.x, from.y)))
    // Two moves: Fabric treats the first as the gesture threshold.
    upper.dispatchEvent(new MouseEvent('mousemove', at(from.x + dxDots / 2, from.y + dyDots / 2)))
    upper.dispatchEvent(new MouseEvent('mousemove', at(from.x + dxDots, from.y + dyDots)))
    upper.dispatchEvent(new MouseEvent('mouseup', at(from.x + dxDots, from.y + dyDots)))
  })
  await settle()
}

async function replaceText(value: string) {
  const textbox = object() as Textbox
  await act(async () => {
    textbox.enterEditing()
  })
  const textarea = document.querySelector('textarea')
  expect(textarea, 'Fabric did not attach its editing textarea').not.toBeNull()
  await act(async () => {
    textarea!.value = value
    textarea!.selectionStart = textarea!.selectionEnd = value.length
    textarea!.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await act(async () => {
    textbox.exitEditing()
  })
  await settle()
}

describe('a dragged text box', () => {
  it('hugs a saved one-line text element instead of keeping its old extra height', async () => {
    await mountLive()
    expect(text().heightMm).toBe(6)
    expect(object().getScaledHeight()).toBeLessThan(mmToDots(BOX.heightMm))
  })

  it('puts the top of the box where the document says', async () => {
    await mountLive()
    expect(box().top).toBeCloseTo(mmToDots(BOX.y), 1)
  })

  it('keeps the text box top-left through a horizontal drag', async () => {
    await mountLive()
    await dragBy(mmToDots(8))

    expect(updates.length, 'the drag never reached the document').toBeGreaterThan(0)
    const moved = text()
    expect(moved.x).toBeCloseTo(BOX.x + 8, 1)
    expect(moved.y).toBeCloseTo(BOX.y, 5)
    // And the box is still hung from the document's y after the round trip.
    expect(box().top).toBeCloseTo(mmToDots(BOX.y), 1)
  })

  it('does not drift further on the drags after the first', async () => {
    await mountLive()
    await dragBy(mmToDots(4))
    const once = { y: text().y, heightMm: text().heightMm }
    await dragBy(mmToDots(4))

    expect(text().y).toBeCloseTo(once.y, 5)
    expect(text().heightMm).toBeCloseTo(once.heightMm, 5)
    expect(text().x).toBeCloseTo(BOX.x + 8, 1)
  })

  it('grows to fit wrapped text without changing its width, top, or font size', async () => {
    await mountLive()
    const textbox = object() as Textbox
    const top = box().top
    const fontSize = textbox.fontSize
    await act(async () => {
      textbox.enterEditing()
    })
    const textarea = document.querySelector('textarea')
    expect(textarea, 'Fabric did not attach its editing textarea').not.toBeNull()
    await act(async () => {
      textarea!.value = 'Text and rather more text than fits'
      textarea!.selectionStart = textarea!.selectionEnd = textarea!.value.length
      textarea!.dispatchEvent(new Event('input', { bubbles: true }))
    })

    expect(textbox.getScaledHeight()).toBeGreaterThan(mmToDots(BOX.heightMm))
    expect(textbox.getScaledWidth()).toBeCloseTo(mmToDots(BOX.widthMm), 5)
    expect(box().top).toBeCloseTo(top, 1)
    expect(textbox.fontSize).toBe(fontSize)

    await act(async () => {
      textbox.exitEditing()
    })
    await settle()
    await dragBy(mmToDots(4))
    expect(object().getScaledHeight()).toBeGreaterThan(mmToDots(BOX.heightMm))
    expect(text().y).toBeCloseTo(BOX.y, 5)
  })

  it('shrinks to fit after a wrapped line is removed', async () => {
    await mountLive('A sentence that wraps onto several lines at this width')
    const expandedHeight = object().getScaledHeight()

    await replaceText('Short')

    expect(object().getScaledHeight()).toBeLessThan(expandedHeight)
    expect(box().top).toBeCloseTo(mmToDots(BOX.y), 1)
  })

  it('grows to fit explicit newlines', async () => {
    await mountLive('First line\nSecond line\nThird line')

    expect(object().getScaledHeight()).toBeGreaterThan(mmToDots(BOX.heightMm))
    expect(box().top).toBeCloseTo(mmToDots(BOX.y), 1)
  })

  it('keeps an overlong word within the declared width', async () => {
    await mountLive('supercalifragilisticexpialidocious')

    expect(object().getScaledWidth()).toBeCloseTo(mmToDots(BOX.widthMm), 5)
    expect(object().getScaledHeight()).toBeGreaterThan(mmToDots(BOX.heightMm))
  })

  it('breaks an overlong word only between combined characters', async () => {
    const value = 'e\u0301'.repeat(30)
    await mountLive(value)
    const textbox = object() as Textbox
    const boundaries = new Set<number>([0])
    for (const { index, segment } of new Intl.Segmenter(undefined, {
      granularity: 'grapheme',
    }).segment(value)) {
      boundaries.add(index + segment.length)
    }

    expect(textbox.textLines.join('')).toBe(value)
    expect(textbox.textLines.length).toBeGreaterThan(1)
    let offset = 0
    for (const line of textbox.textLines.slice(0, -1)) {
      offset += line.length
      expect(boundaries.has(offset)).toBe(true)
    }
  })

  it('does not offer a vertical resize handle for text', async () => {
    await mountLive()
    const textbox = object() as Textbox

    expect(textbox.lockScalingY).toBe(true)
    expect(textbox.isControlVisible('mt')).toBe(false)
    expect(textbox.isControlVisible('mb')).toBe(false)
  })
})
