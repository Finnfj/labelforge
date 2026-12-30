import { Ellipse, FabricImage, Line, Rect, Textbox, type FabricObject } from 'fabric'
import { mmToDots, ptToDots } from '../model/units'
import type {
  BarcodeElement,
  IconElement,
  ImageElement,
  LabelElement,
  QrElement,
  ShapeElement,
  TextElement,
} from '../model/labelDoc'
import { renderCode } from './barcode'
import { dither } from './dither'
import { findIcon, iconToDataUrl } from './icons'
import { toLuminance } from './luminance'

/** Resolves an image asset id to a URL the browser can load. */
export type AssetResolver = (assetId: string) => Promise<string>

export type ImageBackdrop = (image: FabricImage, width: number, height: number) => ImageDataArray

export interface RenderContext {
  resolveAsset?: AssetResolver
  readImageBackdrop?: ImageBackdrop
  /** Draw intermediate text shades in black so their mask matches black text. */
  forPrint?: boolean
}

/**
 * The single translation from document elements to Fabric objects.
 *
 * The interactive editor and the print rasteriser share this geometry. Text
 * fill is opaque gray in the editor; at print time intermediate shades are
 * rendered as black and white dots within the same glyphs. Inverted text uses
 * white glyphs with difference compositing in the editor.
 */
const INK = '#000000'

/** Elements not yet implemented render as nothing rather than breaking the page. */
export class UnsupportedElementError extends Error {
  constructor(kind: string) {
    super(`Element kind "${kind}" cannot be rendered by this build.`)
    this.name = 'UnsupportedElementError'
  }
}

export async function toFabricObject(
  element: LabelElement,
  context: RenderContext = {},
): Promise<FabricObject | null> {
  switch (element.kind) {
    case 'text':
      return textToFabric(element, context.forPrint)
    case 'shape':
      return shapeToFabric(element)
    case 'barcode':
    case 'qr':
      return codeToFabric(element)
    case 'icon':
      return iconToFabric(element)
    case 'image':
      return imageToFabric(element, context)
  }
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.crossOrigin = 'anonymous'
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('Image could not be loaded.'))
    image.src = src
  })
}

async function iconToFabric(element: IconElement): Promise<FabricObject | null> {
  const icon = findIcon(element.iconId)
  if (!icon) return null
  const width = mmToDots(element.widthMm)
  const height = mmToDots(element.heightMm)
  const size = Math.max(1, Math.min(width, height))
  const image = await loadImage(iconToDataUrl(icon, size))
  return new FabricImage(image, {
    ...placement(element, width, height),
    scaleX: 1,
    scaleY: 1,
  })
}

/**
 * Images are drawn into an offscreen canvas at the exact dot size they will
 * occupy, rather than handed to Fabric and scaled.
 *
 * Fitting at dot size keeps line art on whole-pixel boundaries and lets each
 * photo use its own dither tile or error diffusion pass.
 */
async function imageToFabric(
  element: ImageElement,
  context: RenderContext,
): Promise<FabricObject | null> {
  if (!context.resolveAsset) return null
  const source = await loadImage(await context.resolveAsset(element.assetId))

  const width = mmToDots(element.widthMm)
  const height = mmToDots(element.heightMm)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.imageSmoothingEnabled = element.mode === 'photo'

  const { dx, dy, dw, dh } = fitRect(source.width, source.height, width, height, element.fit)
  ctx.drawImage(source, dx, dy, dw, dh)

  const image = new FabricImage(canvas, {
    ...placement(element, width, height),
    scaleX: 1,
    scaleY: 1,
    imageSmoothing: false,
  })
  const pixels = ctx.getImageData(0, 0, width, height)
  const backdrop =
    context.readImageBackdrop && hasPartialAlpha(pixels.data)
      ? toLuminance(context.readImageBackdrop(image, width, height), width * height)
      : undefined
  applyImageTone(pixels.data, element, width, height, backdrop)
  ctx.putImageData(pixels, 0, 0)
  return image
}

