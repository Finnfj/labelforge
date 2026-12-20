# From document to dots

How a `LabelDoc` becomes the 1-bit bitmap the print head receives, and which knobs
exist along the way.

The editor and print rasteriser both draw from back to front in saved layer order.
Photo and Line art processing happens at each image’s dot size; it does not move
images into a separate plane above or below other elements.

```mermaid
flowchart TD
    D["Saved label"] --> O["Visible elements in saved order"]
    O --> F["toFabricObject(): shared geometry and image tone"]
    F --> C["Pattern intermediate text shades, then draw over lower layers"]
    C -->|"Backdrop for the next image"| F
    C --> DS["Box-average to one sample per dot"]
    DS --> TH["Threshold over bare stock"]
    TH --> PK["Pack bits, then pad / clip / add feed rows"]
    PK --> P["Print preview and printer bitmap"]
```

## Layer order and transparency

Opaque pixels cover lower layers, including white pixels, which leave bare stock.
Fully transparent pixels (including the margins from **Contain**) leave lower
layers untouched. Partially transparent pixels blend their adjusted tone with the
already drawn content in the image’s own dot grid before dithering or thresholding.
Where no content is drawn, that backdrop is bare stock.

The print rasteriser draws the stack at **3×**, then averages coverage in
premultiplied space and thresholds it at one sample per dot. This estimates glyph
coverage more accurately than rendering directly at 203 dpi. The editor samples
image backdrops at the same scale, independently of its display zoom. The final
print threshold keeps edges sharp without dithering the composed label.

## Dithering, and its parameters

Photographs are dithered **per image** in `applyImageTone()`
(`src/render/toFabric.ts`), using each image’s own settings. This gives a photograph
its tonal detail without scattering dots into crisp elements elsewhere. The editor
uses the same image processing, so photos are shown dithered while designing.

### The controls, per image, in the Inspector

| Control      | Range    | Default         | What it does                               |
| ------------ | -------- | --------------- | ------------------------------------------ |
| **Dither**   | below    | Floyd–Steinberg | Which algorithm binarises the tone         |
| **Strength** | 0–100%   | 100%            | Fraction of the quantisation error carried |
| **Bright**   | −100…100 | 0               | Added after contrast, before dithering     |
| **Contrast** | −100…100 | 0               | Multiplier about mid-grey                  |
| **Invert**   | —        | off             | Negative                                   |

Tone is applied **before** binarising, which is the only place it can go: afterwards
there are two levels left and nothing to adjust.

### Choosing an algorithm

**Floyd–Steinberg** is the default and the classic. It diffuses the full error into
four neighbours with a serpentine scan (alternating direction per row, which avoids
the diagonal "worm" artefacts plain left-to-right diffusion leaves on gradients).
Best tonal accuracy on a display. On paper it is the one that most often prints
muddy, because carrying all of the error drags highlights and shadows toward the
middle, and then the head's own dot gain closes the mid-greys up.

**Atkinson** diffuses only 6/8 of the error, discarding the rest. Deliberately lossy,
and that is the point: highlights stay white and shadows stay black instead of
converging. Usually the first thing to try when a photo prints as a grey smear.

**Ordered** (8×8 Bayer) carries no error at all — a dot depends only on its own
luminance and its position in the tile. The most robust of the three here, for a
reason specific to this hardware: error diffusion produces long trails of _isolated_
dots, and an isolated dot is exactly what a thermal head under- or over-prints least
predictably. The regular texture also survives the head's bleed, where a diffusion
pattern smears into itself.

**Strength** below 100% walks a diffusion kernel back towards a flat cut, which
occasionally suits a high-contrast photo where full diffusion sprays dots into what
should be clean white. For the ordered matrix it scales the pattern's amplitude
instead, so it means the same thing to a user either way.

### If a photo prints badly

Judge it in the **thermal simulation** preview, not the crisp one and not the editor
canvas — it models the head's bleed, and bleed is usually what went wrong. Then, in
order: switch to Atkinson or Ordered, lift the contrast, and only then reach for
density in the Print panel. Density affects the whole label, including text that was
already fine.

## Text

### Shade in the Inspector

