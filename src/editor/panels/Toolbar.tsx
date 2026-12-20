import { useRef, useState } from 'react'
import type { DraftElement } from '../../model/labelDoc'
import { iconsByGroup, iconToSvg } from '../../render/icons'
import type { LabelEditor } from '../useLabelEditor'
import {
  BackwardIcon,
  BarcodeIcon,
  DeleteIcon,
  DuplicateIcon,
  EllipseIcon,
  ForwardIcon,
  ImageIcon,
  LineIcon,
  QrIcon,
  RectIcon,
  RedoIcon,
  SymbolIcon,
  TextIcon,
  UndoIcon,
} from './ToolbarIcons'

/** Sensible starting geometry, in mm, for a newly added element. */
const NEW_TEXT = {
  kind: 'text',
  text: 'Text',
  // A bundled face, so a new label is reproducible on any machine from the
  // start. The system keywords are still offered, and still resolve differently
  // everywhere, which is now said out loud in the picker.
  fontFamily: 'Fira Sans',
  fontSizePt: 10,
  align: 'left',
  x: 2,
  y: 2,
  widthMm: 24,
  heightMm: 6,
  rotation: 0,
} satisfies DraftElement

export function Toolbar({
  editor,
  place,
  onImageFile,
  imageError,
}: {
  editor: LabelEditor
  onImageFile(file: File): Promise<void>
  imageError: string | null
  /**
   * Places the drafts made by the toolbar without exposing the canvas view.
   * Image placement is handled by `onImageFile`, shared with native Paste.
   */
  place(draft: DraftElement): DraftElement
}) {
  const fileRef = useRef<HTMLInputElement>(null)
  const [symbolsOpen, setSymbolsOpen] = useState(false)

  const add = (element: DraftElement) => editor.addElement(place(element))

  return (
    <div className="toolbar">
      <div className="toolbar__group">
        <button
          className="btn--icon"
          aria-label="Text"
          title="Text"
          onClick={() => add({ ...NEW_TEXT })}
        >
          <TextIcon />
        </button>
        <button
          className="btn--icon"
          aria-label="Rectangle"
          title="Rectangle"
          onClick={() =>
            add({
              kind: 'shape',
              shape: 'rect',
              filled: false,
              strokeMm: 0.3,
              x: 2,
              y: 2,
              widthMm: 20,
              heightMm: 12,
              rotation: 0,
            })
          }
        >
          <RectIcon />
        </button>
        <button
          className="btn--icon"
          aria-label="Ellipse"
          title="Ellipse"
          onClick={() =>
            add({
              kind: 'shape',
              shape: 'ellipse',
              filled: false,
              strokeMm: 0.3,
              x: 2,
              y: 2,
              widthMm: 16,
              heightMm: 16,
              rotation: 0,
            })
          }
        >
          <EllipseIcon />
        </button>
        <button
          className="btn--icon"
          aria-label="Line"
          title="Line"
          onClick={() =>
            add({
              kind: 'shape',
              shape: 'line',
              filled: false,
              strokeMm: 0.3,
              x: 2,
              y: 6,
              widthMm: 24,
              heightMm: 0,
              rotation: 0,
            })
          }
        >
          <LineIcon />
        </button>
      </div>

      <div className="toolbar__group toolbar__group--divided">
        <button
          className="btn--icon"
          aria-label="Barcode"
          title="Barcode"
          onClick={() =>
            add({
              kind: 'barcode',
              symbology: 'code128',
              value: '12345678',
              showText: true,
              x: 2,
              y: 2,
              widthMm: 30,
              heightMm: 12,
              rotation: 0,
            })
          }
        >
          <BarcodeIcon />
        </button>
        <button
          className="btn--icon"
          aria-label="QR code"
          title="QR code"
          onClick={() =>
            add({
              kind: 'qr',
              value: 'https://example.com',
              ecLevel: 'M',
              x: 2,
              y: 2,
              widthMm: 18,
              heightMm: 18,
              rotation: 0,
            })
          }
        >
          <QrIcon />
        </button>
        <button
          className="btn--icon"
          aria-label="Image"
          title="Image"
          onClick={() => fileRef.current?.click()}
        >
          <ImageIcon />
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0]
            if (file) void onImageFile(file)
            e.target.value = ''
          }}
        />
        <button
          className="btn--icon"
          aria-label="Symbol"
          title="Symbol"
          aria-expanded={symbolsOpen}
          onClick={() => setSymbolsOpen((open) => !open)}
        >
          <SymbolIcon />
        </button>
      </div>

      {/* Acting on the selection, and undoing it.

          Every title names its shortcut, because a key nobody can discover is a key
          nobody uses. Copy, cut and paste get no button at all — they are the set
          every user expects to work without being shown. */}
      <div className="toolbar__group toolbar__group--divided">
        <button
          className="btn--icon"
          disabled={!editor.selected}
          onClick={editor.duplicateSelected}
          aria-label="Duplicate"
          title="Duplicate — Ctrl+D"
        >
          <DuplicateIcon />
        </button>
        <button
          className="btn--icon btn--icon-danger"
          disabled={!editor.selected}
          onClick={editor.deleteSelected}
          aria-label="Delete"
          title="Delete — Del"
        >
          <DeleteIcon />
        </button>
      </div>

      {/* Layering. One step at a time rather than to-front/to-back: a label holds a
          handful of elements, so stepping resolves any overlap, and two buttons beat
          four in a toolbar this wide. */}
      <div className="toolbar__group toolbar__group--divided">
        <button
          className="btn--icon"
          disabled={!editor.selected}
          onClick={editor.raiseSelected}
          aria-label="Bring forward"
          title="Bring one step towards the front"
        >
          <ForwardIcon />
        </button>
        <button
          className="btn--icon"
          disabled={!editor.selected}
          onClick={editor.lowerSelected}
          aria-label="Send backward"
          title="Send one step towards the back"
        >
          <BackwardIcon />
        </button>
      </div>

      <div className="toolbar__group toolbar__group--divided">
        <button
          className="btn--icon"
          disabled={!editor.canUndo}
          onClick={editor.undo}
          aria-label="Undo"
          title="Undo — Ctrl+Z"
        >
          <UndoIcon />
        </button>
        <button
          className="btn--icon"
          disabled={!editor.canRedo}
          onClick={editor.redo}
          aria-label="Redo"
          title="Redo — Ctrl+Shift+Z or Ctrl+Y"
        >
          <RedoIcon />
        </button>
      </div>

      {imageError && (
        <p className="error" role="alert">
          {imageError}
        </p>
      )}

      {symbolsOpen && (
        <div className="symbols">
          {/* Grouped rather than one flat grid: at seventy symbols a flat grid is
              a wall of small line drawings and finding one means scanning it all. */}
          {iconsByGroup().map(({ group, icons }) => (
            <div key={group} className="symbols__group">
              <h4 className="symbols__heading">{group}</h4>
              <div className="symbols__grid">
                {icons.map((icon) => (
                  <button
                    key={icon.id}
                    className="symbols__item"
                    title={icon.label}
                    onClick={() => {
                      add({
                        kind: 'icon',
                        iconId: icon.id,
                        x: 2,
                        y: 2,
                        widthMm: 10,
                        heightMm: 10,
                        rotation: 0,
                      })
                      setSymbolsOpen(false)
                    }}
                    dangerouslySetInnerHTML={{ __html: iconToSvg(icon, 26) }}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
