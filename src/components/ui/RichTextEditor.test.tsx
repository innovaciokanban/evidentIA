import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { RichTextEditor } from './RichTextEditor'

describe('RichTextEditor', () => {
  it('renders safely when Crear empresa starts with an empty description', () => {
    expect(() => renderToStaticMarkup(<RichTextEditor value="" onChange={vi.fn()} />)).not.toThrow()
  })

  it('renders safely when Editar empresa receives existing content', () => {
    expect(() => renderToStaticMarkup(<RichTextEditor value="<p><strong>Empresa existente</strong></p>" onChange={vi.fn()} />)).not.toThrow()
  })
})
