import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ChecklistItemModal } from './ChecklistItemModal'
import { emptyChecklistItemDraft } from './quality.model'

describe('ChecklistItemModal', () => {
  it('reuses the manual checklist question fields and options', () => {
    const markup = renderToStaticMarkup(<ChecklistItemModal itemFor={{ checklistId: 'checklist-1', item: null }} itemDraft={emptyChecklistItemDraft} itemError="" busy={false} onChange={() => {}} onSubmit={() => {}} onClose={() => {}} />)

    expect(markup).toContain('Crear pregunta manual')
    expect(markup).toContain('Pregunta de verificación')
    expect(markup).toContain('Criterio de verificación')
    expect(markup).toContain('Fuente documental')
    expect(markup).toContain('Selecciona una fuente documental')
    expect(markup).toContain('Física')
    expect(markup).toContain('Digital')
    expect(markup).toContain('Dimensión')
    expect(markup).toContain('Pregunta obligatoria')
    expect(markup).toContain('Crear pregunta')
    expect(markup).toContain('Cumplimiento')
  })

  it('shows the saved documental source when editing a question', () => {
    const markup = renderToStaticMarkup(<ChecklistItemModal itemFor={{ checklistId: 'checklist-1', item: { id: 'item-1' } as never }} itemDraft={{ ...emptyChecklistItemDraft, source: 'Digital' }} itemError="" busy={false} onChange={() => {}} onSubmit={() => {}} onClose={() => {}} />)

    expect(markup).toContain('Editar pregunta de verificación')
    expect(markup).toContain('value="Digital"')
    expect(markup).toContain('Selecciona una fuente documental')
  })

  it('preserves historical documental source values when editing', () => {
    const markup = renderToStaticMarkup(<ChecklistItemModal itemFor={{ checklistId: 'checklist-1', item: { id: 'item-1' } as never }} itemDraft={{ ...emptyChecklistItemDraft, source: 'Manual legado' }} itemError="" busy={false} onChange={() => {}} onSubmit={() => {}} onClose={() => {}} />)

    expect(markup).toContain('Manual legado')
    expect(markup).toContain('Selecciona una fuente documental')
  })

  it('offers a retry action without changing the question after a partial link failure', () => {
    const markup = renderToStaticMarkup(<ChecklistItemModal itemFor={{ checklistId: 'checklist-1', item: null }} itemDraft={emptyChecklistItemDraft} itemError="La pregunta se creó, pero no se pudo vincular." busy={false} linkPending onChange={() => {}} onSubmit={() => {}} onClose={() => {}} />)

    expect(markup).toContain('La pregunta se creó, pero no se pudo vincular.')
    expect(markup).toContain('Reintentar vínculo')
  })
})
