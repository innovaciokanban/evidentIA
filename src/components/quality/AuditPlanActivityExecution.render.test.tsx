import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { Audit, AuditPlan, AuditPlanActivity } from '../../types'
import { AuditPlanActivityExecution, AuditPlanFindingCard } from './AuditPlanActivityExecution'

  const audit = {
   id: 'audit-1',
   status: 'IN_PROGRESS',
   checklists: [{ id: 'checklist-1', name: 'Lista operativa', items: [{ id: 'item-1', checklistId: 'checklist-1', description: 'Verificar registros y conservar la evidencia de la revisión', criteria: 'El registro debe estar completo.\nFuente: Procedimiento vigente\nDimensión: Cumplimiento\nOrigen: Checky', result: 'PENDING', observations: 'Revisar el anexo.', required: true, position: 1 }] }],
  evidences: [{ id: 'evidence-1', name: 'Procedimiento vigente', url: 'https://example.com/procedure' }],
  evidenceFiles: [{ id: 'file-1', filename: 'acta.pdf', storageState: 'READY' }],
  findings: [{ id: 'finding-1', title: 'Control pendiente', type: 'OBSERVATION', status: 'OPEN' }],
} as unknown as Audit

const plan = { id: 'plan-1', status: 'APPROVED' } as unknown as AuditPlan

const activity = {
  id: 'activity-1',
  type: 'INTERVIEW',
  status: 'IN_PROGRESS',
  updatedAt: '2026-11-22T12:00:00.000Z',
  auditors: [],
  execution: { actualStart: '2026-11-22T11:00:00.000Z', actualEnd: null, result: null, observations: null, startedBy: null, completedBy: null },
  resources: {
     checklistItems: [{ id: 'item-1', checklistId: 'checklist-1', description: 'Verificar registros y conservar la evidencia de la revisión', result: 'PENDING' }],
    evidences: [{ id: 'evidence-1', auditId: 'audit-1', findingId: null, name: 'Procedimiento vigente', description: '', url: 'https://example.com/procedure' }],
    evidenceFiles: [],
    findings: [],
  },
} as unknown as AuditPlanActivity

