import { describe, expect, it, vi } from 'vitest'
import { auditReportSnapshotSchema } from './audit-report-contract.js'
import { auditReportSourceFingerprint, buildAuditReportSnapshot, reportEvidenceFileSnapshot } from './audit-report.service.js'
import { generateAuditReportPdf } from './audit-report-pdf.js'

const reportPdf = {
  id: 'file-report-pdf',
  filename: 'evidence.pdf',
  storageState: 'READY',
  size: 20,
  reportVersion: { id: 'report-version-1' },
}

const realEvidence = {
  id: 'file-real-evidence',
  filename: 'informe-auditoria-v999.pdf',
  storageState: 'READY',
  size: 10,
  reportVersion: null,
}

const makeAuditSource = () => ({
  code: 'AUD-001',
  title: 'Auditoría de prueba',
  auditType: null,
  objectives: null,
  scope: 'Alcance',
  criteria: 'Criterios',
  plannedDate: null,
  startDate: null,
  process: { id: 'process-1', code: 'PROC-1', name: 'Proceso' },
  relatedProcesses: [],
  procedures: [],
  teamMembers: [],
  plan: null,
  checklists: [],
  findings: [],
  evidences: [],
  evidenceFiles: [realEvidence, reportPdf],
})

const sourceClient = (source: ReturnType<typeof makeAuditSource>) => {
  const findUnique = vi.fn().mockResolvedValue(source)
  return { client: { audit: { findUnique } } as never, findUnique }
}

describe('audit report source fingerprint', () => {
  it('uses type and description in new reports and keeps approved legacy activities readable and comparable', async () => {
    const date = new Date('2026-12-01T10:00:00Z')
    const activity = { id: 'activity-1', type: 'INTERVIEW', description: 'Revisar compras', status: 'COMPLETED', scheduledStart: date, scheduledEnd: date, executionResult: null, executionObservations: null }
    const source = { ...makeAuditSource(), plan: { methodology: null, samplingMethod: null, resources: null, status: 'APPROVED', activities: [activity] } }
    const client = { audit: { findUnique: vi.fn().mockResolvedValue(source) } } as never
    const current = await buildAuditReportSnapshot(client, 'audit-1')
    const plan = current.official.plan!
    expect(plan.activities[0]).toMatchObject({ typeLabel: 'Entrevista', description: 'Revisar compras' })
    expect(plan.activities[0]).not.toHaveProperty('title')

    const legacyActivity = { ...activity, scheduledStart: date.toISOString(), scheduledEnd: date.toISOString(), title: 'Entrevista histórica de compras' }
    const { description: _description, ...archived } = legacyActivity
    const historical = { ...current, official: { ...current.official, plan: { ...plan, activities: [archived] } } }
    expect(auditReportSnapshotSchema.parse(historical)).toEqual(historical)
    const fingerprint = await auditReportSourceFingerprint(client, 'audit-1', historical)
    activity.type = 'PROCESS_REVIEW'
    expect(await auditReportSourceFingerprint(client, 'audit-1', historical)).not.toBe(fingerprint)
    expect(historical.official.plan.activities[0].title).toBe('Entrevista histórica de compras')
  })

  it('excludes report PDFs by relation and keeps similarly named real evidence', () => {
    expect(reportEvidenceFileSnapshot([realEvidence, reportPdf])).toEqual([{
      id: realEvidence.id,
      filename: realEvidence.filename,
      storageState: realEvidence.storageState,
      size: realEvidence.size,
    }])
  })

  it('does not invalidate the historical snapshot when the stored report PDF changes', async () => {
    const source = makeAuditSource()
    const { client } = sourceClient(source)
    const approvedSnapshot = await buildAuditReportSnapshot(client, 'audit-1')
    const approvedSnapshotJson = JSON.stringify(approvedSnapshot)

    source.evidenceFiles[1].size = 999
    source.evidenceFiles[1].filename = 'changed-generated-pdf.bin'

    expect(await auditReportSourceFingerprint(client, 'audit-1')).toBe(approvedSnapshot.sourceFingerprint)
    expect(JSON.stringify(approvedSnapshot)).toBe(approvedSnapshotJson)
  })

  it('invalidates the fingerprint when real audit evidence changes', async () => {
    const source = makeAuditSource()
    const { client } = sourceClient(source)
    const initialFingerprint = await auditReportSourceFingerprint(client, 'audit-1')

    source.evidenceFiles[0].size = 11

    expect(await auditReportSourceFingerprint(client, 'audit-1')).not.toBe(initialFingerprint)
  })

  it('builds independent checklist metrics and includes activity questions in the PDF', async () => {
    const date = new Date('2026-12-10T10:00:00Z')
    const items = [
      { id: 'item-conform', description: 'Control conforme', criteria: 'Criterio conforme', result: 'CONFORM', observations: 'Se verificó el control.', required: true },
      { id: 'item-nonconform', description: 'Control no conforme', criteria: 'Criterio no conforme', result: 'NON_CONFORM', observations: 'Falta evidencia.', required: true },
      { id: 'item-opportunity', description: 'Mejora sugerida', criteria: 'Criterio de mejora', result: 'OPPORTUNITY', observations: 'Puede optimizarse.', required: false },
      { id: 'item-observation', description: 'Observación registrada', criteria: 'Criterio observado', result: 'OBSERVATION', observations: 'Se deja constancia.', required: false },
      { id: 'item-pending', description: 'Control pendiente', criteria: 'Criterio pendiente', result: 'PENDING', observations: null, required: true },
      { id: 'item-na', description: 'Control no aplica', criteria: 'Criterio no aplicable', result: 'NOT_APPLICABLE', observations: null, required: false },
    ]
    const source = {
      ...makeAuditSource(),
      checklists: [{ id: 'checklist-1', name: 'Checklist temporal', items }],
      plan: {
        methodology: 'Muestreo', samplingMethod: null, resources: null, status: 'APPROVED',
        activities: [{
          id: 'activity-1', type: 'INTERVIEW', description: 'Entrevista de proceso', status: 'COMPLETED',
          scheduledStart: date, scheduledEnd: date, executionResult: null, executionObservations: null,
          process: { id: 'process-1', code: 'PROC-1', name: 'Proceso auditado' },
          checklistItemLinks: items.map((item) => ({ item })),
        }],
      },
    }
    const client = { audit: { findUnique: vi.fn().mockResolvedValue(source) } } as never

    const snapshot = await buildAuditReportSnapshot(client, 'audit-1')
    const { results } = snapshot.official
    expect(results).toMatchObject({
      checklistTotal: 6,
      checklistEvaluated: 5,
      conform: 1,
      nonConform: 1,
      opportunity: 1,
      observation: 1,
      checklistNotApplicable: 1,
      checklistScored: 4,
      evaluationProgressPercent: 83,
      conformityPercent: 25,
    })
    expect(snapshot.official.plan?.activities[0]).toMatchObject({
      process: { name: 'Proceso auditado' },
      checklistItems: expect.arrayContaining([expect.objectContaining({ result: 'NON_CONFORM', observations: 'Falta evidencia.' })]),
    })

    const pdfText = generateAuditReportPdf(snapshot, 1).toString('latin1')
    expect(pdfText).toContain('Conforme')
    expect(pdfText).toContain('No conforme')
    expect(pdfText).toContain('Oportunidad de mejora')
    expect(pdfText).toContain('Observacion')
    expect(pdfText).toContain('Porcentaje de conformidad')
    expect(pdfText).toContain('Control no conforme')
    expect(pdfText).toContain('Falta evidencia.')
  })
})
