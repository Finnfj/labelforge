import type { LabelElement } from '../model/labelDoc'
import { toFabricObject, type AssetResolver } from './toFabric'
import { createLayerCanvas } from './layerCanvas'

export interface SkippedElement {
  id: string
  kind: string
  reason: string
}

export async function drawLayers(
  elements: readonly LabelElement[],
  width: number,
  height: number,
  scale: number,
  resolveAsset?: AssetResolver,
): Promise<{ rgba: Uint8ClampedArray; skipped: SkippedElement[] }> {
  const canvas = createLayerCanvas(width, height, scale)

  const skipped: SkippedElement[] = []
  for (const element of elements) {
    const object = await toFabricObject(element, {
      resolveAsset,
      readImageBackdrop: canvas.readBackdrop,
    }).catch((error: unknown) => {
      // Report unrenderable elements instead of leaving a stale, printable preview.
      skipped.push({
        id: element.id,
        kind: element.kind,
        reason: error instanceof Error ? error.message : String(error),
      })
      return null
    })
    if (object) canvas.draw(object)
  }

  return { rgba: canvas.readPixels(), skipped }
}
