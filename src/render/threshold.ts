/** Hard threshold after compositing: keep glyph edges and code modules sharp. */
export function threshold(luma: Uint8Array, level = 128): Uint8Array {
  const out = new Uint8Array(luma.length)
  for (let i = 0; i < luma.length; i++) out[i] = luma[i] <= level ? 1 : 0
  return out
}
