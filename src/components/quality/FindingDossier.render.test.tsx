import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { AuditEvent, AuditFinding, AuditImmediateCorrection } from '../../types'
import { correctionPayload, deriveFindingDossierProgress, FindingDossier, nextFindingDossierStageAfterSave } from './FindingDossier'
import { cancellationDetailsFromHistory, immediateCorrectionPresentation } from './finding-dossier.model'

const finding = {
  id: 'finding-1',
  auditId: 'audit-1',
  title: 'Registro de capacitación incompleto',
  description: 'No se encontró el registro firmado.',
  type: 'NONCONFORMITY',
  severity: 'MAJOR',
  status: 'OPEN',
  responsible: { id: 'user-1', name: 'Laura Gómez', isActive: true },
  item: { id: 'item-1', description: '¿Se documenta el proceso?', checklistId: 'checklist-1' },
  process: { id: 'process-1', code: 'PROC-01', name: 'Operación' },
} as unknown as AuditFinding

describe('FindingDossier rendering', () => {
  it('exposes the official finding context and immediate correction workspace', () => {
    const markup = renderToStaticMarkup(
      <FindingDossier
        auditId="audit-1"
        finding={finding}
        users={[{ id: 'user-1', name: 'Laura Gómez', isActive: true, companyId: 'company-1' }]}
        canWrite
        onClose={vi.fn()}
        onChanged={vi.fn()}
        onError={vi.fn()}
        onNotice={vi.fn()}
      />,
    )
    expect(markup).toContain('EXPEDIENTE DEL HALLAZGO')
    expect(markup).toContain('Registro de capacitación incompleto')
    expect(markup).toContain('Correcciones inmediatas')
    expect(markup).toContain('Cargando correcciones')
    expect(markup).not.toContain('Tratamiento y seguimiento')
    expect(markup).not.toContain('Causas y acciones correctivas')
    expect(markup).not.toContain('Vincular causas')
  })

  it('keeps consequence fields and empty observations independent', () => {
    const correction = {
      consequencesIdentified: 'Lote retenido',
      consequencesTreatment: 'Revisión adicional',
      containmentMeasures: 'Aislamiento preventivo',
      observations: null,
    } as unknown as AuditImmediateCorrection
    const presentation = immediateCorrectionPresentation(correction)
    expect(presentation).toMatchObject({
      containmentMeasures: 'Aislamiento preventivo',
      consequencesIdentified: 'Lote retenido',
      consequencesTreatment: 'Revisión adicional',
      observations: 'Sin registrar',
      cancellationJustification: null,
    })
  })

  it('does not send retired correction fields when saving the simplified form', () => {
    const payload = correctionPayload({ description: 'Respuesta documentada.', consequencesIdentified: 'Lote retenido', responsibleId: '', plannedDate: '', observations: '' })

    expect(payload).toMatchObject({
      description: 'Respuesta documentada.',
      consequencesIdentified: 'Lote retenido',
      responsibleId: null,
      plannedDate: null,
      observations: null,
    })
    expect(payload).not.toHaveProperty('containmentMeasures')
    expect(payload).not.toHaveProperty('consequencesTreatment')
  })

  it('separates cancellation justification using structured history metadata', () => {
    const event = {
      eventType: 'IMMEDIATE_CORRECTION_STATUS_CHANGED',
      metadata: { correctionId: 'correction-1', newStatus: 'CANCELLED', justification: 'La medida dejó de ser necesaria.' },
      changes: [{ field: 'observations', previousValue: 'Observación original', newValue: 'Observación original\nJustificación de cancelación: La medida dejó de ser necesaria.' }],
    } as unknown as AuditEvent
    const details = cancellationDetailsFromHistory([event])
    const presentation = immediateCorrectionPresentation({ observations: 'Observación original\nJustificación de cancelación: La medida dejó de ser necesaria.' } as unknown as AuditImmediateCorrection, details['correction-1'])
    expect(presentation.observations).toBe('Observación original')
    expect(presentation.cancellationJustification).toBe('La medida dejó de ser necesaria.')
  })

  it('starts a new finding at identification and blocks later stages', () => {
    const progress = deriveFindingDossierProgress({ finding, corrections: [], rootCauseConfirmed: 0 })

    expect(progress.map((stage) => stage.state)).toEqual(['completed', 'current', 'blocked', 'blocked', 'blocked'])
  })

  it('advances only when persisted requirements are satisfied', () => {
    const progress = deriveFindingDossierProgress({
      finding: {
        ...finding,
        actions: [{ status: 'COMPLETED' }],
        efficacyEvaluations: [{ status: 'PLANNED' }],
      } as unknown as AuditFinding,
      corrections: [{ status: 'COMPLETED' }] as unknown as AuditImmediateCorrection[],
      rootCauseConfirmed: 1,
    })

    expect(progress.map((stage) => stage.state)).toEqual(['completed', 'completed', 'completed', 'completed', 'current'])
  })

  it('derives efficacy as not applicable when every action was cancelled', () => {
    const progress = deriveFindingDossierProgress({
      finding: { ...finding, actions: [{ status: 'CANCELLED' }] } as unknown as AuditFinding,
      corrections: [{ status: 'COMPLETED' }] as unknown as AuditImmediateCorrection[],
      rootCauseConfirmed: 1,
    })

    expect(progress[4]).toMatchObject({ state: 'current', detail: 'La verificación oficial sigue pendiente.' })
  })

  it('opens root cause after a successful immediate correction save', () => {
    const beforeSave = deriveFindingDossierProgress({ finding, corrections: [], rootCauseConfirmed: 0 })
    const afterSave = deriveFindingDossierProgress({ finding, corrections: [{ status: 'OPEN' }] as unknown as AuditImmediateCorrection[], rootCauseConfirmed: 0 })

    expect(nextFindingDossierStageAfterSave(beforeSave, 'correccion')).toBeNull()
    expect(afterSave[1].state).toBe('completed')
    expect(nextFindingDossierStageAfterSave(afterSave, 'correccion')).toBe('causa')
  })

  it('does not advance when a persisted save leaves required data incomplete', () => {
    const progress = deriveFindingDossierProgress({ finding, corrections: [{ status: 'CANCELLED' }] as unknown as AuditImmediateCorrection[], rootCauseConfirmed: 0 })

    expect(nextFindingDossierStageAfterSave(progress, 'correccion')).toBeNull()
    expect(progress[1].detail).toBe('Registra una corrección inmediata.')
  })

  it('supports the complete persisted route without duplicate stage transitions', () => {
    const correction = [{ status: 'COMPLETED' }] as unknown as AuditImmediateCorrection[]
    const withCorrection = { ...finding, actions: [] } as unknown as AuditFinding
    const withRootCause = { ...withCorrection, actions: [{ status: 'COMPLETED' }] } as unknown as AuditFinding
    const withEfficacy = { ...withRootCause, status: 'VERIFIED', efficacyEvaluations: [{ status: 'COMPLETED' }] } as unknown as AuditFinding

    expect(nextFindingDossierStageAfterSave(deriveFindingDossierProgress({ finding: withCorrection, corrections: [], rootCauseConfirmed: 0 }), 'identificacion')).toBe('correccion')
    expect(nextFindingDossierStageAfterSave(deriveFindingDossierProgress({ finding: withCorrection, corrections: correction, rootCauseConfirmed: 0 }), 'correccion')).toBe('causa')
    expect(nextFindingDossierStageAfterSave(deriveFindingDossierProgress({ finding: withRootCause, corrections: correction, rootCauseConfirmed: 1 }), 'causa')).toBe('acciones')
    expect(nextFindingDossierStageAfterSave(deriveFindingDossierProgress({ finding: withRootCause, corrections: correction, rootCauseConfirmed: 1 }), 'acciones')).toBe('eficacia')
    expect(nextFindingDossierStageAfterSave(deriveFindingDossierProgress({ finding: withEfficacy, corrections: correction, rootCauseConfirmed: 1 }), 'eficacia')).toBeNull()
  })

  it('shows only released tickets linked to the selected finding', () => {
    const ticketAction = {
      id: 'action-ticket-1', findingId: 'finding-1', title: 'Actualizar control', description: 'Actualizar el control documentado.', status: 'COMPLETED', priority: 'HIGH', required: true, workflowVersion: 1, dueDate: null, completedAt: '2026-11-20T00:00:00.000Z', observations: 'El control quedó implementado y comunicado.', responsible: { id: 'user-1', name: 'Laura Gómez', isActive: true }, progress: [], acceptanceCriteria: [], evidences: [], evidenceFiles: [], createdAt: '', updatedAt: '', ticket: { id: 'ticket-123456', title: 'Actualizar control', description: 'Actualizar el control documentado.', status: 'RESOLVED', priority: 'HIGH', dueDate: null, assignedToId: 'user-1', assignedTo: { id: 'user-1', name: 'Laura Gómez', isActive: true }, updatedAt: '2026-11-21T00:00:00.000Z' },
    }
    const markup = renderToStaticMarkup(<FindingDossier auditId="audit-1" finding={{ ...finding, actions: [ticketAction], efficacyEvaluations: [] } as unknown as AuditFinding} users={[]} canWrite onClose={vi.fn()} onChanged={vi.fn()} onError={vi.fn()} onNotice={vi.fn()} onOpenTicket={vi.fn()} />)
    expect(markup).toContain('Tickets vinculados al hallazgo')
    expect(markup).toContain('liberados')
    expect(markup).toContain('#123456')
    expect(markup).toContain('Resultado de ejecución')
    expect(markup).toContain('Ver ticket')
    expect(markup).toContain('Verificación y eficacia')
    expect(markup).not.toContain('ETAPA 6')
  })

  it('opens corrective actions for a confirmed read-only root cause record', () => {
    const persistedFinding = { ...finding, actions: [] } as unknown as AuditFinding
    const progress = deriveFindingDossierProgress({
      finding: persistedFinding,
      corrections: [{ status: 'COMPLETED' }] as unknown as AuditImmediateCorrection[],
      rootCauseConfirmed: 1,
    })

    expect(progress[2]).toMatchObject({ state: 'completed', detail: 'Existe al menos una causa confirmada.' })
    expect(nextFindingDossierStageAfterSave(progress, 'causa')).toBe('acciones')
  })

  it('reports the missing confirmed root cause requirement instead of advancing', () => {
    const progress = deriveFindingDossierProgress({
      finding,
      corrections: [{ status: 'COMPLETED' }] as unknown as AuditImmediateCorrection[],
      rootCauseConfirmed: 0,
    })

    expect(progress[2]).toMatchObject({ state: 'current', detail: 'Confirma al menos una causa raíz.' })
    expect(nextFindingDossierStageAfterSave(progress, 'causa')).toBeNull()
  })
})
