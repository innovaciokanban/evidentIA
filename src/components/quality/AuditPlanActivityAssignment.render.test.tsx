import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { AuditPlanActivityDraft, } from './audit-plan.model'
import type { AuditPlanActivity, AuditPlanActivityAuditor, AuditTeamMember, Process } from '../../types'
import { ActivityAuditorSummary, ActivityEditorWithAuditors } from './AuditPlanActivityAssignment'
import { ActivityCard } from './AuditPlanSection'

const noop = () => {}

const draft: AuditPlanActivityDraft = {
  type: 'INTERVIEW',
  description: '',
  scheduledStart: '2026-11-21T09:00',
  scheduledEnd: '2026-11-21T10:00',
  location: '',
  locationMode: '',
  locationDetails: '',
  locationOtherDescription: '',
  responsibleId: '',
  processId: '',
  otherProcess: '',
  auditorIds: ['member-1'],
  notes: '',
}

const member = {
  id: 'member-1',
  role: 'LEAD',
  isActive: true,
  removedAt: null,
  auditor: { id: 'auditor-1', name: 'Ana Auditora', type: 'INTERNAL' },
  independenceStatus: 'CLEAR',
} as AuditTeamMember

const assignedAuditor = { id: 'assignment-1', teamMemberId: 'member-1', auditorId: 'auditor-1', name: 'Ana Auditora', email: 'ana@example.com', role: 'LEAD', type: 'INTERNAL', independenceStatus: 'CLEAR', mitigationMeasures: null } as AuditPlanActivityAuditor

describe('AuditPlanActivityAssignment frontend', () => {
  it('renders active team members as selectable activity auditors', () => {
    const markup = renderToStaticMarkup(<ActivityEditorWithAuditors draft={draft} users={[]} processes={[]} members={[member]} saving={false} error="" editing={false} onChange={noop} onSubmit={noop} onClose={noop} />)
    expect(markup).toContain('Auditores de la actividad')
    expect(markup).not.toContain('Título')
    expect(markup).toContain('Ana Auditora')
    expect(markup).toContain('Responsable operativo')
    expect(markup).toContain('checked')
  })

  it('shows assigned auditors separately from the operational responsible', () => {
    const markup = renderToStaticMarkup(<ActivityAuditorSummary auditors={[assignedAuditor]} />)
    expect(markup).toContain('Auditores')
    expect(markup).toContain('Ana Auditora')
    expect(markup).toContain('Líder')
  })

  it('offers custom process and modality fields in both editor states', () => {
    const markup = renderToStaticMarkup(<ActivityEditorWithAuditors draft={{ ...draft, processId: '__OTHER__', locationMode: 'OTHER' }} users={[]} processes={[{ id: 'process-1', name: 'Compras', code: 'COM-01', companyId: 'company-1' } as Process]} members={[]} saving={false} error="" editing onChange={noop} onSubmit={noop} onClose={noop} />)
    expect(markup).toContain('Actividad general')
    expect(markup).not.toContain('Título')
    expect(markup).toContain('Compras')
    expect(markup).toContain('>Otro</option>')
    expect(markup).toContain('Presencial')
    expect(markup).toContain('Virtual')
    expect(markup).toContain('Híbrida')
    expect(markup).toContain('Especifica el proceso vinculado')
    expect(markup).toContain('Describe la modalidad')
    expect(markup).toContain('Ubicación o enlace')
  })

  it('hides the custom process marker from the activity card', () => {
    const activity = {
      id: 'activity-1',
      type: 'INTERVIEW',
      description: 'Revisar compras',
      scheduledStart: '2026-11-21T09:00:00.000Z',
      scheduledEnd: '2026-11-21T10:00:00.000Z',
      location: null,
      status: 'PLANNED',
      responsible: null,
      process: null,
      notes: '[EVIDENTIA:PROCESO_NO_CATALOGADO] Gestión documental\nNota visible',
    } as AuditPlanActivity
    const markup = renderToStaticMarkup(<ActivityCard activity={activity} canEdit={false} busy={false} onEdit={noop} onRemove={noop} />)
    expect(markup).toContain('Gestión documental')
    expect(markup).toContain('Nota visible')
    expect(markup).not.toContain('[EVIDENTIA:PROCESO_NO_CATALOGADO]')
  })
})
