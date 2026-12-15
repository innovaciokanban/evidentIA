import { AuditEventType, AuditEfficacyOutcome, Prisma, PrismaClient } from '@prisma/client'
import { auditReportSnapshotSchema } from './audit-report-contract.js'
import { buildAuditReportSnapshot } from './audit-report.service.js'

type CompletionClient = PrismaClient | Prisma.TransactionClient

export type AuditPlanCompletionActor = { id: string; name: string; email: string } | null | undefined

export type AuditPlanCompletionSummary = {
  schemaVersion: 1
  activities: { total: number; completed: number; cancelled: number; pending: number }
  findings: { total: number; closed: number; pending: number }
  actions: { total: number; completed: number; cancelled: number; pending: number }
  tickets: { total: number; resolvedOrClosed: number; pending: number }
  efficacy: { required: number; satisfied: number; pending: number }
  pending: Array<{ key: string; count: number; label: string }>
}

export type AuditPlanCompletionEvaluation = {
  summary: AuditPlanCompletionSummary
  finalized: boolean
  reportUpdated: boolean
}

const completionActorFields = (actor: AuditPlanCompletionActor) => actor
  ? { actorId: actor.id, actorName: actor.name || null, actorEmail: actor.email || null }
  : { actorId: null, actorName: null, actorEmail: null }

const lockAudit = async (client: CompletionClient, auditId: string) => {
  if (typeof client.$queryRaw === 'function') await client.$queryRaw`SELECT "id" FROM "Audit" WHERE "id" = ${auditId} FOR UPDATE`
  return client.audit.findUnique({ where: { id: auditId }, select: { id: true, status: true, process: { select: { companyId: true } } } })
}

const countPendingEfficacy = (actions: Array<{ required: boolean; workflowVersion: number; status: string; efficacyEvaluations: Array<{ status: string; outcome: AuditEfficacyOutcome }> }>, findings: Array<{ type: string; efficacyVerification: string | null }>) => {
  const requiredFindings = findings.filter((finding) => finding.type === 'NONCONFORMITY')
  const requiredActions = actions.filter((action) => action.required && action.workflowVersion === 1 && action.status === 'COMPLETED')
  const required = requiredFindings.length + requiredActions.length
  const satisfied = requiredFindings.filter((finding) => Boolean(finding.efficacyVerification?.trim())).length
    + requiredActions.filter((action) => {
      const latest = action.efficacyEvaluations.find((evaluation) => evaluation.status === 'COMPLETED')
      return latest?.outcome === AuditEfficacyOutcome.EFFECTIVE
    }).length
  return { required, satisfied, pending: required - satisfied }
}

const buildPending = (summary: Omit<AuditPlanCompletionSummary, 'schemaVersion' | 'pending'>, planStatus: string) => {
  const pending: AuditPlanCompletionSummary['pending'] = []
  if (summary.activities.total === 0) pending.push({ key: 'ACTIVITIES_REQUIRED', count: 1, label: 'El plan necesita al menos una actividad de agenda' })
  if (summary.activities.pending > 0) pending.push({ key: 'ACTIVITIES_PENDING', count: summary.activities.pending, label: 'Actividad(es) pendientes de ejecución o justificación' })
  if (summary.findings.pending > 0) pending.push({ key: 'FINDINGS_PENDING', count: summary.findings.pending, label: 'Hallazgo(s) pendientes de cierre y verificación' })
  if (summary.actions.pending > 0) pending.push({ key: 'ACTIONS_PENDING', count: summary.actions.pending, label: 'Acción(es) correctivas obligatorias pendientes' })
  if (summary.tickets.pending > 0) pending.push({ key: 'TICKETS_PENDING', count: summary.tickets.pending, label: 'Ticket(s) relacionados pendientes de resolución o cierre' })
  if (summary.efficacy.pending > 0) pending.push({ key: 'EFFICACY_PENDING', count: summary.efficacy.pending, label: 'Verificación(es) de eficacia pendientes o no satisfactorias' })
  if (planStatus !== 'APPROVED' && planStatus !== 'FINALIZADO') pending.push({ key: 'PLAN_NOT_APPROVED', count: 1, label: 'El plan debe estar aprobado para finalizarse' })
  return pending
}

