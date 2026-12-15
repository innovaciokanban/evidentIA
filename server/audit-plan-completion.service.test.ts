import { describe, expect, it, vi } from 'vitest'
import type { PrismaClient } from '@prisma/client'

vi.mock('./audit-report.service.js', () => ({
  buildAuditReportSnapshot: vi.fn(async () => ({ refreshed: true })),
}))

import { evaluateAuditPlanCompletion } from './audit-plan-completion.service.js'

type CompletionState = {
  plan: { id: string; status: string; completedAt: Date | null; completionSummary: unknown }
  activities: Array<{ status: string; notes: string | null; executionObservations?: string | null }>
  findings: Array<Record<string, unknown>>
  tickets: Array<{ status: string }>
  report: { id: string; status: string; draftSnapshot: unknown } | null
}

function makeDb(overrides: Partial<CompletionState> = {}) {
  const state: CompletionState = {
    plan: { id: 'plan-1', status: 'APPROVED', completedAt: null, completionSummary: null },
    activities: [{ status: 'COMPLETED', notes: null }],
    findings: [],
    tickets: [],
    report: { id: 'report-1', status: 'APPROVED', draftSnapshot: {} },
    ...overrides,
  }
  const db = {
    $queryRaw: vi.fn(async () => []),
    audit: { findUnique: vi.fn(async () => ({ id: 'audit-1', status: 'IN_PROGRESS', process: { companyId: 'company-1' } })) },
    auditPlan: {
      findUnique: vi.fn(async () => ({ ...state.plan, activities: state.activities })),
      update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => { Object.assign(state.plan, data); return state.plan }),
    },
    auditFinding: { findMany: vi.fn(async () => state.findings) },
    auditCorrectiveAction: {},
    ticket: { findMany: vi.fn(async () => state.tickets) },
    auditReport: {
      findUnique: vi.fn(async () => state.report),
      update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => { if (state.report) Object.assign(state.report, data); return state.report }),
    },
    auditEvent: { create: vi.fn(async () => ({ id: 'event-1' })) },
  }
  return { db: db as unknown as PrismaClient, state }
}

describe('evaluateAuditPlanCompletion', () => {
  const finding = (type: string, efficacyVerification: string | null = null) => ({ type, efficacyVerification, status: 'VERIFIED', actions: [] })
  const missing = finding('NONCONFORMITY')
  const verified = finding('NONCONFORMITY', 'Verificación documentada')
  const observation = finding('OBSERVATION')
  it('previews a justified cancellation without writing and finalizes on evaluation', async () => {
    const { db, state } = makeDb({ activities: [{ status: 'CANCELLED', notes: null, executionObservations: 'Cancelación justificada' }] })
    const preview = await evaluateAuditPlanCompletion(db, 'audit-1', undefined, 'preview')
    expect(preview?.summary.pending).toEqual([])
    expect(state.plan.status).toBe('APPROVED')
    expect(db.auditEvent.create).not.toHaveBeenCalled()
    expect((await evaluateAuditPlanCompletion(db, 'audit-1'))?.finalized).toBe(true)
  })
  it.each([
    { name: 'mixed findings', findings: [missing, observation], required: 1, satisfied: 0 },
    { name: 'multiple observations', findings: [observation, missing, observation, observation], required: 1, satisfied: 0 },
    { name: 'partial coverage', findings: [verified, finding('NONCONFORMITY', '  '), missing], required: 3, satisfied: 1 },
    { name: 'full coverage', findings: [verified, verified, observation], required: 2, satisfied: 2 },
    { name: 'no required findings', findings: [observation, finding('OPPORTUNITY', 'Nota opcional')], required: 0, satisfied: 0 },
  ])('counts efficacy only for required findings: $name', async ({ findings, required, satisfied }) => {
    const { db, state } = makeDb({ findings, report: { id: 'report-1', status: 'DRAFT', draftSnapshot: {} } })
    const result = await evaluateAuditPlanCompletion(db, 'audit-1')
    const pending = required - satisfied
    expect(result?.summary.efficacy).toEqual({ required, satisfied, pending })
    expect(result?.summary.pending).toEqual(pending ? [expect.objectContaining({ key: 'EFFICACY_PENDING', count: pending })] : [])
    expect(state.plan.status).toBe(pending ? 'APPROVED' : 'FINALIZADO')
    expect(db.auditReport.update).toHaveBeenCalledTimes(pending ? 0 : 1)
  })

  it('reports blockers and does not finalize an incomplete plan', async () => {
    const { db } = makeDb({
      findings: [{ type: 'NONCONFORMITY', status: 'VERIFIED', efficacyVerification: 'Verificada', actions: [] }],
      tickets: [{ status: 'OPEN' }],
    })

    const result = await evaluateAuditPlanCompletion(db, 'audit-1')

    expect(result?.finalized).toBe(false)
    expect(result?.summary.pending.map((item) => item.key)).toEqual(['TICKETS_PENDING'])
    expect(db.auditPlan.update).not.toHaveBeenCalled()
  })

  it('finalizes atomically, stores the summary, and is idempotent', async () => {
    const { db, state } = makeDb()

    const first = await evaluateAuditPlanCompletion(db, 'audit-1', { id: 'user-1', name: 'Auditor', email: 'auditor@example.com' })

    expect(first?.finalized).toBe(true)
    expect(first?.summary.pending).toEqual([])
    expect(state.plan.status).toBe('FINALIZADO')
    expect(state.plan.completedAt).toBeInstanceOf(Date)
    expect(state.plan.completionSummary).toMatchObject({ schemaVersion: 1, activities: { total: 1, completed: 1 } })
    expect(db.auditEvent.create).toHaveBeenCalledTimes(1)

    const second = await evaluateAuditPlanCompletion(db, 'audit-1')

    expect(second?.finalized).toBe(true)
    expect(db.auditPlan.update).toHaveBeenCalledTimes(1)
    expect(db.auditEvent.create).toHaveBeenCalledTimes(1)
  })

  it('refreshes only a draft report and never creates an approved version', async () => {
    const { db } = makeDb({ report: { id: 'report-1', status: 'DRAFT', draftSnapshot: {} } })

    const result = await evaluateAuditPlanCompletion(db, 'audit-1')

    expect(result?.reportUpdated).toBe(true)
    expect(db.auditReport.update).toHaveBeenCalledTimes(1)
    expect((db as unknown as { auditReportVersion?: unknown }).auditReportVersion).toBeUndefined()
  })
})