describe('AuditPlanActivityExecution frontend', () => {
  it('renders execution controls and linked resource state without changing the plan fields', () => {
    const markup = renderToStaticMarkup(<AuditPlanActivityExecution audit={audit} plan={plan} activity={activity} canWrite readOnly={false} onUpdated={() => {}} onNotice={() => {}} onOpenChecklistItem={() => {}} onCreateChecklistItem={() => {}} onRequestChecklistProposals={() => {}} onCreateFinding={() => {}} />)

        expect(markup).toContain('Checklist de la actividad')
    expect(markup).toContain('Guardar avance')
    expect(markup).toContain('Completar')
    expect(markup).toContain('Checklist de la actividad')
    expect(markup).toContain('Preguntas vinculadas a esta actividad')
    expect(markup).toContain('Checklist')
    expect(markup).not.toContain('Evidencias URL')
    expect(markup).not.toContain('Archivos PDF')
    expect(markup).not.toContain('Vincular hallazgo existente')
    expect(markup).toContain('Vincular existente')
    expect(markup).toContain('Guardar evaluación')
    expect(markup).toContain('Verificar registros y conservar la evidencia de la revisión')
    expect(markup).toContain('Añadir pregunta manual')
    expect(markup).toContain('Generar preguntas con Checky')
    expect(markup).not.toContain('Nuevo hallazgo')
    expect(markup).toContain('audit-findings-heading-icon')
    expect(markup).toContain('audit-findings-count')
    expect(markup).not.toContain('SECCIÓN 1')
    expect(markup).not.toContain('SECCIÓN 2')
    expect(markup).not.toContain('SECCIÓN 3')
    expect(markup).toContain('Selecciona un resultado')
    expect(markup).toContain('Conforme')
    expect(markup).toContain('No conforme')
    expect(markup).not.toContain('Satisfactoria')
    expect(markup).not.toContain('Con incidencia')
    expect(markup).not.toContain('No aplica')
    expect(markup).not.toContain('A��adir evidencia')
    expect(markup).not.toContain('Vincular evidencia existente')
    expect(markup).toContain('Guardar evaluación')
  })

  it('does not render general execution result controls', () => {
    const markup = renderToStaticMarkup(
      <AuditPlanActivityExecution
        audit={audit}
        plan={plan}
        activity={{ ...activity, execution: { ...activity.execution, result: 'PARTIAL', observations: 'Histórico conservado' } } as unknown as AuditPlanActivity}
        canWrite
        readOnly={false}
        onUpdated={() => {}}
        onNotice={() => {}}
        onOpenChecklistItem={() => {}}
        onCreateChecklistItem={() => {}}
        onRequestChecklistProposals={() => {}}
        onCreateFinding={() => {}}
      />,
    )

    expect(markup).not.toContain('Resultado de la ejecución')
    expect(markup).not.toContain('Resultado de la actividad')
    expect(markup).not.toContain('Registra el resultado y las observaciones finales de la actividad.')
    expect(markup).toContain('Guardar avance')
    expect(markup).toContain('Completar actividad')
    expect(markup).toContain('Cancelar ejecución')
  })

  it('shows the contextual finding action only for a non-conforming question', () => {
    const markup = renderToStaticMarkup(
      <AuditPlanActivityExecution
        audit={{ ...audit, checklists: [{ ...audit.checklists![0], items: [{ ...audit.checklists![0].items[0], result: 'NON_CONFORM' }] }] } as unknown as Audit}
        plan={plan}
        activity={{ ...activity, resources: { ...activity.resources!, checklistItems: [{ ...activity.resources!.checklistItems![0], result: 'NON_CONFORM' }] } } as unknown as AuditPlanActivity}
        canWrite
        readOnly={false}
        onUpdated={() => {}}
        onNotice={() => {}}
        onOpenChecklistItem={() => {}}
        onCreateChecklistItem={() => {}}
        onRequestChecklistProposals={() => {}}
        onCreateFinding={() => {}}
        onOpenChecklistFindings={() => {}}
      />,
    )

    expect(markup).toContain('Nuevo hallazgo')
    expect(markup).toContain('quality-result-badge non_conform')
  })

  it('keeps execution controls read-only for a viewer', () => {
    const markup = renderToStaticMarkup(<AuditPlanActivityExecution audit={audit} plan={plan} activity={activity} canWrite={false} readOnly onUpdated={() => {}} onNotice={() => {}} onOpenChecklistItem={() => {}} onCreateChecklistItem={() => {}} onRequestChecklistProposals={() => {}} onCreateFinding={() => {}} />)

    expect(markup).not.toContain('Guardar avance')
    expect(markup).not.toContain('Añadir evidencia')
    expect(markup).not.toContain('Vincular evidencia existente')
    expect(markup).toContain('disabled')
  })

  it('keeps an unavailable linked item visible without inventing checklist data', () => {
    const markup = renderToStaticMarkup(
      <AuditPlanActivityExecution
        audit={{ ...audit, checklists: [] } as unknown as Audit}
        plan={plan}
        activity={{ ...activity, resources: { ...activity.resources, checklistItems: [{ id: 'removed-item', checklistId: 'checklist-1', description: 'Ítem histórico', result: 'PENDING' }] } } as unknown as AuditPlanActivity}
        canWrite
        readOnly={false}
        onUpdated={() => {}}
        onNotice={() => {}}
        onOpenChecklistItem={() => {}}
         onCreateChecklistItem={() => {}}
         onRequestChecklistProposals={() => {}}
         onCreateFinding={() => {}}
      />,
    )

    expect(markup).toContain('Ítem histórico')
    expect(markup).toContain('Guardar evaluación')
  })

  it('does not expose contextual creation actions after an activity is completed', () => {
    const markup = renderToStaticMarkup(
      <AuditPlanActivityExecution
        audit={audit}
        plan={plan}
        activity={{ ...activity, status: 'COMPLETED' } as unknown as AuditPlanActivity}
        canWrite
        readOnly={false}
        onUpdated={() => {}}
        onNotice={() => {}}
        onOpenChecklistItem={() => {}}
        onCreateChecklistItem={() => {}}
        onRequestChecklistProposals={() => {}}
        onCreateFinding={() => {}}
      />,
    )

    expect(markup).not.toContain('Añadir pregunta manual')
    expect(markup).not.toContain('Solicitar preguntas a Checky')

    expect(markup).not.toContain('Vincular hallazgo existente')
    expect(markup).not.toContain('Añadir evidencia')
    expect(markup).not.toContain('Vincular evidencia existente')
  })

  it('renders the compact finding card with its traceability fields and dossier action', () => {
    const markup = renderToStaticMarkup(<AuditPlanFindingCard finding={{ ...audit.findings[0], description: 'No se encontró evidencia objetiva.', id: 'finding-abcdef' } as never} onOpenFinding={() => undefined} />)

    expect(markup).toContain('H-ABCDEF')
    expect(markup).toContain('Observación')
    expect(markup).toContain('No se encontró evidencia objetiva.')
    expect(markup).toContain('Abierto')
    expect(markup).toContain('Ver expediente')
    const duplicateMarkup = renderToStaticMarkup(<AuditPlanFindingCard finding={{ ...audit.findings[0], title: 'Mismo texto', description: 'Mismo texto', id: 'finding-duplicate' } as never} onOpenFinding={() => undefined} />)
    expect(duplicateMarkup).not.toContain('audit-plan-finding-description')
  })

  it('shows checklist-only linked resources after cancellation without tabs', () => {
    const markup = renderToStaticMarkup(
      <AuditPlanActivityExecution
        audit={audit}
        plan={plan}
        activity={{ ...activity, status: 'CANCELLED', resources: { checklistItems: [], evidences: [], evidenceFiles: [], findings: [] } } as unknown as AuditPlanActivity}
        canWrite
        readOnly={false}
        onUpdated={() => {}}
        onNotice={() => {}}
        onOpenChecklistItem={() => {}}
        onCreateChecklistItem={() => {}}
        onRequestChecklistProposals={() => {}}
        onCreateFinding={() => {}}
      />,
    )

    expect(markup).toContain('Checklist')
    expect(markup).not.toContain('Evidencias URL')
    expect(markup).not.toContain('Archivos PDF')
    expect(markup).toContain('Hallazgos de la actividad')
    expect(markup).not.toContain('Resultado de la ejecución')
    expect(markup).toContain('Sin preguntas vinculadas')
    expect(markup).toContain('Sin hallazgos vinculados')
    expect(markup).not.toContain('Nuevo hallazgo')
  })
})
