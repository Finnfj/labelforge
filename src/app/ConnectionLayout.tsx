import type { ReactNode } from 'react'
import { CompactConnectionControl } from './ConnectionPanel'
import type { PrinterConnection } from './usePrinter'

export function ConnectionLayout({
  connection,
  children,
}: {
  connection: PrinterConnection
  children: ReactNode
}) {
  return (
    <div className="app__layout">
      <aside className="app__connection">
        <CompactConnectionControl connection={connection} />
      </aside>
      <div className="app__content">{children}</div>
    </div>
  )
}
