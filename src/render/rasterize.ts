import { elementsInDrawOrder, type LabelDoc } from '../model/labelDoc'
import { mmToDots } from '../model/units'
import { appendBlankRows, type PackedBitmap } from '../model/bitmap'
import { createLayerCanvas, LABEL_SUPERSAMPLE } from './layerCanvas'
import { toFabricObject, type AssetResolver } from './toFabric'
import { toLuminance } from './luminance'
import { threshold } from './threshold'
import { ensureDocumentFonts } from './fonts'
import { pack1bpp } from './pack1bpp'
import { padToHead, type HeadAlign } from './padToHead'

export interface RasterizeOptions {
  /**
   * Pad the result out to this width and position the label within it.
   *
   * Omit for a label-sized bitmap, which is what the vendor app sends and now the
   * default: for a 40 mm label it transmits 320 dots and lets the printer place
   * them. Set it only to address a specific head column.
   */
  headWidthDots?: number
  /**
   * Widest raster the head can print, used purely as a limit.
   *
   * Separate from {@link headWidthDots} because "how wide the head is" and "pad out
   * to the head" stopped being the same question once padding became optional.
   */
  maxWidthDots?: number
  align?: HeadAlign
  offsetDots?: number
  /** Resolves image assets. Omit and image elements are skipped. */
  resolveAsset?: AssetResolver
  /** Threshold for the composed label, 0–255. */
  thresholdLevel?: number
  /** Supersampling factor for the composed label. 1 disables it. */
  supersample?: number
  /** Crop rather than fail when the label is wider than the head. */
  clipToHead?: boolean
  /**
   * Blank rows appended below the label, to advance into the inter-label gap.
   *
   * Applied here rather than at send time so the preview shows the whole raster
   * the printer receives, feed strip included.
   */
  feedAfterDots?: number
}

export interface RasterizeResult {
  bitmap: PackedBitmap
  labelWidthDots: number
  labelHeightDots: number
  /** True when content was cropped because the label exceeds the head width. */
  clipped: boolean
  /**
   * Elements that could not be rendered and were left out.
   *
   * Reported rather than thrown so one unencodable code cannot cost you the whole
   * raster or leave the previous, stale preview available to print.
   */
  skipped: SkippedElement[]
  /**
   * Font families the browser could not supply, so this raster used a substitute
   * face for them.
   *
   * Same judgement as `skipped`: reported rather than thrown, because a missing
   * font still prints a readable label. It has to be reported, though — the
   * raster looks entirely plausible, and nothing else would ever say the
   * typeface is wrong.
   */
  fontFallbacks: string[]
}

export interface SkippedElement {
  id: string
  kind: string
  reason: string
}

/**
 * Turn a document into the exact bitmap the printer will receive.
 *
 * Draw in the same saved order as the editor. Images use their own tone
 * settings, and shaded text receives a dot pattern before it is layered.
 */
export async function rasterize(
  doc: LabelDoc,
  options: RasterizeOptions = {},
): Promise<RasterizeResult> {
  const widthDots = mmToDots(doc.size.widthMm)
  const heightDots = mmToDots(doc.size.heightMm)

  // Fonts have to be pulled in before anything is drawn. Canvas does not start a
  // font load when you name a family, and does not redraw when one arrives, so a
  // face that is merely not loaded *yet* rasterises in a fallback and looks
  // entirely fine. This used to await `document.fonts.ready`, which cannot do the
  // job: that settles fonts layout has used, and ours are only named from a
  // canvas, so it resolved instantly with every face still unloaded.
  const fontFallbacks = await ensureDocumentFonts(doc)

  const scale = Math.max(1, Math.round(options.supersample ?? LABEL_SUPERSAMPLE))
  const layers = createLayerCanvas(widthDots, heightDots, scale)
  const skipped: SkippedElement[] = []
  for (const element of elementsInDrawOrder(doc)) {
    const object = await toFabricObject(element, {
      resolveAsset: options.resolveAsset,
      readImageBackdrop: layers.readBackdrop,
      forPrint: true,
    }).catch((error: unknown) => {
      // Report unrenderable elements instead of leaving a stale, printable preview.
      skipped.push({
        id: element.id,
        kind: element.kind,
        reason: error instanceof Error ? error.message : String(error),
      })
      return null
    })
    if (object) {
      layers.draw(
        object,
        element.kind === 'text' ? element.shade : undefined,
        element.kind === 'text' && element.inverted,
      )
    }
  }
  const rgba = layers.readPixels()
  const sampled = scale === 1 ? rgba : boxDownsample(rgba, widthDots, heightDots, scale)
  const bits = threshold(
    toLuminance(sampled, widthDots * heightDots),
    options.thresholdLevel ?? 128,
  )
  let bitmap = pack1bpp(bits, widthDots, heightDots)

  const limit = options.maxWidthDots ?? options.headWidthDots
  const clipped = limit != null && widthDots > limit

  if (options.headWidthDots) {
    bitmap = padToHead(
      bitmap,
      options.headWidthDots,
      options.align ?? 'left',
      options.offsetDots ?? 0,
      { clip: options.clipToHead },
    )
  } else if (clipped) {
    // Not padding, but still too wide for the head. padToHead with a target
    // narrower than the source crops to it, which is what is wanted here — and it
    // throws unless clipping was asked for, same as the padding path.
    bitmap = padToHead(bitmap, limit, 'left', 0, { clip: options.clipToHead })
  }

  bitmap = appendBlankRows(bitmap, options.feedAfterDots ?? 0)

  return {
    bitmap,
    labelWidthDots: widthDots,
    labelHeightDots: heightDots,
    clipped,
    skipped,
    fontFallbacks,
  }
}

/**
 * Average supersampled layers back down to one sample per dot.
 *
 * Colour is averaged in premultiplied space and then un-premultiplied, so a dot
 * that is mostly transparent does not have its colour dragged toward the black
 * of a neighbouring covered sample.
 */
function boxDownsample(
  src: Uint8ClampedArray,
  width: number,
  height: number,
  scale: number,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(width * height * 4)
  const srcWidth = width * scale
  const samples = scale * scale

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let r = 0
      let g = 0
      let b = 0
      let a = 0
      for (let sy = 0; sy < scale; sy++) {
        const row = (y * scale + sy) * srcWidth
        for (let sx = 0; sx < scale; sx++) {
          const i = (row + x * scale + sx) * 4
          const alpha = src[i + 3]
          r += src[i] * alpha
          g += src[i + 1] * alpha
          b += src[i + 2] * alpha
          a += alpha
        }
      }
      const o = (y * width + x) * 4
      if (a > 0) {
        out[o] = r / a
        out[o + 1] = g / a
        out[o + 2] = b / a
      }
      out[o + 3] = a / samples
    }
  }
  return out
}
