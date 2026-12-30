import { act } from 'react'

export async function darkestCanvasPixel(host: HTMLElement): Promise<number> {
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