function fitRect(
  sourceWidth: number,
  sourceHeight: number,
  boxWidth: number,
  boxHeight: number,
  fit: ImageElement['fit'],
) {
  if (fit === 'stretch') return { dx: 0, dy: 0, dw: boxWidth, dh: boxHeight }
  const scale =
    fit === 'cover'
      ? Math.max(boxWidth / sourceWidth, boxHeight / sourceHeight)
      : Math.min(boxWidth / sourceWidth, boxHeight / sourceHeight)
  const dw = sourceWidth * scale
  const dh = sourceHeight * scale
  return { dx: (boxWidth - dw) / 2, dy: (boxHeight - dh) / 2, dw, dh }
}

function hasPartialAlpha(data: Uint8ClampedArray): boolean {
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] > 0 && data[i] < 255) return true
  }
  return false
}

/** Binarise in the image's own pixel grid, without dithering other layers. */
function applyImageTone(
  data: Uint8ClampedArray,
  element: ImageElement,
  width: number,
  height: number,
  backdrop?: Uint8Array,
): void {
  const level = element.threshold ?? 128
  const contrast = contrastFactor(element.contrast ?? 0)
  const brightness = element.brightness ?? 0
  const lineart = element.mode === 'lineart'
  const luma = new Uint8Array(width * height)

  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    const alpha = data[i + 3] / 255
    if (alpha === 0) {
      luma[p] = 255
      continue
    }
    let value = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]
    if (element.invert) value = 255 - value
    value = Math.min(255, Math.max(0, contrast * (value - 128) + 128 + brightness))
    luma[p] = value * alpha + (backdrop?.[p] ?? 255) * (1 - alpha)
  }

  const bits = lineart
    ? null
    : dither(luma, width, height, {
        algorithm: element.dither,
        strength: element.ditherStrength,
      })

  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    if (data[i + 3] === 0) continue
    const black = bits ? bits[p] === 1 : luma[p] <= level
    const value = black ? 0 : 255
    data[i] = value
    data[i + 1] = value
    data[i + 2] = value
    data[i + 3] = 255
  }
}

/**
 * Standard contrast multiplier about mid-grey, for a −100…100 control.
 *
 * The 259 constants are the usual formulation: it maps +100 to a hard step at 128
 * and −100 to flat mid-grey, with 0 an exact identity.
 */
function contrastFactor(contrast: number): number {
  const c = Math.max(-100, Math.min(100, contrast))
  return (259 * (c + 255)) / (255 * (259 - c))
}

/**
 * Codes are placed at their natural rasterised size, never stretched to fill the
 * element box — see `barcode.ts` for why fractional module widths break scanning.
 * They are centred in the box instead, so resizing the element still feels like
 * it controls the code's size, in whole-module steps.
 */
function codeToFabric(element: BarcodeElement | QrElement): FabricObject {
  const boxWidth = mmToDots(element.widthMm)
  const boxHeight = mmToDots(element.heightMm)
  const { canvas } = renderCode(element, boxWidth, boxHeight)

  return new FabricImage(canvas, {
    // Centre placement handles the "code is smaller than its box" case for free.
    ...placement(element, boxWidth, boxHeight),
    // Any scaling here would defeat the integer-module work done upstream.
    scaleX: 1,
    scaleY: 1,
    imageSmoothing: false,
  })
}

/**
 * Geometry every element shares, in dots.
 *
 * Elements are positioned by their centre and rotate about it, so an element
 * spins in place. Rotating about the top-left corner instead — the other obvious
 * choice — swings the content clean out of its box: a 20 mm square turned 90°
 * lands entirely to the left of where it was, usually off the label. Since
 * turning text to run along a narrow label is a normal thing to want, rotation
 * has to leave the element where the user put it.
 *
 * The document keeps storing `x`/`y` as the unrotated top-left, which is what
 * people expect to type into a position field.
 */
function placement(element: LabelElement, widthDots: number, heightDots: number) {
  return {
    left: mmToDots(element.x) + widthDots / 2,
    top: mmToDots(element.y) + heightDots / 2,
    angle: element.rotation,
    originX: 'center' as const,
    originY: 'center' as const,
    objectCaching: false,
  }
}

