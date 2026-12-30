import { util, type FabricObject } from 'fabric'
import { textShadeTile, TEXT_SHADE_TILE_SIZE } from './dither'
import type { ImageBackdrop } from './toFabric'

// Sampling at an odd scale gives a better coverage estimate without shifting dot-centred stems.
export const LABEL_SUPERSAMPLE = 3

function canvasContext(width: number, height: number): CanvasRenderingContext2D {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('2D canvas context unavailable')
  return ctx
}

/** A dot-space canvas independent of editor zoom, orientation and device pixel ratio. */
export function createLayerCanvas(width: number, height: number, scale = 1) {
  const ctx = canvasContext(width * scale, height * scale)
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, width * scale, height * scale)
  ctx.scale(scale, scale)
  let glyphs: CanvasRenderingContext2D | undefined
  let tile: CanvasRenderingContext2D | undefined

  function drawInvertedText(object: FabricObject) {
    glyphs ??= canvasContext(width * scale, height * scale)
    glyphs.clearRect(0, 0, glyphs.canvas.width, glyphs.canvas.height)
    const compositeOperation = object.globalCompositeOperation
    object.globalCompositeOperation = 'source-over'
    try {
      glyphs.save()
      glyphs.scale(scale, scale)
      object.render(glyphs)
      glyphs.restore()
    } finally {
      object.globalCompositeOperation = compositeOperation
    }

    ctx.save()
    ctx.resetTransform()
    ctx.globalCompositeOperation = 'difference'
    ctx.drawImage(glyphs.canvas, 0, 0)
    ctx.restore()
  }

  function drawShadedText(object: FabricObject, shade: number) {
    glyphs ??= canvasContext(width * scale, height * scale)
    const side = TEXT_SHADE_TILE_SIZE
    tile ??= canvasContext(side * scale, side * scale)
    const bits = textShadeTile(shade)
    for (let y = 0; y < side; y++) {
      for (let x = 0; x < side; x++) {
        tile.fillStyle = bits[y * side + x] ? '#000' : '#fff'
        tile.fillRect(x * scale, y * scale, scale, scale)
      }
    }

    glyphs.clearRect(0, 0, glyphs.canvas.width, glyphs.canvas.height)
    glyphs.save()
    glyphs.scale(scale, scale)
    object.render(glyphs)
    glyphs.restore()

    // Replace the glyph color, not its coverage. Each group of supersamples
    // gets one dot's color, including opaque white over any lower layer.
    glyphs.globalCompositeOperation = 'source-in'
    const pattern = glyphs.createPattern(tile.canvas, 'repeat')
    if (!pattern) throw new Error('Could not create text shade pattern')
    glyphs.fillStyle = pattern
    glyphs.fillRect(0, 0, glyphs.canvas.width, glyphs.canvas.height)
    glyphs.globalCompositeOperation = 'source-over'
    ctx.save()
    ctx.resetTransform()
    ctx.drawImage(glyphs.canvas, 0, 0)
    ctx.restore()
  }

  const readBackdrop: ImageBackdrop = (image, w, h) => {
    const backdrop = canvasContext(w, h)
    // Bring the already drawn layers into the image's own dot grid, including rotation.
    backdrop.translate(w / 2, h / 2)
    backdrop.transform(...util.invertTransform(image.calcTransformMatrix()))
    backdrop.scale(1 / scale, 1 / scale)
    backdrop.drawImage(ctx.canvas, 0, 0)
    return backdrop.getImageData(0, 0, w, h).data
  }

  return {
    draw: (object: FabricObject, shade = 0, inverted = false) => {
      if (inverted) drawInvertedText(object)
      else if (shade > 0 && shade < 100) drawShadedText(object, shade)
      else object.render(ctx)
    },
    readBackdrop,
    readPixels: () => ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height).data,
  }
}
