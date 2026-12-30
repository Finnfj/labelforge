import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { page } from 'vitest/browser'
import { ConnectionLayout } from './ConnectionLayout'
import { ConnectionPanel } from './ConnectionPanel'
import type { PrinterConnection } from './usePrinter'
import '../index.css'

const flags = { virtualPrinter: true, experimentalPrinters: false, advancedPrint: false }

function disconnectedConnection(): PrinterConnection {
  return {
    kind: 'ble',
    profileOverride: null,
    setProfileOverride() {},
    driver: {} as PrinterConnection['driver'],
    state: 'disconnected',
    capabilities: null,
    status: null,
    error: null,
    busy: false,
    bluetoothSupported: false,
    wireLog: [],
    geometry: {
      headWidthDots: 384,
      padToHead: false,
      align: 'left',
      offsetDots: 0,
      feedAfterDots: 0,
    },
    setGeometry() {},
    setKind() {},
    connect: async () => {},
    disconnect: async () => {},
    refreshStatus: async () => {},
    clearWireLog() {},
  }
}

let connection = disconnectedConnection()
let root: Root
let host: HTMLDivElement

function renderLayout() {
  root.render(
    <ConnectionLayout connection={connection}>
      <ConnectionPanel connection={connection} flags={flags} />
      <div style={{ height: '1800px' }}>Work area</div>
    </ConnectionLayout>,
  )
}

beforeEach(async () => {
  host?.remove()
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  connection = disconnectedConnection()
})

afterEach(async () => {
  await act(async () => root?.unmount())
  host?.remove()
})

describe('printer connection control layout', () => {
  it('stays near the top while scrolling on a phone and keeps the full panel in the page', async () => {
    await page.viewport(390, 844)
    await act(async () => renderLayout())

    const compact = host.querySelector<HTMLElement>('.connection-compact')
    const fullPanel = host.querySelector<HTMLElement>('.connection-panel')
    expect(compact).not.toBeNull()
    expect(fullPanel).not.toBeNull()
    expect(fullPanel!.querySelector('select')).not.toBeNull()
    expect(fullPanel!.textContent).toContain('Web Bluetooth')
    expect(fullPanel!.querySelector('button')?.disabled).toBe(true)
    expect(compact!.querySelector('button')).toBeNull()

    window.scrollTo(0, 900)
    await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)))
    expect(compact!.getBoundingClientRect().top).toBeGreaterThanOrEqual(0)
    expect(compact!.getBoundingClientRect().top).toBeLessThan(2)
    expect(fullPanel!.getBoundingClientRect().top).toBeLessThan(0)
  })

  it('collapses when connected and expands again after a drop or a failed attempt', async () => {
    await page.viewport(390, 844)
    await act(async () => renderLayout())

    connection = {
      ...connection,
      state: 'connected',
      capabilities: {
        model: 'P50',
        firmware: '2.10',
        serial: '123',
        mac: '00:00',
        headWidthDots: 384,
        chunkSize: 128,
        probedAt: 0,
        profileId: 'p50',
        support: 'unverified',
        profileAssumed: false,
      },
      status: { online: true, batteryPercent: 10, labelHeightDots: null, fault: 'low-battery' },
    }
    await act(async () => renderLayout())

    let compact = host.querySelector<HTMLElement>('.connection-compact')
    let fullPanel = host.querySelector<HTMLElement>('.connection-panel')
    expect(compact?.classList.contains('connection-compact--collapsed')).toBe(true)
    expect(compact?.textContent).toContain('P50')
    expect(fullPanel?.querySelector('.facts')).not.toBeNull()
    expect(fullPanel?.querySelector('.warn')?.textContent).toContain('10% battery')
    expect(fullPanel?.textContent).toContain('never been tested against real hardware')
    expect(fullPanel?.querySelector('.advanced')).not.toBeNull()
    expect(fullPanel?.textContent).toContain('Refresh status')

    connection = { ...connection, state: 'disconnected', capabilities: null }
    await act(async () => renderLayout())
    compact = host.querySelector<HTMLElement>('.connection-compact')
    expect(compact?.classList.contains('connection-compact--collapsed')).toBe(false)

    connection = { ...connection, state: 'connecting', busy: true, bluetoothSupported: true }
    await act(async () => renderLayout())
    compact = host.querySelector<HTMLElement>('.connection-compact')
    expect(compact?.textContent).toContain('Connecting…')
    expect(compact?.classList.contains('connection-compact--collapsed')).toBe(false)

    connection = { ...connection, error: 'Could not connect.' }
    await act(async () => renderLayout())
    expect(compact?.textContent).toContain('Could not connect.')
    expect(compact?.classList.contains('connection-compact--collapsed')).toBe(false)
  })

  it('keeps a separate sticky control beside the full printer panel on desktop', async () => {
    await page.viewport(1280, 900)
    connection = { ...connection, bluetoothSupported: true }
    await act(async () => renderLayout())

    const compact = host.querySelector<HTMLElement>('.connection-compact')
    const fullPanel = host.querySelector<HTMLElement>('.connection-panel')
    expect(compact).not.toBeNull()
    expect(fullPanel).not.toBeNull()
    expect(compact!.contains(fullPanel)).toBe(false)
    expect(fullPanel!.querySelector('select')).not.toBeNull()
    expect(fullPanel!.textContent).toContain('Show all Bluetooth devices')

    connection = {
      ...connection,
      state: 'connected',
      capabilities: {
        model: 'P50',
        firmware: '2.10',
        serial: '123',
        mac: '00:00',
        headWidthDots: 384,
        chunkSize: 128,
        probedAt: 0,
        profileId: 'p50',
        support: 'confirmed',
        profileAssumed: false,
      },
    }
    await act(async () => renderLayout())
    expect(compact?.classList.contains('connection-compact--collapsed')).toBe(false)
    expect(compact?.textContent).toContain('Disconnect')

    window.scrollTo(0, 900)
    await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)))
    expect(compact!.getBoundingClientRect().top).toBeGreaterThanOrEqual(0)
    expect(compact!.getBoundingClientRect().top).toBeLessThan(18)
    expect(fullPanel!.getBoundingClientRect().top).toBeLessThan(0)
  })
})