Select a text element, then drag **Shade** or focus it and use the arrow keys.
**0%** is black (the default for new and older labels), and **100%** is white.
Shade edits are undoable and are kept in saved labels and JSON exports.

The editor shows an opaque gray. In the **Crisp dots** print preview, intermediate
shades show a stable pattern of black and blank dots, limited to the lettering.
Blank dots leave bare stock, even over a dark photo; a photo moved in front can
cover the lettering. The same pattern rule applies at every font size, without
thickening or darkening small text. The **Thermal simulation** mode estimates how
heat could spread beyond those dots on paper.

### The load-before-rasterise rule

Canvas is not the DOM. Setting `ctx.font` to a family the browser has not loaded does
**not** start a load, and the canvas is never redrawn when one finishes — it silently
substitutes and carries on. A label rasterised a moment too early therefore produces a
completely plausible bitmap in the wrong typeface, with the wrong metrics and the wrong
line breaks, and nothing anywhere says so.

`document.fonts.ready` does not solve this, which is worth stating because it looks
like it should. It settles fonts that _layout_ has used; ours are only ever named from
a canvas, so it resolves instantly with every face still unloaded. `rasterize` used to
await exactly that, under a comment describing the hazard it did not actually prevent.

`ensureDocumentFonts` in `src/render/fonts.ts` is the real guard. For each distinct
family and size a document's text actually uses it calls `document.fonts.load()` —
passing the element's own text, which is what decides the needed files for a family
split across unicode-ranges — and then asserts with `document.fonts.check()`. `load`
alone is not enough: it resolves with an empty array when nothing matched, which is
indistinguishable from success.

Families that fail come back as `fontFallbacks` on the `RasterizeResult` and are
reported in the Print panel. Reported, not thrown: a missing font still prints a
readable label, and one bad family should not cost the whole raster — the same
judgement `skipped` already encodes.

### The bundled faces

Chosen for 203 dpi, not for looks. At 8 pt an em is roughly 22 dots and a stem is one
or two, so what survives is generous x-height, open counters and even stem weight;
delicate faces close up under the head's dot gain. Note that TrueType hinting is
largely irrelevant here — canvas renders from outlines with grayscale antialiasing,
so the outline design and the threshold do the work.

- **Fira Sans** was drawn for low-resolution rendering on cheap phones, which is
  nearly the same constraint.
- **Archivo Narrow** buys horizontal room on narrow stock. Worth noting the road not
  taken: the Liberation family is metric-compatible with Arial and Times, which is
  attractive, but its OFL releases contain no condensed cut at all.
- **JetBrains Mono** draws `0`/`O` and `1`/`l`/`I` apart, which is the failure mode
  that actually matters on a serial or a batch code.

Regular and bold only, and no italic — see `docs/THIRD_PARTY.md` for why, and for the
licensing position.

### System fonts, and why they are labelled

`sans-serif`, `serif` and `monospace` are still offered, because every label saved
before the bundled fonts existed names one and rewriting those would change how they
print without being asked. They are now labelled **System — varies by machine**, which
is the honest description: `sans-serif` is Arial on Windows, Liberation or DejaVu on
Linux, Roboto on Android. Same document, different metrics, different line breaks. A
bundled font is the way out, and new text elements use one by default.

## Line art

`mode: lineart` skips dithering. The per-image **Threshold** binarises the image
in `applyImageTone()`, after blending against lower layers. Raise the threshold
to catch faint lines.

New images default to **photo**, because the two mistakes are not symmetric: a
photograph thresholded flat is unrecognisable and does not look like a setting being
wrong, whereas line art dithered is merely a bit noisy and still plainly the right
picture.

## Geometry

203 dpi = 8 dots/mm exactly. Documents are authored in millimetres with a top-left
origin, matching how label stock is specified, and converted to dots once at render
time (`src/model/units.ts`).

The raster is sent at **label width, unpadded** — for a 40 mm label, 320 dots — which
is what a capture of the vendor app shows it doing. Padding out to the full 384-dot
head is available under Advanced in the Printer panel, but only for diagnosing
placement; see `docs/PROTOCOL.md`.
