import type { FormEvent } from 'react'
import type { AuditPlanActivityAuditor, AuditTeamMember, Process } from '../../types'
import {
  auditPlanActivityLocationLabels,
  auditPlanActivityTypeLabels,
  otherProcessOption,
  type AuditPlanActivityDraft,
} from './audit-plan.model'
import { auditTeamRoleLabels, independenceStatusLabels } from './audit-team.model'
import type { QualityUser } from './quality.model'

type ActivityEditorWithAuditorsProps = {
  draft: AuditPlanActivityDraft
  users: QualityUser[]
  processes: Process[]
  members: AuditTeamMember[]
  saving: boolean
  error: string
  editing: boolean
  onChange: (draft: AuditPlanActivityDraft) => void
  onSubmit: (event: FormEvent<HTMLFormElement>) => void
  onClose: () => void
}

const toggleId = (ids: string[], id: string): string[] => ids.includes(id) ? ids.filter((currentId) => currentId !== id) : [...ids, id]

export function ActivityEditorWithAuditors({ draft, users, processes, members, saving, error, editing, onChange, onSubmit, onClose }: ActivityEditorWithAuditorsProps) {
  const locationModeNeedsDescription = draft.locationMode === 'OTHER'
  const hasLocationMode = Boolean(draft.locationMode)

  function updateProcess(value: string) {
    onChange({ ...draft, processId: value, ...(value !== otherProcessOption ? { otherProcess: '' } : {}) })
  }

  return <div className="drawer-backdrop centered-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
    <form className="drawer centered-modal company-modal quality-plan-activity-modal" onSubmit={onSubmit} role="dialog" aria-modal="true" aria-labelledby="audit-plan-activity-title">
      <div className="company-modal-header">
        <div className="company-modal-icon" aria-hidden="true">◷</div>
        <div className="company-modal-title"><p className="eyebrow">{editing ? 'EDITAR AGENDA' : 'NUEVA ACTIVIDAD'}</p><h2 id="audit-plan-activity-title">{editing ? 'Editar actividad' : 'Añadir actividad'}</h2><p className="company-modal-subtitle">Programa un momento concreto de la auditoría y define quién participará como auditor.</p></div>
        <button type="button" className="icon-button" aria-label="Cerrar" onClick={onClose}>×</button>
      </div>
      <div className="quality-plan-activity-body">
        <div className="form-grid">
          <label>Tipo<select value={draft.type} onChange={(event) => onChange({ ...draft, type: event.target.value as AuditPlanActivityDraft['type'] })}>{(Object.keys(auditPlanActivityTypeLabels) as AuditPlanActivityDraft['type'][]).map((type) => <option key={type} value={type}>{auditPlanActivityTypeLabels[type]}</option>)}</select></label>
          <label>Título<input value={draft.title} onChange={(event) => onChange({ ...draft, title: event.target.value })} minLength={3} maxLength={200} required autoFocus /></label>
        </div>
        <div className="form-grid">
          <label>Inicio<input type="datetime-local" value={draft.scheduledStart} onChange={(event) => onChange({ ...draft, scheduledStart: event.target.value })} required /></label>
          <label>Fin<input type="datetime-local" value={draft.scheduledEnd} onChange={(event) => onChange({ ...draft, scheduledEnd: event.target.value })} required /></label>
        </div>
        <div className="form-grid">
          <label>Proceso vinculado<select value={draft.processId} onChange={(event) => updateProcess(event.target.value)}>
            <option value="">Actividad general</option>
            {processes.map((process) => <option key={process.id} value={process.id}>{process.code ? `${process.code} · ` : ''}{process.name}</option>)}
            <option value={otherProcessOption}>Otro</option>
          </select></label>
          <label>Responsable operativo<select value={draft.responsibleId} onChange={(event) => onChange({ ...draft, responsibleId: event.target.value })}><option value="">Sin asignar</option>{users.map((user) => <option key={user.id} value={user.id}>{user.name}</option>)}</select></label>
        </div>
        {draft.processId === otherProcessOption && <label>Especifica el proceso vinculado<input value={draft.otherProcess} onChange={(event) => onChange({ ...draft, otherProcess: event.target.value })} maxLength={200} required placeholder="Describe el proceso que no está en el catálogo." /></label>}
        <label>Descripción<textarea value={draft.description} onChange={(event) => onChange({ ...draft, description: event.target.value })} maxLength={5000} rows={3} placeholder="Qué se revisará o coordinará durante esta actividad." /></label>
        <div className="form-grid">
          <label>Lugar / modalidad<select value={draft.locationMode} onChange={(event) => onChange({ ...draft, location: '', locationMode: event.target.value as AuditPlanActivityDraft['locationMode'], ...(event.target.value !== 'OTHER' ? { locationOtherDescription: '' } : {}) })}>
            <option value="">Selecciona una modalidad</option>
            {(Object.keys(auditPlanActivityLocationLabels) as Array<Exclude<AuditPlanActivityDraft['locationMode'], ''>>).map((mode) => <option key={mode} value={mode}>{auditPlanActivityLocationLabels[mode]}</option>)}
          </select></label>
          {hasLocationMode && !locationModeNeedsDescription && <label>Ubicación o enlace <span className="muted">Opcional</span><input value={draft.locationDetails} onChange={(event) => onChange({ ...draft, locationDetails: event.target.value })} maxLength={450} placeholder="Sala, dirección o enlace de reunión" /></label>}
        </div>
        {locationModeNeedsDescription && <div className="form-grid">
          <label>Describe la modalidad <span className="audit-plan-required" aria-hidden="true">*</span><input value={draft.locationOtherDescription} onChange={(event) => onChange({ ...draft, locationOtherDescription: event.target.value })} maxLength={200} required placeholder="Ej. Telefónica, visita de campo..." /></label>
          <label>Ubicación o enlace <span className="muted">Opcional</span><input value={draft.locationDetails} onChange={(event) => onChange({ ...draft, locationDetails: event.target.value })} maxLength={450} placeholder="Sala, dirección o enlace de reunión" /></label>
        </div>}
        <label>Notas<textarea value={draft.notes} onChange={(event) => onChange({ ...draft, notes: event.target.value })} maxLength={5000} rows={3} /></label>
        {members.length > 0 && <fieldset className="audit-plan-auditor-picker"><legend>Auditores de la actividad</legend><p className="audit-plan-auditor-picker-help">Selecciona quién participará en esta actividad. El responsable operativo se define por separado.</p><div className="audit-plan-auditor-options">{members.map((member) => <label key={member.id} className={`audit-plan-auditor-option${draft.auditorIds.includes(member.id) ? ' is-selected' : ''}`}><input type="checkbox" checked={draft.auditorIds.includes(member.id)} onChange={() => onChange({ ...draft, auditorIds: toggleId(draft.auditorIds, member.id) })} /><span className="audit-plan-auditor-option-copy"><strong>{member.auditor.name}</strong><small>{auditTeamRoleLabels[member.role]} · {independenceStatusLabels[member.independenceStatus]}</small></span></label>)}</div></fieldset>}
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="drawer-actions"><button type="button" className="button secondary" onClick={onClose} disabled={saving}>Cancelar</button><button type="submit" className="button primary" disabled={saving}>{saving ? 'Guardando…' : editing ? 'Guardar cambios' : 'Añadir actividad'}</button></div>
      </div>
    </form>
  </div>
}

export function ActivityAuditorSummary({ auditors }: { auditors: AuditPlanActivityAuditor[] }) {
  if (auditors.length === 0) return <span className="audit-plan-activity-auditors-empty">Sin auditores asignados</span>
  return <span className="audit-plan-activity-auditors"><small>Auditores</small><strong>{auditors.map((auditor) => `${auditor.name} (${auditTeamRoleLabels[auditor.role]})`).join(', ')}</strong></span>
}