export const evaluateAuditPlanCompletion = async (
  client: CompletionClient,
  auditId: string,
  actor?: AuditPlanCompletionActor,
  mode: 'finalize' | 'preview' = 'finalize',
): Promise<AuditPlanCompletionEvaluation | null> => {
  const audit = await lockAudit(client, auditId)
  if (!audit) return null

  const plan = await client.auditPlan.findUnique({
    where: { auditId },
    select: {
      id: true,
      status: true,
      completedAt: true,
      completionSummary: true,
      activities: { select: { status: true, notes: true, executionObservations: true } },
    },
  })
  if (!plan) return null
  // Some isolated route harnesses do not model the quality delegates; production Prisma always does.
  if (!client.auditFinding || !client.auditCorrectiveAction) return null

  const findings = await client.auditFinding.findMany({
    where: { auditId },
    select: {
      type: true,
      status: true,
      efficacyVerification: true,
      actions: {
        select: {
          required: true,
          workflowVersion: true,
          status: true,
          efficacyEvaluations: { orderBy: [{ completedAt: 'desc' }, { createdAt: 'desc' }], select: { status: true, outcome: true } },
        },
      },
    },
  })
  const actions = findings.flatMap((finding) => finding.actions)
  const tickets = client.ticket
    ? await client.ticket.findMany({
      where: { auditCorrectiveAction: { finding: { auditId } } },
      select: { status: true },
    })
    : []

  const activities = {
    total: plan.activities.length,
    completed: plan.activities.filter((activity) => activity.status === 'COMPLETED').length,
    cancelled: plan.activities.filter((activity) => activity.status === 'CANCELLED').length,
    pending: plan.activities.filter((activity) => activity.status === 'PLANNED' || activity.status === 'IN_PROGRESS' || (activity.status === 'CANCELLED' && !activity.executionObservations?.trim() && !activity.notes?.trim())).length,
  }
  const findingsSummary = {
    total: findings.length,
    closed: findings.filter((finding) => finding.status === 'VERIFIED').length,
    pending: findings.filter((finding) => finding.status !== 'VERIFIED').length,
  }
  const actionsSummary = {
    total: actions.length,
    completed: actions.filter((action) => action.status === 'COMPLETED').length,
    cancelled: actions.filter((action) => action.status === 'CANCELLED').length,
    pending: actions.filter((action) => action.required && action.status !== 'COMPLETED' && action.status !== 'CANCELLED').length,
  }
  const ticketsSummary = {
    total: tickets.length,
    resolvedOrClosed: tickets.filter((ticket) => ticket.status === 'RESOLVED' || ticket.status === 'CLOSED').length,
    pending: tickets.filter((ticket) => ticket.status !== 'RESOLVED' && ticket.status !== 'CLOSED').length,
  }
  const efficacy = countPendingEfficacy(actions, findings)
  const partialSummary = { activities, findings: findingsSummary, actions: actionsSummary, tickets: ticketsSummary, efficacy }
  const summary: AuditPlanCompletionSummary = { schemaVersion: 1, ...partialSummary, pending: buildPending(partialSummary, plan.status) }

  if (plan.status === 'FINALIZADO') {
    return { summary: (plan.completionSummary as AuditPlanCompletionSummary | null) ?? summary, finalized: true, reportUpdated: false }
  }
  if (mode === 'preview' || audit.status === 'CANCELLED' || plan.status !== 'APPROVED' || summary.pending.length > 0) {
    return { summary, finalized: false, reportUpdated: false }
  }

  const completedAt = new Date()
  await client.auditPlan.update({
    where: { id: plan.id },
    data: { status: 'FINALIZADO', completedAt, completionSummary: summary as unknown as Prisma.InputJsonValue },
  })
  await client.auditEvent.create({
    data: {
      auditId,
      eventType: AuditEventType.AUDIT_PLAN_STATUS_CHANGED,
      summary: 'Plan de auditoría finalizado automáticamente',
      metadata: { planId: plan.id, status: 'FINALIZADO', completedAt: completedAt.toISOString(), completionSummary: summary as unknown as Prisma.InputJsonValue },
      ...completionActorFields(actor),
    },
  })

  let reportUpdated = false
  const report = await client.auditReport.findUnique({ where: { auditId }, select: { id: true, status: true, draftSnapshot: true } })
  if (report?.status === 'DRAFT') {
    const current = auditReportSnapshotSchema.safeParse(report.draftSnapshot)
    const editable = current.success ? current.data.editable : { executiveSummary: '', conclusions: '', recommendations: '' }
    const snapshot = await buildAuditReportSnapshot(client, auditId, editable)
    await client.auditReport.update({ where: { id: report.id }, data: { draftSnapshot: snapshot as unknown as Prisma.InputJsonValue } })
    reportUpdated = true
  }

  return { summary, finalized: true, reportUpdated }
}
