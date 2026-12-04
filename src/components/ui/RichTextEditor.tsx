import { useEffect, useRef } from 'react'
import { sanitizeRichTextHtml } from '../../rich-text'

type RichTextEditorProps = {
  value: string
  onChange: (value: string) => void
  placeholder?: string
  ariaLabel?: string
}

const commands = [
  { command: 'bold', label: 'Negrita', icon: 'B' },
  { command: 'italic', label: 'Cursiva', icon: 'I' },
  { command: 'underline', label: 'Subrayado', icon: 'U' },
  { command: 'justifyLeft', label: 'Alinear a la izquierda', icon: '≡' },
  { command: 'justifyCenter', label: 'Centrar', icon: '≡' },
  { command: 'justifyRight', label: 'Alinear a la derecha', icon: '≡' },
  { command: 'justifyFull', label: 'Justificar', icon: '≡' },
  { command: 'insertUnorderedList', label: 'Lista con viñetas', icon: '•' },
  { command: 'insertOrderedList', label: 'Lista numerada', icon: '1.' },
] as const

export function RichTextEditor({ value, onChange, placeholder = 'Escribe una descripción...', ariaLabel = 'Descripción enriquecida' }: RichTextEditorProps) {
  const editorRef = useRef<HTMLDivElement>(null)
  const lastValueRef = useRef(value)
  const initializedRef = useRef(false)

  useEffect(() => {
    const editor = editorRef.current
    if (!editor || (initializedRef.current && value === lastValueRef.current)) return
    const sanitized = sanitizeRichTextHtml(value)
    if (sanitized !== editor.innerHTML) editor.innerHTML = sanitized
    lastValueRef.current = value
    initializedRef.current = true
  }, [value])

  function emitChange() {
    const editor = editorRef.current
    if (!editor) return
    const sanitized = sanitizeRichTextHtml(editor.innerHTML)
    if (sanitized !== editor.innerHTML) editor.innerHTML = sanitized
    lastValueRef.current = sanitized
    onChange(sanitized)
  }

  function execute(command: string) {
    editorRef.current?.focus()
    document.execCommand(command, false)
    emitChange()
  }

  return <div className="rich-text-editor">
    <div className="rich-text-toolbar" role="toolbar" aria-label="Formato de descripción">
      {commands.map(({ command, label, icon }) => <button type="button" className={`rich-text-tool rich-text-tool-${command}`} key={command} aria-label={label} title={label} onMouseDown={(event) => event.preventDefault()} onClick={() => execute(command)}>{icon}</button>)}
      <span className="rich-text-toolbar-divider" aria-hidden="true" />
      <button type="button" className="rich-text-tool" aria-label="Deshacer" title="Deshacer" onMouseDown={(event) => event.preventDefault()} onClick={() => execute('undo')}>↶</button>
      <button type="button" className="rich-text-tool" aria-label="Rehacer" title="Rehacer" onMouseDown={(event) => event.preventDefault()} onClick={() => execute('redo')}>↷</button>
    </div>
    <div ref={editorRef} className="rich-text-content" contentEditable role="textbox" aria-multiline="true" aria-label={ariaLabel} data-placeholder={placeholder} style={{ textAlign: 'justify' }} suppressContentEditableWarning onInput={emitChange} />
  </div>
}