/**
 * A text box that is the height the document asked for.
 *
 * Fabric's Textbox owns its height: `initDimensions` replaces whatever height it
 * is given with `calcTextHeight()`, on construction and again on every text or
 * style change. A 24 x 6 mm box at 10 pt is 48 dots by the document and 31.86 as
 * an object, and everything downstream then believes the shorter figure. The
 * selection rectangle comes out smaller than the box the user typed; `placement`
 * centres the object on the middle of the *document's* box, so the shorter object
 * is inset a millimetre at the top and bottom; and `readGeometry` reads the
 * measurement back over the declared height, which is how one horizontal drag
 * turned a 6 mm box into 3.98 and moved it a millimetre down the label.
 *
 * So the measurement loses. The height of a text element is a box the user set,
 * the same kind of thing as its width, and Fabric's idea of how tall the glyphs
 * happen to be does not get to overwrite it. Text that outgrows its box overflows
 * it visibly, which is honest and is what `autoShrink` is for.
 *
 * Overriding `initDimensions` rather than assigning `height` once is what makes it
 * hold: Fabric recomputes on every edit, so a plain assignment would be undone by
 * the first keystroke typed on the canvas.
 *
 * Width is deliberately left to Fabric. It only ever widens a Textbox past the
 * width it was given when a single word cannot be broken, and letting that show
 * beats clipping the word away.
 */
class BoxedTextbox extends Textbox {
  /** Declared height in dots. Undefined while the base constructor still runs. */
  private boxHeightDots?: number

  /** Fix the box height, after construction has measured the content. */
  setBoxHeight(dots: number): void {
    this.boxHeightDots = dots
    this.initDimensions()
    // The height changed under the cached corner coordinates, which is what hit
    // testing and the selection handles are drawn from.
    this.setCoords()
  }

  override initDimensions(): void {
    super.initDimensions()
    if (this.boxHeightDots) this.height = this.boxHeightDots
  }
}

function textToFabric(element: TextElement, forPrint = false): Textbox {
  const heightDots = mmToDots(element.heightMm)
  const shade = element.shade ?? 0
  const gray = element.inverted
    ? 255
    : forPrint && shade < 100
      ? 0
      : Math.round((shade / 100) * 255)
  const textbox = new BoxedTextbox(element.text, {
    ...placement(element, mmToDots(element.widthMm), heightDots),
    width: mmToDots(element.widthMm),
    fontSize: ptToDots(element.fontSizePt),
    fontFamily: element.fontFamily,
    fontWeight: element.bold ? 'bold' : 'normal',
    fontStyle: element.italic ? 'italic' : 'normal',
    textAlign: element.align,
    lineHeight: element.lineHeight ?? 1.16,
    fill: `rgb(${gray}, ${gray}, ${gray})`,
    globalCompositeOperation: element.inverted ? 'difference' : 'source-over',
    // No stroke: a stroked glyph at 203 dpi thickens into an unreadable blob.
    strokeWidth: 0,
    splitByGrapheme: false,
  })
  // After construction, so it overwrites the height Fabric measured on the way
  // in. `placement` above has already centred the object on the document's box,
  // which is now the object's own box, so top-left lands where the document says.
  textbox.setBoxHeight(heightDots)
  return textbox
}

function shapeToFabric(element: ShapeElement): FabricObject {
  const width = mmToDots(element.widthMm)
  const height = mmToDots(element.heightMm)
  // A stroke thinner than one dot would vanish entirely once thresholded.
  const strokeWidth = Math.max(1, mmToDots(element.strokeMm))
  const common = {
    ...placement(element, width, height),
    fill: element.filled ? INK : 'transparent',
    stroke: element.filled ? undefined : INK,
    strokeWidth: element.filled ? 0 : strokeWidth,
    strokeUniform: true,
  }

  switch (element.shape) {
    case 'rect':
      return new Rect({
        ...common,
        width,
        height,
        rx: element.radiusMm ? mmToDots(element.radiusMm) : 0,
        ry: element.radiusMm ? mmToDots(element.radiusMm) : 0,
      })
    case 'ellipse':
      return new Ellipse({ ...common, rx: width / 2, ry: height / 2 })
    case 'line':
      return new Line([0, 0, width, height], {
        ...placement(element, width, height),
        stroke: INK,
        strokeWidth,
        strokeUniform: true,
      })
  }
}
