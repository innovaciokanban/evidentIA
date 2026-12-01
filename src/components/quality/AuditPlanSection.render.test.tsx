import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ApprovalRequestModal, PlanEditorModal } from './AuditPlanSection'
import type { AuditPlanApprovalPerson } from '../../types'
import type { AuditPlanDraft } from './audit-plan.model'

const draft: AuditPlanDraft = {
  methodology: 'Revisión documental y entrevistas con responsables',
  samplingMethod: 'Muestra histórica definida por el auditor',
  resources: 'Equipo auditor y registros del proceso',
  notes: 'Conservar el alcance aprobado.',
}

describe('AuditPlanSection plan editor', () => {
  it('renders the centered plan modal and preserves custom historical values', () => {
    const markup = renderToStaticMarkup(
      <PlanEditorModal draft={draft} saving={false} error="" editing onChange={() => undefined} onSubmit={() => undefined} onClose={() => undefined} />,
    )

    expect(markup).toContain('class="drawer centered-modal company-modal audit-plan-editor-modal"')
    expect(markup).toContain('role="dialog"')
    expect(markup).toContain('Ajustar la preparación')
    expect(markup).toContain('Revisión documental')
    expect(markup).toContain('Metodología combinada')
    expect(markup).toContain('Muestra histórica definida por el auditor')
    expect(markup).toContain('Revisión documental y entrevistas con responsables')
    expect(markup).toContain('Equipo auditor y registros del proceso')
  })
})

describe('AuditPlanSection approval request modal', () => {
  const candidate: AuditPlanApprovalPerson = {
    id: 'user-approver',
    name: 'Ana Revisora',
    email: 'ana@example.com',
    role: 'COMPANY_ADMIN',
    companyId: 'company-1',
    isActive: true,
  }

  it('renders the compact approval flow and keeps submission disabled until an approver is selected', () => {
    const markup = renderToStaticMarkup(
      <ApprovalRequestModal candidates={[candidate]} candidatesLoading={false} selectedId="" comment="" loading={false} error="" onSelected={() => undefined} onComment={() => undefined} onSubmit={() => undefined} onClose={() => undefined} />,
    )

    expect(markup).toContain('Solicita la revisión y aprobación del plan de auditoría.')
    expect(markup).toContain('Responsable de revisar y aprobar el plan de auditoría.')
    expect(markup).toContain('Añade instrucciones o información relevante para la revisión del plan...')
    expect(markup).toContain('Proceso de aprobación')
    expect(markup).toContain('Al enviar la solicitud, el plan quedará pendiente de aprobación por parte del responsable seleccionado.')
    expect(markup).toContain('disabled=""')
  })

  it('enables submission for a selected authorized candidate', () => {
    const markup = renderToStaticMarkup(
      <ApprovalRequestModal candidates={[candidate]} candidatesLoading={false} selectedId={candidate.id} comment="" loading={false} error="" onSelected={() => undefined} onComment={() => undefined} onSubmit={() => undefined} onClose={() => undefined} />,
    )

    expect(markup).toContain('Ana Revisora')
    expect(markup).toContain('Enviar solicitud')
    expect(markup).not.toMatch(/type="submit"[^>]*disabled/)
  })
})
