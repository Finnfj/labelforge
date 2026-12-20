import { util, type FabricObject } from 'fabric'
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
  ctx.scale(scale, scale)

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
    draw: (object: FabricObject) => object.render(ctx),
    readBackdrop,
    readPixels: () => ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height).data,
  }
}
