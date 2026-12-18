import type { FormEvent } from 'react'
import type { AuditChecklistItem } from '../../types'
import { auditChecklistAIDimensionLabels, type AuditChecklistAIDimension, type ChecklistItemDraft } from './quality.model'

export type ChecklistItemTarget = { checklistId: string; item: AuditChecklistItem | null }

type ChecklistItemModalProps = {
  itemFor: ChecklistItemTarget
  itemDraft: ChecklistItemDraft
  itemError: string
  busy: boolean
  linkPending?: boolean
  onChange: (draft: ChecklistItemDraft) => void
  onSubmit: (event: FormEvent<HTMLFormElement>) => void
  onClose: () => void
}

export function ChecklistItemModal({ itemFor, itemDraft, itemError, busy, linkPending = false, onChange, onSubmit, onClose }: ChecklistItemModalProps) {
  const updateDraft = (changes: Partial<ChecklistItemDraft>) => onChange({ ...itemDraft, ...changes })

  return (
    <div className="drawer-backdrop centered-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <form className="drawer centered-modal company-modal checklist-item-modal" onSubmit={onSubmit} noValidate role="dialog" aria-modal="true" aria-labelledby="checklist-item-modal-title" aria-describedby={itemError ? 'checklist-item-error' : undefined}>
        <div className="company-modal-header">
          <div className="company-modal-icon checklist-item-modal-icon">?</div>
          <div className="company-modal-title">
            <p className="eyebrow">{itemFor.item ? 'EDITAR PREGUNTA' : 'NUEVA PREGUNTA'}</p>
            <h2 id="checklist-item-modal-title">{itemFor.item ? 'Editar pregunta de verificación' : 'Crear pregunta manual'}</h2>
            <p className="company-modal-subtitle">Redacta una pregunta clara para esta auditoría. La respuesta quedará disponible cuando la auditoría esté en curso.</p>
          </div>
          <button type="button" className="icon-button" aria-label="Cerrar" onClick={onClose}>×</button>
        </div>
        {itemError && <p id="checklist-item-error" className="form-error" role="alert">{itemError}</p>}
        <label>Pregunta de verificación
          <textarea value={itemDraft.description} onChange={(event) => { updateDraft({ description: event.target.value }); }} placeholder="¿Qué debe comprobar el auditor?" minLength={1} maxLength={2000} rows={3} required autoFocus disabled={linkPending} />
        </label>
        <label>Criterio de verificación
          <textarea value={itemDraft.criteria} onChange={(event) => { updateDraft({ criteria: event.target.value }); }} placeholder="Describe qué debe cumplirse o revisarse." minLength={1} maxLength={2000} rows={3} required disabled={linkPending} />
        </label>
        <div className="form-grid checklist-item-context-fields">
          <label>Fuente documental <span className="field-optional">Opcional</span>
            <select value={itemDraft.source} onChange={(event) => updateDraft({ source: event.target.value })} disabled={linkPending}>
              <option value="">Selecciona una fuente documental</option>
              {itemDraft.source.trim() && !['Física', 'Digital'].includes(itemDraft.source.trim()) && <option value={itemDraft.source}>{itemDraft.source}</option>}
              <option value="Física">Física</option>
              <option value="Digital">Digital</option>
            </select>
          </label>
          <label>Dimensión <span className="field-optional">Opcional</span>
            <select value={itemDraft.dimension} onChange={(event) => updateDraft({ dimension: event.target.value as AuditChecklistAIDimension | '' })} disabled={linkPending}>
              <option value="">Sin especificar</option>
              {(Object.entries(auditChecklistAIDimensionLabels) as Array<[AuditChecklistAIDimension, string]>).map(([dimension, label]) => <option key={dimension} value={dimension}>{label}</option>)}
            </select>
          </label>
        </div>
        <div className="checklist-item-origin-note">
          <span className="checklist-item-origin-mark" aria-hidden="true">{itemDraft.origin === 'CHECKY' ? '✦' : '✎'}</span>
          <span><strong>Origen: {itemDraft.origin === 'CHECKY' ? 'CHECKY' : 'MANUAL'}</strong><small>{itemDraft.origin === 'CHECKY' ? 'Se conserva el origen de la sugerencia asistida.' : 'Pregunta redactada por el equipo auditor.'}</small></span>
        </div>
        <label className="checklist-item-required-toggle"><input type="checkbox" checked={itemDraft.required} onChange={(event) => updateDraft({ required: event.target.checked })} disabled={linkPending} /><span><strong>Pregunta obligatoria</strong><small>Bloquea el cierre hasta que tenga una respuesta.</small></span></label>
        <div className="drawer-actions">
          <button type="button" className="button secondary" onClick={onClose} disabled={busy}>Cancelar</button>
          <button type="submit" className="button primary" disabled={busy}>{busy ? 'Guardando…' : linkPending ? 'Reintentar vínculo' : itemFor.item ? 'Guardar cambios' : 'Crear pregunta'}</button>
        </div>
      </form>
    </div>
  )
}
