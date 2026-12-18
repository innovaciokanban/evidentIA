import express, { type NextFunction, type Request, type RequestHandler, type Response } from 'express'
import { createHash, randomUUID } from 'node:crypto'
import cors from 'cors'
import { z } from 'zod'
import cookieParser from 'cookie-parser'
import rateLimit from 'express-rate-limit'
import bcrypt from 'bcryptjs'
import { ActionItemStatus, AuditEfficacyEvaluationStatus, AuditEfficacyOutcome, Prisma, PrismaClient, Priority, CrossOrigin, CrossType, CheckyCategory, CheckyFindingBasis, CheckyResolutionDecision, CheckySuggestionStatus, ProcessType, ProcedureHistoryAction, ProcedureStatus, Role, UserStatusEventType, AuditChecklistResult, AuditCorrectiveActionPriority, AuditCorrectiveActionStatus, AuditEventType, AuditFindingStatus, AuditImmediateCorrectionStatus, AuditRootCauseAnalysisStatus, AuditRootCauseStatus, AuditStatus, RiskAuditEventType, StrategicObjectiveHistoryEventType, StrategicObjectiveOrigin, StrategicObjectiveStatus, StrategicObjectiveStrategySource, TicketAssignmentApprovalSource, TicketAssignmentApprovalStatus, TicketAuditEventType, TicketPriority, TicketStatus } from '@prisma/client'
import { env } from './env.js'
import { prisma } from './prisma.js'
import { authenticate, clearSessionCookie, createSessionForActiveUser, lockUserForUpdate, publicUser, requireRole, revokeUserSessions, setSessionCookie } from './auth.js'
import { AIService, AIServiceError, resolveWeightingBand, sanitizeAIAnalysisResult, sanitizeCheckyResult, type AuditCheckySuggestionContext, type AuditChecklistAISourceType, type AuditChecklistContext, type AuditChecklistContextActivity, type CheckyConsultResult, type CheckyConsolidatedStrategy, type CheckyContext, type CheckyWeighting, type CrossAnalysisResult, type GeneratedCrossForAI, type StrategicObjectiveSuggestionContext } from './ai-service.js'
import { getDashboardData } from './dashboard-service.js'
import { calculateWeightedScore, WEIGHTING_LEVEL_SCORE } from './weighting-service.js'
import { AI_STRATEGY_QUADRANTS, collectStrategies, readAiStrategyTexts, type AiStrategySource, type CheckyStrategySource, type CrossStrategySource, type StrategyFactor, type StrategyForPrioritization } from './strategies-service.js'
import { indexStrategyWeightings, normalizeStrategyText, strategySourceRef, strategyWeightingUpsertData, strategyWeightingView } from './strategy-weighting-service.js'
import { checkyEvidenceWithPair, filterCheckySuggestions, requiresCheckyCrossPair, resolveCheckyCrossPair, type CheckyCrossPair, type CheckyCrossRef } from './checky-cross.js'
import { sanitizeTextWithSwotItems, type SwotTextItem } from './text-sanitization.js'
import { richTextToPlainText } from './rich-text.js'
import { riskLevelFor, riskScoreFor } from './risk-matrix.js'
import { calendarDateToUtc } from './calendar-dates.js'
import { mitigationCompletedNotification, mitigationNotificationRecipients, mitigationPlansCompleted, riskResidualSectionLink } from './mitigation-plan.js'
import { assertMitigationEvidence, MitigationEvidenceRequiredError } from './mitigation-evidence.js'
import { EvidenceValidationError, validateEvidenceUpload } from './evidence-storage.js'
import { createEvidenceStorage, createLocalEvidenceStorage, type EvidenceStorage } from './evidence-provider.js'
import { isEvidenceObjectKeyFor, nextEvidenceObjectKey } from './evidence-keys.js'
import { GoogleDriveError, GoogleDriveGateway } from './google-drive.js'
import { createOAuthState, createPkcePair, decryptOAuthSecret, encryptOAuthSecret, hashOAuthState } from './oauth-crypto.js'
import { findMultipartFile, MultipartError, MAX_UPLOAD_REQUEST_BYTES, parseMultipartFormData, readRequestBuffer, sanitizeUploadFilename } from './multipart.js'
import { TicketAssignmentApprovalError, cancelPendingTicketAssignmentApprovals, cancelPendingTicketAssignmentApprovalsForTickets, cancelPendingTicketAssignmentApprovalsForUser, cancelTicketAssignmentApproval, createTicketAssignmentApproval, decideTicketAssignmentApproval, getTicketAssignmentApproval, listTicketAssignmentApprovals, supersedeTicketAssignmentApproval } from './ticket-assignment-approvals.js'
import { createNotificationIfAbsent, lockNotificationRecipients } from './notifications.js'
import { csrfProtection } from './csrf.js'
import { registerAuditProgramRoutes } from './audit-program.service.js'
import { registerAuditProgramProcessPriorityRoutes } from './audit-program-process-priority.service.js'
import { registerAuditorRoutes } from './auditor.service.js'
import { registerAuditTeamRoutes } from './audit-team.service.js'
import { registerAuditPlanRoutes } from './audit-plan.service.js'
import { evaluateAuditPlanCompletion, type AuditPlanCompletionActor, type AuditPlanCompletionSummary } from './audit-plan-completion.service.js'
import { registerAuditReportRoutes } from './audit-report.service.js'
import { auditReportSourceFingerprint } from './audit-report.service.js'
import { auditPlanActivityTypeLabels } from './audit-plan-activity-labels.js'
import { auditImmediateCorrectionInclude, auditImmediateCorrectionStatusNames, auditImmediateCorrectionView, canTransitionAuditImmediateCorrection, type AuditImmediateCorrectionWithInclude } from './audit-immediate-correction.service.js'
import { auditRootCauseAnalysisInclude, auditRootCauseAnalysisView, auditRootCauseFiveWhyStepView, auditRootCauseInclude, auditRootCauseView, canTransitionAuditRootCause, canTransitionAuditRootCauseAnalysis, type AuditRootCauseAnalysisWithInclude } from './audit-root-cause.service.js'
import { auditCorrectiveActionCauseInclude, auditCorrectiveActionCauseView, auditRootCauseEligibilityInclude, auditRootCauseEligibleView, type AuditCorrectiveActionCauseWithInclude } from './audit-corrective-action-cause.service.js'
import { isActiveAuditFollowUpStatus, isTreatmentEvidenceCoherent } from './audit-follow-up.policy.js'
import { registerLearningRoutes } from './learning/learning-routes.js'
import { strategicObjectiveApprovalSchema, strategicObjectiveCreateSchema, strategicObjectiveHistoryQuerySchema, strategicObjectiveIndicatorSchema, strategicObjectiveStrategyLinkSchema, strategicObjectiveSuggestionAcceptanceSchema, strategicObjectiveSuggestionPayloadSchema, strategicObjectiveSuggestionRejectionSchema, strategicObjectiveSuggestionRequestSchema, strategicObjectiveSuggestionStrategyRefsSchema, strategicObjectiveSuggestionUpdateSchema, strategicObjectiveUpdateSchema } from './validation.js'
import { strategicObjectiveSuggestionDedupeKey } from './strategic-objective-suggestions.js'
import { auditCheckySuggestionDedupeKey } from './audit-checky-suggestions.js'
import { embeddedKpiListSchema } from './validation.js'
import { checkyActionCreateSchema, checkyResolutionCreateSchema } from './validation.js'
import { auditActionAcceptanceCriterionCreateSchema, auditActionAcceptanceCriterionUpdateSchema, auditCheckySuggestionAcceptanceSchema, auditCheckySuggestionPayloadSchema, auditCheckySuggestionRejectionSchema, auditCheckySuggestionRequestSchema, auditCheckySuggestionUpdateSchema, auditCorrectiveActionCauseLinkSchema, auditCorrectiveActionCauseQuerySchema, auditImmediateCorrectionCancelSchema, auditImmediateCorrectionCompleteSchema, auditImmediateCorrectionCreateSchema, auditImmediateCorrectionStartSchema, auditImmediateCorrectionUpdateSchema, auditRootCauseAnalysisCreateSchema, auditRootCauseAnalysisStatusChangeSchema, auditRootCauseAnalysisUpdateSchema, auditRootCauseCreateSchema, auditRootCauseFiveWhyStepCreateSchema, auditRootCauseFiveWhyStepUpdateSchema, auditRootCauseStatusChangeSchema, auditRootCauseUpdateSchema } from './validation.js'
import { processIndicatorCreateSchema, processIndicatorUpdateSchema } from './validation.js'
import { auditEfficacyCriterionResultUpdateSchema, auditEfficacyEvaluationCreateSchema, auditEfficacyEvaluationProgressCreateSchema, auditEfficacyEvaluationStatusChangeSchema, auditEfficacyEvaluationUpdateSchema, auditEfficacyEvidenceFileLinkSchema, auditEfficacyEvidenceLinkSchema } from './validation.js'
import { procedureIndicatorCreateSchema, procedureIndicatorUpdateSchema, procedureStepSchema } from './validation.js'
import { actionItemCreateSchema, actionItemUpdateSchema, actionPlanCreateSchema, actionPlanUpdateSchema, aiAnalysisSchema, auditActionProgressCreateSchema, auditChecklistAIGenerationRequestSchema, auditChecklistCreateSchema, auditChecklistItemCreateSchema, auditChecklistItemUpdateSchema, auditChecklistUpdateSchema, auditCorrectiveActionCreateSchema, auditCorrectiveActionStatusChangeSchema, auditCorrectiveActionUpdateSchema, auditCreateSchema, auditEvidenceCreateSchema, auditEvidenceUpdateSchema, auditFindingCreateSchema, auditFindingStatusChangeSchema, auditFindingUpdateSchema, auditHistoryQuerySchema, auditQuerySchema, auditRelationsUpdateSchema, auditStatusChangeSchema, auditUpdateSchema, checkyMessageCreateSchema, checkySessionCreateSchema, checkySuggestionDecisionSchema, companyCreateSchema, companyQuerySchema, companyUpdateSchema, crossAnalyzeSchema, crossAnalysisSchema, crossCreateSchema, crossTypeFor, crossUpdateSchema, crossWeightingSchema, diagnosticCreateSchema, diagnosticUpdateSchema, idReference, kpiCatalogQuerySchema, kpiCreateSchema, kpiQuerySchema, kpiUpdateSchema, loginSchema, mitigationActivityCreateSchema, processCreateSchema, processQuerySchema, processUpdateSchema, procedureCreateSchema, procedureHistoryQuerySchema, procedureQuerySchema, procedureStatusChangeSchema, procedureUpdateSchema, recommendationUpdateSchema, riskApprovalDecisionSchema, riskApprovalQuerySchema, riskAuditQuerySchema, riskControlCreateSchema, riskControlUpdateSchema, riskCreateSchema, riskEvidenceCreateSchema, riskEvidenceUpdateSchema, riskUpdateSchema, sipocItemCreateSchema, sipocItemUpdateSchema, sipocKindSchema, strategyTasksCreateSchema, strategyWeightingSchema, swotItemCreateSchema, swotItemUpdateSchema, ticketAssignmentApprovalCancelSchema, ticketAssignmentApprovalDecisionSchema, ticketAssignmentApprovalQuerySchema, ticketCreateSchema, ticketDriveReferenceCreateSchema, ticketHistoryQuerySchema, ticketQuerySchema, ticketUpdateSchema, userCreateSchema, userDeactivateSchema, userReactivateSchema, userUpdateSchema } from './validation.js'

const asyncHandler = (handler: RequestHandler): RequestHandler => (request, response, next) => Promise.resolve(handler(request, response, next)).catch(next)

const runInTransaction = async <T>(client: PrismaClient, operation: (transaction: Prisma.TransactionClient) => Promise<T>): Promise<T> => {
  if (typeof client.$transaction === 'function') return client.$transaction(operation)
  return operation(client as unknown as Prisma.TransactionClient)
}

class UserManagementError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
    this.name = 'UserManagementError'
  }
}

class UserAssignmentError extends Error {
  readonly status: 400 | 403 | 404 | 409

  constructor(status: 400 | 403 | 404 | 409, message: string) {
    super(message)
    this.status = status
    this.name = 'UserAssignmentError'
  }
}

class StrategicObjectiveSuggestionAcceptanceError extends Error {
  readonly status: 400 | 403 | 404 | 409
  readonly details?: Record<string, unknown>

  constructor(status: 400 | 403 | 404 | 409, message: string, details?: Record<string, unknown>) {
    super(message)
    this.status = status
    this.details = details
    this.name = 'StrategicObjectiveSuggestionAcceptanceError'
  }
}

class AuditCheckySuggestionAcceptanceError extends Error {
  readonly status: 400 | 403 | 404 | 409
  readonly details?: Record<string, unknown>

  constructor(status: 400 | 403 | 404 | 409, message: string, details?: Record<string, unknown>) {
    super(message)
    this.status = status
    this.details = details
    this.name = 'AuditCheckySuggestionAcceptanceError'
  }
}

const assertActiveAssignmentUser = async (client: PrismaClient | Prisma.TransactionClient, userId: string, companyId: string, label: string) => {
  if (typeof client.$queryRaw === 'function') await client.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${userId} FOR UPDATE`
  const user = await client.user.findUnique({ where: { id: userId }, select: { id: true, companyId: true, isActive: true } })
  if (!user) throw new UserAssignmentError(400, `${label} user not found`)
  if (user.companyId !== companyId) throw new UserAssignmentError(403, `You can only assign a ${label.toLowerCase()} from your own company`)
  if (user.isActive === false) throw new UserAssignmentError(409, `${label} user is inactive`)
  return user
}

type ManagedUser = { id: string; role: Role; companyId: string | null; isActive: boolean }

const lockUserAndCompanies = async (tx: Prisma.TransactionClient, userId: string, ...companyIds: Array<string | null>) => {
  if (typeof tx.$queryRaw !== 'function') return
  await lockUserForUpdate(tx, userId)
  for (const companyId of [...new Set(companyIds.filter((id): id is string => Boolean(id)))].sort()) {
    await tx.$queryRaw`SELECT "id" FROM "Company" WHERE "id" = ${companyId} FOR UPDATE`
  }
}

const lockUsersAndCompanies = async (tx: Prisma.TransactionClient, userIds: string[], companyIds: Array<string | null>) => {
  if (typeof tx.$queryRaw !== 'function') return
  for (const userId of [...new Set(userIds)].sort()) await lockUserForUpdate(tx, userId)
  for (const companyId of [...new Set(companyIds.filter((id): id is string => Boolean(id)))].sort()) {
    await tx.$queryRaw`SELECT "id" FROM "Company" WHERE "id" = ${companyId} FOR UPDATE`
  }
}

const lockRiskForUpdate = async (tx: Prisma.TransactionClient, riskId: string): Promise<void> => {
  if (typeof tx.$queryRaw !== 'function') return
  await tx.$queryRaw`SELECT "id" FROM "Risk" WHERE "id" = ${riskId} FOR UPDATE`
}

const lockRiskApprovalForUpdate = async (tx: Prisma.TransactionClient, approvalId: string): Promise<void> => {
  if (typeof tx.$queryRaw !== 'function') return
  await tx.$queryRaw`SELECT "id" FROM "RiskApproval" WHERE "id" = ${approvalId} FOR UPDATE`
}

const lockProcessForUpdate = async (tx: Prisma.TransactionClient, processId: string): Promise<void> => {
  if (typeof tx.$queryRaw !== 'function') return
  await tx.$queryRaw`SELECT "id" FROM "Process" WHERE "id" = ${processId} FOR UPDATE`
}

const lockRiskReviewRowsForUpdate = async (tx: Prisma.TransactionClient, riskId: string): Promise<void> => {
  if (typeof tx.$queryRaw !== 'function') return
  await tx.$queryRaw`SELECT "id" FROM "RiskControl" WHERE "riskId" = ${riskId} ORDER BY "id" FOR UPDATE`
  await tx.$queryRaw`SELECT "id" FROM "RiskEvidence" WHERE "riskId" = ${riskId} ORDER BY "id" FOR UPDATE`
}

const ensureActiveCompanyAdminRemains = async (tx: Prisma.TransactionClient, target: ManagedUser, nextRole: Role, nextCompanyId: string | null, nextIsActive: boolean) => {
  if (target.role !== Role.COMPANY_ADMIN || !target.isActive || (nextRole === Role.COMPANY_ADMIN && nextCompanyId === target.companyId && nextIsActive)) return
  if (!target.companyId) return
  const remaining = await tx.user.count({ where: { companyId: target.companyId, role: Role.COMPANY_ADMIN, isActive: true, NOT: { id: target.id } } })
  if (remaining === 0) throw new UserManagementError(409, 'The company must retain at least one active company admin')
}

const assertUserStatusScope = (request: Request, target: ManagedUser) => {
  if (request.user?.role === Role.COMPANY_ADMIN && (target.companyId !== request.user.companyId || target.role !== Role.COMPANY_USER)) {
    throw new UserManagementError(404, 'User not found')
  }
}

const ticketAssignmentApprovalErrorResponse = (response: Response, error: unknown): boolean => {
  if (!(error instanceof TicketAssignmentApprovalError)) return false
  response.status(error.status).json({ error: error.message })
  return true
}

const DUMMY_PASSWORD_HASH = '$2b$12$UjBgyzK627Qyclju5Vdtne3rVrXxGDHxvGqnZahRh5D9geupYld9y'

type GoogleDriveOAuthCallbackStage = 'EXCHANGE_CODE' | 'VALIDATE_REFRESH_TOKEN' | 'IDENTITY' | 'ENSURE_ROOT_FOLDER' | 'ENCRYPT_REFRESH_TOKEN' | 'PERSIST_CONNECTION'

const normalizeOAuthDiagnosticCode = (code: string): string => {
  const normalized = code.trim().replace(/([a-z])([A-Z])/g, '$1_$2').replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '').toUpperCase()
  return normalized.slice(0, 80) || 'UNKNOWN_ERROR'
}

const googleDriveOAuthFailureDetails = (error: unknown, stage: GoogleDriveOAuthCallbackStage, correlationId: string) => {
  if (error instanceof GoogleDriveError) {
    return {
      correlationId,
      stage,
      errorCode: normalizeOAuthDiagnosticCode(error.code ?? (error.status === null ? 'GOOGLE_DRIVE_ERROR' : `HTTP_${error.status}`)),
      ...(error.status === null ? {} : { googleStatus: error.status }),
    }
  }
  const isPrismaError = error instanceof Error && error.name.startsWith('PrismaClient')
  const prismaCode = error instanceof Prisma.PrismaClientKnownRequestError ? error.code : null
  if (isPrismaError) {
    return {
      correlationId,
      stage,
      errorCode: normalizeOAuthDiagnosticCode(prismaCode ? `PRISMA_${prismaCode}` : 'PRISMA_ERROR'),
      ...(prismaCode ? { prismaCode } : {}),
    }
  }
  return { correlationId, stage, errorCode: 'INTERNAL_ERROR' }
}

type GoogleDriveFlowStage =
  | 'DECRYPT_REFRESH_TOKEN'
  | 'VERIFY_CONFIGURED_ROOT'
  | 'VERIFY_CONNECTION_ROOT'
  | 'LOAD_COMPANY'
  | 'VERIFY_COMPANY_FOLDER'
  | 'ENSURE_COMPANY_FOLDER'
  | 'ISSUE_PICKER_ACCESS_TOKEN'
  | 'FETCH_FILE_METADATA'
  | 'VERIFY_FILE_ANCESTRY'

const googleDriveErrorFields = (error: unknown): { googleStatus: number | null; googleCode: string | null } =>
  error instanceof GoogleDriveError ? { googleStatus: error.status, googleCode: error.code } : { googleStatus: null, googleCode: null }

/**
 * Diagnóstico del flujo de carpetas de evidencia: solo etapa, estado HTTP, código de error de
 * Google y correlación. Nunca registra tokens, códigos OAuth, identificadores de carpeta ni
 * mensajes crudos de Google.
 */
const logGoogleDriveFlowFailure = (details: { correlationId: string; stage: GoogleDriveFlowStage; reason?: string; source?: 'configured' | 'connection'; googleStatus?: number | null; googleCode?: string | null }) => {
  console.warn('[google-drive/folder-flow]', {
    correlationId: details.correlationId,
    stage: details.stage,
    ...(details.reason ? { reason: details.reason } : {}),
    ...(details.source ? { source: details.source } : {}),
    ...(details.googleStatus !== undefined ? { googleStatus: details.googleStatus } : {}),
    ...(details.googleCode !== undefined ? { googleCode: details.googleCode } : {}),
  })
}

/**
 * Éxito del flujo de carpetas, con la misma información segura que el diagnóstico de fallo
 * (etapa, fuente, estado y correlación): permite confirmar en los logs qué raíz quedó activa
 * después del fallback sin exponer identificadores de carpeta ni tokens.
 */
const logGoogleDriveFlowSuccess = (details: { correlationId: string; stage: GoogleDriveFlowStage; source: 'configured' | 'connection'; googleStatus: number | null }) => {
  console.info('[google-drive/folder-flow]', {
    correlationId: details.correlationId,
    stage: details.stage,
    reason: 'OK',
    source: details.source,
    googleStatus: details.googleStatus,
  })
}

const userInclude = { createdBy: { select: { id: true, name: true, email: true, companyId: true, isActive: true } }, assignedTo: { select: { id: true, name: true, email: true, companyId: true, isActive: true } } } as const
const companyInclude = { users: { where: { role: Role.COMPANY_ADMIN }, select: { id: true, name: true, email: true, role: true, companyId: true }, take: 1 } } as const
const companyView = (company: Prisma.CompanyGetPayload<{ include: typeof companyInclude }>) => ({ id: company.id, name: company.name, identification: company.identification, industry: company.industry, description: company.description, descriptionText: richTextToPlainText(company.description), admin: company.users[0] ?? null, createdAt: company.createdAt, updatedAt: company.updatedAt })
const diagnosticInclude = { company: { select: { id: true, name: true } }, createdBy: { select: { id: true, name: true, email: true } }, swotAnalysis: { include: { items: { orderBy: { createdAt: 'asc' } } } } } as const
const diagnosticView = (diagnostic: Prisma.QualityDiagnosticGetPayload<{ include: typeof diagnosticInclude }>) => diagnostic
const swotItemAccessInclude = { swot: { include: { diagnostic: { select: { companyId: true, company: { select: { id: true } } } } } } } as const
const swotItemView = (item: Prisma.SWOTItemGetPayload<{ include: typeof swotItemAccessInclude }>) => ({ id: item.id, swotId: item.swotId, type: item.type, description: item.description, createdAt: item.createdAt })
type StoredAIAnalysis = { id: string; diagnosticId: string; executiveSummary: string; diagnosis: string; keyFindings: unknown; foStrategies: unknown; doStrategies: unknown; faStrategies: unknown; daStrategies: unknown; priorityRisks: unknown; priorityOpportunities: unknown; recommendations: unknown; swotFingerprint: string | null; createdAt: Date; updatedAt: Date }

/**
 * Huella de la matriz DOFA que se usó para escribir una lectura estratégica.
 *
 * Los timestamps de `SWOTItem` no sirven para esto: no hay `updatedAt` y, aunque lo hubiera, editar un
 * factor y volverlo a dejar como estaba dejaría el mismo rastro. Lo que se compara es el contenido,
 * así que cualquier edición, alta o borrado de un factor produce una huella distinta. Va ordenada por
 * id para que la huella dependa de qué factores hay, no del orden en que se listaron.
 */
export const swotFingerprint = (items: Array<{ id: string; type: string; description: string }>): string =>
  createHash('sha256').update(items.map((item) => `${item.id}\u0000${item.type}\u0000${item.description.trim()}`).sort().join('\u0001')).digest('hex')

/**
 * Lectura estratégica tal como la consume la app.
 *
 * Añade dos cosas sobre la fila guardada. `stale` dice si esta lectura se escribió con una matriz
 * distinta de la que hay ahora: es la diferencia entre "esto es lo que concluyó la IA" y "esto
 * describe una matriz que el usuario ya cambió". Y cada inferencia lleva su evidencia ya resuelta
 * contra la matriz actual, porque un id suelto no le dice nada a quien no conoce la DOFA: lo que se lee
 * es "Debilidad: Falta de documentación". Los ids que no resuelven no se inventan ni se muestran, se
 * descartan, igual que hace Checky con sus referencias.
 */
const aiAnalysisView = (
  analysis: StoredAIAnalysis,
  items: Array<{ id: string; type: string; description: string }>,
  currentFingerprint: string,
) => {
  const itemById = new Map(items.map((item) => [item.id, item]))
  const parsed = aiAnalysisSchema.parse({ executiveSummary: analysis.executiveSummary, diagnosis: analysis.diagnosis, keyFindings: analysis.keyFindings, foStrategies: analysis.foStrategies, doStrategies: analysis.doStrategies, faStrategies: analysis.faStrategies, daStrategies: analysis.daStrategies, priorityRisks: analysis.priorityRisks, priorityOpportunities: analysis.priorityOpportunities, recommendations: analysis.recommendations })
  const sanitized = sanitizeAIAnalysisResult(parsed, items)
  return {
    id: analysis.id,
    diagnosticId: analysis.diagnosticId,
    ...sanitized,
    keyFindings: sanitized.keyFindings.map((finding) => {
      // Lo que se cita tiene que existir en la matriz. Un id que ya no resuelve porque el factor se
      // borró se cae, y con él cae la etiqueta: es preferible no tener evidencia a tener una que
      // apunte a nada.
      const cited = [...new Set(finding.evidenceIds)].flatMap((id) => {
        const item = itemById.get(id)
        return item ? [{ id: item.id, type: item.type, description: item.description }] : []
      })
      return { ...finding, evidenceIds: cited.map((item) => item.id), evidence: cited.map(({ type, description }) => ({ type, description })) }
    }),
    stale: analysis.swotFingerprint !== currentFingerprint,
    createdAt: analysis.createdAt,
    updatedAt: analysis.updatedAt,
  }
}
const recommendationView = (recommendation: { id: string; diagnosticId: string; title: string; description: string; priority: string; expectedImpact: string; suggestedAction: string; status: string; createdAt: Date; updatedAt: Date }) => recommendation
const sanitizedRecommendationView = (recommendation: Parameters<typeof recommendationView>[0], items: readonly SwotTextItem[]) => ({
  ...recommendationView(recommendation),
  title: sanitizeTextWithSwotItems(recommendation.title, items),
  description: sanitizeTextWithSwotItems(recommendation.description, items),
  expectedImpact: sanitizeTextWithSwotItems(recommendation.expectedImpact, items),
  suggestedAction: sanitizeTextWithSwotItems(recommendation.suggestedAction, items),
})
const actionItemInclude = { recommendation: { select: { id: true, title: true, priority: true, status: true } }, responsible: { select: { id: true, name: true, email: true, isActive: true } }, ticket: { select: { id: true } } } as const
const actionItemView = (item: Prisma.ActionItemGetPayload<{ include: typeof actionItemInclude }>) => item
const actionPlanInclude = { createdBy: { select: { id: true, name: true, email: true } }, items: { include: actionItemInclude, orderBy: { createdAt: 'asc' as const } } } as const
const actionPlanView = (plan: Prisma.ActionPlanGetPayload<{ include: typeof actionPlanInclude }>) => plan

const kpiInclude = {
  process: { select: { id: true, companyId: true, name: true, code: true } },
  reportResponsible: { select: { id: true, name: true, isActive: true } },
  monitorResponsible: { select: { id: true, name: true, isActive: true } },
} as const
const kpiView = (kpi: Prisma.KpiGetPayload<{ include: typeof kpiInclude }>) => ({
  id: kpi.id,
  processId: kpi.processId,
  companyId: kpi.process.companyId,
  name: kpi.name,
  description: kpi.description,
  frequency: kpi.frequency,
  target: kpi.target,
  formula: kpi.formula,
  dataSource: kpi.dataSource,
  unit: kpi.unit,
  reportResponsible: kpi.reportResponsible,
  monitorResponsible: kpi.monitorResponsible,
  greenThreshold: kpi.greenThreshold,
  yellowThreshold: kpi.yellowThreshold,
  redThreshold: kpi.redThreshold,
  createdAt: kpi.createdAt,
  updatedAt: kpi.updatedAt,
})

const processIndicatorInclude = {
  reportResponsible: { select: { id: true, name: true, isActive: true } },
  monitorResponsible: { select: { id: true, name: true, isActive: true } },
} as const
type ProcessIndicatorWithInclude = Prisma.ProcessIndicatorGetPayload<{ include: typeof processIndicatorInclude }>
const processIndicatorView = (indicator: ProcessIndicatorWithInclude) => ({
  id: indicator.id,
  processId: indicator.processId,
  name: indicator.name,
  description: indicator.description,
  frequency: indicator.frequency,
  target: indicator.target,
  formula: indicator.formula,
  dataSource: indicator.dataSource,
  unit: indicator.unit,
  reportResponsible: indicator.reportResponsible,
  monitorResponsible: indicator.monitorResponsible,
  greenThreshold: indicator.greenThreshold,
  yellowThreshold: indicator.yellowThreshold,
  redThreshold: indicator.redThreshold,
  baselineValue: indicator.baselineValue,
  measurementMethod: indicator.measurementMethod,
  deadline: indicator.deadline,
  createdAt: indicator.createdAt,
  updatedAt: indicator.updatedAt,
})

const strategicObjectiveInclude = {
  createdBy: { select: { id: true, name: true, email: true } },
  indicators: {
    include: {
      reportResponsible: { select: { id: true, name: true, email: true, isActive: true } },
      monitorResponsible: { select: { id: true, name: true, email: true, isActive: true } },
    },
    orderBy: { createdAt: 'asc' as const },
  },
  strategyLinks: {
    include: { linkedBy: { select: { id: true, name: true, email: true } } },
    orderBy: { linkedAt: 'asc' as const },
  },
} as const
type StrategicObjectiveWithInclude = Prisma.StrategicObjectiveGetPayload<{ include: typeof strategicObjectiveInclude }>
const strategicObjectiveView = (objective: StrategicObjectiveWithInclude) => ({
  id: objective.id,
  diagnosticId: objective.diagnosticId,
  title: objective.title,
  statement: objective.statement,
  specificCriteria: objective.specificCriteria,
  measurableCriteria: objective.measurableCriteria,
  achievableCriteria: objective.achievableCriteria,
  relevantCriteria: objective.relevantCriteria,
  timeBoundCriteria: objective.timeBoundCriteria,
  status: objective.status,
  origin: objective.origin,
  createdBy: objective.createdBy,
  indicators: objective.indicators.map((indicator) => ({
    id: indicator.id,
    objectiveId: indicator.objectiveId,
    name: indicator.name,
    description: indicator.description,
    frequency: indicator.frequency,
    formula: indicator.formula,
    dataSource: indicator.dataSource,
    unit: indicator.unit,
    reportResponsibleId: indicator.reportResponsibleId,
    monitorResponsibleId: indicator.monitorResponsibleId,
    reportResponsible: indicator.reportResponsible,
    monitorResponsible: indicator.monitorResponsible,
    greenThreshold: indicator.greenThreshold,
    yellowThreshold: indicator.yellowThreshold,
    redThreshold: indicator.redThreshold,
    baselineValue: indicator.baselineValue,
    targetValue: indicator.targetValue,
    measurementMethod: indicator.measurementMethod,
    deadline: indicator.deadline,
    createdAt: indicator.createdAt,
    updatedAt: indicator.updatedAt,
  })),
  // Keep the first item for older clients while new clients use the full list.
  indicator: objective.indicators[0] ? {
    id: objective.indicators[0].id,
    objectiveId: objective.indicators[0].objectiveId,
    name: objective.indicators[0].name,
    description: objective.indicators[0].description,
    frequency: objective.indicators[0].frequency,
    formula: objective.indicators[0].formula,
    dataSource: objective.indicators[0].dataSource,
    unit: objective.indicators[0].unit,
    reportResponsibleId: objective.indicators[0].reportResponsibleId,
    monitorResponsibleId: objective.indicators[0].monitorResponsibleId,
    reportResponsible: objective.indicators[0].reportResponsible,
    monitorResponsible: objective.indicators[0].monitorResponsible,
    greenThreshold: objective.indicators[0].greenThreshold,
    yellowThreshold: objective.indicators[0].yellowThreshold,
    redThreshold: objective.indicators[0].redThreshold,
    baselineValue: objective.indicators[0].baselineValue,
    targetValue: objective.indicators[0].targetValue,
    measurementMethod: objective.indicators[0].measurementMethod,
    deadline: objective.indicators[0].deadline,
    createdAt: objective.indicators[0].createdAt,
    updatedAt: objective.indicators[0].updatedAt,
  } : null,
  strategies: objective.strategyLinks,
  createdAt: objective.createdAt,
  updatedAt: objective.updatedAt,
})
const strategicObjectiveSuggestionInclude = {
  requestedBy: { select: { id: true, name: true, email: true } },
} as const
type StrategicObjectiveSuggestionWithInclude = Prisma.StrategicObjectiveSuggestionGetPayload<{ include: typeof strategicObjectiveSuggestionInclude }>
const strategicObjectiveSuggestionView = (suggestion: StrategicObjectiveSuggestionWithInclude) => ({
  id: suggestion.id,
  diagnosticId: suggestion.diagnosticId,
  requestedBy: suggestion.requestedBy,
  originalPayload: suggestion.originalPayload,
  editablePayload: suggestion.editablePayload,
  strategyRefs: suggestion.strategyRefs,
  dedupeKey: suggestion.dedupeKey,
  status: suggestion.status,
  decisionNote: suggestion.decisionNote,
  acceptedObjectiveId: suggestion.acceptedObjectiveId,
  decidedAt: suggestion.decidedAt,
  createdAt: suggestion.createdAt,
  updatedAt: suggestion.updatedAt,
})
const strategicObjectiveHistoryInclude = { actor: { select: { id: true, name: true } } } as const
type StrategicObjectiveHistoryWithActor = Prisma.StrategicObjectiveHistoryGetPayload<{ include: typeof strategicObjectiveHistoryInclude }>
const strategicObjectiveHistoryView = (event: StrategicObjectiveHistoryWithActor) => ({
  id: event.id,
  objectiveId: event.objectiveId,
  eventType: event.eventType,
  summary: event.summary,
  actorId: event.actorId,
  actor: event.actor,
  actorName: event.actorName,
  actorEmail: event.actorEmail,
  occurredAt: event.occurredAt,
  changes: Array.isArray(event.changes) ? event.changes : [],
  metadata: riskAuditMetadataView(event.metadata),
})
const ticketInclude = {
  ...userInclude,
  actionItem: {
    select: {
      id: true,
      responsibleId: true,
      actionPlan: { select: { id: true, title: true, strategySource: true, strategySourceRef: true, strategyTitle: true, strategyDescription: true } },
    },
  },
  // Como RiskApproval.ticketId es único, un ticket pertenece a como mucho un ciclo de aprobación
  // (la lista tiene 0 o 1 elementos) y sirve de referencia navegable al riesgo de origen.
  riskApprovals: { select: { id: true, riskId: true, risk: { select: { id: true, code: true, name: true, processId: true } } } },
  auditCorrectiveAction: { select: { id: true, title: true, findingId: true, finding: { select: { id: true, title: true, auditId: true } } } },
} as const
const ticketView = (ticket: Prisma.TicketGetPayload<{ include: typeof ticketInclude }>) => ticket
// Vista de una evidencia PDF de ticket. No expone storedName (el nombre en disco es interno del
// servidor y no aporta nada al cliente), y trae el ticket y el subidor para poder mostrar la
// evidencia también desde la lista por plan de mitigación.
const evidenceInclude = {
  uploadedBy: { select: { id: true, name: true } },
  ticket: { select: { id: true, title: true } },
} as const
const evidenceView = (evidence: Prisma.TicketEvidenceFileGetPayload<{ include: typeof evidenceInclude }>) => ({
  id: evidence.id,
  ticketId: evidence.ticketId,
  filename: evidence.filename,
  mimeType: evidence.mimeType,
  size: evidence.size,
  createdAt: evidence.createdAt,
  uploadedBy: evidence.uploadedBy,
  ticket: evidence.ticket,
})
const driveReferenceInclude = { createdBy: { select: { id: true, name: true } } } as const
const driveReferenceView = (reference: Prisma.TicketDriveReferenceGetPayload<{ include: typeof driveReferenceInclude }>) => ({
  id: reference.id,
  ticketId: reference.ticketId,
  driveFileId: reference.driveFileId,
  filename: reference.filename,
  mimeType: reference.mimeType,
  size: reference.size,
  driveUrl: reference.driveUrl,
  createdAt: reference.createdAt,
  updatedAt: reference.updatedAt,
  createdBy: reference.createdBy,
})
const MAX_TICKET_DRIVE_REFERENCE_BYTES = 10 * 1024 * 1024
const crossInclude = { factor1: true, factor2: true } as const
const crossFactorView = (item: { id: string; swotId: string; type: string; description: string; createdAt: Date }) => ({ id: item.id, swotId: item.swotId, type: item.type, description: item.description, createdAt: item.createdAt })
const crossView = (cross: Prisma.StrategicCrossGetPayload<{ include: typeof crossInclude }>) => ({
  id: cross.id,
  diagnosticId: cross.diagnosticId,
  crossType: cross.crossType,
  origin: cross.origin,
  factor1: crossFactorView(cross.factor1),
  factor2: crossFactorView(cross.factor2),
  strategy: cross.strategy === null ? null : sanitizeTextWithSwotItems(cross.strategy, [cross.factor1, cross.factor2]),
  strategyStatus: cross.strategyStatus,
  aiAnalysis: (() => {
    const parsed = cross.aiAnalysis ? crossAnalysisSchema.safeParse(cross.aiAnalysis) : null
    if (!parsed?.success) return null
    return sanitizeCrossAnalysis(parsed.data, [cross.factor1, cross.factor2])
  })(),
  priority: cross.priority,
  createdById: cross.createdById,
  createdAt: cross.createdAt,
  updatedAt: cross.updatedAt,
})

const weightingView = (weighting: { id: string; crossId: string; impactoEstrategico: string; viabilidad: string; urgencia: string; sinergiaInterna: string; impactoReputacional: string; weightedScore: number; createdById: string; createdAt: Date; updatedAt: Date }) => ({
  id: weighting.id,
  crossId: weighting.crossId,
  impactoEstrategico: weighting.impactoEstrategico,
  viabilidad: weighting.viabilidad,
  urgencia: weighting.urgencia,
  sinergiaInterna: weighting.sinergiaInterna,
  impactoReputacional: weighting.impactoReputacional,
  weightedScore: weighting.weightedScore,
  createdById: weighting.createdById,
  createdAt: weighting.createdAt,
  updatedAt: weighting.updatedAt,
})

/**
 * Relación que necesita Checky para leer cruces, sus dos factores y su ponderación en una sola
 * consulta. No añade ningún campo a la respuesta de la ruta de cruces: solo sirve al contexto.
 */
type CheckyCrossInclude = { factor1: true; factor2: true; weighting: true }

/**
 * Traduce las filas de strategicCross con su ponderación incluida al shape que consume Checky.
 * Solo se lee lo que ya está en la BD: weightedScore se copia sin tocarlo y weightingBand se
 * deduce de ese número con los mismos rangos que ve el usuario en pantalla.
 */
const checkyWeightingsFromCrosses = (crosses: Array<Prisma.StrategicCrossGetPayload<{ include: CheckyCrossInclude }>>): CheckyWeighting[] => {
  const factorRef = (factor: { id: string; type: string; description: string }) => ({ id: factor.id, type: factor.type, description: factor.description })
  return crosses.flatMap((cross) => {
    if (!cross.weighting) return []
    return [{
      crossId: cross.id,
      crossType: cross.crossType,
      origin: cross.origin,
      strategy: cross.strategy,
      weightedScore: cross.weighting.weightedScore,
      weightingBand: resolveWeightingBand(cross.weighting.weightedScore),
      criteria: {
        impactoEstrategico: cross.weighting.impactoEstrategico,
        viabilidad: cross.weighting.viabilidad,
        urgencia: cross.weighting.urgencia,
        sinergiaInterna: cross.weighting.sinergiaInterna,
        impactoReputacional: cross.weighting.impactoReputacional,
      },
      factors: [factorRef(cross.factor1), factorRef(cross.factor2)],
    }]
  })
}

const checkySessionView = (session: { id: string; diagnosticId: string; title: string | null; createdById: string; createdAt: Date; updatedAt: Date }) => ({
  id: session.id,
  diagnosticId: session.diagnosticId,
  title: session.title,
  createdById: session.createdById,
  createdAt: session.createdAt,
  updatedAt: session.updatedAt,
})

const checkyResolutionView = (resolution: { id: string; decision: string; note: string | null; reviewedReferences: Prisma.JsonValue; actorId: string; actorName: string; actorEmail: string; createdAt: Date } | null) => resolution ? ({
  id: resolution.id,
  decision: resolution.decision,
  note: resolution.note,
  reviewedReferences: resolution.reviewedReferences,
  actor: { id: resolution.actorId, name: resolution.actorName, email: resolution.actorEmail },
  createdAt: resolution.createdAt,
}) : null

const checkyMessageView = (message: { id: string; sessionId: string; role: string; content: string; category: string | null; basis: string | null; evidenceIds: string[]; insufficientData: boolean; missingInformation: string[]; status: string | null; decisionNote: string | null; suggestedStrategyTitle: string | null; suggestedStrategyDescription: string | null; createdAt: Date; resolutions?: Array<{ id: string; decision: string; note: string | null; reviewedReferences: Prisma.JsonValue; actorId: string; actorName: string; actorEmail: string; createdAt: Date }> }, swotItems: readonly SwotTextItem[] = []) => ({
  id: message.id,
  sessionId: message.sessionId,
  role: message.role,
  content: message.role === 'CHECKY' ? sanitizeTextWithSwotItems(message.content, swotItems) : message.content,
  category: message.category,
  basis: message.basis,
  evidenceIds: message.evidenceIds ?? [],
  insufficientData: message.insufficientData,
  missingInformation: (message.missingInformation ?? []).map((text) => sanitizeTextWithSwotItems(text, swotItems)),
  status: message.status,
  decisionNote: message.decisionNote,
  suggestedStrategyTitle: message.suggestedStrategyTitle == null ? null : sanitizeTextWithSwotItems(message.suggestedStrategyTitle, swotItems),
  suggestedStrategyDescription: message.suggestedStrategyDescription == null ? null : sanitizeTextWithSwotItems(message.suggestedStrategyDescription, swotItems),
  resolution: checkyResolutionView(message.resolutions?.[0] ?? null),
  createdAt: message.createdAt,
})

const checkyMessageWithLatestResolution = {
  resolutions: {
    orderBy: { createdAt: 'desc' as const },
    take: 1,
  },
} as const

/**
 * Traduce la lista consolidada de estrategias al shape que consume Checky. Es la misma lectura que
 * usa GET /diagnostics/:id/strategies, así que Checky ve exactamente la priorización que el usuario
 * tiene en pantalla: las tres fuentes, con su ponderado y su banda ya guardados, y en null cuando
 * todavía no están valoradas.
 *
 * factorIds solo lleva ids reales del diagnóstico, y son los únicos que el contrato admite como
 * evidencia junto a crossId. Una estrategia de IA no tiene cruces ni factores, y por eso llega con
 * las dos en null: Checky puede leer sus números, pero no tiene ningún id que citar sobre ella.
 */
const checkyStrategiesFrom = (strategies: StrategyForPrioritization[]): CheckyConsolidatedStrategy[] =>
  strategies.map((strategy) => ({
    strategyRef: strategy.id,
    source: strategy.source,
    title: strategy.title,
    description: strategy.description,
    crossId: strategy.crossId,
    crossType: strategy.crossType,
    origin: strategy.origin,
    factorIds: [strategy.factor1?.id, strategy.factor2?.id].filter((id): id is string => typeof id === 'string'),
    weightedScore: strategy.weightedScore,
    weightingBand: strategy.weightingBand,
    criteria: strategy.weighting
      ? {
          impactoEstrategico: strategy.weighting.impactoEstrategico,
          viabilidad: strategy.weighting.viabilidad,
          urgencia: strategy.weighting.urgencia,
          sinergiaInterna: strategy.weighting.sinergiaInterna,
          impactoReputacional: strategy.weighting.impactoReputacional,
        }
      : null,
  }))

const buildCheckyContext = async (db: PrismaClient, diagnostic: { id: string; title: string; description: string; status: string }, question: string): Promise<CheckyContext> => {
  const stored = await db.qualityDiagnostic.findUnique({ where: { id: diagnostic.id }, include: { swotAnalysis: { include: { items: { orderBy: { createdAt: 'asc' } } } } } })
  const items = stored?.swotAnalysis?.items ?? []
  // Los factores y las ponderaciones entran por la misma consulta que los cruces, así que el
  // alcance multiempresa es el mismo where diagnosticId que ya autoriza la ruta: no hay forma de
  // traer la ponderación de un cruce ajeno. weightedScore se copia tal cual, sin recalcularlo.
  // loadDiagnosticStrategies reutiliza la consolidación de la priorización, acotada al mismo
  // diagnóstico, para que Checky y la pantalla no puedan ver dos listas distintas.
  const [crosses, analysis, recommendations, strategies] = await Promise.all([
    db.strategicCross.findMany({ where: { diagnosticId: diagnostic.id }, orderBy: { updatedAt: 'desc' }, include: { factor1: true, factor2: true, weighting: true } }),
    db.aIAnalysis.findUnique({ where: { diagnosticId: diagnostic.id } }),
    db.recommendation.findMany({ where: { diagnosticId: diagnostic.id }, select: { title: true, priority: true, status: true } }),
    loadDiagnosticStrategies(db, diagnostic.id),
  ])
  return {
    question,
    diagnostic: { title: diagnostic.title, description: diagnostic.description, status: diagnostic.status },
    swotItems: items.map((item) => ({ id: item.id, type: item.type, description: item.description })),
    crosses: crosses.map((cross) => ({ id: cross.id, crossType: cross.crossType, origin: cross.origin, factor1Id: cross.factor1Id, factor2Id: cross.factor2Id, strategy: cross.strategy })),
    aiAnalysis: analysis
      ? { executiveSummary: analysis.executiveSummary, keyFindings: analysis.keyFindings, priorityRisks: analysis.priorityRisks, priorityOpportunities: analysis.priorityOpportunities }
      : null,
    recommendations: recommendations.map((item) => ({ title: item.title, priority: item.priority, status: item.status })),
    weightings: checkyWeightingsFromCrosses(crosses),
    strategies: checkyStrategiesFrom(strategies),
  }
}

const scopeForUser = (request: Request): Prisma.TicketWhereInput => request.user?.role === Role.SUPERUSER ? {} : { OR: [{ createdBy: { companyId: request.user?.companyId ?? 'none' } }, { assignedTo: { companyId: request.user?.companyId ?? 'none' } }] }

/**
 * La evidencia de la pareja queda escrita siempre con los dos ids de factor resueltos, además de
 * cualquier id citado (el de un cruce, por ejemplo). La tarjeta de Checky pinta la pareja a partir de
 * los factores reales, así que con solo el id del cruce la pantalla no podría mostrar qué DOFA combina.
 * Sirve tanto para la fila recién escrita como para registros antiguos al leerlos.
 */
const withPairedCheckyEvidence = <T extends { evidenceIds: readonly string[] }>(message: T, crosses: readonly CheckyCrossRef[], factors: readonly { id: string; type: string; description?: string | null }[]): T => {
  const expanded = message.evidenceIds.flatMap((id) => {
    const cross = crosses.find((candidate) => candidate.id === id)
    if (!cross) return []
    const first = factors.find((factor) => factor.id === cross.factor1Id)
    const second = factors.find((factor) => factor.id === cross.factor2Id)
    return first && second ? [first.id, second.id] : []
  })
  const evidenceIds = [...message.evidenceIds]
  for (const id of expanded) {
    if (!evidenceIds.includes(id)) evidenceIds.push(id)
  }
  return evidenceIds.length === message.evidenceIds.length ? message : { ...message, evidenceIds } as T
}

/**
 * Gate de persistencia de las sugerencias de Checky: antes de escribir nada se comprueba que cada
 * sugerencia que pretende ser estrategia tenga detrás una pareja DOFA válida entre dos factores
 * reales de este diagnóstico, y se descarta la que no lo tenga. Una pareja que ya existe como
 * StrategicCross no se descarta: se conserva y se escribe relacionada con ese cruce, que es la
 * fuente de verdad, para que la aceptación lo reutilice en vez de crear otro.
 *
 * Los factores se cargan acotados a este diagnóstico con el mismo where que usa la aceptación, así
 * que un id de otra empresa no puede construir una pareja. Los cruces ya vienen del contexto de la
 * misma sesión. Además, la evidencia persistida se deja siempre con los dos ids de factor resueltos.
 */
const usableCheckyFindings = async (db: PrismaClient, diagnosticId: string, findings: CheckyConsultResult['findings'], crosses: readonly CheckyCrossRef[]): Promise<CheckyConsultResult['findings']> => {
  const ids = [...new Set([...findings.flatMap((finding) => finding.evidenceIds), ...crosses.flatMap((cross) => [cross.factor1Id, cross.factor2Id])])]
  const factors = ids.length > 0
    ? await db.sWOTItem.findMany({ where: { id: { in: ids }, swot: { diagnosticId } }, select: { id: true, type: true, description: true } })
    : []
  const usable = filterCheckySuggestions(findings, factors, crosses)
  return usable.map((finding) => {
    const pair: CheckyCrossPair | null = resolveCheckyCrossPair(finding, factors, crosses)
    return pair ? { ...finding, evidenceIds: checkyEvidenceWithPair(finding.evidenceIds, pair) } : finding
  })
}

/**
 * Lectura de la sesión compartida por la consulta y el GET: vuelve a aplicar la regla de la pareja
 * DOFA, así que una sugerencia de estrategia sin pareja válida no se muestra aunque esté guardada,
 * y la evidencia se desdobla en los dos factores de la pareja para que la tarjeta pueda pintarla.
 * El resto de mensajes (el de usuario y la respuesta de Checky) no compite con la matriz, así que se
 * conservan siempre.
 */
const visibleCheckyMessages = <T extends { id: string; role: string; category: string | null; evidenceIds: readonly string[] }>(messages: readonly T[], factors: readonly { id: string; type: string; description: string }[], crosses: readonly CheckyCrossRef[]): T[] => {
  const withEvidence = messages.map((message) => withPairedCheckyEvidence(message, crosses, factors))
  const visibleSuggestionIds = new Set(filterCheckySuggestions(withEvidence.filter((message) => message.role === 'CHECKY' && message.category), factors, crosses).map((message) => message.id))
  return withEvidence.filter((message) => !(message.role === 'CHECKY' && message.category) || visibleSuggestionIds.has(message.id))
}

const canAccessTicket = (request: Request, ticket: { createdBy: { companyId: string | null } | null; assignedTo: { companyId: string | null } | null }) => request.user?.role === Role.SUPERUSER || ticket.createdBy?.companyId === request.user?.companyId || ticket.assignedTo?.companyId === request.user?.companyId
const canOperateAssignedActionItemTicket = (request: Request, ticket: { actionItemId?: string | null; actionItem?: { responsibleId: string | null } | null }) => request.user?.role !== Role.COMPANY_USER || !ticket.actionItemId || ticket.actionItem?.responsibleId === request.user.id
const ticketCompanyId = (ticket: { createdBy: { companyId: string | null } | null; assignedTo: { companyId: string | null } | null }) => ticket.createdBy?.companyId ?? ticket.assignedTo?.companyId ?? null
const canOperateTicketEvidence = (request: Request, ticket: {
  createdBy: { id: string; companyId: string | null } | null
  assignedTo: { id: string; companyId: string | null } | null
  actionItemId?: string | null
  actionItem?: { responsibleId: string | null } | null
}) => {
  if (request.user?.role !== Role.COMPANY_USER) return true
  const userId = request.user.id
  if (ticket.createdBy?.id !== userId && ticket.assignedTo?.id !== userId) return false
  return !ticket.actionItemId || ticket.actionItem?.responsibleId === userId
}
const scopeForCompany = (request: Request): Prisma.CompanyWhereInput => request.user?.role === Role.SUPERUSER ? {} : { id: request.user?.companyId ?? 'none' }
const canAccessCompany = (request: Request, company: { id: string }) => request.user?.role === Role.SUPERUSER || company.id === request.user?.companyId

const processInclude = { company: { select: { id: true } }, responsible: { select: { id: true, name: true, isActive: true } }, indicators: { include: processIndicatorInclude, orderBy: { createdAt: 'asc' as const } }, kpiLinks: { include: { kpi: { include: kpiInclude } }, orderBy: { linkedAt: 'asc' as const } } } as const
const processView = (process: Prisma.ProcessGetPayload<{ include: typeof processInclude }>) => ({
  id: process.id,
  companyId: process.companyId,
  name: process.name,
  code: process.code,
  type: process.type,
  version: process.version,
  frequency: process.frequency,
  organizationalArea: process.organizationalArea,
  supervision: process.supervision,
  executionType: process.executionType,
  objective: process.objective,
  description: process.description,
  status: process.status,
  thirdPartyProvided: process.thirdPartyProvided,
  critical: process.critical,
  affectsAccounting: process.affectsAccounting,
  personalData: process.personalData,
  responsible: process.responsible,
  indicators: Array.isArray(process.indicators) ? process.indicators.map(processIndicatorView) : [],
  kpis: Array.isArray(process.kpiLinks) ? process.kpiLinks.map((link) => kpiView(link.kpi)) : [],
  createdAt: process.createdAt,
  updatedAt: process.updatedAt,
})
const processChangeInclude = { changedBy: { select: { id: true, name: true } } } as const
const processChangeView = (change: Prisma.ProcessChangeGetPayload<{ include: typeof processChangeInclude }>) => ({
  id: change.id,
  processId: change.processId,
  processName: change.processName,
  version: change.version,
  action: change.action,
  changedBy: change.changedBy,
  changedByName: change.changedByName,
  changedByEmail: change.changedByEmail,
  changedAt: change.changedAt,
  changes: Array.isArray(change.changes) ? change.changes : [],
})

const processCodePrefixes: Record<ProcessType, string> = {
  STRATEGIC: 'PRO-EST',
  MISSIONAL: 'PRO-MIS',
  SUPPORT: 'PRO-APO',
}
const processCodePattern = /^PRO-(EST|MIS|APO)-(\d{3,})$/
const processCodeLocks = new Map<string, Promise<void>>()

export const nextProcessCode = (type: ProcessType, codes: readonly (string | null | undefined)[]): string => {
  const prefix = processCodePrefixes[type]
  const typeCode = prefix.slice(4)
  const usedNumbers = new Set(
    codes.flatMap((code) => {
      const match = code?.match(processCodePattern)
      return match?.[1] === typeCode ? [Number(match[2])] : []
    }),
  )
  let nextNumber = 1
  while (usedNumbers.has(nextNumber)) nextNumber += 1
  return `${prefix}-${String(nextNumber).padStart(3, '0')}`
}

const procedureCodePattern = /^PROC-(\d+)$/
const procedureCodeLocks = new Map<string, Promise<void>>()

export const nextProcedureCode = (codes: readonly (string | null | undefined)[]): string => {
  const usedNumbers = codes.flatMap((code) => {
    const match = code?.match(procedureCodePattern)
    return match ? [Number(match[1])] : []
  })
  const nextNumber = usedNumbers.length > 0 ? Math.max(...usedNumbers) + 1 : 1
  return `PROC-${String(nextNumber).padStart(2, '0')}`
}

async function withProcedureCodeLock<T>(companyId: string, work: () => Promise<T>): Promise<T> {
  const previous = procedureCodeLocks.get(companyId) ?? Promise.resolve()
  let release!: () => void
  const current = new Promise<void>((resolve) => { release = resolve })
  procedureCodeLocks.set(companyId, current)
  await previous
  try {
    return await work()
  } finally {
    release()
    if (procedureCodeLocks.get(companyId) === current) procedureCodeLocks.delete(companyId)
  }
}

const processVersionPattern = /^(\d+)(\.\d+)?$/

export const nextProcessVersion = (version: string | null | undefined): string => {
  const current = version?.trim()
  if (!current) return '1.0'
  const match = current.match(processVersionPattern)
  if (!match) return '1.0'
  return `${Number(match[1]) + 1}${match[2] ?? '.0'}`
}

async function withProcessCodeLock<T>(companyId: string, work: () => Promise<T>): Promise<T> {
  const previous = processCodeLocks.get(companyId) ?? Promise.resolve()
  let release!: () => void
  const current = new Promise<void>((resolve) => { release = resolve })
  processCodeLocks.set(companyId, current)
  await previous
  try {
    return await work()
  } finally {
    release()
    if (processCodeLocks.get(companyId) === current) processCodeLocks.delete(companyId)
  }
}

const processChangeFields = [
  'name', 'objective', 'description', 'frequency', 'organizationalArea', 'supervision', 'executionType',
  'status', 'responsibleId', 'thirdPartyProvided', 'critical', 'affectsAccounting', 'personalData',
] as const
const processCreationFields = ['code', 'type', ...processChangeFields] as const
const processChangeLabels: Record<(typeof processCreationFields)[number], string> = {
  code: 'Código',
  type: 'Tipo de proceso',
  name: 'Nombre',
  objective: 'Objetivo',
  description: 'Descripción',
  frequency: 'Frecuencia',
  organizationalArea: 'Área organizacional',
  supervision: 'Supervisión',
  executionType: 'Tipo de ejecución',
  status: 'Estado',
  responsibleId: 'Responsable',
  thirdPartyProvided: 'Provisto por tercero',
  critical: 'Proceso crítico',
  affectsAccounting: 'Afecta contabilidad',
  personalData: 'Datos personales',
}
type ProcessChangeValue = string | boolean | number | null
type ProcessChangeItem = { field: string; label: string; previousValue: ProcessChangeValue; newValue: ProcessChangeValue }
type ProcessChangeActor = { id: string; name: string; email: string }
type ProcessWithInclude = Prisma.ProcessGetPayload<{ include: typeof processInclude }>
type ProcessTransaction = Prisma.TransactionClient | PrismaClient

const processChangeValue = (value: unknown): ProcessChangeValue => {
  if (value === null || value === undefined) return null
  if (typeof value === 'string' || typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value))) return value
  return String(value)
}

const initialProcessChanges = (process: ProcessWithInclude): ProcessChangeItem[] => processCreationFields.map((field) => ({
  field,
  label: processChangeLabels[field],
  previousValue: null,
  newValue: processChangeValue(process[field]),
}))

const updatedProcessChanges = (current: ProcessWithInclude, data: Prisma.ProcessUncheckedUpdateInput): ProcessChangeItem[] => processChangeFields.flatMap((field) => {
  if (data[field] === undefined || current[field] === data[field]) return []
  return [{
    field,
    label: processChangeLabels[field],
    previousValue: processChangeValue(current[field]),
    newValue: processChangeValue(data[field]),
  }]
})

async function createProcessWithCode(db: PrismaClient, actor: ProcessChangeActor, companyId: string, data: Omit<Prisma.ProcessUncheckedCreateInput, 'code'>, operation?: (transaction: Prisma.TransactionClient, process: ProcessWithInclude) => Promise<void>) {
  return withProcessCodeLock(companyId, async () => {
    const create = async (transaction: Prisma.TransactionClient | PrismaClient) => {
      if (typeof data.responsibleId === 'string') await assertActiveAssignmentUser(transaction, data.responsibleId, companyId, 'Responsible')
      if (typeof transaction.$queryRaw === 'function') {
        await transaction.$queryRaw`
          WITH advisory_lock AS MATERIALIZED (
            SELECT pg_advisory_xact_lock(hashtext(${companyId}))
          )
          SELECT true AS locked
          FROM advisory_lock
        `
      }
      const existing = await transaction.process.findMany({ where: { companyId }, select: { code: true } })
      const code = nextProcessCode(data.type, existing.map((process) => process.code))
       const createdProcess = await transaction.process.create({ data: { ...data, companyId, code }, include: processInclude })
       if (operation) await operation(transaction, createdProcess)
       const process = operation
         ? await transaction.process.findUnique({ where: { id: createdProcess.id }, include: processInclude })
         : createdProcess
       if (!process) throw new Error('Process not found after creation')
      await transaction.processChange.create({
        data: {
          processId: process.id,
          processName: process.name,
          version: process.version ?? '1.0',
          action: 'CREATED',
          changedById: actor.id,
          changedByName: actor.name || null,
          changedByEmail: actor.email || null,
          changes: initialProcessChanges(process),
        },
      })
      return process
    }
    return typeof db.$transaction === 'function' ? db.$transaction((transaction) => create(transaction)) : create(db)
  })
}

type ProcessVersionOperation<T> = (transaction: ProcessTransaction) => Promise<{ result: T; changes: ProcessChangeItem[] }>

export async function updateProcessWithVersion<T = undefined>(db: PrismaClient, processId: string, actor: ProcessChangeActor, data: Prisma.ProcessUncheckedUpdateInput, operation?: ProcessVersionOperation<T>): Promise<{ process: ProcessWithInclude; result: T } | null> {
  const update = async (transaction: ProcessTransaction) => {
    if (typeof transaction.$queryRaw === 'function') {
      await transaction.$queryRaw`SELECT "id" FROM "Process" WHERE "id" = ${processId} FOR UPDATE`
    }
    const current = await transaction.process.findUnique({ where: { id: processId }, include: processInclude })
    if (!current) return null
    if (typeof data.responsibleId === 'string') await assertActiveAssignmentUser(transaction, data.responsibleId, current.companyId, 'Responsible')
    const operationResult = operation ? await operation(transaction) : { result: undefined as T, changes: [] }
    const changes = [...updatedProcessChanges(current, data), ...operationResult.changes]
    if (changes.length === 0) return { process: current, result: operationResult.result }
    const version = nextProcessVersion(current.version)
    const process = await transaction.process.update({ where: { id: processId }, data: { ...data, version }, include: processInclude })
    await transaction.processChange.create({
      data: {
        processId: process.id,
        processName: process.name,
        version,
        action: 'UPDATED',
        changedById: actor.id,
        changedByName: actor.name || null,
        changedByEmail: actor.email || null,
        changes,
      },
    })
    return { process, result: operationResult.result }
  }

  return typeof db.$transaction === 'function' ? db.$transaction((transaction) => update(transaction)) : update(db)
}
/** Un proceso solo se lista dentro de su empresa; el súper usuario, que no tiene empresa propia, ve todas. */
const scopeForProcess = (request: Request): Prisma.ProcessWhereInput => request.user?.role === Role.SUPERUSER ? {} : { companyId: request.user?.companyId ?? 'none' }

const procedureIndicatorInclude = {
  reportResponsible: { select: { id: true, name: true, isActive: true } },
  monitorResponsible: { select: { id: true, name: true, isActive: true } },
} as const
type ProcedureIndicatorWithInclude = Prisma.ProcedureIndicatorGetPayload<{ include: typeof procedureIndicatorInclude }>
const procedureIndicatorView = (indicator: ProcedureIndicatorWithInclude) => ({
  id: indicator.id,
  procedureId: indicator.procedureId,
  name: indicator.name,
  description: indicator.description,
  frequency: indicator.frequency,
  target: indicator.target,
  formula: indicator.formula,
  dataSource: indicator.dataSource,
  unit: indicator.unit,
  unitCustom: indicator.unitCustom,
  numerator: indicator.numerator,
  denominator: indicator.denominator,
  reportResponsible: indicator.reportResponsible,
  monitorResponsible: indicator.monitorResponsible,
  greenThreshold: indicator.greenThreshold,
  yellowThreshold: indicator.yellowThreshold,
  redThreshold: indicator.redThreshold,
  baselineValue: indicator.baselineValue,
  measurementMethod: indicator.measurementMethod,
  deadline: indicator.deadline,
  createdAt: indicator.createdAt,
  updatedAt: indicator.updatedAt,
})

const procedureStepInclude = {
  responsibles: {
    orderBy: { userId: 'asc' as const },
    include: { user: { select: { id: true, name: true, isActive: true } } },
  },
} as const
type ProcedureStepWithInclude = Prisma.ProcedureStepGetPayload<{ include: typeof procedureStepInclude }>
const procedureStepView = (step: ProcedureStepWithInclude) => ({
  id: step.id,
  procedureId: step.procedureId,
  position: step.position,
  title: step.title,
  instruction: step.instruction,
  criteria: step.criteria,
  inputs: step.inputs,
  outputs: step.outputs,
  responsibleIds: step.responsibles.map((link) => link.userId),
  responsibles: step.responsibles.map((link) => link.user),
  createdAt: step.createdAt,
  updatedAt: step.updatedAt,
})

const procedureInclude = {
  process: { select: { id: true, companyId: true, name: true, code: true } },
  responsible: { select: { id: true, name: true, isActive: true } },
  steps: { include: procedureStepInclude, orderBy: { position: 'asc' as const } },
  indicators: { include: procedureIndicatorInclude, orderBy: { createdAt: 'asc' as const } },
  kpis: { include: { kpi: { include: kpiInclude } }, orderBy: { linkedAt: 'asc' as const } },
} as const
type ProcedureWithInclude = Prisma.ProcedureGetPayload<{ include: typeof procedureInclude }>
const procedureView = (procedure: ProcedureWithInclude) => ({
  id: procedure.id,
  processId: procedure.processId,
  companyId: procedure.process.companyId,
  code: procedure.code,
  name: procedure.name,
  objective: procedure.objective,
  scope: procedure.scope,
  description: procedure.description,
  responsible: procedure.responsible,
  status: procedure.status,
  version: procedure.version,
  steps: procedure.steps.map(procedureStepView),
  indicators: Array.isArray(procedure.indicators) ? procedure.indicators.map(procedureIndicatorView) : [],
  kpis: Array.isArray(procedure.kpis) ? procedure.kpis.map((link) => kpiView(link.kpi)) : [],
  createdAt: procedure.createdAt,
  updatedAt: procedure.updatedAt,
})

const procedureVersionInclude = { changedBy: { select: { id: true, name: true } } } as const
type ProcedureVersionWithInclude = Prisma.ProcedureVersionGetPayload<{ include: typeof procedureVersionInclude }>
const procedureVersionView = (version: ProcedureVersionWithInclude) => ({
  id: version.id,
  procedureId: version.procedureId,
  version: version.version,
  status: version.status,
  action: version.action,
  changes: Array.isArray(version.changes) ? version.changes : [],
  snapshot: version.snapshot && typeof version.snapshot === 'object' && !Array.isArray(version.snapshot) ? version.snapshot : null,
  changedById: version.changedById,
  changedBy: version.changedBy,
  changedByName: version.changedByName,
  changedByEmail: version.changedByEmail,
  changedAt: version.changedAt,
})

// Máquina de transiciones del flujo documental. Lo aprobado solo cambia abriendo una nueva
// revisión (vuelve a borrador) u obsolétando: nunca se edita su contenido, de modo que la versión
// aprobada queda siempre en el historial y jamás se sobrescribe.
const procedureTransitions: Record<ProcedureStatus, ProcedureStatus[]> = {
  [ProcedureStatus.DRAFT]: [ProcedureStatus.IN_REVIEW, ProcedureStatus.OBSOLETE],
  [ProcedureStatus.IN_REVIEW]: [ProcedureStatus.DRAFT, ProcedureStatus.APPROVED, ProcedureStatus.OBSOLETE],
  [ProcedureStatus.APPROVED]: [ProcedureStatus.DRAFT, ProcedureStatus.OBSOLETE],
  [ProcedureStatus.OBSOLETE]: [ProcedureStatus.DRAFT],
}
const canTransitionProcedure = (from: ProcedureStatus, to: ProcedureStatus): boolean =>
  from !== to && procedureTransitions[from].includes(to)

const procedureChangeFields = ['code', 'name', 'objective', 'scope', 'description', 'responsibleId'] as const
const procedureChangeLabels: Record<(typeof procedureChangeFields)[number], string> = {
  code: 'Código',
  name: 'Nombre',
  objective: 'Objetivo',
  scope: 'Alcance',
  description: 'Descripción',
  responsibleId: 'Responsable',
}
const updatedProcedureChanges = (current: ProcedureWithInclude, data: Prisma.ProcedureUncheckedUpdateInput): ProcessChangeItem[] =>
  procedureChangeFields.flatMap((field) => {
    if (data[field] === undefined || current[field] === data[field]) return []
    return [{
      field,
      label: procedureChangeLabels[field],
      previousValue: processChangeValue(current[field]),
      newValue: processChangeValue(data[field]),
    }]
  })

// Snapshot completo del contenido tras cada hecho: permite reconstruir exactamente la versión que
// se aprobó aunque el registro actual ya haya avanzado de revisión.
const procedureSnapshot = (procedure: ProcedureWithInclude) => ({
  code: procedure.code,
  name: procedure.name,
  objective: procedure.objective,
  scope: procedure.scope,
  description: procedure.description,
  responsibleId: procedure.responsibleId,
  status: procedure.status,
  version: procedure.version,
  steps: procedure.steps.map((step) => ({
    id: step.id,
    position: step.position,
    title: step.title,
    instruction: step.instruction,
    criteria: step.criteria,
    inputs: step.inputs,
    outputs: step.outputs,
    responsibleIds: step.responsibles.map((link) => link.userId),
  })),
  indicators: procedure.indicators.map((indicator) => ({
    id: indicator.id,
    name: indicator.name,
    description: indicator.description,
    frequency: indicator.frequency,
    target: indicator.target,
    formula: indicator.formula,
    dataSource: indicator.dataSource,
    unit: indicator.unit,
    unitCustom: indicator.unitCustom,
    numerator: indicator.numerator,
    denominator: indicator.denominator,
    reportResponsibleId: indicator.reportResponsibleId,
    monitorResponsibleId: indicator.monitorResponsibleId,
    greenThreshold: indicator.greenThreshold,
    yellowThreshold: indicator.yellowThreshold,
    redThreshold: indicator.redThreshold,
    baselineValue: indicator.baselineValue,
    measurementMethod: indicator.measurementMethod,
    deadline: indicator.deadline?.toISOString() ?? null,
  })),
  kpis: procedure.kpis.map(({ kpi }) => ({
    id: kpi.id,
    processId: kpi.processId,
    name: kpi.name,
    description: kpi.description,
    frequency: kpi.frequency,
    target: kpi.target,
    formula: kpi.formula,
    dataSource: kpi.dataSource,
    unit: kpi.unit,
    reportResponsibleId: kpi.reportResponsibleId,
    monitorResponsibleId: kpi.monitorResponsibleId,
    greenThreshold: kpi.greenThreshold,
    yellowThreshold: kpi.yellowThreshold,
    redThreshold: kpi.redThreshold,
  })),
})

// Única vía de escritura del historial y siempre desde el backend con el cliente (db o tx) de la
// operación auditada: no existe endpoint que reciba eventos del cliente (mismo contrato que
// riskAuditWrite y que el historial de cambios de procesos).
const procedureHistoryWrite = (client: ProcessTransaction, data: {
  procedure: { id: string; code: string; version: string; status: ProcedureStatus }
  action: ProcedureHistoryAction
  actor: ProcessChangeActor | null | undefined
  changes?: ProcessChangeItem[]
  snapshot: Record<string, unknown>
}) => client.procedureVersion.create({
  data: {
    procedureId: data.procedure.id,
    version: data.procedure.version,
    status: data.procedure.status,
    action: data.action,
    ...(data.changes && data.changes.length > 0 ? { changes: data.changes as unknown as Prisma.InputJsonValue } : {}),
    snapshot: data.snapshot as unknown as Prisma.InputJsonValue,
    changedById: data.actor?.id ?? null,
    changedByName: data.actor?.name ?? null,
    changedByEmail: data.actor?.email ?? null,
  },
})
type SipocKind = 'suppliers' | 'inputs' | 'processes' | 'outputs' | 'customers'
type SipocRecord = { id: string; processId: string; description: string; createdAt: Date; updatedAt: Date }
type SipocDelegate = {
  findMany: (args: { where: { processId: string }; orderBy: { createdAt: 'asc' } }) => Promise<SipocRecord[]>
  findUnique: (args: { where: { id: string } }) => Promise<SipocRecord | null>
  create: (args: { data: { processId: string; description: string } }) => Promise<SipocRecord>
  update: (args: { where: { id: string }; data: { description: string } }) => Promise<SipocRecord>
  delete: (args: { where: { id: string } }) => Promise<SipocRecord>
}
const sipocItemView = (item: SipocRecord) => ({
  id: item.id,
  processId: item.processId,
  description: item.description,
  createdAt: item.createdAt,
  updatedAt: item.updatedAt,
})
const sipocChangeLabels: Record<SipocKind, string> = {
  suppliers: 'Proveedores SIPOC',
  inputs: 'Entradas SIPOC',
  processes: 'Procesos SIPOC',
  outputs: 'Salidas SIPOC',
  customers: 'Clientes SIPOC',
}
const sipocChange = (kind: SipocKind, previousValue: string | null, newValue: string | null): ProcessChangeItem => ({
  field: `sipoc.${kind}`,
  label: sipocChangeLabels[kind],
  previousValue,
  newValue,
})
const riskInclude = {
  controls: { orderBy: { createdAt: 'asc' as const } },
  evidences: { orderBy: { createdAt: 'asc' as const } },
  riskOwner: { select: { id: true, name: true, isActive: true } },
  mitigationOwner: { select: { id: true, name: true, isActive: true } },
  // Último ciclo de aprobación del riesgo (el más reciente) para pintar su estado en el panel.
  approvals: { orderBy: { createdAt: 'desc' as const }, take: 1, include: { decidedBy: { select: { id: true, name: true } } } },
} as const
// Temporary compatibility value until the NOT NULL BPMN column is removed by a migration.
const legacyBpmnActivityValue = 'No especificada'
const riskView = (risk: Prisma.RiskGetPayload<{ include: typeof riskInclude }>) => {
  // Los mocks de prueba pueden no incluir approvals; el valor real siempre viene del include.
  const latestApproval = Array.isArray(risk.approvals) && risk.approvals.length > 0 ? risk.approvals[0] : null
  return {
    id: risk.id,
    processId: risk.processId,
    name: risk.name,
    description: risk.description,
    riskType: risk.riskType,
    code: risk.code,
    riskOwner: risk.riskOwner,
    acceptanceStatus: risk.acceptanceStatus,
    treatment: risk.treatment,
    mitigationOwner: risk.mitigationOwner,
    mitigationDueDate: risk.mitigationDueDate,
    inherentImpact: risk.inherentImpact,
    inherentProbability: risk.inherentProbability,
    inherentScore: riskScoreFor(risk.inherentImpact, risk.inherentProbability),
    inherentLevel: riskLevelFor(risk.inherentImpact, risk.inherentProbability),
    residualImpact: risk.residualImpact,
    residualProbability: risk.residualProbability,
    residualScore: riskScoreFor(risk.residualImpact, risk.residualProbability),
    residualLevel: riskLevelFor(risk.residualImpact, risk.residualProbability),
    controls: risk.controls,
    evidences: risk.evidences,
    approval: latestApproval ? {
      id: latestApproval.id,
      status: latestApproval.status,
      requestedAt: latestApproval.createdAt,
      decidedBy: latestApproval.decidedBy ?? null,
      decidedAt: latestApproval.decidedAt ?? null,
      comment: latestApproval.comment ?? null,
      ticketId: latestApproval.ticketId ?? null,
    } : null,
    createdAt: risk.createdAt,
    updatedAt: risk.updatedAt,
  }
}

/**
 * La fecha de inicio del plan de mitigación se retiró del formulario y de la API: el backend ya
 * no la expone ni la valida. La columna Risk.mitigationStartDate se conserva en la base de datos
 * (sin migración destructiva) pero es un dato legado del que la aplicación ya no lee ni escribe.
 */

// Prefijos del código automático por categoría; la secuencia global es independiente por prefijo.
const riskCodePrefix = { ESTRATEGICO: 'EST', MISIONAL: 'MIS', APOYO: 'APO' } as const
type RiskCodeCategory = keyof typeof riskCodePrefix
const isRiskCodeCategory = (value: unknown): value is RiskCodeCategory =>
  typeof value === 'string' && Object.hasOwn(riskCodePrefix, value)

/**
 * El tipo de riesgo no lo elige quien llena el formulario: es el tipo del proceso asociado.
 * Process.type se fija en el alta y processUpdateSchema no lo admite, así que la categoría de un
 * riesgo queda determinada de forma estable por su proceso (y el prefijo EST/MIS/APO del código
 * automático sigue siendo coherente con esa categoría).
 */
const processTypeToRiskCategory: Record<ProcessType, RiskCodeCategory> = {
  STRATEGIC: 'ESTRATEGICO',
  MISSIONAL: 'MISIONAL',
  SUPPORT: 'APOYO',
}

/**
 * El riesgo residual solo se evalúa cuando el riesgo ya tiene al menos un control asociado.
 * Cualquier control habilita la edición (independientemente de su evaluación, PENDING incluido);
 * la "efectividad" del control es un concepto aparte y no decide este bloqueo.
 *
 * 1×1 es el valor neutro de un riesgo recién creado (aún sin controles). Si se elimina el último
 * control, los valores residuales ya guardados se conservan tal cual (Risk.residualImpact y
 * Risk.residualProbability son NOT NULL en el modelo): se bloquean para su edición, pero nunca se
 * borran en silencio, y vuelven a ser editables cuando exista de nuevo al menos un control.
 */
const residualBaselineImpact = 1
const residualBaselineProbability = 1
const residualRequiresControlsError = 'Residual risk values require at least one control'

/**
 * Etapas de la gestión del riesgo (espejo de `riskStageReason` del front): controles, plan de
 * mitigación (responsable, vencimiento y actividades) y evaluación residual solo se escriben
 * cuando la evaluación inherente está completa, hay tratamiento definido y el riesgo quedó
 * ACEPTADO por el ciclo de aprobación. PENDING es «sin decisión» y REJECTED exige una nueva
 * decisión autorizada: ninguno de los dos desbloquea, aunque el riesgo ya tenga controles o
 * actividades guardados. La comprobación vive en el servidor porque `disabled` en el navegador no
 * es una defensa; la interfaz solo la replica para no ofrecer acciones que van a rechazarse.
 *
 * La regla se aplica con HTTP 409 (conflicto de estado, no de validación): el cuerpo ya es
 * válido, lo que falta es avanzar en el flujo. La baja de controles y el cierre/baja de
 * actividades quedan FUERA de este gate (limpieza de datos heredados y finalización del trabajo
 * ya asignado), igual que la lectura de listas y evidencias.
 */
type RiskStageInput = { treatment: string | null; acceptanceStatus: string; inherentImpact: number; inherentProbability: number }

type RiskStageReason = 'evaluation' | 'treatment' | 'acceptance-pending' | 'acceptance-rejected'

const riskStageMessages: Record<RiskStageReason, string> = {
  evaluation: 'Complete the inherent risk evaluation before managing controls, the mitigation plan and the residual risk',
  treatment: 'Define the risk treatment before managing controls, the mitigation plan and the residual risk',
  'acceptance-pending': 'Controls and mitigation management unlock once the risk owner accepts the risk',
  'acceptance-rejected': 'The risk was rejected; a new authorized decision is required before managing controls, the mitigation plan and the residual risk',
}

const inInherentScale = (value: number) => Number.isInteger(value) && value >= 1 && value <= 5

const riskStageLockReason = (risk: RiskStageInput): RiskStageReason | null => {
  if (!inInherentScale(risk.inherentImpact) || !inInherentScale(risk.inherentProbability)) return 'evaluation'
  if (risk.treatment === null) return 'treatment'
  if (risk.acceptanceStatus === 'PENDING') return 'acceptance-pending'
  if (risk.acceptanceStatus === 'REJECTED') return 'acceptance-rejected'
  return null
}

/** Mensaje para el 409, o `null` cuando la escritura del paso 3/4 está habilitada. */
const riskStageLockError = (risk: RiskStageInput): string | null => {
  const reason = riskStageLockReason(risk)
  return reason ? riskStageMessages[reason] : null
}

/** Campos que el gate de etapas mira para decidir si un PATCH toca el paso 3 (plan) o el 4. */
const riskStageSelect = { treatment: true, acceptanceStatus: true, inherentImpact: true, inherentProbability: true } as const

// Etiquetas del nivel de riesgo para notificaciones y tickets (misma matriz 5×5 de siempre).
const riskLevelNames: Record<'LOW' | 'MEDIUM' | 'HIGH', string> = { LOW: 'Bajo', MEDIUM: 'Medio', HIGH: 'Alto' }

// El link de una notificación apunta a la bandeja "Mis aprobaciones"; la campana lo interpreta.
const approvalNotificationLink = (approvalId: string) => `approvals/${approvalId}`

const riskApprovalInclude = {
  requestedBy: { select: { id: true, name: true } },
  decidedBy: { select: { id: true, name: true } },
  ticket: { select: { id: true, title: true, status: true } },
  risk: {
    include: {
      process: { select: { id: true, name: true, code: true, companyId: true, type: true } },
      riskOwner: { select: { id: true, name: true } },
      controls: { orderBy: { createdAt: 'asc' as const } },
      evidences: { orderBy: { createdAt: 'asc' as const } },
    },
  },
} as const

type RiskApprovalSnapshotRisk = {
  id: string
  processId: string
  riskType: string
  code: string | null
  name: string
  description: string
  bpmnActivity: string
  riskOwnerId: string | null
  acceptanceStatus: string
  treatment: string | null
  mitigationOwnerId: string | null
  mitigationDueDate: Date | null
  inherentImpact: number
  inherentProbability: number
  residualImpact: number
  residualProbability: number
  controls: Array<{ id: string; description: string; evaluation: string }>
  evidences: Array<{ id: string; name: string; description: string; url: string }>
}

type RiskApprovalSnapshotProcess = { id: string; companyId: string; name: string; code: string | null; type: ProcessType }

type RiskApprovalSnapshot = {
  schemaVersion: 1
  risk: Omit<RiskApprovalSnapshotRisk, 'mitigationDueDate' | 'controls' | 'evidences'> & {
    mitigationDueDate: string | null
    controls: Array<{ id: string; description: string; evaluation: string }>
    evidences: Array<{ id: string; name: string; description: string; url: string }>
  }
  process: RiskApprovalSnapshotProcess
}

const riskApprovalSnapshot = (risk: RiskApprovalSnapshotRisk, process: RiskApprovalSnapshotProcess): RiskApprovalSnapshot => ({
  schemaVersion: 1,
  risk: {
    id: risk.id,
    processId: risk.processId,
    riskType: risk.riskType,
    code: risk.code,
    name: risk.name,
    description: risk.description,
    bpmnActivity: risk.bpmnActivity,
    riskOwnerId: risk.riskOwnerId,
    acceptanceStatus: risk.acceptanceStatus,
    treatment: risk.treatment,
    mitigationOwnerId: risk.mitigationOwnerId,
    mitigationDueDate: risk.mitigationDueDate?.toISOString() ?? null,
    inherentImpact: risk.inherentImpact,
    inherentProbability: risk.inherentProbability,
    residualImpact: risk.residualImpact,
    residualProbability: risk.residualProbability,
    controls: [...risk.controls].sort((left, right) => left.id.localeCompare(right.id)),
    evidences: [...risk.evidences].sort((left, right) => left.id.localeCompare(right.id)),
  },
  process: { id: process.id, companyId: process.companyId, name: process.name, code: process.code, type: process.type },
})

// Canonical comparison prevents a malformed/partial legacy metadata object from being treated as
// an equivalent snapshot. Missing snapshots are therefore safely obsolete, never silently trusted.
const stableJson = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`
  if (value && typeof value === 'object') {
    return `{${Object.keys(value as Record<string, unknown>).sort().map((key) => `${JSON.stringify(key)}:${stableJson((value as Record<string, unknown>)[key])}`).join(',')}}`
  }
  return JSON.stringify(value) ?? 'undefined'
}

const riskApprovalSnapshotMatches = (metadata: Prisma.JsonValue | null, current: RiskApprovalSnapshot): boolean => {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return false
  const stored = (metadata as Record<string, unknown>).riskSnapshot
  return stableJson(stored) === stableJson(current)
}

const riskApprovalSnapshotRiskInclude = {
  controls: { orderBy: { createdAt: 'asc' as const } },
  evidences: { orderBy: { createdAt: 'asc' as const } },
  process: { select: { id: true, name: true, code: true, companyId: true, type: true } },
} as const

const riskApprovalView = (approval: Prisma.RiskApprovalGetPayload<{ include: typeof riskApprovalInclude }>) => ({
  id: approval.id,
  riskId: approval.riskId,
  status: approval.status,
  requestedBy: approval.requestedBy,
  requestedAt: approval.createdAt,
  decidedBy: approval.decidedBy,
  decidedAt: approval.decidedAt,
  comment: approval.comment,
  ticket: approval.ticket,
  risk: {
    id: approval.risk.id,
    code: approval.risk.code,
    name: approval.risk.name,
    description: approval.risk.description,
    acceptanceStatus: approval.risk.acceptanceStatus,
    treatment: approval.risk.treatment,
    riskOwner: approval.risk.riskOwner,
    inherentImpact: approval.risk.inherentImpact,
    inherentProbability: approval.risk.inherentProbability,
    inherentScore: riskScoreFor(approval.risk.inherentImpact, approval.risk.inherentProbability),
    inherentLevel: riskLevelFor(approval.risk.inherentImpact, approval.risk.inherentProbability),
    residualImpact: approval.risk.residualImpact,
    residualProbability: approval.risk.residualProbability,
    residualScore: riskScoreFor(approval.risk.residualImpact, approval.risk.residualProbability),
    residualLevel: riskLevelFor(approval.risk.residualImpact, approval.risk.residualProbability),
    controls: approval.risk.controls,
    process: { id: approval.risk.process.id, name: approval.risk.process.name, code: approval.risk.process.code },
  },
})

/**
 * Datos del ticket que genera una aprobación, siguiendo las mismas reglas que el ticket automático
 * de los ítems de plan: OPEN, prioridad heredada del nivel inherente (misma escala, sin inventar
 * niveles), asignado al dueño del riesgo y con referencia navegable al riesgo de origen.
 */
const ticketDataFromRiskApproval = (approval: { id: string; risk: { id: string; code: string | null; name: string; description: string; inherentImpact: number; inherentProbability: number; riskOwnerId: string | null; process: { id: string; name: string; code: string | null } } }, createdById: string) => {
  const level = riskLevelFor(approval.risk.inherentImpact, approval.risk.inherentProbability)
  return {
    title: `${approval.risk.code ?? 'Riesgo'} · ${approval.risk.name}`,
    description: `Riesgo aprobado y aceptado por su dueño.\n\n${approval.risk.description}\n\nProceso: ${approval.risk.process.name}${approval.risk.process.code ? ` (${approval.risk.process.code})` : ''}\nNivel inherente: ${riskLevelNames[level]} (${riskScoreFor(approval.risk.inherentImpact, approval.risk.inherentProbability)})\nReferencia: riesgo ${approval.risk.id} del proceso ${approval.risk.process.id}`,
    status: TicketStatus.OPEN,
    priority: TicketPriority[level === 'LOW' ? 'LOW' : level === 'MEDIUM' ? 'MEDIUM' : 'HIGH'],
    assignedToId: null,
    createdById,
  }
}

/**
 * Abre un ciclo de aprobación, notifica in-app al dueño del riesgo y registra el evento
 * APPROVAL_REQUESTED del historial, todo en la misma operación (el llamador pasa db o una
 * transacción). La notificación identifica código, nombre y nivel inherente, y su link abre la
 * revisión en "Mis aprobaciones". El actor es quien envía (requestedById), no un valor del cliente.
 */
const createRiskApprovalCycle = async (client: Prisma.TransactionClient | PrismaClient, data: { riskId: string; requestedById: string; riskOwnerId: string; companyId: string; actor: RiskAuditActor & { role: Role; companyId: string | null }; process: RiskApprovalSnapshotProcess; risk: RiskApprovalSnapshotRisk }) => {
  await lockRiskForUpdate(client as Prisma.TransactionClient, data.riskId)
  const initialRisk = await client.risk.findUnique({ where: { id: data.riskId }, include: riskApprovalSnapshotRiskInclude })
  if (!initialRisk) throw new Error('Risk not found')
  const initialProcess = 'process' in initialRisk && initialRisk.process ? initialRisk.process : data.process
  await lockProcessForUpdate(client as Prisma.TransactionClient, initialProcess.id)
  await lockRiskReviewRowsForUpdate(client as Prisma.TransactionClient, data.riskId)
  const currentRisk = await client.risk.findUnique({ where: { id: data.riskId }, include: riskApprovalSnapshotRiskInclude })
  if (!currentRisk) throw new Error('Risk not found')
  const currentProcess = 'process' in currentRisk && currentRisk.process ? currentRisk.process : data.process
  const currentRiskOwnerId = currentRisk.riskOwnerId
  const ownerCanRequest = currentRiskOwnerId === data.actor.id
    || data.actor.role === Role.SUPERUSER
    || (data.actor.role === Role.COMPANY_ADMIN && currentProcess.companyId === data.actor.companyId)
  if (!ownerCanRequest) throw new UserAssignmentError(403, 'Only the risk owner or a company admin can request approval')
  if (!currentRiskOwnerId) throw new UserAssignmentError(400, 'Assign a risk owner before requesting approval')
  if (currentProcess.companyId !== data.companyId) throw new UserAssignmentError(404, 'Risk not found')
  await assertActiveAssignmentUser(client, currentRiskOwnerId, currentProcess.companyId, 'Risk owner')
  const approval = await client.riskApproval.create({ data: { riskId: data.riskId, requestedById: data.requestedById, openKey: data.riskId } })
  await riskAuditWrite(client, {
    riskId: data.riskId,
    eventType: 'APPROVAL_REQUESTED',
    summary: 'Enviado a aprobación',
    actor: data.actor,
    metadata: { approvalId: approval.id, riskSnapshot: riskApprovalSnapshot(currentRisk, currentProcess) },
  })
  const level = riskLevelFor(currentRisk.inherentImpact, currentRisk.inherentProbability)
  await createNotificationIfAbsent(client, {
    userId: currentRiskOwnerId,
    title: `${currentRisk.code ? `Riesgo ${currentRisk.code}` : 'Nuevo riesgo'} pendiente de tu revisión`,
    body: `«${currentRisk.name}» está esperando tu aprobación. Nivel inherente: ${riskLevelNames[level]} (${riskScoreFor(currentRisk.inherentImpact, currentRisk.inherentProbability)}).`,
    link: approvalNotificationLink(approval.id),
  }, { companyId: currentProcess.companyId })
  return approval
}

// Bandeja y autorización: el dueño del riesgo ve sus riesgos; los administradores ven su empresa
// (o todo, si son superusuarios) para poder decidir en nombre de un dueño ausente.
const approvalVisibilityWhere = (request: Request): Prisma.RiskApprovalWhereInput => {
  if (request.user?.role === Role.SUPERUSER) return {}
  if (request.user?.role === Role.COMPANY_ADMIN) return { risk: { process: { companyId: request.user.companyId ?? 'none' } } }
  return { risk: { riskOwnerId: request.user?.id ?? 'none' } }
}

const canDecideApproval = (request: Request, approval: { risk: { riskOwnerId: string | null; process: { companyId: string | null } } }): boolean => {
  const user = request.user
  if (!user) return false
  return canDecideApprovalForActor(user, approval)
}

const canDecideApprovalForActor = (user: { id: string; role: Role; companyId: string | null }, approval: { risk: { riskOwnerId: string | null; process: { companyId: string | null } } }): boolean => {
  if (approval.risk.riskOwnerId === user.id) return true
  if (user.role === Role.SUPERUSER) return true
  return user.role === Role.COMPANY_ADMIN && approval.risk.process.companyId === user.companyId
}

const isUniqueConstraintError = (error: unknown): boolean =>
  Boolean(error && typeof error === 'object' && (error as { code?: unknown }).code === 'P2002')

/**
 * Siguiente código de la categoría. El upsert es una sentencia atómica que se confirma en
 * autocommit: serializa la concurrencia por categoría (bloqueo de fila sobre RiskCodeSequence)
 * y, si el índice único de Risk.code detectara un conflicto, el contador ya quedó avanzado para
 * que el reintento obtenga un número nuevo (la secuencia admite huecos, como cualquier contador).
 */
const nextRiskCodeFor = async (client: Prisma.TransactionClient, category: RiskCodeCategory): Promise<string> => {
  const sequence = await client.riskCodeSequence.upsert({
    where: { category },
    create: { category, next: 1 },
    update: { next: { increment: 1 } },
  })
  return `${riskCodePrefix[category]}-R${sequence.next}`
}

const withCodeRetry = async <T>(operation: () => Promise<T>): Promise<T> => {
  let lastConflict: unknown = null
  for (let attempt = 1; attempt <= 5; attempt += 1) {
    try {
      return await operation()
    } catch (error) {
      if (!isUniqueConstraintError(error)) throw error
      lastConflict = error
    }
  }
  throw lastConflict
}

// Solo el backend genera el código: el cliente nunca envía ni modifica Risk.code.
type RiskWithInclude = Prisma.RiskGetPayload<{ include: typeof riskInclude }>

// ---- Auditoría del ciclo de vida del riesgo (RiskAuditEvent) ----

type RiskAuditActor = { id: string; name: string; email: string }
type RiskAuditClient = PrismaClient | Prisma.TransactionClient
// Mismo formato before/after por campo que ProcessChange: la UI del historial lo reutiliza.
type RiskAuditChange = ProcessChangeItem

const auditActorFields = (actor: RiskAuditActor | null | undefined) => actor
  ? { actorId: actor.id, actorName: actor.name || null, actorEmail: actor.email || null }
  : // Operación de sistema (sin sesión que atribuir): queda explícita con actor null.
    { actorId: null, actorName: null, actorEmail: null }

// Defensa en profundidad: aunque solo el backend escribe metadata (ids, estados, comentario de la
// decisión), se descartan claves sensibles antes de devolverla por la API por si un futuro evento
// guardara por error contraseñas, cookies, tokens o secretos.
const sensitiveAuditKey = /password|token|secret|cookie|hash|credential|authorization/i
const riskAuditMetadataView = (metadata: Prisma.JsonValue | null): Record<string, unknown> | null => {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return null
  const clean: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(metadata as Record<string, unknown>)) {
    if (sensitiveAuditKey.test(key)) continue
    clean[key] = value
  }
  return clean
}

const riskAuditInclude = { actor: { select: { id: true, name: true } } } as const
type RiskAuditEventWithActor = Prisma.RiskAuditEventGetPayload<{ include: typeof riskAuditInclude }>
const riskAuditEventView = (event: RiskAuditEventWithActor) => ({
  id: event.id,
  riskId: event.riskId,
  eventType: event.eventType,
  summary: event.summary,
  actorId: event.actorId,
  actor: event.actor,
  actorName: event.actorName,
  actorEmail: event.actorEmail,
  occurredAt: event.occurredAt,
  changes: Array.isArray(event.changes) ? event.changes : [],
  metadata: riskAuditMetadataView(event.metadata),
})

// Única vía de escritura del historial y siempre desde el backend con el cliente (db o tx) de la
// operación auditada: no existe endpoint que reciba eventos del cliente.
const riskAuditWrite = (client: RiskAuditClient, data: {
  riskId: string
  eventType: RiskAuditEventType
  summary: string
  actor: RiskAuditActor | null | undefined
  changes?: RiskAuditChange[]
  metadata?: Record<string, unknown>
}) => client.riskAuditEvent.create({
  data: {
    riskId: data.riskId,
    eventType: data.eventType,
    summary: data.summary,
    ...(data.changes && data.changes.length > 0 ? { changes: data.changes as unknown as Prisma.InputJsonValue } : {}),
    ...(data.metadata ? { metadata: data.metadata as unknown as Prisma.InputJsonValue } : {}),
    ...auditActorFields(data.actor),
  },
})

const strategicObjectiveHistoryWrite = (client: RiskAuditClient, data: {
  objectiveId: string
  eventType: StrategicObjectiveHistoryEventType
  summary: string
  actor: RiskAuditActor | null | undefined
  changes?: RiskAuditChange[]
  metadata?: Record<string, unknown>
}) => client.strategicObjectiveHistory.create({
  data: {
    objectiveId: data.objectiveId,
    eventType: data.eventType,
    summary: data.summary,
    ...(data.changes && data.changes.length > 0 ? { changes: data.changes as unknown as Prisma.InputJsonValue } : {}),
    ...(data.metadata ? { metadata: data.metadata as unknown as Prisma.InputJsonValue } : {}),
    ...auditActorFields(data.actor),
  },
})

const auditValue = (value: unknown): ProcessChangeValue => {
  if (value === null || value === undefined) return null
  if (value instanceof Date) return value.toISOString().slice(0, 10)
  if (typeof value === 'string' || typeof value === 'boolean') return value
  if (typeof value === 'number' && Number.isFinite(value)) return value
  return String(value)
}

const riskCreationChanges = (risk: RiskWithInclude): RiskAuditChange[] => [
  { field: 'code', label: 'Código', previousValue: null, newValue: auditValue(risk.code) },
  { field: 'name', label: 'Nombre', previousValue: null, newValue: auditValue(risk.name) },
  { field: 'description', label: 'Descripción', previousValue: null, newValue: auditValue(risk.description) },
  { field: 'riskOwnerId', label: 'Dueño del riesgo', previousValue: null, newValue: risk.riskOwner?.name ?? null },
  { field: 'inherentImpact', label: 'Impacto inherente', previousValue: null, newValue: auditValue(risk.inherentImpact) },
  { field: 'inherentProbability', label: 'Probabilidad inherente', previousValue: null, newValue: auditValue(risk.inherentProbability) },
]

/**
 * Diferencia campo a campo entre el riesgo guardado y el payload de PATCH. Solo se registran los
 * campos editables relevantes (el proceso no es editable: riskUpdateSchema no lo admite) y los
 * dueños se muestran por nombre, con el nombre nuevo resuelto por la ruta llamadora.
 */
const updatedRiskChanges = (existing: RiskWithInclude, data: Prisma.RiskUncheckedUpdateInput, owners: { riskOwner?: string | null; mitigationOwner?: string | null }): RiskAuditChange[] => {
  const changes: RiskAuditChange[] = []
  const pushIfChanged = (field: string, label: string, previous: unknown, next: unknown) => {
    if (next === undefined) return
    const previousValue = auditValue(previous)
    const newValue = auditValue(next)
    if (previousValue === newValue) return
    changes.push({ field, label, previousValue, newValue })
  }
  pushIfChanged('name', 'Nombre', existing.name, data.name)
  pushIfChanged('description', 'Descripción', existing.description, data.description)
  pushIfChanged('bpmnActivity', 'Actividad BPM', existing.bpmnActivity, data.bpmnActivity)
  pushIfChanged('inherentImpact', 'Impacto inherente', existing.inherentImpact, data.inherentImpact)
  pushIfChanged('inherentProbability', 'Probabilidad inherente', existing.inherentProbability, data.inherentProbability)
  pushIfChanged('residualImpact', 'Impacto residual', existing.residualImpact, data.residualImpact)
  pushIfChanged('residualProbability', 'Probabilidad residual', existing.residualProbability, data.residualProbability)
  pushIfChanged('treatment', 'Tratamiento', existing.treatment, data.treatment)
  // acceptanceStatus queda fuera: no es editable desde la edición general del riesgo, así que aquí
  // nunca hay un valor nuevo que comparar ni registrar en el historial.
  pushIfChanged('mitigationDueDate', 'Fecha de vencimiento del plan', existing.mitigationDueDate, data.mitigationDueDate)
  if (data.riskOwnerId !== undefined && data.riskOwnerId !== existing.riskOwnerId) {
    changes.push({ field: 'riskOwnerId', label: 'Dueño del riesgo', previousValue: existing.riskOwner?.name ?? null, newValue: owners.riskOwner ?? null })
  }
  if (data.mitigationOwnerId !== undefined && data.mitigationOwnerId !== existing.mitigationOwnerId) {
    changes.push({ field: 'mitigationOwnerId', label: 'Responsable del plan', previousValue: existing.mitigationOwner?.name ?? null, newValue: owners.mitigationOwner ?? null })
  }
  return changes
}

// Cambios de un control (alta, edición o baja). Las filas sin variación se descartan, de modo que
// el alta solo muestra lo nuevo y la baja solo lo que se perdió.
const controlAuditChanges = (previous: { description: string; evaluation: string } | null, next: { description: string; evaluation: string } | null): RiskAuditChange[] => [
  { field: 'description', label: 'Descripción del control', previousValue: previous?.description ?? null, newValue: next?.description ?? null },
  { field: 'evaluation', label: 'Evaluación de efectividad', previousValue: previous?.evaluation ?? null, newValue: next?.evaluation ?? null },
].filter((change) => change.previousValue !== change.newValue)

const evidenceAuditChanges = (previous: { name: string; description: string; url: string } | null, next: { name: string; description: string; url: string } | null): RiskAuditChange[] => [
  { field: 'name', label: 'Nombre de la evidencia', previousValue: previous?.name ?? null, newValue: next?.name ?? null },
  { field: 'description', label: 'Descripción de la evidencia', previousValue: previous?.description ?? null, newValue: next?.description ?? null },
  { field: 'url', label: 'Enlace de la evidencia', previousValue: previous?.url ?? null, newValue: next?.url ?? null },
].filter((change) => change.previousValue !== change.newValue)

// Estado del ticket en español para el resumen del evento (misma escala TicketStatus de siempre).
const ticketStatusNames: Record<TicketStatus, string> = {
  [TicketStatus.OPEN]: 'Abierto',
  [TicketStatus.IN_PROGRESS]: 'En curso',
  [TicketStatus.RESOLVED]: 'Resuelto',
  [TicketStatus.CLOSED]: 'Cerrado',
}

type TicketAuditActor = { id: string; name: string; email: string }
type TicketAuditClient = PrismaClient | Prisma.TransactionClient
type TicketAuditSnapshot = {
  title: string | null
  description: string | null
  status: TicketStatus | string | null
  priority: TicketPriority | string | null
  assignedToId: string | null
  assignedToName?: string | null
  dueDate: Date | string | null
}
type TicketAuditChange = ProcessChangeItem

const ticketPriorityNames: Record<TicketPriority, string> = {
  [TicketPriority.LOW]: 'Baja',
  [TicketPriority.MEDIUM]: 'Media',
  [TicketPriority.HIGH]: 'Alta',
  [TicketPriority.URGENT]: 'Urgente',
}

const ticketAuditSnapshot = (ticket: { title: string; description: string; status: TicketStatus | string; priority: TicketPriority | string; assignedToId: string | null; dueDate: Date | null; assignedTo?: { name: string } | null }): TicketAuditSnapshot => ({
  title: ticket.title,
  description: ticket.description,
  status: ticket.status,
  priority: ticket.priority,
  assignedToId: ticket.assignedToId,
  assignedToName: ticket.assignedTo?.name ?? null,
  dueDate: ticket.dueDate,
})

const ticketAuditValue = (value: unknown): ProcessChangeValue => {
  if (value === null || value === undefined) return null
  if (value instanceof Date) return value.toISOString().slice(0, 10)
  if (typeof value === 'string' || typeof value === 'boolean') return value
  if (typeof value === 'number' && Number.isFinite(value)) return value
  return String(value)
}

const ticketAuditActorFields = (actor: TicketAuditActor | null | undefined) => actor
  ? { actorId: actor.id, actorName: actor.name || null, actorEmail: actor.email || null }
  : { actorId: null, actorName: null, actorEmail: null }

const ticketAuditEventInclude = { actor: { select: { id: true, name: true } }, ticket: { select: { id: true, title: true, status: true, priority: true } } } as const
type TicketAuditEventWithRelations = Prisma.TicketAuditEventGetPayload<{ include: typeof ticketAuditEventInclude }>

const ticketAuditMetadataView = (metadata: Prisma.JsonValue | null): Record<string, unknown> | null => {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return null
  const clean: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(metadata as Record<string, unknown>)) {
    if (sensitiveAuditKey.test(key)) continue
    clean[key] = value
  }
  return clean
}

const ticketAuditEventView = (event: TicketAuditEventWithRelations) => ({
  id: event.id,
  ticketId: event.ticketId,
  ticketTitle: event.ticketTitle,
  eventType: event.eventType,
  summary: event.summary,
  actorId: event.actorId,
  actor: event.actor,
  actorName: event.actorName,
  actorEmail: event.actorEmail,
  occurredAt: event.occurredAt,
  changes: Array.isArray(event.changes) ? event.changes : [],
  metadata: ticketAuditMetadataView(event.metadata),
  ...(event.ticket ? { ticket: event.ticket } : {}),
})

const ticketAuditWrite = (client: TicketAuditClient, data: {
  ticketId: string
  ticketTitle?: string | null
  companyId?: string | null
  eventType: TicketAuditEventType
  summary: string
  actor: TicketAuditActor | null | undefined
  changes?: TicketAuditChange[]
  metadata?: Record<string, unknown>
}) => {
  // Algunos arneses antiguos construyen un PrismaClient parcial; en producción el delegado siempre
  // existe después de ejecutar la migración. Mantener el guard evita que esos tests fallen antes de
  // poder ejercitar la operación de negocio que están verificando.
  if (!client.ticketAuditEvent) return Promise.resolve(undefined)
  return client.ticketAuditEvent.create({
  data: {
    ticketId: data.ticketId,
    ...(data.ticketTitle !== undefined ? { ticketTitle: data.ticketTitle } : {}),
    ...(data.companyId !== undefined ? { companyId: data.companyId } : {}),
    eventType: data.eventType,
    summary: data.summary,
    ...(data.changes && data.changes.length > 0 ? { changes: data.changes as unknown as Prisma.InputJsonValue } : {}),
    ...(data.metadata ? { metadata: data.metadata as unknown as Prisma.InputJsonValue } : {}),
    ...ticketAuditActorFields(data.actor),
  },
  }).then((event) => ({ id: event.id }))
}

const ticketAuditCreatedChanges = (ticket: TicketAuditSnapshot): TicketAuditChange[] => [
  { field: 'title', label: 'Titulo', previousValue: null, newValue: ticketAuditValue(ticket.title) },
  { field: 'description', label: 'Descripcion', previousValue: null, newValue: ticketAuditValue(ticket.description) },
  { field: 'status', label: 'Estado', previousValue: null, newValue: ticket.status ? ticketStatusNames[ticket.status as TicketStatus] ?? ticket.status : null },
  { field: 'priority', label: 'Prioridad', previousValue: null, newValue: ticket.priority ? ticketPriorityNames[ticket.priority as TicketPriority] ?? ticket.priority : null },
  { field: 'assignedToId', label: 'Responsable', previousValue: null, newValue: ticketAuditValue(ticket.assignedToName ?? ticket.assignedToId) },
  { field: 'dueDate', label: 'Fecha limite', previousValue: null, newValue: ticketAuditValue(ticket.dueDate) },
].filter((change) => change.newValue !== null)

const ticketAuditDiff = (previous: TicketAuditSnapshot, next: TicketAuditSnapshot): Array<{ eventType: TicketAuditEventType; summary: string; changes: TicketAuditChange[] }> => {
  const events: Array<{ eventType: TicketAuditEventType; summary: string; changes: TicketAuditChange[] }> = []
  const fieldChange = (field: string, label: string, previousValue: unknown, newValue: unknown): TicketAuditChange | null => {
    const before = ticketAuditValue(previousValue)
    const after = ticketAuditValue(newValue)
    return before === after ? null : { field, label, previousValue: before, newValue: after }
  }
  const contentChanges = [
    fieldChange('title', 'Titulo', previous.title, next.title),
    fieldChange('description', 'Descripcion', previous.description, next.description),
  ].filter((change): change is TicketAuditChange => change !== null)
  if (contentChanges.length > 0) events.push({ eventType: TicketAuditEventType.TICKET_UPDATED, summary: 'Informacion del ticket actualizada', changes: contentChanges })
  const statusChange = fieldChange('status', 'Estado', ticketStatusNames[previous.status as TicketStatus] ?? previous.status, ticketStatusNames[next.status as TicketStatus] ?? next.status)
  if (statusChange) events.push({ eventType: TicketAuditEventType.TICKET_STATUS_CHANGED, summary: `Estado del ticket: ${String(statusChange.newValue)}`, changes: [statusChange] })
  const priorityChange = fieldChange('priority', 'Prioridad', ticketPriorityNames[previous.priority as TicketPriority] ?? previous.priority, ticketPriorityNames[next.priority as TicketPriority] ?? next.priority)
  if (priorityChange) events.push({ eventType: TicketAuditEventType.TICKET_PRIORITY_CHANGED, summary: `Prioridad del ticket: ${String(priorityChange.newValue)}`, changes: [priorityChange] })
  const dueDateChange = fieldChange('dueDate', 'Fecha limite', previous.dueDate, next.dueDate)
  if (dueDateChange) events.push({ eventType: TicketAuditEventType.TICKET_DUE_DATE_CHANGED, summary: dueDateChange.newValue ? 'Fecha limite del ticket actualizada' : 'Fecha limite del ticket eliminada', changes: [dueDateChange] })
  const assignmentChange = fieldChange('assignedToId', 'Responsable', previous.assignedToName ?? previous.assignedToId, next.assignedToName ?? next.assignedToId)
  if (assignmentChange) events.push({ eventType: next.assignedToId ? TicketAuditEventType.TICKET_ASSIGNED : TicketAuditEventType.TICKET_UNASSIGNED, summary: next.assignedToId ? 'Ticket asignado' : 'Ticket desasignado', changes: [assignmentChange] })
  return events
}

const ticketAuditWriteDiff = async (client: TicketAuditClient, ticketId: string, actor: TicketAuditActor | null | undefined, previous: TicketAuditSnapshot, next: TicketAuditSnapshot, metadata?: Record<string, unknown>) => {
  const events: Array<{ id: string; eventType: TicketAuditEventType }> = []
  for (const event of ticketAuditDiff(previous, next)) {
    const created = await ticketAuditWrite(client, { ticketId, eventType: event.eventType, summary: event.summary, actor, changes: event.changes, metadata })
    if (created) events.push({ ...created, eventType: event.eventType })
  }
  return events
}

const lockTicketForUpdate = async (client: TicketAuditClient, ticketId: string): Promise<void> => {
  if (typeof client.$queryRaw !== 'function') return
  await client.$queryRaw`SELECT "id" FROM "Ticket" WHERE "id" = ${ticketId} FOR UPDATE`
}

/**
 * Alta de un riesgo con su código y su evento RISK_CREATED en la MISMA transacción: la secuencia
 * por categoría se lee dentro del tx (el lock de fila se sostiene hasta el commit) y withCodeRetry
 * reinicia la transacción completa ante un conflicto de índice único, de modo que un reintento
 * jamás deja un riesgo sin su evento ni un evento sin su riesgo. El actor sale de la sesión.
 */
const createRiskWithAudit = async (db: PrismaClient, actor: RiskAuditActor, companyId: string, data: Prisma.RiskUncheckedCreateInput): Promise<RiskWithInclude> => {
  if (!isRiskCodeCategory(data.riskType)) throw new Error(`No code prefix for risk type ${String(data.riskType)}`)
  // Se captura fuera del closure: TypeScript no mantiene el estrechamiento de data.riskType dentro
  // de las funciones anidadas y nextRiskCodeFor exige la categoría ya validada.
  const riskType = data.riskType
  return withCodeRetry(() => db.$transaction(async (tx) => {
    if (typeof data.riskOwnerId === 'string') await assertActiveAssignmentUser(tx, data.riskOwnerId, companyId, 'Risk owner')
    if (typeof data.mitigationOwnerId === 'string') await assertActiveAssignmentUser(tx, data.mitigationOwnerId, companyId, 'Mitigation responsible')
    const code = await nextRiskCodeFor(tx, riskType)
    const risk = await tx.risk.create({ data: { ...data, riskType, code }, include: riskInclude })
    await riskAuditWrite(tx, {
      riskId: risk.id,
      eventType: 'RISK_CREATED',
      summary: `Riesgo ${code} creado`,
      actor,
      changes: riskCreationChanges(risk),
    })
    return risk
  }))
}

// ---- Auditorías de calidad (Trazabilidad y Control / Seguimiento y evidencia) ----
// No confundir con RiskAuditEvent (auditoría del sistema del ciclo de vida de un riesgo): aquí se
// planifican y ejecutan auditorías de calidad sobre un proceso. La empresa se deriva de
// process.companyId (mismo criterio que Procedure y Kpi). El código automático es único dentro de
// la empresa y lo genera el backend con advisory lock (patrón de Process.code); NO usa
// RiskCodeSequence.

const auditInclude = {
  process: { select: { id: true, companyId: true, name: true, code: true } },
  leadAuditor: { select: { id: true, name: true, isActive: true } },
  responsible: { select: { id: true, name: true, isActive: true } },
  findings: {
    orderBy: { createdAt: 'asc' as const },
    include: {
      responsible: { select: { id: true, name: true, isActive: true } },
      verifiedBy: { select: { id: true, name: true, isActive: true } },
      efficacyVerifiedBy: { select: { id: true, name: true, isActive: true } },
      item: { select: { id: true, description: true, checklistId: true } },
      process: { select: { id: true, name: true, code: true } },
      procedure: { select: { id: true, code: true, name: true } },
    },
  },
  evidences: { orderBy: { createdAt: 'asc' as const } },
} as const
type AuditWithInclude = Prisma.AuditGetPayload<{ include: typeof auditInclude }>

const auditEfficacyEvaluationInclude = {
  finding: { select: { id: true, auditId: true, status: true, title: true } },
  action: { select: { id: true, findingId: true, title: true, status: true, workflowVersion: true } },
  responsible: { select: { id: true, name: true, isActive: true } },
  createdBy: { select: { id: true, name: true, isActive: true } },
  completedBy: { select: { id: true, name: true, isActive: true } },
  criteria: { orderBy: { createdAt: 'asc' as const }, include: { criterion: { select: { id: true, type: true, description: true, expectedResult: true, required: true } }, evaluatedBy: { select: { id: true, name: true, isActive: true } } } },
  progress: { orderBy: { createdAt: 'asc' as const }, include: { createdBy: { select: { id: true, name: true, isActive: true } } } },
  evidenceLinks: { orderBy: { linkedAt: 'asc' as const }, include: { evidence: true, linkedBy: { select: { id: true, name: true, isActive: true } } } },
  evidenceFileLinks: { orderBy: { linkedAt: 'asc' as const }, include: { evidenceFile: { select: { id: true, auditId: true, findingId: true, actionId: true, itemId: true, filename: true, mimeType: true, size: true, storageProvider: true, storageState: true, createdAt: true } }, linkedBy: { select: { id: true, name: true, isActive: true } } } },
} as const
type AuditEfficacyEvaluationWithInclude = Prisma.AuditEfficacyEvaluationGetPayload<{ include: typeof auditEfficacyEvaluationInclude }>

const auditEfficacyEvaluationView = (evaluation: AuditEfficacyEvaluationWithInclude) => ({
  id: evaluation.id,
  auditId: evaluation.auditId,
  findingId: evaluation.findingId,
  finding: evaluation.finding,
  actionId: evaluation.actionId,
  action: evaluation.action,
  status: evaluation.status,
  outcome: evaluation.outcome,
  responsible: evaluation.responsible,
  scheduledDate: evaluation.scheduledDate,
  methodology: evaluation.methodology,
  methodologyOther: evaluation.methodologyOther,
  observationPeriod: evaluation.observationPeriod,
  observationStartDate: evaluation.observationStartDate,
  observationEndDate: evaluation.observationEndDate,
  scope: evaluation.scope,
  observations: evaluation.observations,
  conclusion: evaluation.conclusion,
  recurrenceDetected: evaluation.recurrenceDetected,
  recurrenceDescription: evaluation.recurrenceDescription,
  recurrenceIdentifiedAt: evaluation.recurrenceIdentifiedAt,
  startedAt: evaluation.startedAt,
  completedAt: evaluation.completedAt,
  completedBy: evaluation.completedBy,
  createdBy: evaluation.createdBy,
  criteria: evaluation.criteria.map((criterion) => ({
    id: criterion.id,
    evaluationId: criterion.evaluationId,
    criterionId: criterion.criterionId,
    description: criterion.description,
    expectedResult: criterion.expectedResult,
    required: criterion.required,
    resultObtained: criterion.resultObtained,
    measuredValue: criterion.measuredValue,
    measurementUnit: criterion.measurementUnit,
    sampleSize: criterion.sampleSize,
    isMet: criterion.isMet,
    observations: criterion.observations,
    evaluatedBy: criterion.evaluatedBy,
    evaluatedAt: criterion.evaluatedAt,
    createdAt: criterion.createdAt,
    updatedAt: criterion.updatedAt,
    sourceCriterion: criterion.criterion,
  })),
  progress: evaluation.progress,
  evidences: evaluation.evidenceLinks.map((link) => ({ ...auditEvidenceView(link.evidence), linkedBy: link.linkedBy, linkedAt: link.linkedAt })),
  evidenceFiles: evaluation.evidenceFileLinks.map((link) => ({ ...link.evidenceFile, linkedBy: link.linkedBy, linkedAt: link.linkedAt })),
  createdAt: evaluation.createdAt,
  updatedAt: evaluation.updatedAt,
})

const auditFindingInclude = {
  responsible: { select: { id: true, name: true, isActive: true } },
  verifiedBy: { select: { id: true, name: true, isActive: true } },
  efficacyVerifiedBy: { select: { id: true, name: true, isActive: true } },
  item: { select: { id: true, description: true, checklistId: true } },
  process: { select: { id: true, name: true, code: true } },
  procedure: { select: { id: true, code: true, name: true } },
  efficacyEvaluations: { orderBy: { createdAt: 'desc' as const }, include: auditEfficacyEvaluationInclude },
} as const
type AuditFindingWithInclude = Prisma.AuditFindingGetPayload<{ include: typeof auditFindingInclude }>

const auditFindingView = (finding: AuditFindingWithInclude) => ({
  id: finding.id,
  auditId: finding.auditId,
  title: finding.title,
  description: finding.description,
  type: finding.type,
  severity: finding.severity,
  status: finding.status,
  dueDate: finding.dueDate,
  responsible: finding.responsible,
  resolution: finding.resolution,
  verifiedBy: finding.verifiedBy,
  verifiedAt: finding.verifiedAt,
  itemId: finding.itemId,
  item: finding.item ?? null,
  processId: finding.processId,
  process: finding.process ?? null,
  procedureId: finding.procedureId,
  procedure: finding.procedure ?? null,
  efficacyVerification: finding.efficacyVerification,
  efficacyVerifiedBy: finding.efficacyVerifiedBy ?? null,
  efficacyVerifiedAt: finding.efficacyVerifiedAt ?? null,
  efficacyEvaluations: finding.efficacyEvaluations?.map(auditEfficacyEvaluationView) ?? [],
  createdAt: finding.createdAt,
  updatedAt: finding.updatedAt,
})

const auditCheckySuggestionInclude = {
  requestedBy: { select: { id: true, name: true, isActive: true } },
  acceptedRootCause: { select: { id: true, analysisId: true, findingId: true, status: true } },
  acceptedAnalysis: { select: { id: true, findingId: true, methodology: true, status: true } },
  acceptedAction: { select: { id: true, findingId: true, title: true, status: true } },
} as const
type AuditCheckySuggestionWithInclude = Prisma.AuditCheckySuggestionGetPayload<{ include: typeof auditCheckySuggestionInclude }>

const auditCheckySuggestionView = (suggestion: AuditCheckySuggestionWithInclude) => ({
  id: suggestion.id,
  auditId: suggestion.auditId,
  findingId: suggestion.findingId,
  kind: suggestion.kind,
  originalPayload: suggestion.originalPayload,
  editablePayload: suggestion.editablePayload,
  evidenceIds: suggestion.evidenceIds,
  status: suggestion.status,
  decisionNote: suggestion.decisionNote,
  decidedAt: suggestion.decidedAt,
  requestedBy: suggestion.requestedBy,
  acceptedRootCause: suggestion.acceptedRootCause,
  acceptedAnalysis: suggestion.acceptedAnalysis,
  acceptedAction: suggestion.acceptedAction,
  createdAt: suggestion.createdAt,
  updatedAt: suggestion.updatedAt,
})

const auditEvidenceView = (evidence: { id: string; auditId: string; findingId: string | null; actionId?: string | null; name: string; description: string; url: string; createdAt: Date; updatedAt: Date }) => ({
  id: evidence.id,
  auditId: evidence.auditId,
  findingId: evidence.findingId,
  actionId: evidence.actionId ?? null,
  name: evidence.name,
  description: evidence.description,
  url: evidence.url,
  createdAt: evidence.createdAt,
  updatedAt: evidence.updatedAt,
})

const auditView = (audit: AuditWithInclude) => ({
  id: audit.id,
  processId: audit.processId,
  auditProgramId: audit.auditProgramId,
  companyId: audit.process.companyId,
  process: { id: audit.process.id, name: audit.process.name, code: audit.process.code },
  code: audit.code,
  title: audit.title,
  auditType: audit.auditType,
  scope: audit.scope,
  objectives: audit.objectives,
  criteria: audit.criteria,
  status: audit.status,
  plannedDate: audit.plannedDate,
  plannedEndDate: audit.plannedEndDate,
  startDate: audit.startDate,
  endDate: audit.endDate,
  summary: audit.summary,
  leadAuditor: audit.leadAuditor,
  responsible: audit.responsible,
  findings: audit.findings.map((finding) => auditFindingView(finding as unknown as AuditFindingWithInclude)),
  evidences: audit.evidences.map(auditEvidenceView),
  createdAt: audit.createdAt,
  updatedAt: audit.updatedAt,
})

// ---- Vistas del módulo Aseguramiento de Calidad (checklists, acciones y evidencias privadas) ----

type AuditChecklistItemRow = Prisma.AuditChecklistItemGetPayload<{
  select: {
    id: true
    checklistId: true
    position: true
    description: true
    criteria: true
    result: true
    observations: true
    required: true
    createdAt: true
    updatedAt: true
  }
}>

const checklistItemView = (item: AuditChecklistItemRow) => ({
  id: item.id,
  checklistId: item.checklistId,
  position: item.position,
  description: item.description,
  criteria: item.criteria,
  result: item.result,
  observations: item.observations,
  required: item.required,
  createdAt: item.createdAt,
  updatedAt: item.updatedAt,
})

const checklistInclude = { items: { orderBy: [{ position: 'asc' as const }, { createdAt: 'asc' as const }] } }
type AuditChecklistWithItems = Prisma.AuditChecklistGetPayload<{ include: typeof checklistInclude }>

const checklistView = (checklist: AuditChecklistWithItems) => ({
  id: checklist.id,
  auditId: checklist.auditId,
  name: checklist.name,
  items: checklist.items.map(checklistItemView),
  createdAt: checklist.createdAt,
  updatedAt: checklist.updatedAt,
})

/** Progreso de una lista: total, evaluados (resultado distinto de PENDING) y pendientes obligatorios. */
const checklistProgress = (checklist: { items: Array<{ result: AuditChecklistResult; required: boolean }> }) => ({
  total: checklist.items.length,
  completed: checklist.items.filter((item) => item.result !== 'PENDING').length,
  requiredPending: checklist.items.filter((item) => item.required && item.result === 'PENDING').length,
})

const auditActionInclude = {
  responsible: { select: { id: true, name: true, isActive: true } },
  progress: { orderBy: { createdAt: 'desc' as const }, include: { createdBy: { select: { id: true, name: true, isActive: true } } } },
  acceptanceCriteria: {
    orderBy: { createdAt: 'asc' as const },
    include: {
      createdBy: { select: { id: true, name: true, isActive: true } },
      completedBy: { select: { id: true, name: true, isActive: true } },
    },
  },
  evidences: { orderBy: { createdAt: 'asc' as const } },
  evidenceFiles: { select: { id: true, storageState: true }, orderBy: { createdAt: 'asc' as const } },
  ticket: { select: { id: true, title: true, description: true, status: true, priority: true, dueDate: true, assignedToId: true, assignedTo: { select: { id: true, name: true, isActive: true } }, updatedAt: true } },
} as const
type AuditActionWithInclude = Prisma.AuditCorrectiveActionGetPayload<{ include: typeof auditActionInclude }>

const actionProgressDetails = (entry: { note: string }) => {
  const details: Record<string, string> = {}
  for (const line of entry.note.split(/\r?\n/)) {
    const separator = line.indexOf(':')
    if (separator < 0) continue
    const label = line.slice(0, separator).trim()
    const value = line.slice(separator + 1).trim()
    if (value) details[label] = value
  }
  return {
    activities: details['Actividades realizadas'] ?? null,
    results: details['Resultados obtenidos'] ?? null,
    difficulties: details['Dificultades'] ?? null,
    pendingActivities: details['Actividades pendientes'] ?? null,
    observations: details['Observaciones'] ?? null,
  }
}

const auditActionProgressView = (entry: AuditActionWithInclude['progress'][number]) => ({
  id: entry.id,
  actionId: entry.actionId,
  note: entry.note,
  percent: entry.percent,
  ...actionProgressDetails(entry),
  createdBy: entry.createdBy,
  createdAt: entry.createdAt,
})

const auditActionAcceptanceCriterionView = (criterion: AuditActionWithInclude['acceptanceCriteria'][number]) => ({
  id: criterion.id,
  actionId: criterion.actionId,
  type: criterion.type,
  description: criterion.description,
  expectedResult: criterion.expectedResult,
  required: criterion.required,
  isMet: criterion.isMet,
  observations: criterion.observations,
  completedAt: criterion.completedAt,
  completedBy: criterion.completedBy,
  createdBy: criterion.createdBy,
  createdAt: criterion.createdAt,
  updatedAt: criterion.updatedAt,
})

const auditActionView = (action: AuditActionWithInclude) => ({
  id: action.id,
  findingId: action.findingId,
  title: action.title,
  description: action.description,
  objective: action.objective,
  implementationPlan: action.implementationPlan,
  resources: action.resources,
  observations: action.observations,
  responsible: action.responsible,
  priority: action.priority,
  status: action.status,
  required: action.required,
  efficacyEvaluationId: action.efficacyEvaluationId,
  evidenceRequired: action.evidenceRequired,
  progressPercent: action.progressPercent,
  workflowVersion: action.workflowVersion,
  dueDate: action.dueDate,
  completedAt: action.completedAt,
  progress: action.progress.map(auditActionProgressView),
  acceptanceCriteria: action.acceptanceCriteria?.map(auditActionAcceptanceCriterionView) ?? [],
  evidences: action.evidences?.map(auditEvidenceView) ?? [],
  evidenceFiles: action.evidenceFiles ?? [],
  ticket: action.ticket,
  createdAt: action.createdAt,
  updatedAt: action.updatedAt,
})

const correctiveActionTicketStatus = (status: AuditCorrectiveActionStatus): TicketStatus => {
  if (status === AuditCorrectiveActionStatus.IN_PROGRESS) return TicketStatus.IN_PROGRESS
  if (status === AuditCorrectiveActionStatus.COMPLETED) return TicketStatus.RESOLVED
  if (status === AuditCorrectiveActionStatus.CANCELLED) return TicketStatus.CLOSED
  return TicketStatus.OPEN
}

const correctiveActionTicketPriority = (priority: AuditCorrectiveActionPriority): TicketPriority => priority === 'CRITICAL' ? TicketPriority.URGENT : priority as unknown as TicketPriority

type CorrectiveActionTicketSource = Pick<AuditActionWithInclude, 'id' | 'title' | 'description' | 'status' | 'priority' | 'responsibleId' | 'dueDate' | 'workflowVersion'>

const syncCorrectiveActionTicket = async (
  client: Prisma.TransactionClient,
  action: CorrectiveActionTicketSource,
  actor: TicketAuditActor,
  companyId: string,
  options: { allowHistoricalCreation?: boolean } = {},
) => {
  // Older test harnesses can exercise corrective actions without ticket delegates. Production always
  // has the delegate after the prepared migration is applied.
  if (!client.ticket) return null
  const next = {
    title: action.title,
    description: action.description,
    status: correctiveActionTicketStatus(action.status),
    priority: correctiveActionTicketPriority(action.priority),
    assignedToId: action.responsibleId,
    dueDate: action.dueDate,
  }
  const existing = await client.ticket.findUnique({ where: { auditCorrectiveActionId: action.id }, include: ticketInclude })
  if (!existing && action.workflowVersion !== 1 && !options.allowHistoricalCreation) return null
  if (!existing) {
    const created = await client.ticket.create({ data: { ...next, auditCorrectiveActionId: action.id, createdById: actor.id }, include: ticketInclude })
    await ticketAuditWrite(client, {
      ticketId: created.id,
      ticketTitle: created.title,
      companyId,
      eventType: TicketAuditEventType.TICKET_CREATED,
      summary: 'Ticket de acción correctiva creado',
      actor,
      changes: ticketAuditCreatedChanges(ticketAuditSnapshot(created)),
      metadata: { origin: 'AUDIT_CORRECTIVE_ACTION', actionId: action.id },
    })
    return created
  }
  const previous = ticketAuditSnapshot(existing)
  const updated = await client.ticket.update({ where: { id: existing.id }, data: next, include: ticketInclude })
  await ticketAuditWriteDiff(client, updated.id, actor, previous, ticketAuditSnapshot(updated), { origin: 'AUDIT_CORRECTIVE_ACTION', actionId: action.id })
  return updated
}

// Vista de una evidencia en PDF de auditoría. No expone storedName (el nombre en disco es interno
// del servidor, mismo criterio que TicketEvidenceFile).
const auditEvidenceFileInclude = {
  uploadedBy: { select: { id: true, name: true } },
} as const
type AuditEvidenceFileWithInclude = Prisma.AuditEvidenceFileGetPayload<{ include: typeof auditEvidenceFileInclude }>
const auditEvidenceFileView = (file: AuditEvidenceFileWithInclude) => ({
  id: file.id,
  auditId: file.auditId,
  findingId: file.findingId,
  actionId: file.actionId,
  itemId: file.itemId,
  filename: file.filename,
  mimeType: file.mimeType,
  size: file.size,
  storageProvider: file.storageProvider,
  storageState: file.storageState,
  uploadedBy: file.uploadedBy,
  createdAt: file.createdAt,
})

const auditRelationsInclude = {
  relatedProcesses: { include: { process: { select: { id: true, name: true, code: true, companyId: true } } }, orderBy: { createdAt: 'asc' as const } },
  procedures: { include: { procedure: { select: { id: true, code: true, name: true, processId: true } } }, orderBy: { createdAt: 'asc' as const } },
} as const
type AuditWithRelations = AuditWithInclude & Prisma.AuditGetPayload<{ include: typeof auditRelationsInclude }>

const auditRelationsView = (audit: AuditWithRelations) => ({
  relatedProcesses: audit.relatedProcesses.map((row) => row.process),
  procedures: audit.procedures.map((row) => row.procedure),
})

const auditDetailInclude = {
  ...auditInclude,
  ...auditRelationsInclude,
  auditProgram: { select: { code: true, companyId: true } },
  findings: {
    orderBy: { createdAt: 'asc' as const },
    include: {
      ...auditFindingInclude,
      actions: { orderBy: { createdAt: 'asc' as const }, include: auditActionInclude },
    },
  },
  checklists: { orderBy: { createdAt: 'asc' as const }, include: checklistInclude },
  evidenceFiles: { orderBy: { createdAt: 'desc' as const }, include: auditEvidenceFileInclude },
}
type AuditWithDetail = Prisma.AuditGetPayload<{ include: typeof auditDetailInclude }>

const auditDetailView = (audit: AuditWithDetail) => ({
  ...auditView(audit as unknown as AuditWithInclude),
  auditProgramCode: audit.auditProgram && audit.auditProgram.companyId === audit.process.companyId ? audit.auditProgram.code : null,
  ...auditRelationsView(audit as unknown as AuditWithRelations),
  findings: audit.findings.map((finding) => ({
    ...auditFindingView(finding),
    actions: finding.actions.map(auditActionView),
  })),
  checklists: audit.checklists.map(checklistView),
  checklistProgress: audit.checklists.map(checklistProgress).reduce(
    (total, progress) => ({
      total: total.total + progress.total,
      completed: total.completed + progress.completed,
      requiredPending: total.requiredPending + progress.requiredPending,
    }),
    { total: 0, completed: 0, requiredPending: 0 },
  ),
  evidenceFiles: audit.evidenceFiles.map(auditEvidenceFileView),
})

// Máquina de transiciones del flujo de auditoría. CLOSED y CANCELLED son terminales: no se sale
// de ellas y, salvo que se indique lo contrario, bloquean toda escritura posterior.
const auditTransitions: Record<AuditStatus, AuditStatus[]> = {
  [AuditStatus.PLANNED]: [AuditStatus.IN_PROGRESS, AuditStatus.CANCELLED],
  [AuditStatus.IN_PROGRESS]: [AuditStatus.CLOSED, AuditStatus.CANCELLED],
  [AuditStatus.CLOSED]: [],
  [AuditStatus.CANCELLED]: [],
}
const canTransitionAudit = (from: AuditStatus, to: AuditStatus): boolean =>
  from !== to && auditTransitions[from].includes(to)

const isTerminalAuditStatus = (status: AuditStatus): boolean =>
  status === AuditStatus.CLOSED || status === AuditStatus.CANCELLED

// Flujo de un hallazgo: solo avances hacia adelante; VERIFIED es terminal.
const auditFindingTransitions: Record<AuditFindingStatus, AuditFindingStatus[]> = {
  [AuditFindingStatus.OPEN]: [AuditFindingStatus.IN_PROGRESS, AuditFindingStatus.RESOLVED],
  [AuditFindingStatus.IN_PROGRESS]: [AuditFindingStatus.RESOLVED],
  [AuditFindingStatus.RESOLVED]: [AuditFindingStatus.VERIFIED],
  [AuditFindingStatus.VERIFIED]: [],
}
const canTransitionAuditFinding = (from: AuditFindingStatus, to: AuditFindingStatus): boolean =>
  from !== to && auditFindingTransitions[from].includes(to)

// Flujo de una acción correctiva. Las acciones integrales pueden pasar directamente de OPEN a
// COMPLETED cuando la finalización explícita supera todas sus validaciones; las acciones legadas
// mantienen la transición OPEN -> IN_PROGRESS -> COMPLETED. CANCELLED y COMPLETED son terminales.
const auditActionTransitions: Record<AuditCorrectiveActionStatus, AuditCorrectiveActionStatus[]> = {
  [AuditCorrectiveActionStatus.OPEN]: [AuditCorrectiveActionStatus.IN_PROGRESS, AuditCorrectiveActionStatus.CANCELLED],
  [AuditCorrectiveActionStatus.IN_PROGRESS]: [AuditCorrectiveActionStatus.COMPLETED, AuditCorrectiveActionStatus.CANCELLED],
  [AuditCorrectiveActionStatus.COMPLETED]: [],
  [AuditCorrectiveActionStatus.CANCELLED]: [],
}
const canTransitionAuditAction = (from: AuditCorrectiveActionStatus, to: AuditCorrectiveActionStatus, workflowVersion?: number): boolean =>
  from !== to && (auditActionTransitions[from].includes(to) || (workflowVersion === 1 && from === AuditCorrectiveActionStatus.OPEN && to === AuditCorrectiveActionStatus.COMPLETED))

const auditActionStatusNames: Record<AuditCorrectiveActionStatus, string> = {
  [AuditCorrectiveActionStatus.OPEN]: 'Abierta',
  [AuditCorrectiveActionStatus.IN_PROGRESS]: 'En curso',
  [AuditCorrectiveActionStatus.COMPLETED]: 'Completada',
  [AuditCorrectiveActionStatus.CANCELLED]: 'Cancelada',
}

const auditStatusNames: Record<AuditStatus, string> = {
  [AuditStatus.PLANNED]: 'Planificada',
  [AuditStatus.IN_PROGRESS]: 'En curso',
  [AuditStatus.CLOSED]: 'Cerrada',
  [AuditStatus.CANCELLED]: 'Cancelada',
}
const auditFindingStatusNames: Record<AuditFindingStatus, string> = {
  [AuditFindingStatus.OPEN]: 'Abierto',
  [AuditFindingStatus.IN_PROGRESS]: 'En curso',
  [AuditFindingStatus.RESOLVED]: 'Resuelto',
  [AuditFindingStatus.VERIFIED]: 'Verificado',
}

// Única vía de escritura del historial y siempre desde el backend con el cliente (db o tx) de la
// operación auditada: no existe endpoint que reciba eventos del cliente (mismo contrato que
// riskAuditWrite y procedureHistoryWrite).
const auditEventWrite = (client: RiskAuditClient, data: {
  auditId: string
  eventType: AuditEventType
  summary: string
  actor: RiskAuditActor | null | undefined
  changes?: RiskAuditChange[]
  metadata?: Record<string, unknown>
}) => client.auditEvent.create({
  data: {
    auditId: data.auditId,
    eventType: data.eventType,
    summary: data.summary,
    ...(data.changes && data.changes.length > 0 ? { changes: data.changes as unknown as Prisma.InputJsonValue } : {}),
    ...(data.metadata ? { metadata: data.metadata as unknown as Prisma.InputJsonValue } : {}),
    ...auditActorFields(data.actor),
  },
})

const auditEventInclude = { actor: { select: { id: true, name: true } } } as const
type AuditEventWithActor = Prisma.AuditEventGetPayload<{ include: typeof auditEventInclude }>
const auditEventView = (event: AuditEventWithActor) => ({
  id: event.id,
  auditId: event.auditId,
  eventType: event.eventType,
  summary: event.summary,
  actorId: event.actorId,
  actor: event.actor,
  actorName: event.actorName,
  actorEmail: event.actorEmail,
  occurredAt: event.occurredAt,
  changes: Array.isArray(event.changes) ? event.changes : [],
  metadata: riskAuditMetadataView(event.metadata),
})

const auditCreationChanges = (audit: AuditWithInclude): RiskAuditChange[] => [
  { field: 'code', label: 'Código', previousValue: null, newValue: auditValue(audit.code) },
  { field: 'title', label: 'Título', previousValue: null, newValue: auditValue(audit.title) },
  { field: 'auditType', label: 'Tipo de auditoría', previousValue: null, newValue: auditValue(audit.auditType) },
  { field: 'scope', label: 'Alcance', previousValue: null, newValue: auditValue(audit.scope) },
  { field: 'criteria', label: 'Criterios', previousValue: null, newValue: auditValue(audit.criteria) },
  { field: 'plannedDate', label: 'Fecha planificada', previousValue: null, newValue: auditValue(audit.plannedDate) },
  { field: 'plannedEndDate', label: 'Fecha de finalización planificada', previousValue: null, newValue: auditValue(audit.plannedEndDate) },
  { field: 'leadAuditorId', label: 'Auditor líder', previousValue: null, newValue: audit.leadAuditor?.name ?? null },
  { field: 'responsibleId', label: 'Responsable', previousValue: null, newValue: audit.responsible?.name ?? null },
]

/**
 * Diferencia campo a campo entre la auditoría guardada y el payload de PATCH. Solo se registran
 * campos editables; los usuarios se muestran por nombre, con el nombre nuevo resuelto por la ruta.
 */
const updatedAuditChanges = (existing: AuditWithInclude, data: Prisma.AuditUncheckedUpdateInput, people: { leadAuditor?: string | null; responsible?: string | null }): RiskAuditChange[] => {
  const changes: RiskAuditChange[] = []
  const pushIfChanged = (field: string, label: string, previous: unknown, next: unknown) => {
    if (next === undefined) return
    const previousValue = auditValue(previous)
    const newValue = auditValue(next)
    if (previousValue === newValue) return
    changes.push({ field, label, previousValue, newValue })
  }
  pushIfChanged('title', 'Título', existing.title, data.title)
  pushIfChanged('auditType', 'Tipo de auditoría', existing.auditType, data.auditType)
  pushIfChanged('scope', 'Alcance', existing.scope, data.scope)
  pushIfChanged('objectives', 'Objetivos', existing.objectives, data.objectives)
  pushIfChanged('criteria', 'Criterios', existing.criteria, data.criteria)
  pushIfChanged('plannedDate', 'Fecha planificada', existing.plannedDate, data.plannedDate)
  pushIfChanged('plannedEndDate', 'Fecha de finalización planificada', existing.plannedEndDate, data.plannedEndDate)
  if (data.leadAuditorId !== undefined && data.leadAuditorId !== existing.leadAuditorId) {
    changes.push({ field: 'leadAuditorId', label: 'Auditor líder', previousValue: existing.leadAuditor?.name ?? null, newValue: people.leadAuditor ?? null })
  }
  if (data.responsibleId !== undefined && data.responsibleId !== existing.responsibleId) {
    changes.push({ field: 'responsibleId', label: 'Responsable', previousValue: existing.responsible?.name ?? null, newValue: people.responsible ?? null })
  }
  return changes
}

const findingAuditChanges = (previous: { title: string; description: string; type: string; severity: string; dueDate: Date | null; responsibleName: string | null; itemId: string | null; itemDescription: string | null; processId: string | null; processName: string | null; procedureId: string | null; procedureName: string | null; efficacyVerification: string | null } | null, next: { title?: string; description?: string; type?: string; severity?: string; dueDate?: Date | null; responsibleName?: string | null; itemId?: string | null; itemDescription?: string | null; processId?: string | null; processName?: string | null; procedureId?: string | null; procedureName?: string | null; efficacyVerification?: string | null }): RiskAuditChange[] => {
  const rows: Array<{ field: string; label: string; previousValue: ProcessChangeValue; newValue: ProcessChangeValue }> = [
    { field: 'title', label: 'Título del hallazgo', previousValue: previous?.title ?? null, newValue: next.title !== undefined ? next.title : previous?.title ?? null },
    { field: 'description', label: 'Descripción del hallazgo', previousValue: previous?.description ?? null, newValue: next.description !== undefined ? next.description : previous?.description ?? null },
    { field: 'type', label: 'Tipo', previousValue: previous?.type ?? null, newValue: next.type !== undefined ? next.type : previous?.type ?? null },
    { field: 'severity', label: 'Severidad', previousValue: previous?.severity ?? null, newValue: next.severity !== undefined ? next.severity : previous?.severity ?? null },
    { field: 'dueDate', label: 'Fecha límite', previousValue: auditValue(previous?.dueDate ?? null), newValue: next.dueDate !== undefined ? auditValue(next.dueDate) : auditValue(previous?.dueDate ?? null) },
    { field: 'responsibleId', label: 'Responsable del hallazgo', previousValue: previous?.responsibleName ?? null, newValue: next.responsibleName !== undefined ? next.responsibleName : previous?.responsibleName ?? null },
    { field: 'itemId', label: 'Ítem de la lista de verificación', previousValue: previous?.itemDescription ?? null, newValue: next.itemDescription !== undefined ? next.itemDescription : previous?.itemDescription ?? null },
    { field: 'processId', label: 'Proceso relacionado', previousValue: previous?.processName ?? null, newValue: next.processName !== undefined ? next.processName : previous?.processName ?? null },
    { field: 'procedureId', label: 'Procedimiento relacionado', previousValue: previous?.procedureName ?? null, newValue: next.procedureName !== undefined ? next.procedureName : previous?.procedureName ?? null },
    { field: 'efficacyVerification', label: 'Verificación de eficacia', previousValue: previous?.efficacyVerification ?? null, newValue: next.efficacyVerification !== undefined ? next.efficacyVerification : previous?.efficacyVerification ?? null },
  ]
  return rows.filter((row) => row.previousValue !== row.newValue)
}

const auditEvidenceAuditChanges = (previous: { name: string; description: string; url: string; findingId: string | null; actionId?: string | null } | null, next: { name?: string; description?: string; url?: string; findingId?: string | null; actionId?: string | null }): RiskAuditChange[] => {
  const rows: Array<{ field: string; label: string; previousValue: ProcessChangeValue; newValue: ProcessChangeValue }> = [
    { field: 'name', label: 'Nombre de la evidencia', previousValue: previous?.name ?? null, newValue: next.name !== undefined ? next.name : previous?.name ?? null },
    { field: 'description', label: 'Descripción de la evidencia', previousValue: previous?.description ?? null, newValue: next.description !== undefined ? next.description : previous?.description ?? null },
    { field: 'url', label: 'Enlace de la evidencia', previousValue: previous?.url ?? null, newValue: next.url !== undefined ? next.url : previous?.url ?? null },
    { field: 'findingId', label: 'Hallazgo asociado', previousValue: previous?.findingId ?? null, newValue: next.findingId !== undefined ? next.findingId : previous?.findingId ?? null },
    { field: 'actionId', label: 'Acción correctiva asociada', previousValue: previous?.actionId ?? null, newValue: next.actionId !== undefined ? next.actionId : previous?.actionId ?? null },
  ]
  return rows.filter((row) => row.previousValue !== row.newValue)
}

// Prefijo del código automático de auditoría; la numeración es por empresa (no global como
// RiskCodeSequence) y se serializa con advisory lock sobre el id de la empresa.
const auditCodePrefix = 'AUD'
const auditCodePattern = /^AUD-(\d{3,})$/

export const nextAuditCode = (codes: readonly (string | null | undefined)[]): string => {
  const usedNumbers = new Set(
    codes.flatMap((code) => {
      const match = code?.match(auditCodePattern)
      return match ? [Number(match[1])] : []
    }),
  )
  let nextNumber = 1
  while (usedNumbers.has(nextNumber)) nextNumber += 1
  return `${auditCodePrefix}-${String(nextNumber).padStart(3, '0')}`
}

/**
 * Alta de una auditoría con su código automático y su evento AUDIT_CREATED en la MISMA transacción.
 * El código es único dentro de la empresa: se toma advisory lock sobre companyId, se escanean los
 * códigos de la empresa y se emite el siguiente libre. El índice único (processId, code) actúa
 * como red de seguridad y withCodeRetry reinicia la transacción ante un hipotético conflicto.
 * Los vínculos con procesos y procedimientos adicionales (ya validados contra la empresa por la
 * ruta) se crean en la misma transacción: una auditoría nunca queda a medias.
 */
const createAuditWithCode = async (db: PrismaClient, actor: RiskAuditActor, processId: string, companyId: string, data: Omit<Prisma.AuditUncheckedCreateInput, 'code' | 'processId'>, relations?: { processIds?: string[]; procedureIds?: string[] }): Promise<AuditWithInclude> => {
  return withCodeRetry(() => db.$transaction(async (tx) => {
    if (typeof data.leadAuditorId === 'string') await assertActiveAssignmentUser(tx, data.leadAuditorId, companyId, 'Lead auditor')
    if (typeof data.responsibleId === 'string') await assertActiveAssignmentUser(tx, data.responsibleId, companyId, 'Audit responsible')
    if (typeof tx.$queryRaw === 'function') {
      await tx.$queryRaw`
        WITH advisory_lock AS MATERIALIZED (
          SELECT pg_advisory_xact_lock(hashtext(${companyId}))
        )
        SELECT true AS locked
        FROM advisory_lock
      `
    }
    const existing = await tx.audit.findMany({
      where: { process: { companyId } },
      select: { code: true },
    })
    const code = nextAuditCode(existing.map((audit) => audit.code))
    const audit = await tx.audit.create({ data: { ...data, processId, code }, include: auditInclude })
    const relatedProcessIds = [...new Set(relations?.processIds ?? [])].filter((id) => id !== processId)
    const procedureIds = [...new Set(relations?.procedureIds ?? [])]
    if (relatedProcessIds.length > 0) {
      await tx.auditProcess.createMany({
        data: relatedProcessIds.map((relatedId) => ({ auditId: audit.id, processId: relatedId })),
        skipDuplicates: true,
      })
    }
    if (procedureIds.length > 0) {
      await tx.auditProcedure.createMany({
        data: procedureIds.map((procedureId) => ({ auditId: audit.id, procedureId })),
        skipDuplicates: true,
      })
    }
    await auditEventWrite(tx, {
      auditId: audit.id,
      eventType: 'AUDIT_CREATED',
      summary: `Auditoría ${code} creada`,
      actor,
      changes: auditCreationChanges(audit),
      ...(relatedProcessIds.length > 0 || procedureIds.length > 0
        ? { metadata: { relatedProcessIds, procedureIds } }
        : {}),
    })
    return audit
  }))
}

const actionItemToTicketStatus: Record<ActionItemStatus, TicketStatus> = {
  [ActionItemStatus.PENDING]: TicketStatus.OPEN,
  [ActionItemStatus.IN_PROGRESS]: TicketStatus.IN_PROGRESS,
  [ActionItemStatus.COMPLETED]: TicketStatus.RESOLVED,
  [ActionItemStatus.CANCELLED]: TicketStatus.CLOSED,
}

const actionItemToTicketPriority: Record<Priority, TicketPriority> = {
  [Priority.LOW]: TicketPriority.LOW,
  [Priority.MEDIUM]: TicketPriority.MEDIUM,
  [Priority.HIGH]: TicketPriority.HIGH,
}

/**
 * Sentido inverso de actionItemToTicketStatus, usado solo por PATCH /api/tickets/:id: es la única
 * escritura que llega desde la pantalla de Tickets, y ahí quien decide el estado es el ticket. La
 * tarea vinculada es la fuente de verdad que Ponderación lee para el progreso de sus tarjetas
 * (ActionItem.status), así que acompañe el cambio. Resuelto y cerrado cuentan como terminados para
 * la tarea, y solo se sincroniza cuando el estado del ticket cambia de verdad: un ticket que ya
 * estaba cerrado por una cancelación no se marca completado al editarlo sin tocar el estado.
 */
const ticketStatusToActionItemStatus: Record<TicketStatus, ActionItemStatus> = {
  [TicketStatus.OPEN]: ActionItemStatus.PENDING,
  [TicketStatus.IN_PROGRESS]: ActionItemStatus.IN_PROGRESS,
  [TicketStatus.RESOLVED]: ActionItemStatus.COMPLETED,
  [TicketStatus.CLOSED]: ActionItemStatus.COMPLETED,
}

/**
 * Aviso "el plan de mitigación quedó completo": se lo manda al creador del riesgo y a su dueño
 * (sin duplicar ids si son la misma persona; si un riesgo legado no tiene evento de creación o no
 * tiene dueño, el destinatario faltante se descarta y con ninguno no se avisa).
 *
 * Se ejecuta DESPUÉS de escribir la actividad completada y DENTRO de la misma transacción de
 * negocio: la condición se evalúa sobre los datos reales de esa transacción (misma vista de los
 * planes y actividades que acaba de modificar la petición), no sobre un snapshot leído antes de
 * empezar. Así dos peticiones concurrentes que cierren el último pendiente juntas no pueden dejar
 * el plan completo sin aviso, porque cada transacción ve primero su propia escritura y luego
 * espera la otra antes de decidir.
 *
 * El aviso es idempotente por diseño (mismo link por usuario): antes de insertar se busca ya
 * existente con ese link, y solo si no está se crea. La comprobación vive en la misma
 * transacción, así que en la carrera entre dos cierres simultáneos la segunda transacción se queda
 * esperando y al leer ve la notificación que ya insertó la primera. Preferimos que en el peor
 * caso (una doble escritura de la notificación a milisegundos de distancia, ante el mismo enlace)
 * se repita el aviso a que un cierre concurrente deje el riesgo completo sin notificar a nadie.
 */
const notifyMitigationPlanCompleted = async (client: RiskAuditClient, actionPlanId: string): Promise<void> => {
  const plan = await client.actionPlan.findUnique({ where: { id: actionPlanId }, select: { id: true, riskId: true } })
  // Plan sin riesgo asociado (p. ej. las tareas generadas desde ponderación, o un plan todavía
  // no vinculado): no hay riesgo cuya mitigación haya terminado.
  if (!plan?.riskId) return
  const risk = await client.risk.findUnique({
    where: { id: plan.riskId },
    select: {
      id: true,
      code: true,
       name: true,
       processId: true,
       process: { select: { companyId: true } },
       riskOwnerId: true,
      // Quien se comprometió con ejecutar la mitigación: si el riesgo lo tiene, el aviso es solo
      // para él (los destinatarios resuelven el resto: sin responsable, creador + dueño).
      mitigationOwnerId: true,
      // El creador no es una columna del riesgo: queda en el historial como RISK_CREATED.
      auditEvents: {
        where: { eventType: RiskAuditEventType.RISK_CREATED },
        orderBy: { occurredAt: 'asc' },
        take: 1,
        select: { actorId: true },
      },
      // El estado se lee de las relaciones persistidas: si el riesgo no tiene planes, o uno de
      // sus planes quedó sin actividades, no hay nada completado. El ticket de cada actividad
      // viaja junto (cuando existe) para corroborar que su estado real también está cerrado.
      mitigationPlans: { select: { id: true, items: { select: { status: true, ticket: { select: { status: true } } } } } },
    },
  })
  if (!risk) return
  const plansSnapshot = risk.mitigationPlans.map((plan) => ({
    id: plan.id,
    items: plan.items.map((item) => ({ status: item.status, ticketStatus: item.ticket?.status ?? null })),
  }))
  if (!mitigationPlansCompleted(plansSnapshot)) return
  const candidateIds = mitigationNotificationRecipients(risk.mitigationOwnerId, risk.riskOwnerId, risk.auditEvents[0]?.actorId)
  if (candidateIds.length === 0) return
  const link = riskResidualSectionLink(risk.processId, risk.id)
  const { title, body } = mitigationCompletedNotification(risk)
  await lockNotificationRecipients(client, candidateIds)
  for (const recipientId of candidateIds) {
    await createNotificationIfAbsent(client, { userId: recipientId, title, body, link }, { companyId: risk.process.companyId })
  }
}

const ticketDataFromActionItem = (item: { title: string; description: string; status: ActionItemStatus; priority: Priority; responsibleId: string | null; dueDate: Date | null; actionItemId: string; createdById: string }, assignedToId = item.responsibleId) => ({
  title: item.title,
  description: item.description,
  status: actionItemToTicketStatus[item.status],
  priority: actionItemToTicketPriority[item.priority],
  assignedToId,
  dueDate: item.dueDate,
  actionItemId: item.actionItemId,
  createdById: item.createdById,
})

/**
 * Reúne las estrategias de un diagnóstico desde sus tres fuentes y les engancha la ponderación que
 * ya está guardada: los cruces desde StrategicCrossWeighting, y las de IA y Checky desde
 * StrategyWeighting, que se localiza por el hash del texto. Es de solo lectura.
 *
 * Vive fuera de las rutas a propósito: la lectura la usa GET /diagnostics/:id/strategies y también
 * la revalidación de PUT /diagnostics/:id/strategies/weighting, que necesita exactamente la misma
 * consolidación para comprobar que un sourceRef recibido de verdad pertenece a este diagnóstico. Si
 * las dos rutas tuvieran su propia consulta, el ancla que valida una podría no ser la que ve la otra.
 * acceptedOnly se usa exclusivamente por Ponderación para recibir la lista de estrategias aceptadas
 * en Checky; el contexto de Checky conserva la consolidación completa.
 */
const loadDiagnosticStrategies = async (db: PrismaClient | Prisma.TransactionClient, diagnosticId: string, acceptedOnly = false): Promise<StrategyForPrioritization[]> => {
  const [analysis, crosses, acceptedSuggestions, storedWeightings, strategyTaskPlans] = await Promise.all([
    db.aIAnalysis.findUnique({ where: { diagnosticId }, select: { id: true, foStrategies: true, doStrategies: true, faStrategies: true, daStrategies: true } }),
    db.strategicCross.findMany({ where: { diagnosticId }, include: { ...crossInclude, weighting: true }, orderBy: { updatedAt: 'desc' } }),
    // El filtro por diagnosticId en la sesión es lo que mantiene el aislamiento: una sugerencia de
    // otra empresa nunca llega a la lista aunque el id del mensaje sea válido.
    db.checkyMessage.findMany({
      where: { role: 'CHECKY', status: 'ACCEPTED', session: { diagnosticId } },
      select: { id: true, category: true, evidenceIds: true, suggestedStrategyTitle: true, suggestedStrategyDescription: true },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    }),
    db.strategyWeighting.findMany({ where: { diagnosticId } }),
    db.actionPlan.findMany({
      where: { diagnosticId, strategySource: { not: null }, strategySourceRef: { not: null } },
      select: {
        id: true,
        strategySource: true,
        strategySourceRef: true,
        strategyTitle: true,
        strategyDescription: true,
        items: {
          orderBy: { createdAt: 'asc' },
          select: {
            id: true,
            title: true,
            status: true,
            responsibleId: true,
            responsible: { select: { id: true, name: true, isActive: true } },
            dueDate: true,
            ticket: { select: { id: true, status: true } },
          },
        },
      },
    }),
  ])

  const aiStrategies: AiStrategySource[] = []
  if (analysis) {
    const byQuadrant = { FO: analysis.foStrategies, DO: analysis.doStrategies, FA: analysis.faStrategies, DA: analysis.daStrategies }
    for (const quadrant of AI_STRATEGY_QUADRANTS) {
      readAiStrategyTexts(byQuadrant[quadrant]).forEach((text, index) => aiStrategies.push({ analysisId: analysis.id, quadrant, index, text }))
    }
  }

  // Los factores citados por la sugerencia solo se leen si hay sugerencias que resolver, y siempre
  // acotados a este diagnóstico. Si la pareja viene de un cruce citado, se traen además los factores
  // de ese cruce: son los que hay que validar para saber si la sugerencia sí tiene pareja DOFA.
  const crossRefs: CheckyCrossRef[] = crosses.map((cross) => ({ id: cross.id, factor1Id: cross.factor1Id, factor2Id: cross.factor2Id }))
  const citedCrossIds = new Set(acceptedSuggestions.flatMap((suggestion) => suggestion.evidenceIds).filter((id) => crossRefs.some((cross) => cross.id === id)))
  const citedFactorIds = new Set([
    ...acceptedSuggestions.flatMap((suggestion) => suggestion.evidenceIds),
    ...crossRefs.filter((cross) => citedCrossIds.has(cross.id)).flatMap((cross) => [cross.factor1Id, cross.factor2Id]),
  ])
  const citedItems = citedFactorIds.size > 0
    ? await db.sWOTItem.findMany({ where: { id: { in: [...citedFactorIds] }, swot: { diagnosticId } }, select: { id: true, type: true, description: true } })
    : []
  const factorById = new Map<string, StrategyFactor>(citedItems.map((item) => [item.id, { id: item.id, type: item.type, description: item.description }]))

  // Mismo gate que en la escritura: una sugerencia de estrategia sin pareja DOFA válida no se
  // proyecta en Checky ni en los endpoints de estrategias, aunque esté aceptada y guardada.
  const usableSuggestions = filterCheckySuggestions(acceptedSuggestions, citedItems, crossRefs)
  // Una sugerencia puede citar el cruce en lugar de los dos factores: la pareja ya se resolvió arriba,
  // así que aquí se desdobla el cruce en sus factores para que la estrategia muestre de qué DOFA vive.
  const factorsOfCitedCross = new Map(crossRefs.filter((cross) => citedCrossIds.has(cross.id)).map((cross) => [cross.id, [cross.factor1Id, cross.factor2Id]]))
  const checkySuggestions: CheckyStrategySource[] = usableSuggestions.map((suggestion) => ({
    messageId: suggestion.id,
    category: suggestion.category ?? '',
    evidenceIds: suggestion.evidenceIds,
    title: suggestion.suggestedStrategyTitle,
    description: suggestion.suggestedStrategyDescription,
    factors: suggestion.evidenceIds
      .flatMap((id) => factorsOfCitedCross.get(id) ?? [id])
      .map((id) => factorById.get(id))
      .filter((item): item is StrategyFactor => item !== undefined),
  }))

  const crossSources: CrossStrategySource[] = crosses.map((cross) => ({
    id: cross.id,
    crossType: cross.crossType,
    origin: cross.origin,
    factor1: { id: cross.factor1.id, type: cross.factor1.type, description: cross.factor1.description },
    factor2: { id: cross.factor2.id, type: cross.factor2.type, description: cross.factor2.description },
    strategy: cross.strategy,
    strategyStatus: cross.strategyStatus,
    weighting: cross.weighting
      ? {
          id: cross.weighting.id,
          crossId: cross.weighting.crossId,
          impactoEstrategico: cross.weighting.impactoEstrategico,
          viabilidad: cross.weighting.viabilidad,
          urgencia: cross.weighting.urgencia,
          sinergiaInterna: cross.weighting.sinergiaInterna,
          impactoReputacional: cross.weighting.impactoReputacional,
          weightedScore: cross.weighting.weightedScore,
        }
      : null,
  }))

  const sources = acceptedOnly
    ? (() => {
        // Ponderación muestra la aceptación explícita hecha en Checky, y esa pantalla acepta dos
        // cosas: las sugerencias de Checky y la estrategia de un cruce de la matriz DOFA que la
        // persona aceptó ahí mismo. El cruce entra con su fuente STRATEGIC_CROSS y con la
        // ponderación que ya tiene en la matriz; el análisis con IA sigue fuera.
        // Un texto que ya es una sugerencia aceptada no se suma dos veces: gana la sugerencia, que
        // es la que la persona vio aceptar y la que desde aquí se puede valorar.
        const acceptedByText = new Set(checkySuggestions.map((suggestion) => normalizeStrategyText(suggestion.description ?? '')))
        const acceptedCrosses = crossSources.filter((cross) => {
          const description = cross.strategy?.trim() ?? ''
          return description.length > 0 && cross.strategyStatus === 'ACCEPTED' && !acceptedByText.has(normalizeStrategyText(description))
        })
        return { crosses: acceptedCrosses, aiStrategies: [], checkySuggestions, includeMissingCrossStrategies: true }
      })()
    : { crosses: crossSources, aiStrategies, checkySuggestions }
  const strategies = collectStrategies({ ...sources, weightings: indexStrategyWeightings(storedWeightings) })
  return strategies.map((strategy) => ({
    ...strategy,
    actionPlan: strategyTaskPlans.find((plan) => plan.strategySource === strategy.source && plan.strategySourceRef === strategySourceRef(strategy.description)) ?? null,
  }))
}

const sanitizedStrategyView = (strategy: StrategyForPrioritization, items: readonly SwotTextItem[]): StrategyForPrioritization => ({
  ...strategy,
  title: sanitizeTextWithSwotItems(strategy.title, items),
  description: sanitizeTextWithSwotItems(strategy.description, items),
  actionPlan: strategy.actionPlan
    ? {
        ...strategy.actionPlan,
        strategyTitle: strategy.actionPlan.strategyTitle === null ? null : sanitizeTextWithSwotItems(strategy.actionPlan.strategyTitle, items),
        strategyDescription: strategy.actionPlan.strategyDescription === null ? null : sanitizeTextWithSwotItems(strategy.actionPlan.strategyDescription, items),
      }
    : null,
})

const sanitizeCrossAnalysis = (analysis: CrossAnalysisResult, items: readonly SwotTextItem[]): CrossAnalysisResult => ({
  ...analysis,
  relevance: sanitizeTextWithSwotItems(analysis.relevance, items),
  strategy: sanitizeTextWithSwotItems(analysis.strategy, items),
  expectedImpact: sanitizeTextWithSwotItems(analysis.expectedImpact, items),
  risks: analysis.risks.map((text) => sanitizeTextWithSwotItems(text, items)),
  opportunities: analysis.opportunities.map((text) => sanitizeTextWithSwotItems(text, items)),
  recommendation: sanitizeTextWithSwotItems(analysis.recommendation, items),
})

const strategyBandToActionPriority: Record<string, Priority> = {
  INMEDIATA: Priority.HIGH,
  CORTO_PLAZO: Priority.HIGH,
  MEDIANO_PLAZO: Priority.MEDIUM,
  LARGO_PLAZO: Priority.LOW,
}

type StrategicObjectiveIndicatorCandidate = {
  name: string | null
  description: string | null
  frequency: string | null
  formula: string | null
  dataSource: string | null
  unit: string | null
  reportResponsibleId: string | null
  monitorResponsibleId: string | null
  greenThreshold: string | null
  yellowThreshold: string | null
  redThreshold: string | null
  baselineValue: string | null
  targetValue: string | null
  measurementMethod: string | null
  deadline: Date | null
}

type StrategicObjectiveCandidate = {
  title: string
  statement: string
  specificCriteria: string | null
  measurableCriteria: string | null
  achievableCriteria: string | null
  relevantCriteria: string | null
  timeBoundCriteria: string | null
  indicators: StrategicObjectiveIndicatorCandidate[]
}

type StrategicObjectiveIndicatorInput = Partial<Omit<StrategicObjectiveIndicatorCandidate, 'deadline'>> & { deadline?: Date | string | null }

const strategicObjectiveIndicatorValue = (indicator: StrategicObjectiveIndicatorInput | null | undefined): StrategicObjectiveIndicatorCandidate | null => indicator ? {
  name: indicator.name ?? null,
  description: indicator.description ?? null,
  frequency: indicator.frequency ?? null,
  formula: indicator.formula ?? null,
  dataSource: indicator.dataSource ?? null,
  unit: indicator.unit ?? null,
  reportResponsibleId: indicator.reportResponsibleId ?? null,
  monitorResponsibleId: indicator.monitorResponsibleId ?? null,
  greenThreshold: indicator.greenThreshold ?? null,
  yellowThreshold: indicator.yellowThreshold ?? null,
  redThreshold: indicator.redThreshold ?? null,
  baselineValue: indicator.baselineValue ?? null,
  targetValue: indicator.targetValue ?? null,
  measurementMethod: indicator.measurementMethod ?? null,
  deadline: typeof indicator.deadline === 'string' ? calendarDateToUtc(indicator.deadline) : indicator.deadline ?? null,
} : null

const strategicObjectiveIndicatorValues = (indicators: Array<StrategicObjectiveIndicatorInput> | null | undefined, legacyIndicator?: StrategicObjectiveIndicatorInput | null) => {
  const candidates = [...(indicators ?? []), ...(legacyIndicator ? [legacyIndicator] : [])]
  const seen = new Set<string>()
  return candidates.flatMap((indicator) => {
    const normalized = strategicObjectiveIndicatorValue(indicator)
    if (!normalized) return []
    const signature = JSON.stringify(normalized)
    if (seen.has(signature)) return []
    seen.add(signature)
    return [normalized]
  })
}

const suggestionIndicatorsOf = (payload: { indicators?: Array<StrategicObjectiveIndicatorInput>; indicator?: StrategicObjectiveIndicatorInput | null }) => strategicObjectiveIndicatorValues(payload.indicators, payload.indicator)

const validateStrategicObjectiveIndicatorResponsibilities = async (
  client: PrismaClient | Prisma.TransactionClient,
  indicators: StrategicObjectiveIndicatorCandidate[],
  companyId: string,
) => {
  for (const indicator of indicators) {
    for (const userId of [indicator.reportResponsibleId, indicator.monitorResponsibleId]) {
      if (userId) await assertActiveAssignmentUser(client, userId, companyId, 'Responsible')
    }
  }
}

const strategicObjectiveMissingFields = (objective: StrategicObjectiveCandidate, options: { requireIndicatorConfiguration?: boolean } = {}): string[] => {
  const missing: string[] = []
  if (!objective.title.trim()) missing.push('title')
  if (!objective.statement.trim()) missing.push('statement')
  if (!objective.specificCriteria?.trim()) missing.push('specificCriteria')
  if (!objective.measurableCriteria?.trim()) missing.push('measurableCriteria')
  if (!objective.achievableCriteria?.trim()) missing.push('achievableCriteria')
  if (!objective.relevantCriteria?.trim()) missing.push('relevantCriteria')
  if (!objective.timeBoundCriteria?.trim()) missing.push('timeBoundCriteria')
  if (objective.indicators.length === 0) {
    missing.push('indicator')
    return missing
  }
  objective.indicators.forEach((indicator, index) => {
    const prefix = objective.indicators.length === 1 ? 'indicator' : `indicators[${index}]`
    if (!indicator.name?.trim()) missing.push(`${prefix}.name`)
    if (options.requireIndicatorConfiguration && !indicator.frequency?.trim()) missing.push(`${prefix}.frequency`)
    if (options.requireIndicatorConfiguration && !indicator.description?.trim()) missing.push(`${prefix}.description`)
    if (options.requireIndicatorConfiguration && !indicator.formula?.trim()) missing.push(`${prefix}.formula`)
    if (options.requireIndicatorConfiguration && !indicator.dataSource?.trim()) missing.push(`${prefix}.dataSource`)
    if (!indicator.unit?.trim()) missing.push(`${prefix}.unit`)
    if (!indicator.baselineValue?.trim()) missing.push(`${prefix}.baselineValue`)
    if (!indicator.targetValue?.trim()) missing.push(`${prefix}.targetValue`)
    if (!indicator.measurementMethod?.trim()) missing.push(`${prefix}.measurementMethod`)
    if (!indicator.deadline) missing.push(`${prefix}.deadline`)
  })
  return missing
}

const strategicObjectiveChangeLabels: Record<string, string> = {
  title: 'Título',
  statement: 'Declaración',
  specificCriteria: 'Criterio específico',
  measurableCriteria: 'Criterio medible',
  achievableCriteria: 'Criterio alcanzable',
  relevantCriteria: 'Criterio relevante',
  timeBoundCriteria: 'Criterio temporal',
  indicator: 'Indicador',
  indicators: 'Indicadores',
}

const strategicObjectiveUpdateChanges = (existing: StrategicObjectiveWithInclude, update: Record<string, unknown>): RiskAuditChange[] => Object.entries(update).flatMap(([field, value]) => {
  if (field !== 'indicator' && field !== 'indicators') return [{ field, label: strategicObjectiveChangeLabels[field] ?? field, previousValue: processChangeValue(existing[field as keyof typeof existing]), newValue: processChangeValue(value) }]
  const previous = existing.indicators[0]
  if (value === null) return Object.entries(previous ?? {}).map(([indicatorField, previousValue]) => ({ field: `indicator.${indicatorField}`, label: `Indicador: ${indicatorField}`, previousValue: processChangeValue(previousValue), newValue: null }))
  return Object.entries(value as Record<string, unknown>).map(([indicatorField, nextValue]) => ({ field: `indicator.${indicatorField}`, label: `Indicador: ${indicatorField}`, previousValue: processChangeValue(previous?.[indicatorField as keyof typeof previous]), newValue: processChangeValue(nextValue) }))
})


export const createApp = (db: PrismaClient = prisma, aiService: AIService = new AIService(), evidenceStorage: EvidenceStorage = createEvidenceStorage(), driveGateway: GoogleDriveGateway = new GoogleDriveGateway()) => {
  const app = express()
  app.disable('x-powered-by')
  app.set('trust proxy', env.TRUST_PROXY_HOPS)
  const frontendOrigin = new URL(env.FRONTEND_URL).origin
  app.use(cors({ origin: frontendOrigin, credentials: true }))
  app.use(express.json({ limit: '1mb' }))
  app.use(cookieParser())
  // FRONTEND_URL is the single explicit browser origin trusted for cookie-authenticated writes.
  // OAuth callback is a GET and is protected separately by its session-bound state parameter.
  app.use(csrfProtection({ trustedOrigins: new Set([frontendOrigin]), sessionCookieName: env.SESSION_COOKIE }))
  app.use((_request, response, next) => {
    response.setHeader('X-Content-Type-Options', 'nosniff')
    response.setHeader('X-Frame-Options', 'DENY')
    response.setHeader('Referrer-Policy', 'no-referrer')
    response.setHeader('X-Permitted-Cross-Domain-Policies', 'none')
    response.setHeader('Cache-Control', 'no-store')
    if (env.NODE_ENV === 'production') response.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains')
    next()
  })

  const authMiddleware = authenticate(db)
  const userWriteGuard = requireRole(Role.SUPERUSER, Role.COMPANY_ADMIN)
  const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many login attempts' } })
  const aiAnalysisLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 15, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many AI analysis requests' } })
  const checkyLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many Checky consultation requests' } })
  const localEvidenceStorage = createLocalEvidenceStorage()

  registerLearningRoutes({ app, db, authMiddleware, adminMiddleware: userWriteGuard })
  registerAuditProgramRoutes({ app, db, authMiddleware, adminMiddleware: userWriteGuard })
  registerAuditProgramProcessPriorityRoutes({ app, db, authMiddleware, adminMiddleware: userWriteGuard })
  registerAuditorRoutes({ app, db, authMiddleware, adminMiddleware: userWriteGuard, evidenceStorage, localEvidenceStorage })
  registerAuditTeamRoutes({ app, db, authMiddleware, adminMiddleware: userWriteGuard })
  registerAuditPlanRoutes({ app, db, authMiddleware, adminMiddleware: userWriteGuard })
  registerAuditReportRoutes({ app, db, authMiddleware, adminMiddleware: userWriteGuard })

  // Google Drive is retired for new traffic. Historical rows remain in PostgreSQL and are not
  // deleted by this change; callers must use the R2/local PDF evidence endpoints instead.
  app.use('/api', (request, response, next) => {
    const path = request.path
    if (path.includes('google-drive') || path.includes('drive-evidence')) {
      response.status(410).json({ error: 'Google Drive integration has been retired', reason: 'GOOGLE_DRIVE_RETIRED' })
      return
    }
    next()
  })

  const manageableCompany = async (request: Request, companyId: string) => {
    const company = await db.company.findUnique({ where: { id: companyId }, select: { id: true } })
    return company && canAccessCompany(request, company) ? company : null
  }
  const activeDriveConnection = (companyId: string) => db.companyGoogleDriveConnection.findFirst({ where: { companyId, status: 'CONNECTED' }, orderBy: { updatedAt: 'desc' }, select: { id: true, companyId: true, encryptedRefreshToken: true, rootFolderId: true, status: true } })
  /**
   * Resuelve la carpeta raíz autorizada del ticket. Prefiere la raíz configurada con
   * GOOGLE_DRIVE_EVIDENCE_ROOT_FOLDER_ID, pero con el scope `drive.file` Google responde 404 para
   * carpetas creadas fuera de la app (no visibles para ella), así que si esa raíz no está
   * accesible se cae a la raíz por empresa creada durante la conexión OAuth, siempre validada con
   * `verifyRootFolder` contra `evidentiaCompanyId` de la empresa. Si ninguna pasa, no se autoriza
   * nada. Cada fallo queda registrado con etapa, estado HTTP, código de Google y correlación.
   */
  const ticketDriveFolderContext = async (companyId: string, connection: Awaited<ReturnType<typeof activeDriveConnection>>, correlationId: string) => {
    if (!connection) return null
    if (!env.GOOGLE_DRIVE_EVIDENCE_ROOT_FOLDER_ID) {
      logGoogleDriveFlowFailure({ correlationId, stage: 'VERIFY_CONFIGURED_ROOT', reason: 'CONFIGURED_ROOT_MISSING', googleStatus: null, googleCode: null })
      return null
    }
    let stage: GoogleDriveFlowStage = 'DECRYPT_REFRESH_TOKEN'
    try {
      const token = decryptOAuthSecret(connection.encryptedRefreshToken)
      const configuredRootId = env.GOOGLE_DRIVE_EVIDENCE_ROOT_FOLDER_ID
      stage = 'VERIFY_CONFIGURED_ROOT'
      let rootFolderId: string | null = null
      const configuredProbe = await driveGateway.probeFolderRoot(token, configuredRootId)
      if (configuredProbe.accessible) {
        rootFolderId = configuredRootId
      } else {
        logGoogleDriveFlowFailure({ correlationId, stage, source: 'configured', reason: configuredProbe.reason, googleStatus: configuredProbe.status, googleCode: configuredProbe.code })
      }
      if (!rootFolderId) {
        stage = 'VERIFY_CONNECTION_ROOT'
        if (!connection.rootFolderId) {
          logGoogleDriveFlowFailure({ correlationId, stage, source: 'connection', reason: 'CONNECTION_ROOT_MISSING', googleStatus: null, googleCode: null })
          return null
        }
        const connectionProbe = await driveGateway.probeFolderRoot(token, connection.rootFolderId)
        if (!connectionProbe.accessible) {
          logGoogleDriveFlowFailure({ correlationId, stage, source: 'connection', reason: connectionProbe.reason, googleStatus: connectionProbe.status, googleCode: connectionProbe.code })
          return null
        }
        if (!await driveGateway.verifyRootFolder(token, connection.rootFolderId, companyId)) {
          logGoogleDriveFlowFailure({ correlationId, stage, source: 'connection', reason: 'ROOT_TENANT_MISMATCH', googleStatus: null, googleCode: null })
          return null
        }
        rootFolderId = connection.rootFolderId
      }
      logGoogleDriveFlowSuccess({ correlationId, stage, source: stage === 'VERIFY_CONFIGURED_ROOT' ? 'configured' : 'connection', googleStatus: 200 })
      stage = 'LOAD_COMPANY'
      const company = await db.company.findUnique({ where: { id: companyId }, select: { id: true, driveFolderId: true } })
      if (!company) {
        logGoogleDriveFlowFailure({ correlationId, stage, reason: 'COMPANY_NOT_FOUND', googleStatus: null, googleCode: null })
        return null
      }
      const properties = { evidentiaType: 'company-folder', evidentiaCompanyId: companyId }
      stage = 'VERIFY_COMPANY_FOLDER'
      const existingValid = company.driveFolderId
        ? await driveGateway.verifyFolder(token, company.driveFolderId, rootFolderId, properties)
        : false
      stage = 'ENSURE_COMPANY_FOLDER'
      const companyFolder = existingValid
        ? { id: company.driveFolderId!, name: null }
        : await driveGateway.ensureFolder(token, rootFolderId, properties, `Empresa ${companyId}`)
      if (company.driveFolderId !== companyFolder.id) {
        await db.company.update({ where: { id: companyId }, data: { driveFolderId: companyFolder.id } })
      }
      return { rootFolderId, companyFolderId: companyFolder.id, token }
    } catch (error) {
      logGoogleDriveFlowFailure({ correlationId, stage, ...googleDriveErrorFields(error) })
      throw error
    }
  }

  app.get('/api/health', (_request, response) => response.json({ status: 'ok' }))

  app.post('/api/auth/login', loginLimiter, asyncHandler(async (request, response) => {
    const parsed = loginSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid credentials format' })
      return
    }
    const user = await db.user.findUnique({ where: { email: parsed.data.email } })
    const valid = await bcrypt.compare(parsed.data.password, user?.passwordHash ?? DUMMY_PASSWORD_HASH)
    if (!user || !valid) {
      response.status(401).json({ error: 'Invalid email or password' })
      return
    }
    // bcrypt stays outside the transaction. The short transaction serializes the final active
    // check and session insert against deactivation on the same User row.
    const authenticated = await createSessionForActiveUser(db, user.id)
    if (!authenticated) {
      response.status(401).json({ error: 'Invalid email or password' })
      return
    }
    // The transaction has committed successfully before the cookie is added to the response.
    setSessionCookie(response, authenticated.session.token, authenticated.session.expiresAt)
    response.json({ user: publicUser(authenticated.user) })
  }))

  app.post('/api/auth/logout', asyncHandler(async (request, response) => {
    const token = request.cookies?.[env.SESSION_COOKIE]
    if (token) {
      await db.session.deleteMany({ where: { tokenHash: createHash('sha256').update(token).digest('hex') } })
    }
    clearSessionCookie(response)
    response.status(204).send()
  }))

  app.get('/api/auth/me', authMiddleware, (request, response) => response.json({ user: request.user }))

  // OAuth de Google Drive: el state se vincula a la sesión y al administrador que inició el flujo.
  app.post('/api/companies/:companyId/google-drive/oauth/start', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const company = await manageableCompany(request, String(request.params.companyId))
    if (!company || !request.sessionId || !request.user) {
      response.status(404).json({ error: 'Company not found' })
      return
    }
    const { verifier, challenge } = createPkcePair()
    const state = createOAuthState()
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000)
    await db.googleDriveOAuthState.create({
      data: {
        stateHash: hashOAuthState(state),
        companyId: company.id,
        initiatedById: request.user.id,
        sessionId: request.sessionId,
        encryptedVerifier: encryptOAuthSecret(verifier),
        expiresAt,
      },
    })
    try {
      response.json({ authorizationUrl: driveGateway.authorizationUrl(state, challenge), expiresAt })
    } catch (error) {
      response.status(error instanceof GoogleDriveError && error.code === 'OAUTH_NOT_CONFIGURED' ? 503 : 500).json({ error: 'Google OAuth is not configured' })
    }
  }))

  app.get('/api/google-drive/oauth/callback', authMiddleware, asyncHandler(async (request, response) => {
    const stateValue = typeof request.query.state === 'string' ? request.query.state : ''
    const code = typeof request.query.code === 'string' ? request.query.code : ''
    const oauthError = typeof request.query.error === 'string' ? request.query.error : ''
    if (oauthError) {
      response.status(400).send('Google OAuth was not completed.')
      return
    }
    if (!stateValue || !code || !request.user || !request.sessionId) {
      response.status(400).send('Invalid Google OAuth callback.')
      return
    }
    const pending = await db.googleDriveOAuthState.findUnique({ where: { stateHash: hashOAuthState(stateValue) } })
    const now = new Date()
    if (!pending || pending.consumedAt || pending.expiresAt <= now || pending.sessionId !== request.sessionId || pending.initiatedById !== request.user.id) {
      response.status(400).send('Invalid or expired Google OAuth state.')
      return
    }
    const company = await manageableCompany(request, pending.companyId)
    if (!company || !pending.encryptedVerifier) {
      response.status(404).send('Company not found.')
      return
    }
    const consumed = await db.googleDriveOAuthState.updateMany({ where: { id: pending.id, consumedAt: null, expiresAt: { gt: now } }, data: { consumedAt: now } })
    if (consumed.count !== 1) {
      response.status(400).send('Invalid or expired Google OAuth state.')
      return
    }
    const correlationId = randomUUID()
    let stage: GoogleDriveOAuthCallbackStage = 'EXCHANGE_CODE'
    try {
      const tokens = await driveGateway.exchangeCode(code, decryptOAuthSecret(pending.encryptedVerifier))
      stage = 'VALIDATE_REFRESH_TOKEN'
      if (!tokens.refresh_token) throw new GoogleDriveError('Google did not return a refresh token', { code: 'REFRESH_TOKEN_MISSING' })
      stage = 'IDENTITY'
      const identity = await driveGateway.identity(tokens)
      stage = 'ENSURE_ROOT_FOLDER'
      const root = await driveGateway.ensureRootFolder(tokens.refresh_token, company.id)
      stage = 'ENCRYPT_REFRESH_TOKEN'
      const encryptedRefreshToken = encryptOAuthSecret(tokens.refresh_token)
      stage = 'PERSIST_CONNECTION'
      await db.$transaction(async (tx) => {
        if (typeof tx.$queryRaw === 'function') await tx.$queryRaw`SELECT "id" FROM "Company" WHERE "id" = ${company.id} FOR UPDATE`
        await tx.companyGoogleDriveConnection.updateMany({ where: { companyId: company.id, status: 'CONNECTED' }, data: { status: 'DISCONNECTED', disconnectedAt: now } })
        const previous = await tx.companyGoogleDriveConnection.findFirst({ where: { companyId: company.id, googleSubject: identity.subject, status: { in: ['DISCONNECTED', 'REAUTH_REQUIRED'] } }, orderBy: { updatedAt: 'desc' } })
        if (previous) {
          await tx.companyGoogleDriveConnection.update({ where: { id: previous.id }, data: { encryptedRefreshToken, googleAccountEmail: identity.email, rootFolderId: root.id, scopes: [env.GOOGLE_DRIVE_SCOPE], status: 'CONNECTED', lastError: null, lastErrorCode: null, disconnectedAt: null, lastRefreshAt: now } })
        } else {
          await tx.companyGoogleDriveConnection.create({ data: { companyId: company.id, encryptedRefreshToken, googleSubject: identity.subject, googleAccountEmail: identity.email, rootFolderId: root.id, scopes: [env.GOOGLE_DRIVE_SCOPE], status: 'CONNECTED', lastRefreshAt: now } })
        }
      })
      response.type('html').send('<!doctype html><title>Google Drive conectado</title><p>Google Drive conectado. Puedes cerrar esta ventana.</p>')
    } catch (error) {
      console.error('[google-drive/oauth/callback]', googleDriveOAuthFailureDetails(error, stage, correlationId))
      const status = error instanceof GoogleDriveError && error.code === 'OAUTH_NOT_CONFIGURED' ? 503 : 502
      response.status(status).send('No se pudo conectar Google Drive. Intenta nuevamente.')
    }
  }))

  app.get('/api/companies/:companyId/google-drive', authMiddleware, asyncHandler(async (request, response) => {
    const company = await manageableCompany(request, String(request.params.companyId))
    if (!company) {
      response.status(404).json({ error: 'Company not found' })
      return
    }
    const connection = await db.companyGoogleDriveConnection.findFirst({ where: { companyId: company.id, status: 'CONNECTED' }, orderBy: { updatedAt: 'desc' }, select: { id: true, status: true, googleAccountEmail: true, scopes: true, connectedAt: true, lastErrorCode: true } })
    response.json({ connected: Boolean(connection), connection: connection ?? null })
  }))

  app.delete('/api/companies/:companyId/google-drive', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const company = await manageableCompany(request, String(request.params.companyId))
    if (!company) {
      response.status(404).json({ error: 'Company not found' })
      return
    }
    const connection = await db.companyGoogleDriveConnection.findFirst({ where: { companyId: company.id, status: 'CONNECTED' }, orderBy: { updatedAt: 'desc' } })
    if (!connection) {
      response.status(204).send()
      return
    }
    try {
      await driveGateway.revoke(decryptOAuthSecret(connection.encryptedRefreshToken))
    } catch (error) {
      response.status(error instanceof GoogleDriveError && error.retryable ? 503 : 502).json({ error: 'No se pudo revocar la conexión Google Drive' })
      return
    }
    await db.companyGoogleDriveConnection.update({ where: { id: connection.id }, data: { status: 'DISCONNECTED', disconnectedAt: new Date() } })
    response.status(204).send()
  }))

  app.get('/api/users', authMiddleware, asyncHandler(async (request, response) => {
    const includeInactive = request.query.includeInactive === 'true'
    if (includeInactive && request.user?.role !== Role.SUPERUSER && request.user?.role !== Role.COMPANY_ADMIN) {
      response.status(403).json({ error: 'Only administrators can include inactive users' })
      return
    }
    const where: Prisma.UserWhereInput = request.user?.role === Role.SUPERUSER
      ? (includeInactive ? {} : { isActive: true })
      : { companyId: request.user?.companyId ?? 'none', ...(includeInactive ? {} : { isActive: true }) }
    const users = await db.user.findMany({ where, select: { id: true, name: true, role: true, companyId: true, isActive: true }, orderBy: { name: 'asc' } })
    response.json({ users })
  }))

  app.post('/api/users', authMiddleware, asyncHandler(async (request, response) => {
    if (request.user?.role === Role.COMPANY_USER) {
      response.status(403).json({ error: 'Insufficient permissions' })
      return
    }
    const parsed = userCreateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid user data', details: parsed.error.issues })
      return
    }
    const { password, role, companyId: requestedCompanyId } = parsed.data
    if (role === Role.SUPERUSER) {
      response.status(403).json({ error: 'Superuser accounts cannot be created from the application' })
      return
    }
    let companyId = requestedCompanyId ?? null
    if (request.user?.role === Role.COMPANY_ADMIN) {
      if (role !== Role.COMPANY_USER) {
        response.status(403).json({ error: 'Company admins can only create company users' })
        return
      }
      if (requestedCompanyId !== undefined && requestedCompanyId !== request.user?.companyId) {
        response.status(403).json({ error: 'You can only create users for your own company' })
        return
      }
      companyId = request.user?.companyId ?? null
    } else if (!companyId) {
      response.status(400).json({ error: 'A company is required for company roles' })
      return
    }
    if (companyId) {
      const company = await db.company.findUnique({ where: { id: companyId }, select: { id: true } })
      if (!company) {
        response.status(400).json({ error: 'Company not found' })
        return
      }
    }
    const user = await db.user.create({ data: { name: parsed.data.name, email: parsed.data.email, passwordHash: await bcrypt.hash(password, 12), role, companyId }, select: { id: true, name: true, email: true, role: true, companyId: true, isActive: true } })
    response.status(201).json({ user })
  }))

  app.patch('/api/users/:id', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const parsed = userUpdateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid user data', details: parsed.error.issues })
      return
    }
    const existing = await db.user.findUnique({ where: { id: String(request.params.id) }, select: { id: true, role: true, companyId: true, isActive: true } })
    if (!existing) {
      response.status(404).json({ error: 'User not found' })
      return
    }
    if (request.user?.role === Role.COMPANY_ADMIN) {
      if (existing.companyId !== request.user.companyId || existing.role !== Role.COMPANY_USER) {
        response.status(404).json({ error: 'User not found' })
        return
      }
      if (parsed.data.role && parsed.data.role !== Role.COMPANY_USER) {
        response.status(403).json({ error: 'Company admins can only manage company users' })
        return
      }
      if (parsed.data.companyId !== undefined && parsed.data.companyId !== request.user.companyId) {
        response.status(403).json({ error: 'You can only manage users of your own company' })
        return
      }
    } else if (request.user?.role === Role.SUPERUSER) {
      if (parsed.data.role === Role.SUPERUSER) {
        response.status(403).json({ error: 'Superuser accounts cannot be created from the application' })
        return
      }
      if (existing.role === Role.SUPERUSER && (parsed.data.role || parsed.data.companyId !== undefined)) {
        response.status(403).json({ error: 'A superuser account cannot change its role or company' })
        return
      }
    }
    const finalRole = parsed.data.role ?? existing.role
    const finalCompanyId = parsed.data.companyId !== undefined ? parsed.data.companyId : existing.companyId
    if (finalRole !== Role.SUPERUSER && !finalCompanyId) {
      response.status(400).json({ error: 'A company is required for company roles' })
      return
    }
    if (finalRole === Role.SUPERUSER && finalCompanyId) {
      response.status(400).json({ error: 'A superuser cannot belong to a company' })
      return
    }
    const data: { name?: string; email?: string; passwordHash?: string; role?: Role; companyId?: string | null } = {}
    if (parsed.data.name) data.name = parsed.data.name
    if (parsed.data.email) data.email = parsed.data.email
    if (parsed.data.password) data.passwordHash = await bcrypt.hash(parsed.data.password, 12)
    if (parsed.data.role && parsed.data.role !== existing.role) data.role = parsed.data.role
    if (parsed.data.companyId !== undefined && parsed.data.companyId !== existing.companyId) data.companyId = parsed.data.companyId
    const changesSensitiveToAdminAvailability = data.role !== undefined || data.companyId !== undefined
    const user = changesSensitiveToAdminAvailability
      ? await db.$transaction(async (tx) => {
        await lockUserAndCompanies(tx, existing.id, existing.companyId, data.companyId ?? existing.companyId)
        const lockedExisting = await tx.user.findUnique({ where: { id: existing.id }, select: { id: true, role: true, companyId: true, isActive: true } })
        if (!lockedExisting) throw new UserManagementError(404, 'User not found')
        const lockedFinalRole = data.role ?? lockedExisting.role
        const lockedFinalCompanyId = data.companyId !== undefined ? data.companyId : lockedExisting.companyId
        await ensureActiveCompanyAdminRemains(tx, lockedExisting, lockedFinalRole, lockedFinalCompanyId, lockedExisting.isActive)
        const updated = await tx.user.update({ where: { id: existing.id }, data, select: { id: true, name: true, email: true, role: true, companyId: true, isActive: true } })
        if (data.companyId !== undefined && data.companyId !== lockedExisting.companyId) {
          await tx.ticketAssignmentApproval.updateMany({
            where: {
              status: TicketAssignmentApprovalStatus.PENDING,
              OR: [
                { requestedById: existing.id },
                { proposedAssigneeId: existing.id },
                { previousAssigneeId: existing.id },
                { ticket: { createdById: existing.id } },
              ],
            },
            data: {
              status: TicketAssignmentApprovalStatus.CANCELLED,
              decidedById: request.user!.id,
              decidedAt: new Date(),
              comment: 'Solicitud cancelada porque cambió la empresa de un participante.',
            },
          })
        }
        return updated
      })
      : await db.user.update({ where: { id: existing.id }, data, select: { id: true, name: true, email: true, role: true, companyId: true, isActive: true } })
    response.json({ user })
  }))

  app.post('/api/users/:id/deactivate', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const parsed = userDeactivateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'A deactivation reason is required', details: parsed.error.issues })
      return
    }
    const user = await db.$transaction(async (tx) => {
      const targetId = String(request.params.id)
      const current = await tx.user.findUnique({ where: { id: targetId }, select: { id: true, name: true, email: true, role: true, companyId: true, isActive: true } })
      if (!current) throw new UserManagementError(404, 'User not found')
      assertUserStatusScope(request, current)
      if (current.id === request.user?.id) throw new UserManagementError(403, 'You cannot deactivate your own account')
      if (current.role === Role.SUPERUSER) throw new UserManagementError(403, 'Superuser accounts cannot be deactivated')

      const cancellationComment = 'Solicitud cancelada porque el candidato fue desactivado.'
      // Assignment cleanup may lock ticket rows first. The User row is then locked with the same
      // FOR UPDATE primitive as login, before isActive and sessions are changed.
      await cancelPendingTicketAssignmentApprovalsForUser(tx, {
        proposedAssigneeId: current.id,
        actor: request.user!,
        comment: cancellationComment,
      })
      await lockUserAndCompanies(tx, current.id, current.companyId)
      const locked = await tx.user.findUnique({ where: { id: current.id }, select: { id: true, name: true, email: true, role: true, companyId: true, isActive: true } })
      if (!locked) throw new UserManagementError(404, 'User not found')
      assertUserStatusScope(request, locked)
      await cancelPendingTicketAssignmentApprovalsForUser(tx, {
        proposedAssigneeId: locked.id,
        actor: request.user!,
        comment: cancellationComment,
        lockTickets: false,
      })
      if (!locked.isActive) return locked

      await ensureActiveCompanyAdminRemains(tx, locked, locked.role, locked.companyId, false)
      const updated = await tx.user.update({ where: { id: locked.id }, data: { isActive: false }, select: { id: true, name: true, email: true, role: true, companyId: true, isActive: true } })
      await revokeUserSessions(tx, locked.id)
      await tx.userStatusEvent.create({
        data: {
          userId: locked.id,
          actorId: request.user!.id,
          eventType: UserStatusEventType.DEACTIVATED,
          reason: parsed.data.reason,
          actorName: request.user!.name,
          actorEmail: request.user!.email,
        },
      })
      return updated
    })
    response.json({ user })
  }))

  app.post('/api/users/:id/reactivate', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const parsed = userReactivateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid reactivation data', details: parsed.error.issues })
      return
    }
    const user = await db.$transaction(async (tx) => {
      const targetId = String(request.params.id)
      const current = await tx.user.findUnique({ where: { id: targetId }, select: { id: true, name: true, email: true, role: true, companyId: true, isActive: true } })
      if (!current) throw new UserManagementError(404, 'User not found')
      assertUserStatusScope(request, current)
      await lockUserAndCompanies(tx, current.id, current.companyId)
      const locked = await tx.user.findUnique({ where: { id: current.id }, select: { id: true, name: true, email: true, role: true, companyId: true, isActive: true } })
      if (!locked) throw new UserManagementError(404, 'User not found')
      assertUserStatusScope(request, locked)
      if (locked.isActive) return locked

      const updated = await tx.user.update({ where: { id: locked.id }, data: { isActive: true }, select: { id: true, name: true, email: true, role: true, companyId: true, isActive: true } })
      await tx.userStatusEvent.create({
        data: {
          userId: locked.id,
          actorId: request.user!.id,
          eventType: UserStatusEventType.REACTIVATED,
          reason: parsed.data.reason,
          actorName: request.user!.name,
          actorEmail: request.user!.email,
        },
      })
      return updated
    })
    response.json({ user })
  }))

  app.delete('/api/users/:id', authMiddleware, userWriteGuard, asyncHandler(async (_request, response) => {
    response.status(405).json({ error: 'Physical user deletion is disabled; use the deactivation endpoint' })
  }))

  app.get('/api/companies', authMiddleware, asyncHandler(async (request, response) => {
    const parsed = companyQuerySchema.safeParse(request.query)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid company filters', details: parsed.error.issues })
      return
    }
    const where: Prisma.CompanyWhereInput = scopeForCompany(request)
    if (parsed.data.search) {
      where.OR = [
        { name: { contains: parsed.data.search, mode: 'insensitive' } },
        { identification: { contains: parsed.data.search, mode: 'insensitive' } },
        { industry: { contains: parsed.data.search, mode: 'insensitive' } },
      ]
    }
    const companies = await db.company.findMany({ where, include: companyInclude, orderBy: { updatedAt: 'desc' } })
    response.json({ companies: companies.map(companyView) })
  }))

  app.post('/api/companies', authMiddleware, requireRole(Role.SUPERUSER), asyncHandler(async (request, response) => {
    const parsed = companyCreateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid company data', details: parsed.error.issues })
      return
    }
    const admin = parsed.data.admin
    const company = await db.company.create({
      data: {
        name: parsed.data.name,
        identification: parsed.data.identification,
        industry: parsed.data.industry,
        description: parsed.data.description,
        ...(admin ? { users: { create: { name: admin.name, email: admin.email, passwordHash: await bcrypt.hash(admin.password, 12), role: Role.COMPANY_ADMIN } } } : {}),
      },
      include: companyInclude,
    })
    response.status(201).json({ company: companyView(company) })
  }))

  app.get('/api/companies/:id', authMiddleware, asyncHandler(async (request, response) => {
    const company = await db.company.findUnique({ where: { id: String(request.params.id) }, include: companyInclude })
    if (!company || !canAccessCompany(request, company)) {
      response.status(404).json({ error: 'Company not found' })
      return
    }
    response.json({ company: companyView(company) })
  }))

  app.patch('/api/companies/:id', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const parsed = companyUpdateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid company data', details: parsed.error.issues })
      return
    }
    const existing = await db.company.findUnique({ where: { id: String(request.params.id) }, select: { id: true } })
    if (!existing || !canAccessCompany(request, existing)) {
      response.status(404).json({ error: 'Company not found' })
      return
    }
    const company = await db.company.update({ where: { id: existing.id }, data: parsed.data, include: companyInclude })
    response.json({ company: companyView(company) })
  }))

  app.delete('/api/companies/:id', authMiddleware, requireRole(Role.SUPERUSER), asyncHandler(async (request, response) => {
    const existing = await db.company.findUnique({ where: { id: String(request.params.id) }, select: { id: true } })
    if (!existing) {
      response.status(404).json({ error: 'Company not found' })
      return
    }
    await db.company.delete({ where: { id: existing.id } })
    response.status(204).send()
  }))

  app.get('/api/companies/:companyId/diagnostics', authMiddleware, asyncHandler(async (request, response) => {
    const company = await db.company.findUnique({ where: { id: String(request.params.companyId) }, select: { id: true } })
    if (!company || !canAccessCompany(request, company)) {
      response.status(404).json({ error: 'Company not found' })
      return
    }
    const diagnostics = await db.qualityDiagnostic.findMany({ where: { companyId: company.id }, include: diagnosticInclude, orderBy: { updatedAt: 'desc' } })
    response.json({ diagnostics: diagnostics.map(diagnosticView) })
  }))

  app.post('/api/companies/:companyId/diagnostics', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const parsed = diagnosticCreateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid diagnostic data', details: parsed.error.issues })
      return
    }
    const company = await db.company.findUnique({ where: { id: String(request.params.companyId) }, select: { id: true } })
    if (!company || !canAccessCompany(request, company)) {
      response.status(404).json({ error: 'Company not found' })
      return
    }
    const diagnostic = await db.qualityDiagnostic.create({
      data: { companyId: company.id, title: parsed.data.title, description: parsed.data.description, status: parsed.data.status, createdById: request.user!.id, swotAnalysis: { create: {} } },
      include: diagnosticInclude,
    })
    response.status(201).json({ diagnostic: diagnosticView(diagnostic) })
  }))

  app.get('/api/diagnostics/:id', authMiddleware, asyncHandler(async (request, response) => {
    const diagnostic = await db.qualityDiagnostic.findUnique({ where: { id: String(request.params.id) }, include: diagnosticInclude })
    if (!diagnostic || !canAccessCompany(request, diagnostic.company)) {
      response.status(404).json({ error: 'Diagnostic not found' })
      return
    }
    response.json({ diagnostic: diagnosticView(diagnostic) })
  }))

  app.patch('/api/diagnostics/:id', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const parsed = diagnosticUpdateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid diagnostic data', details: parsed.error.issues })
      return
    }
    const existing = await db.qualityDiagnostic.findUnique({ where: { id: String(request.params.id) }, include: { company: { select: { id: true } } } })
    if (!existing || !canAccessCompany(request, existing.company)) {
      response.status(404).json({ error: 'Diagnostic not found' })
      return
    }
    const diagnostic = await db.qualityDiagnostic.update({ where: { id: existing.id }, data: parsed.data, include: diagnosticInclude })
    response.json({ diagnostic: diagnosticView(diagnostic) })
  }))

  app.delete('/api/diagnostics/:id', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const existing = await db.qualityDiagnostic.findUnique({ where: { id: String(request.params.id) }, include: { company: { select: { id: true } } } })
    if (!existing || !canAccessCompany(request, existing.company)) {
      response.status(404).json({ error: 'Diagnostic not found' })
      return
    }
    await db.qualityDiagnostic.delete({ where: { id: existing.id } })
    response.status(204).send()
  }))

  /**
   * Any user assigned to a process resource must belong to the process company. The id comes from
   * the client, so the company check stays on the server even when the UI filters the directory.
   */
  const resolveUserInCompany = async (userId: string | null | undefined, companyId: string, roleLabel: 'responsible' | 'risk owner' | 'mitigation responsible' | 'lead auditor' | 'audit responsible' | 'finding responsible' | 'action responsible' | 'immediate correction responsible' | 'root cause responsible'): Promise<{ ok: true; userId: string | null } | { ok: false; status: number; error: string }> => {
    if (!userId) return { ok: true, userId: null }
    const label = roleLabel === 'risk owner' ? 'Risk owner'
      : roleLabel === 'mitigation responsible' ? 'Mitigation responsible'
      : roleLabel === 'lead auditor' ? 'Lead auditor'
      : roleLabel === 'audit responsible' ? 'Audit responsible'
      : roleLabel === 'finding responsible' ? 'Finding responsible'
      : roleLabel === 'action responsible' ? 'Action responsible'
      : roleLabel === 'immediate correction responsible' ? 'Immediate correction responsible'
      : roleLabel === 'root cause responsible' ? 'Root cause responsible'
      : 'Responsible'
    try {
      await assertActiveAssignmentUser(db, userId, companyId, label)
      return { ok: true, userId }
    } catch (error) {
      if (error instanceof UserAssignmentError) return { ok: false, status: error.status, error: error.message }
      throw error
    }
  }

  const resolveResponsible = async (responsibleId: string | null | undefined, companyId: string) => {
    const resolved = await resolveUserInCompany(responsibleId, companyId, 'responsible')
    return resolved.ok ? { ok: true as const, responsibleId: resolved.userId } : resolved
  }

  type EmbeddedKpiInput = z.infer<typeof embeddedKpiListSchema>[number]
  const normalizeKpiName = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase()
  const kpiCreateDataOf = (item: EmbeddedKpiInput, processId: string) => ({
    processId,
    name: item.name,
    description: item.description,
    frequency: item.frequency,
    target: item.target,
    formula: item.formula,
    dataSource: item.dataSource,
    unit: item.unit,
    reportResponsibleId: item.reportResponsibleId ?? null,
    monitorResponsibleId: item.monitorResponsibleId ?? null,
    greenThreshold: item.greenThreshold ?? null,
    yellowThreshold: item.yellowThreshold ?? null,
    redThreshold: item.redThreshold ?? null,
  })
  const kpiUpdateDataOf = (item: EmbeddedKpiInput) => ({
    name: item.name,
    description: item.description,
    frequency: item.frequency,
    target: item.target,
    formula: item.formula,
    dataSource: item.dataSource,
    unit: item.unit,
    reportResponsibleId: item.reportResponsibleId ?? null,
    monitorResponsibleId: item.monitorResponsibleId ?? null,
    greenThreshold: item.greenThreshold ?? null,
    yellowThreshold: item.yellowThreshold ?? null,
    redThreshold: item.redThreshold ?? null,
  })

  const validateKpiInputs = async (client: PrismaClient | Prisma.TransactionClient, processId: string, companyId: string, inputs: EmbeddedKpiInput[], scope: 'company' | 'process') => {
    const existing = scope === 'company'
      ? await client.kpi.findMany({ where: { process: { companyId } }, select: { id: true, name: true } })
      : (await client.processKpi.findMany({ where: { processId }, select: { kpiId: true, kpi: { select: { id: true, name: true } } } })).map((link) => link.kpi)
    const existingById = new Map(existing.map((item) => [item.id, item]))
    const inputIds = new Set(inputs.flatMap((item) => item.id ? [item.id] : []))
    const usedNames = new Set(existing.filter((item) => !inputIds.has(item.id)).map((item) => normalizeKpiName(item.name)))
    for (const item of inputs) {
      if (item.id && !existingById.has(item.id)) throw new UserAssignmentError(404, scope === 'company' ? 'KPI not found for this company' : 'KPI not linked to this process')
      const name = normalizeKpiName(item.name)
      if (usedNames.has(name)) throw new UserAssignmentError(409, `A KPI named "${item.name}" already exists in this process`)
      usedNames.add(name)
      if (item.reportResponsibleId) await assertActiveAssignmentUser(client, item.reportResponsibleId, companyId, 'Responsible')
      if (item.monitorResponsibleId) await assertActiveAssignmentUser(client, item.monitorResponsibleId, companyId, 'Responsible')
    }
    return existingById
  }

  const syncProcessKpis = async (client: PrismaClient | Prisma.TransactionClient, process: { id: string; companyId: string }, inputs: EmbeddedKpiInput[], unlinkIds: string[] = []) => {
    const existingById = await validateKpiInputs(client, process.id, process.companyId, inputs, 'company')
    const links = await client.processKpi.findMany({ where: { processId: process.id }, select: { kpiId: true } })
    const desiredIds = new Set<string>()
    for (const item of inputs) {
      const kpiId = item.id && existingById.has(item.id)
        ? item.id
        : (await client.kpi.create({ data: kpiCreateDataOf(item, process.id) })).id
      if (item.id && existingById.has(item.id)) await client.kpi.update({ where: { id: item.id }, data: kpiUpdateDataOf(item) })
      desiredIds.add(kpiId)
      if (!links.some((link) => link.kpiId === kpiId)) await client.processKpi.create({ data: { processId: process.id, kpiId } })
    }
    const unlinkableIds = unlinkIds.filter((id) => !desiredIds.has(id))
    if (unlinkableIds.length > 0) await client.processKpi.deleteMany({ where: { processId: process.id, kpiId: { in: unlinkableIds } } })
  }

  type ProcessIndicatorInput = z.infer<typeof processIndicatorCreateSchema>
  const normalizeProcessIndicatorName = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase()
  const processIndicatorCreateDataOf = (item: ProcessIndicatorInput, processId: string) => ({
    processId,
    name: item.name,
    description: item.description,
    frequency: item.frequency,
    target: item.target,
    formula: item.formula,
    dataSource: item.dataSource,
    unit: item.unit,
    reportResponsibleId: item.reportResponsibleId ?? null,
    monitorResponsibleId: item.monitorResponsibleId ?? null,
    greenThreshold: item.greenThreshold ?? null,
    yellowThreshold: item.yellowThreshold ?? null,
    redThreshold: item.redThreshold ?? null,
    baselineValue: item.baselineValue ?? null,
    measurementMethod: item.measurementMethod ?? null,
    deadline: item.deadline ?? null,
  })
  const processIndicatorUpdateDataOf = (item: z.infer<typeof processIndicatorUpdateSchema>) => ({
    ...(item.name !== undefined ? { name: item.name } : {}),
    ...(item.description !== undefined ? { description: item.description } : {}),
    ...(item.frequency !== undefined ? { frequency: item.frequency } : {}),
    ...(item.target !== undefined ? { target: item.target } : {}),
    ...(item.formula !== undefined ? { formula: item.formula } : {}),
    ...(item.dataSource !== undefined ? { dataSource: item.dataSource } : {}),
    ...(item.unit !== undefined ? { unit: item.unit } : {}),
    ...(item.reportResponsibleId !== undefined ? { reportResponsibleId: item.reportResponsibleId } : {}),
    ...(item.monitorResponsibleId !== undefined ? { monitorResponsibleId: item.monitorResponsibleId } : {}),
    ...(item.greenThreshold !== undefined ? { greenThreshold: item.greenThreshold } : {}),
    ...(item.yellowThreshold !== undefined ? { yellowThreshold: item.yellowThreshold } : {}),
    ...(item.redThreshold !== undefined ? { redThreshold: item.redThreshold } : {}),
    ...(item.baselineValue !== undefined ? { baselineValue: item.baselineValue } : {}),
    ...(item.measurementMethod !== undefined ? { measurementMethod: item.measurementMethod } : {}),
    ...(item.deadline !== undefined ? { deadline: item.deadline } : {}),
  })
  const assertUniqueProcessIndicatorName = async (client: PrismaClient | Prisma.TransactionClient, processId: string, name: string, exceptId?: string) => {
    const indicators = await client.processIndicator.findMany({ where: { processId }, select: { id: true, name: true } })
    if (indicators.some((indicator) => indicator.id !== exceptId && normalizeProcessIndicatorName(indicator.name) === normalizeProcessIndicatorName(name))) {
      throw new UserAssignmentError(409, `An indicator named "${name}" already exists in this process`)
    }
  }
  const syncProcessIndicators = async (client: PrismaClient | Prisma.TransactionClient, process: { id: string; companyId: string }, inputs: ProcessIndicatorInput[]) => {
    const usedNames = new Set<string>()
    const existing = await client.processIndicator.findMany({ where: { processId: process.id }, select: { name: true } })
    existing.forEach((indicator) => usedNames.add(normalizeProcessIndicatorName(indicator.name)))
    for (const item of inputs) {
      const normalizedName = normalizeProcessIndicatorName(item.name)
      if (usedNames.has(normalizedName)) throw new UserAssignmentError(409, `An indicator named "${item.name}" already exists in this process`)
      usedNames.add(normalizedName)
      if (item.reportResponsibleId) await assertActiveAssignmentUser(client, item.reportResponsibleId, process.companyId, 'Responsible')
      if (item.monitorResponsibleId) await assertActiveAssignmentUser(client, item.monitorResponsibleId, process.companyId, 'Responsible')
      await client.processIndicator.create({ data: processIndicatorCreateDataOf(item, process.id), include: processIndicatorInclude })
    }
  }

  const syncProcedureKpis = async (client: PrismaClient | Prisma.TransactionClient, procedureId: string, process: { id: string; companyId: string }, inputs: EmbeddedKpiInput[]) => {
    const existingById = await validateKpiInputs(client, process.id, process.companyId, inputs, 'process')
    const links = await client.procedureKpi.findMany({ where: { procedureId }, select: { kpiId: true } })
    const desiredIds: string[] = []
    for (const item of inputs) {
      const kpiId = item.id && existingById.has(item.id) ? item.id : (await client.kpi.create({ data: kpiCreateDataOf(item, process.id) })).id
      if (item.id && existingById.has(item.id)) await client.kpi.update({ where: { id: item.id }, data: kpiUpdateDataOf(item) })
      if (!item.id) await client.processKpi.create({ data: { processId: process.id, kpiId } })
      desiredIds.push(kpiId)
      if (!links.some((link) => link.kpiId === kpiId)) await client.procedureKpi.create({ data: { procedureId, kpiId } })
    }
    await client.procedureKpi.deleteMany({ where: { procedureId, kpiId: { notIn: desiredIds } } })
  }

  type ProcedureStepInput = z.infer<typeof procedureStepSchema>
  type ProcedureIndicatorInput = z.infer<typeof procedureIndicatorCreateSchema>

  const syncProcedureSteps = async (client: PrismaClient | Prisma.TransactionClient, procedureId: string, companyId: string, inputs: ProcedureStepInput[]) => {
    const existing = await client.procedureStep.findMany({ where: { procedureId }, select: { id: true, responsibles: { select: { userId: true } } } })
    const existingIds = new Set(existing.map((step) => step.id))
    for (const item of inputs) {
      if (item.id && !existingIds.has(item.id)) throw new UserAssignmentError(404, 'Procedure step not found')
      if (item.responsibleIds !== undefined) {
        for (const userId of item.responsibleIds) await assertActiveAssignmentUser(client, userId, companyId, 'Step responsible')
      }
    }

    if (existing.length > 0) {
      await client.procedureStep.updateMany({ where: { procedureId }, data: { position: { increment: existing.length + inputs.length + 1 } } })
    }

    const desiredIds: string[] = []
    for (const [position, item] of inputs.entries()) {
      const data = { position, title: item.title, instruction: item.instruction, criteria: item.criteria ?? null, inputs: item.inputs ?? null, outputs: item.outputs ?? null }
      let stepId: string
      if (item.id) {
        await client.procedureStep.update({ where: { id: item.id }, data })
        stepId = item.id
      } else {
        const created = await client.procedureStep.create({ data: { procedureId, ...data } })
        stepId = created.id
      }
      desiredIds.push(stepId)
      if (item.responsibleIds !== undefined) {
        await client.procedureStepResponsible.deleteMany({ where: { stepId } })
        if (item.responsibleIds.length > 0) {
          await client.procedureStepResponsible.createMany({ data: item.responsibleIds.map((userId) => ({ stepId, userId })) })
        }
      }
    }
    await client.procedureStep.deleteMany({ where: { procedureId, ...(desiredIds.length > 0 ? { id: { notIn: desiredIds } } : {}) } })
  }

  const normalizeProcedureIndicatorName = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase()
  type ProcedureIndicatorFormulaInput = { unit?: string; numerator?: string | null; denominator?: string | null; formula?: string }
  const procedureIndicatorUnitOf = (item: { unit?: string; unitCustom?: string | null }) => item.unit === 'Otro' ? item.unitCustom?.trim() || 'Otro' : item.unit ?? 'Otro'
  const procedureIndicatorFormulaOf = (item: ProcedureIndicatorFormulaInput) => {
    const numerator = item.numerator?.trim() ?? ''
    const denominator = item.denominator?.trim() ?? ''
    if (!numerator) return item.formula?.trim() ?? ''
    if (!denominator) return numerator
    return item.unit === 'Porcentaje' ? `(${numerator} / ${denominator}) × 100` : `${numerator} / ${denominator}`
  }
  const procedureIndicatorCreateDataOf = (item: ProcedureIndicatorInput, procedureId: string) => ({
    procedureId,
    name: item.name,
    description: item.description,
    frequency: item.frequency,
    target: item.target,
    formula: procedureIndicatorFormulaOf(item),
    dataSource: item.dataSource,
    unit: procedureIndicatorUnitOf(item),
    unitCustom: item.unitCustom ?? null,
    numerator: item.numerator ?? null,
    denominator: item.denominator ?? null,
    reportResponsibleId: item.reportResponsibleId ?? null,
    monitorResponsibleId: item.monitorResponsibleId ?? null,
    greenThreshold: item.greenThreshold ?? null,
    yellowThreshold: item.yellowThreshold ?? null,
    redThreshold: item.redThreshold ?? null,
    baselineValue: item.baselineValue ?? null,
    measurementMethod: item.measurementMethod ?? null,
    deadline: item.deadline ?? null,
  })
  const procedureIndicatorUpdateDataOf = (item: z.infer<typeof procedureIndicatorUpdateSchema>) => ({
    ...(item.name !== undefined ? { name: item.name } : {}),
    ...(item.description !== undefined ? { description: item.description } : {}),
    ...(item.frequency !== undefined ? { frequency: item.frequency } : {}),
    ...(item.target !== undefined ? { target: item.target } : {}),
    ...((item.numerator !== undefined || item.denominator !== undefined) ? { formula: procedureIndicatorFormulaOf(item) } : item.formula !== undefined ? { formula: item.formula } : {}),
    ...(item.dataSource !== undefined ? { dataSource: item.dataSource } : {}),
    ...(item.unit !== undefined ? { unit: procedureIndicatorUnitOf(item) } : {}),
    ...(item.unitCustom !== undefined ? { unitCustom: item.unitCustom ?? null } : {}),
    ...(item.numerator !== undefined ? { numerator: item.numerator ?? null } : {}),
    ...(item.denominator !== undefined ? { denominator: item.denominator ?? null } : {}),
    ...(item.reportResponsibleId !== undefined ? { reportResponsibleId: item.reportResponsibleId } : {}),
    ...(item.monitorResponsibleId !== undefined ? { monitorResponsibleId: item.monitorResponsibleId } : {}),
    ...(item.greenThreshold !== undefined ? { greenThreshold: item.greenThreshold } : {}),
    ...(item.yellowThreshold !== undefined ? { yellowThreshold: item.yellowThreshold } : {}),
    ...(item.redThreshold !== undefined ? { redThreshold: item.redThreshold } : {}),
    ...(item.baselineValue !== undefined ? { baselineValue: item.baselineValue } : {}),
    ...(item.measurementMethod !== undefined ? { measurementMethod: item.measurementMethod } : {}),
    ...(item.deadline !== undefined ? { deadline: item.deadline } : {}),
  })
  const assertUniqueProcedureIndicatorName = async (client: PrismaClient | Prisma.TransactionClient, procedureId: string, name: string, exceptId?: string) => {
    const indicators = await client.procedureIndicator.findMany({ where: { procedureId }, select: { id: true, name: true } })
    if (indicators.some((indicator) => indicator.id !== exceptId && normalizeProcedureIndicatorName(indicator.name) === normalizeProcedureIndicatorName(name))) {
      throw new UserAssignmentError(409, `An indicator named "${name}" already exists in this procedure`)
    }
  }
  const syncProcedureIndicators = async (client: PrismaClient | Prisma.TransactionClient, procedureId: string, companyId: string, inputs: ProcedureIndicatorInput[]) => {
    const usedNames = new Set<string>()
    for (const item of inputs) {
      const normalizedName = normalizeProcedureIndicatorName(item.name)
      if (usedNames.has(normalizedName)) throw new UserAssignmentError(409, `An indicator named "${item.name}" already exists in this procedure`)
      usedNames.add(normalizedName)
      if (item.reportResponsibleId) await assertActiveAssignmentUser(client, item.reportResponsibleId, companyId, 'Responsible')
      if (item.monitorResponsibleId) await assertActiveAssignmentUser(client, item.monitorResponsibleId, companyId, 'Responsible')
      await client.procedureIndicator.create({ data: procedureIndicatorCreateDataOf(item, procedureId), include: procedureIndicatorInclude })
    }
  }

  /** El nombre identifica el proceso dentro de la empresa, y solo dentro de ella. */
  const duplicateProcessName = async (companyId: string, name: string, exceptId?: string) => db.process.findFirst({
    where: { companyId, name, ...(exceptId ? { NOT: { id: exceptId } } : {}) },
    select: { id: true },
  })

  app.get('/api/processes', authMiddleware, asyncHandler(async (request, response) => {
    const parsed = processQuerySchema.safeParse(request.query)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid filters', details: parsed.error.issues })
      return
    }
    let where: Prisma.ProcessWhereInput = scopeForProcess(request)
    if (parsed.data.companyId) {
      const company = await db.company.findUnique({ where: { id: parsed.data.companyId }, select: { id: true } })
      if (!company || !canAccessCompany(request, company)) {
        response.status(404).json({ error: 'Company not found' })
        return
      }
      where = { companyId: company.id }
    }
    const processes = await db.process.findMany({ where, include: processInclude, orderBy: [{ type: 'asc' }, { name: 'asc' }] })
    response.json({ processes: processes.map(processView) })
  }))

  app.post('/api/processes', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const parsed = processCreateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid process data', details: parsed.error.issues })
      return
    }
    // La empresa nunca sale del cuerpo de la petición para un rol de empresa: sale de la sesión.
    let companyId: string
    if (request.user?.role === Role.SUPERUSER) {
      if (!parsed.data.companyId) {
        response.status(400).json({ error: 'A company is required' })
        return
      }
      const company = await db.company.findUnique({ where: { id: parsed.data.companyId }, select: { id: true } })
      if (!company) {
        response.status(400).json({ error: 'Company not found' })
        return
      }
      companyId = company.id
    } else {
      if (parsed.data.companyId && parsed.data.companyId !== request.user?.companyId) {
        response.status(403).json({ error: 'You can only create processes for your own company' })
        return
      }
      if (!request.user?.companyId) {
        response.status(400).json({ error: 'A company is required for company roles' })
        return
      }
      companyId = request.user.companyId
    }
    const responsible = await resolveResponsible(parsed.data.responsibleId, companyId)
    if (!responsible.ok) {
      response.status(responsible.status).json({ error: responsible.error })
      return
    }
    if (await duplicateProcessName(companyId, parsed.data.name)) {
      response.status(409).json({ error: 'A process with that name already exists in this company' })
      return
    }
    const process = await createProcessWithCode(db, request.user!, companyId, {
      companyId,
      name: parsed.data.name,
      type: parsed.data.type,
      version: '1.0',
      frequency: parsed.data.frequency || null,
      organizationalArea: parsed.data.organizationalArea || null,
      supervision: parsed.data.supervision || null,
      executionType: parsed.data.executionType || null,
      objective: parsed.data.objective,
      description: parsed.data.description || null,
      status: parsed.data.status ?? 'ACTIVE',
      thirdPartyProvided: parsed.data.thirdPartyProvided ?? false,
      critical: parsed.data.critical ?? false,
      affectsAccounting: parsed.data.affectsAccounting ?? false,
      personalData: parsed.data.personalData ?? false,
      responsibleId: responsible.responsibleId,
    }, parsed.data.kpis || parsed.data.indicators ? async (tx, createdProcess) => {
      if (parsed.data.kpis) await syncProcessKpis(tx, createdProcess, parsed.data.kpis)
      if (parsed.data.indicators) await syncProcessIndicators(tx, createdProcess, parsed.data.indicators)
    } : undefined)
    response.status(201).json({ process: processView(process) })
  }))

  app.get('/api/processes/:id', authMiddleware, asyncHandler(async (request, response) => {
    const process = await db.process.findUnique({ where: { id: String(request.params.id) }, include: processInclude })
    if (!process || !canAccessCompany(request, process.company)) {
      response.status(404).json({ error: 'Process not found' })
      return
    }
    response.json({ process: processView(process) })
  }))

  app.patch('/api/processes/:id', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const parsed = processUpdateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid process data', details: parsed.error.issues })
      return
    }
    const existing = await db.process.findUnique({ where: { id: String(request.params.id) }, include: processInclude })
    if (!existing || !canAccessCompany(request, existing.company)) {
      response.status(404).json({ error: 'Process not found' })
      return
    }
    if (parsed.data.name !== undefined && await duplicateProcessName(existing.companyId, parsed.data.name, existing.id)) {
      response.status(409).json({ error: 'A process with that name already exists in this company' })
      return
    }
    if (parsed.data.responsibleId) {
      const responsible = await resolveResponsible(parsed.data.responsibleId, existing.companyId)
      if (!responsible.ok) {
        response.status(responsible.status).json({ error: responsible.error })
        return
      }
    }
    const data: Prisma.ProcessUncheckedUpdateInput = {}
    if (parsed.data.name !== undefined) data.name = parsed.data.name
    if (parsed.data.objective !== undefined) data.objective = parsed.data.objective
    if (parsed.data.description !== undefined) data.description = parsed.data.description || null
    if (parsed.data.frequency !== undefined) data.frequency = parsed.data.frequency || null
    if (parsed.data.organizationalArea !== undefined) data.organizationalArea = parsed.data.organizationalArea || null
    if (parsed.data.supervision !== undefined) data.supervision = parsed.data.supervision || null
    if (parsed.data.executionType !== undefined) data.executionType = parsed.data.executionType || null
    if (parsed.data.status !== undefined) data.status = parsed.data.status
    if (parsed.data.responsibleId !== undefined) data.responsibleId = parsed.data.responsibleId
    if (parsed.data.thirdPartyProvided !== undefined) data.thirdPartyProvided = parsed.data.thirdPartyProvided
    if (parsed.data.critical !== undefined) data.critical = parsed.data.critical
    if (parsed.data.affectsAccounting !== undefined) data.affectsAccounting = parsed.data.affectsAccounting
    if (parsed.data.personalData !== undefined) data.personalData = parsed.data.personalData
    const hasKpiChanges = parsed.data.kpis !== undefined || parsed.data.kpiUnlinkIds !== undefined
    const update = await updateProcessWithVersion(db, existing.id, request.user!, data, !hasKpiChanges ? undefined : async (tx) => {
      await syncProcessKpis(tx, existing, parsed.data.kpis ?? [], parsed.data.kpiUnlinkIds ?? [])
      return { result: undefined, changes: [] }
    })
    if (!update) {
      response.status(404).json({ error: 'Process not found' })
      return
    }
    const process = !hasKpiChanges
      ? update.process
      : await db.process.findUnique({ where: { id: existing.id }, include: processInclude })
    if (!process) {
      response.status(404).json({ error: 'Process not found' })
      return
    }
    response.json({ process: processView(process) })
  }))

  app.delete('/api/processes/:id', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const existing = await db.process.findUnique({ where: { id: String(request.params.id) }, include: processInclude })
    if (!existing || !canAccessCompany(request, existing.company)) {
      response.status(404).json({ error: 'Process not found' })
      return
    }
    const history = await db.processChange.findFirst({ where: { processId: existing.id }, select: { id: true } })
    if (history) {
      response.status(409).json({ error: 'Process cannot be deleted because it has change history', reason: 'CHANGE_HISTORY' })
      return
    }
    try {
      await db.process.delete({ where: { id: existing.id } })
    } catch (error) {
      if ((error as { code?: unknown } | null)?.code === 'P2003') {
        response.status(409).json({ error: 'Process cannot be deleted because it still has related records (risks, indicators, procedures, audits or SIPOC entries)', reason: 'RELATED_RECORDS' })
        return
      }
      throw error
    }
    response.status(204).send()
  }))

  const findAccessibleProcess = async (request: Request, processId: string) => {
    const process = await db.process.findUnique({ where: { id: processId }, include: { company: { select: { id: true } } } })
    return process && canAccessCompany(request, process.company) ? process : null
  }

  app.get('/api/processes/:processId/change-history', authMiddleware, asyncHandler(async (request, response) => {
    const parsedProcessId = idReference.safeParse(String(request.params.processId))
    if (!parsedProcessId.success) {
      response.status(400).json({ error: 'Invalid process id' })
      return
    }
    const process = await findAccessibleProcess(request, parsedProcessId.data)
    if (!process) {
      response.status(404).json({ error: 'Process not found' })
      return
    }
    const history = await db.processChange.findMany({
      where: { processId: process.id },
      include: processChangeInclude,
      orderBy: { changedAt: 'desc' },
    })
    response.json({ history: history.map(processChangeView) })
  }))

  /**
   * Historial del ciclo de vida de un riesgo (append-only): solo lectura con paginación y filtros;
   * no existe ningún método que inserte o altere eventos desde una petición. El acceso exige
   * proceso visible para la sesión y que el riesgo pertenezca exactamente a ese proceso (404 en
   * caso contrario, sin filtros que deliten la existencia de recursos ajenos).
   */
  app.get('/api/processes/:processId/risks/:riskId/history', authMiddleware, asyncHandler(async (request, response) => {
    const parsedIds = z.object({ processId: idReference, riskId: idReference }).safeParse({
      processId: String(request.params.processId),
      riskId: String(request.params.riskId),
    })
    if (!parsedIds.success) {
      response.status(400).json({ error: 'Invalid process id' })
      return
    }
    const parsedQuery = riskAuditQuerySchema.safeParse(request.query)
    if (!parsedQuery.success) {
      response.status(400).json({ error: 'Invalid history query' })
      return
    }
    const process = await findAccessibleProcess(request, parsedIds.data.processId)
    if (!process) {
      response.status(404).json({ error: 'Process not found' })
      return
    }
    const risk = await db.risk.findUnique({ where: { id: parsedIds.data.riskId }, select: { id: true, processId: true } })
    if (!risk || risk.processId !== process.id) {
      response.status(404).json({ error: 'Risk not found' })
      return
    }
    const { page, pageSize, eventType, from, to } = parsedQuery.data
    const where = {
      riskId: risk.id,
      ...(eventType ? { eventType } : {}),
      ...((from || to) ? { occurredAt: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}),
    }
    const [total, events] = await Promise.all([
      db.riskAuditEvent.count({ where }),
      db.riskAuditEvent.findMany({
        where,
        include: riskAuditInclude,
        orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ])
    response.json({ events: events.map(riskAuditEventView), total, page, pageSize })
  }))

  const sipocDelegatesFor = (client: ProcessTransaction): Record<SipocKind, SipocDelegate> => ({
    suppliers: client.sipocSupplier as unknown as SipocDelegate,
    inputs: client.sipocInput as unknown as SipocDelegate,
    processes: client.sipocProcess as unknown as SipocDelegate,
    outputs: client.sipocOutput as unknown as SipocDelegate,
    customers: client.sipocCustomer as unknown as SipocDelegate,
  })
  const sipocDelegates = sipocDelegatesFor(db)

  app.get('/api/processes/:processId/sipoc', authMiddleware, asyncHandler(async (request, response) => {
    const process = await findAccessibleProcess(request, String(request.params.processId))
    if (!process) {
      response.status(404).json({ error: 'Process not found' })
      return
    }
    const [suppliers, inputs, processes, outputs, customers] = await Promise.all(
      (Object.keys(sipocDelegates) as Array<keyof typeof sipocDelegates>).map(async (kind) => [kind, await sipocDelegates[kind].findMany({ where: { processId: process.id }, orderBy: { createdAt: 'asc' } })] as const),
    )
    response.json(Object.fromEntries([suppliers, inputs, processes, outputs, customers].map(([kind, items]) => [kind, items.map(sipocItemView)])))
  }))

  app.post('/api/processes/:processId/sipoc/:kind', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const parsedKind = sipocKindSchema.safeParse(String(request.params.kind))
    const parsed = sipocItemCreateSchema.safeParse(request.body)
    if (!parsedKind.success) {
      response.status(400).json({ error: 'Invalid SIPOC data', details: parsedKind.error.issues })
      return
    }
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid SIPOC data', details: parsed.error.issues })
      return
    }
    const process = await findAccessibleProcess(request, String(request.params.processId))
    if (!process) {
      response.status(404).json({ error: 'Process not found' })
      return
    }
    const kind = parsedKind.data
    const update = await updateProcessWithVersion(db, process.id, request.user!, {}, async (transaction) => {
      const item = await sipocDelegatesFor(transaction)[kind].create({ data: { processId: process.id, description: parsed.data.description } })
      return { result: item, changes: [] }
    })
    if (!update) {
      response.status(404).json({ error: 'Process not found' })
      return
    }
    response.status(201).json({ item: sipocItemView(update.result) })
  }))

  app.patch('/api/processes/:processId/sipoc/:kind/:itemId', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const parsedKind = sipocKindSchema.safeParse(String(request.params.kind))
    const parsed = sipocItemUpdateSchema.safeParse(request.body)
    if (!parsedKind.success) {
      response.status(400).json({ error: 'Invalid SIPOC data', details: parsedKind.error.issues })
      return
    }
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid SIPOC data', details: parsed.error.issues })
      return
    }
    const process = await findAccessibleProcess(request, String(request.params.processId))
    if (!process) {
      response.status(404).json({ error: 'Process not found' })
      return
    }
    const kind = parsedKind.data
    const update = await updateProcessWithVersion(db, process.id, request.user!, {}, async (transaction) => {
      const delegate = sipocDelegatesFor(transaction)[kind]
      const existing = await delegate.findUnique({ where: { id: String(request.params.itemId) } })
      if (!existing || existing.processId !== process.id) return { result: null, changes: [] }
      if (existing.description === parsed.data.description) return { result: existing, changes: [] }
      const item = await delegate.update({ where: { id: existing.id }, data: { description: parsed.data.description } })
      return { result: item, changes: [sipocChange(kind, existing.description, item.description)] }
    })
    if (!update?.result) {
      response.status(404).json({ error: 'SIPOC item not found' })
      return
    }
    response.json({ item: sipocItemView(update.result) })
  }))

  app.delete('/api/processes/:processId/sipoc/:kind/:itemId', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const parsedKind = sipocKindSchema.safeParse(String(request.params.kind))
    if (!parsedKind.success) {
      response.status(400).json({ error: 'Invalid SIPOC type', details: parsedKind.error.issues })
      return
    }
    const process = await findAccessibleProcess(request, String(request.params.processId))
    if (!process) {
      response.status(404).json({ error: 'Process not found' })
      return
    }
    const kind = parsedKind.data
    const update = await updateProcessWithVersion(db, process.id, request.user!, {}, async (transaction) => {
      const delegate = sipocDelegatesFor(transaction)[kind]
      const existing = await delegate.findUnique({ where: { id: String(request.params.itemId) } })
      if (!existing || existing.processId !== process.id) return { result: false, changes: [] }
      await delegate.delete({ where: { id: existing.id } })
      return { result: true, changes: [] }
    })
    if (!update?.result) {
      response.status(404).json({ error: 'SIPOC item not found' })
      return
    }
    response.status(204).send()
  }))

  app.get('/api/processes/:processId/risks', authMiddleware, asyncHandler(async (request, response) => {
    const process = await findAccessibleProcess(request, String(request.params.processId))
    if (!process) {
      response.status(404).json({ error: 'Process not found' })
      return
    }
    const risks = await db.risk.findMany({ where: { processId: process.id }, include: riskInclude, orderBy: { createdAt: 'asc' } })
    response.json({ risks: risks.map(riskView) })
  }))

  /**
   * Planes de acción que el detalle de un riesgo puede vincular a su plan de mitigación. Son los
   * planes de los diagnósticos de la misma empresa que el proceso (el vínculo plan↔riesgo solo se
   * permite dentro de la compañía), con su progreso de actividades y el riesgo al que apuntan hoy,
   * para que la interfaz muestre los ya vinculados y ofrezca solo los disponibles. Sin este
   * enlace no hay forma de poblar ActionPlan.riskId desde la UI y el aviso de mitigación completa
   * no puede dispararse al cerrar las actividades.
   */
  app.get('/api/processes/:processId/action-plans', authMiddleware, asyncHandler(async (request, response) => {
    const process = await findAccessibleProcess(request, String(request.params.processId))
    if (!process) {
      response.status(404).json({ error: 'Process not found' })
      return
    }
    const plans = await db.actionPlan.findMany({
      where: { diagnostic: { companyId: process.companyId } },
      select: {
        id: true,
        title: true,
        riskId: true,
        items: { select: { status: true } },
      },
      orderBy: { updatedAt: 'desc' },
    })
response.json({
      actionPlans: plans.map((plan) => ({
        id: plan.id,
        title: plan.title,
        riskId: plan.riskId,
        itemsTotal: plan.items.length,
        itemsCompleted: plan.items.filter((item) => item.status === ActionItemStatus.COMPLETED).length,
      })),
    })
  }))

  app.post('/api/processes/:processId/risks', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const parsed = riskCreateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid risk data', details: parsed.error.issues })
      return
    }
    const process = await findAccessibleProcess(request, String(request.params.processId))
    if (!process) {
      response.status(404).json({ error: 'Process not found' })
      return
    }
    const riskOwner = await resolveUserInCompany(parsed.data.riskOwnerId, process.companyId, 'risk owner')
    if (!riskOwner.ok) {
      response.status(riskOwner.status).json({ error: riskOwner.error })
      return
    }
    const mitigationOwner = await resolveUserInCompany(parsed.data.mitigationOwnerId, process.companyId, 'mitigation responsible')
    if (!mitigationOwner.ok) {
      response.status(mitigationOwner.status).json({ error: mitigationOwner.error })
      return
    }
    // La categoría sale del proceso, nunca del cuerpo. El riskType del cliente se acepta solo como
    // guarda de compatibilidad con clientes antiguos: si no coincide con la categoría del proceso,
    // el alta se rechaza en lugar de guardar un riesgo con una categoría incompatible.
    const riskCategory = processTypeToRiskCategory[process.type]
    if (parsed.data.riskType !== undefined && parsed.data.riskType !== riskCategory) {
      response.status(400).json({ error: `Risk type must match the process category (${riskCategory})` })
      return
    }
    // Un riesgo nace PENDING y sin decisión autorizada, así que el paso 3 (plan de mitigación) no
    // puede escribirse en la misma petición que lo crea: responsable y vencimiento se registran
    // recién cuando el dueño acepta el riesgo. Sin este gate, el 409 de edición se eludiría con un
    // alta manipulada. El mensaje nombra lo que falta para el paso 3, que es la aceptación.
    if (parsed.data.mitigationOwnerId || parsed.data.mitigationDueDate) {
      response.status(409).json({ error: riskStageMessages['acceptance-pending'] })
      return
    }
    // Un riesgo nace sin controles, así que en el alta solo se admite el residual neutro (1×1).
    // Cualquier otro valor se rechaza explícitamente para no poder eludir la regla desde una
    // petición HTTP; la evaluación residual real comienza con el primer control.
    if (parsed.data.residualImpact !== residualBaselineImpact || parsed.data.residualProbability !== residualBaselineProbability) {
      response.status(400).json({ error: residualRequiresControlsError })
      return
    }
    // El actor de auditoría sale SIEMPRE de la sesión autenticada, nunca del cuerpo de la petición.
    const actor = request.user!
    const risk = await createRiskWithAudit(db, actor, process.companyId, {
      processId: process.id,
      ...parsed.data,
      // Se escribe después del spread para que la categoría derivada del proceso pase siempre por
      // encima de cualquier riskType recibido.
      riskType: riskCategory,
      // Igual regla para la aceptación: un riesgo siempre nace PENDING («Pendiente») y el valor
      // enviado por el cliente, exista o no, se descarta. El veredicto formal solo lo escribe la
      // decisión autorizada del ciclo de aprobación.
      acceptanceStatus: 'PENDING',
      bpmnActivity: parsed.data.bpmnActivity ?? legacyBpmnActivityValue,
      riskOwnerId: riskOwner.userId,
      mitigationOwnerId: mitigationOwner.userId,
    })
    // Si el riesgo nace con dueño, se abre su ciclo de aprobación y se le avisa in-app. Si algo
    // falla aquí el riesgo ya existe y se devuelve igual: el panel permite reenviarlo explícitamente
    // a aprobación, así que un fallo puntual de la notificación no pierde el registro del riesgo.
    const riskOwnerId = risk.riskOwner?.id
    if (riskOwnerId) {
      try {
        // Ciclo + notificación + evento APPROVAL_REQUESTED comparten transacción: nunca queda un
        // ciclo confirmado sin su evento de auditoría.
        await db.$transaction((tx) => createRiskApprovalCycle(tx, { riskId: risk.id, requestedById: actor.id, riskOwnerId, companyId: process.companyId, actor, process: { id: process.id, name: process.name, code: process.code, companyId: process.companyId, type: process.type }, risk }))
      } catch (cycleError) {
        console.error('[risk-approvals] failed to open approval cycle on risk creation', cycleError)
      }
    }
    // El ciclo se abre después de persistir el riesgo: se relee con su include para que la
    // respuesta ya traiga el estado de aprobación real (no el snapshot previo al ciclo).
    const refreshed = await db.risk.findUnique({ where: { id: risk.id }, include: riskInclude })
    response.status(201).json({ risk: riskView(refreshed ?? risk) })
  }))

  app.patch('/api/processes/:processId/risks/:riskId', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const parsed = riskUpdateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid risk data', details: parsed.error.issues })
      return
    }
    const process = await findAccessibleProcess(request, String(request.params.processId))
    if (!process) {
      response.status(404).json({ error: 'Process not found' })
      return
    }
    const existing = await db.risk.findUnique({ where: { id: String(request.params.riskId) }, include: riskInclude })
    if (!existing || existing.processId !== process.id) {
      response.status(404).json({ error: 'Risk not found' })
      return
    }
    const data = { ...parsed.data }
    if (parsed.data.riskOwnerId !== undefined) {
      const riskOwner = await resolveUserInCompany(parsed.data.riskOwnerId, process.companyId, 'risk owner')
      if (!riskOwner.ok) {
        response.status(riskOwner.status).json({ error: riskOwner.error })
        return
      }
      data.riskOwnerId = riskOwner.userId
    }
    if (parsed.data.mitigationOwnerId !== undefined) {
      const mitigationOwner = await resolveUserInCompany(parsed.data.mitigationOwnerId, process.companyId, 'mitigation responsible')
      if (!mitigationOwner.ok) {
        response.status(mitigationOwner.status).json({ error: mitigationOwner.error })
        return
      }
      data.mitigationOwnerId = mitigationOwner.userId
    }
    // El tipo de riesgo se deriva del proceso y no es editable. Si el cliente aún lo envía, solo se
    // acepta cuando coincide con la categoría del proceso o con el valor almacenado (eco de un
    // cliente antiguo); en ningún caso se persiste el valor recibido y una categoría incompatible
    // con el proceso rechaza la edición.
    // La aceptación (acceptanceStatus) no pasa por este camino en absoluto: riskUpdateSchema la
    // omite, así que aunque el cuerpo la traiga Zod la descarta antes de llegar aquí y `data` no la
    // contiene. Ningún PATCH puede alterar el veredicto; solo lo hace la decisión del ciclo de
    // aprobación (APPROVE → ACCEPTED, REJECT → REJECTED).
    const riskCategory = processTypeToRiskCategory[process.type]
    if (data.riskType !== undefined && data.riskType !== riskCategory && data.riskType !== existing.riskType) {
      response.status(400).json({ error: `Risk type is derived from the process and cannot be changed (${riskCategory})` })
      return
    }
    delete data.riskType
    // Escrituras del paso 3 (responsable/vencimiento del plan) y del paso 4 (residual): el gate de
    // etapas se comprueba ANTES de que nada de lo anterior, porque un riesgo sin evaluar, sin
    // tratamiento o sin aceptar no admite ninguno de esos avances. Un eco de los valores guardados
    // (el formulario completo que mandan los clientes antiguos) no cuenta como cambio y no bloquea
    // la edición de los campos de los pasos 1 y 2, que siguen siendo editables siempre.
    const planOwnerChanged = data.mitigationOwnerId !== undefined && data.mitigationOwnerId !== existing.mitigationOwnerId
    // El vencimiento se compara a nivel de día (como lo captura el formulario, `input type=date`):
    // así un eco del mismo día nunca se confunde con un cambio y no dispara el gate sin motivo.
    const planDueDateChanged = data.mitigationDueDate !== undefined
      && (data.mitigationDueDate === null
        ? existing.mitigationDueDate !== null
        : existing.mitigationDueDate === null || existing.mitigationDueDate.toISOString().slice(0, 10) !== data.mitigationDueDate.toISOString().slice(0, 10))
    // El residual solo es editable con al menos un control asociado. Un eco del valor almacenado
    // (clientes antiguos que envían el formulario completo) no cuenta como cambio y no bloquea la
    // edición de otros campos. Al eliminar el último control los valores ya guardados se
    // conservan (columnas NOT NULL): quedan bloqueados hasta que exista de nuevo un control.
    const residualChanged = (data.residualImpact !== undefined && data.residualImpact !== existing.residualImpact)
      || (data.residualProbability !== undefined && data.residualProbability !== existing.residualProbability)
    if (planOwnerChanged || planDueDateChanged || residualChanged) {
      const stageLock = riskStageLockError(existing)
      if (stageLock) {
        response.status(409).json({ error: stageLock })
        return
      }
    }
    if (residualChanged && existing.controls.length === 0) {
      response.status(400).json({ error: residualRequiresControlsError })
      return
    }
    // Si el último ciclo quedó APROBADO y cambian datos relevantes del riesgo, ese ciclo pasa a
    // OUTDATED sin alterar la decisión anterior: quién decidió, cuándo y con qué comentario se
    // conservan, y el dueño puede volver a enviar el riesgo corregido con una acción explícita.
    // El ticket generado por el ciclo aprobado queda como está (el trabajo ya se creó). El marcado
    // y su evento ocuren dentro de la transacción definida más abajo, junto con la edición.
    // El código es inmutable: cambiar el proceso o el tipo nunca renumera el identificador histórico.
    // Solo se asigna cuando el riesgo aún no tiene código (dato legado sin clasificar) y, en ese
    // mismo momento, su riskType se completa con la categoría del proceso. Los riesgos que ya
    // tienen código conservan su tipo almacenado aunque sea anterior a esta regla.
    // Toda la escritura (marcado OUTDATED + su evento, edición del riesgo y evento RISK_UPDATED)
    // ocurre en una sola transacción: o se confirma todo con su auditoría, o no se guarda nada.
    const actor = request.user!
    const ownerNames: { riskOwner?: string | null; mitigationOwner?: string | null } = {}
    if (data.riskOwnerId !== undefined && data.riskOwnerId !== existing.riskOwnerId && data.riskOwnerId) {
      ownerNames.riskOwner = (await db.user.findUnique({ where: { id: data.riskOwnerId }, select: { name: true } }))?.name ?? null
    }
    if (data.mitigationOwnerId !== undefined && data.mitigationOwnerId !== existing.mitigationOwnerId && data.mitigationOwnerId) {
      ownerNames.mitigationOwner = (await db.user.findUnique({ where: { id: data.mitigationOwnerId }, select: { name: true } }))?.name ?? null
    }
    const risk = await withCodeRetry(() => db.$transaction(async (tx) => {
      // Risk edits and approval decisions serialize on the risk row. Re-read after the lock so the
      // invalidation decision cannot be based on the pre-transaction object loaded above.
      await lockRiskForUpdate(tx, existing.id)
      const current = await tx.risk.findUnique({ where: { id: existing.id }, include: riskInclude })
      if (!current || current.processId !== process.id) throw new UserAssignmentError(404, 'Risk not found')
      const currentPlanOwnerChanged = data.mitigationOwnerId !== undefined && data.mitigationOwnerId !== current.mitigationOwnerId
      const currentPlanDueDateChanged = data.mitigationDueDate !== undefined
        && (data.mitigationDueDate === null
          ? current.mitigationDueDate !== null
          : current.mitigationDueDate === null || current.mitigationDueDate.toISOString().slice(0, 10) !== data.mitigationDueDate.toISOString().slice(0, 10))
      const currentResidualChanged = (data.residualImpact !== undefined && data.residualImpact !== current.residualImpact)
        || (data.residualProbability !== undefined && data.residualProbability !== current.residualProbability)
      if (currentPlanOwnerChanged || currentPlanDueDateChanged || currentResidualChanged) {
        const stageLock = riskStageLockError(current)
        if (stageLock) throw new UserAssignmentError(409, stageLock)
      }
      if (currentResidualChanged && current.controls.length === 0) throw new UserAssignmentError(400, residualRequiresControlsError)
      if (typeof data.riskOwnerId === 'string') await assertActiveAssignmentUser(tx, data.riskOwnerId, process.companyId, 'Risk owner')
      if (typeof data.mitigationOwnerId === 'string') await assertActiveAssignmentUser(tx, data.mitigationOwnerId, process.companyId, 'Mitigation responsible')
      const approvalRelevantChanged = (current.code === null)
        || (data.name !== undefined && data.name !== current.name)
        || (data.description !== undefined && data.description !== current.description)
        || (data.inherentImpact !== undefined && data.inherentImpact !== current.inherentImpact)
        || (data.inherentProbability !== undefined && data.inherentProbability !== current.inherentProbability)
        || (data.riskOwnerId !== undefined && data.riskOwnerId !== current.riskOwnerId)
      if (approvalRelevantChanged) {
        const latestApproval = await tx.riskApproval.findFirst({ where: { riskId: current.id }, orderBy: { createdAt: 'desc' }, select: { id: true, status: true } })
        if (latestApproval?.status === 'APPROVED' || latestApproval?.status === 'PENDING') {
          await tx.riskApproval.update({ where: { id: latestApproval.id }, data: { status: 'OUTDATED', openKey: null } })
          await riskAuditWrite(tx, {
            riskId: current.id,
            eventType: 'APPROVAL_OUTDATED',
            summary: 'Aprobación marcada para nueva revisión',
            actor,
            metadata: { approvalId: latestApproval.id, previousStatus: latestApproval.status },
          })
        }
      }
      const updated = current.code === null
        ? await tx.risk.update({ where: { id: current.id }, data: { ...data, riskType: riskCategory, code: await nextRiskCodeFor(tx, riskCategory) }, include: riskInclude })
        : await tx.risk.update({ where: { id: current.id }, data, include: riskInclude })
      // Solo se registra cuando hay variación real: un PATCH que no cambia nada no genera ruido,
      // y la asignación de código legado entra como cambio con su valor anterior (sin código).
      const changes: RiskAuditChange[] = [
        ...(current.code === null && updated.code !== null ? [{ field: 'code', label: 'Código', previousValue: null, newValue: updated.code } as RiskAuditChange] : []),
        ...updatedRiskChanges(current, data, ownerNames),
      ]
      if (changes.length > 0) {
        await riskAuditWrite(tx, { riskId: current.id, eventType: 'RISK_UPDATED', summary: 'Riesgo actualizado', actor, changes })
      }
      return updated
    }))
    response.json({ risk: riskView(risk) })
  }))

  app.delete('/api/processes/:processId/risks/:riskId', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const process = await findAccessibleProcess(request, String(request.params.processId))
    if (!process) {
      response.status(404).json({ error: 'Process not found' })
      return
    }
    const existing = await db.risk.findUnique({ where: { id: String(request.params.riskId) }, include: riskInclude })
    if (!existing || existing.processId !== process.id) {
      response.status(404).json({ error: 'Risk not found' })
      return
    }
    await db.risk.delete({ where: { id: existing.id } })
    response.status(204).send()
  }))

  // ---- Aprobación colaborativa de riesgos ----

  app.get('/api/approvals', authMiddleware, asyncHandler(async (request, response) => {
    const parsed = riskApprovalQuerySchema.safeParse(request.query)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid filters', details: parsed.error.issues })
      return
    }
    const approvals = await db.riskApproval.findMany({
      where: { ...approvalVisibilityWhere(request), ...(parsed.data.status ? { status: parsed.data.status } : {}) },
      include: riskApprovalInclude,
      orderBy: { createdAt: 'desc' },
    })
    response.json({ approvals: approvals.map(riskApprovalView) })
  }))

  app.get('/api/approvals/:id', authMiddleware, asyncHandler(async (request, response) => {
    const approval = await db.riskApproval.findUnique({ where: { id: String(request.params.id) }, include: riskApprovalInclude })
    // Fuera de la empresa (o del alcance del usuario) el ciclo simplemente no existe.
    if (!approval || !canDecideApproval(request, approval)) {
      response.status(404).json({ error: 'Approval not found' })
      return
    }
    response.json({ approval: riskApprovalView(approval) })
  }))

  app.post('/api/approvals/:id/decision', authMiddleware, asyncHandler(async (request, response) => {
    const parsed = riskApprovalDecisionSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid approval decision', details: parsed.error.issues })
      return
    }
    const approvalId = String(request.params.id)
    const approving = parsed.data.decision === 'APPROVE'
    try {
      const settled = await db.$transaction(async (tx) => {
        // The approval id is only a lookup anchor. Lock order is Risk -> Process -> review rows ->
        // RiskApproval; all decision/invalidation paths use the risk row as their first lock. Every
        // decision field is read again after the locks, never from a pre-transaction object.
        const anchor = await tx.riskApproval.findUnique({ where: { id: approvalId }, select: { riskId: true } })
        if (!anchor) return { kind: 'NOT_FOUND' as const }
        await lockRiskForUpdate(tx, anchor.riskId)
        const riskAnchor = await tx.risk.findUnique({ where: { id: anchor.riskId }, select: { processId: true } })
        if (!riskAnchor) return { kind: 'NOT_FOUND' as const }
        await lockProcessForUpdate(tx, riskAnchor.processId)
        await lockRiskReviewRowsForUpdate(tx, anchor.riskId)
        await lockRiskApprovalForUpdate(tx, approvalId)
        const approval = await tx.riskApproval.findUnique({ where: { id: approvalId }, include: riskApprovalInclude })
        if (!approval || !request.user) return { kind: 'NOT_FOUND' as const }
        await lockUsersAndCompanies(tx, [request.user.id, ...(approval.risk.riskOwnerId ? [approval.risk.riskOwnerId] : [])], [request.user.companyId, approval.risk.process.companyId])
        const actor = await tx.user.findUnique({ where: { id: request.user.id }, select: { id: true, email: true, name: true, role: true, companyId: true, isActive: true } })
        if (!actor || actor.isActive === false || !canDecideApprovalForActor(actor, approval)) return { kind: 'NOT_FOUND' as const }
        if (approval.status === 'OUTDATED') return { kind: 'OUTDATED' as const }
        if (approval.status !== 'PENDING') return { kind: 'ALREADY_DECIDED' as const }
        if (!approval.risk.riskOwnerId) return { kind: 'INACTIVE' as const }

        const owner = await tx.user.findUnique({ where: { id: approval.risk.riskOwnerId }, select: { id: true, companyId: true, isActive: true } })
        if (!owner || owner.companyId !== approval.risk.process.companyId || owner.isActive === false) return { kind: 'INACTIVE' as const }

        const requestEvents = await tx.riskAuditEvent.findMany({
          where: { riskId: approval.riskId, eventType: RiskAuditEventType.APPROVAL_REQUESTED },
          orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
          select: { metadata: true },
        })
        const requestedEvent = requestEvents.find((event) => {
          const metadata = event.metadata
          return metadata && typeof metadata === 'object' && !Array.isArray(metadata) && (metadata as Record<string, unknown>).approvalId === approval.id
        })
        const currentSnapshot = riskApprovalSnapshot(approval.risk, approval.risk.process)
        if (!requestedEvent || !riskApprovalSnapshotMatches(requestedEvent.metadata, currentSnapshot)) {
          await tx.riskApproval.update({ where: { id: approval.id }, data: { status: 'OUTDATED', openKey: null } })
          await riskAuditWrite(tx, {
            riskId: approval.riskId,
            eventType: 'APPROVAL_OUTDATED',
            summary: 'Decisión rechazada: aprobación obsoleta',
            actor,
            metadata: { approvalId: approval.id, reason: requestedEvent ? 'RISK_CHANGED_AFTER_REQUEST' : 'SNAPSHOT_MISSING' },
          })
          await createNotificationIfAbsent(tx, {
            userId: approval.requestedById,
            title: `${approval.risk.code ? `Riesgo ${approval.risk.code}` : 'Riesgo'} requiere nueva revisión`,
            body: `«${approval.risk.name}» cambió después de solicitar la aprobación. Debe enviarse a revisión nuevamente.`,
            link: approvalNotificationLink(approval.id),
          }, { companyId: approval.risk.process.companyId })
          return { kind: 'OUTDATED' as const }
        }

        // The status predicate is retained as an idempotency guard for retries and concurrent
        // decisions, even though the approval row is already locked in PostgreSQL.
        const guarded = await tx.riskApproval.updateMany({
          where: { id: approval.id, status: 'PENDING' },
          data: { status: approving ? 'APPROVED' : 'REJECTED', openKey: null, decidedById: actor.id, decidedAt: new Date(), comment: parsed.data.comment ?? null },
        })
        if (guarded.count === 0) return { kind: 'ALREADY_DECIDED' as const }
        let createdTicketId: string | null = null
        if (approving) {
          await tx.risk.update({ where: { id: approval.riskId }, data: { acceptanceStatus: 'ACCEPTED' } })
          const ticket = await tx.ticket.create({ data: ticketDataFromRiskApproval(approval, actor.id), include: ticketInclude })
          await ticketAuditWrite(tx, {
            ticketId: ticket.id,
            eventType: TicketAuditEventType.TICKET_CREATED,
            summary: 'Ticket de seguimiento creado',
            actor,
            changes: ticketAuditCreatedChanges(ticketAuditSnapshot(ticket)),
            metadata: { approvalId: approval.id, origin: 'RISK_APPROVAL' },
          })
          await tx.riskApproval.update({ where: { id: approval.id }, data: { ticketId: ticket.id } })
          await createTicketAssignmentApproval(tx, {
            ticketId: ticket.id,
            requestedById: approval.requestedById,
            proposedAssigneeId: approval.risk.riskOwnerId,
            source: TicketAssignmentApprovalSource.RISK_APPROVAL,
            riskApprovalId: approval.id,
            actor,
          })
          createdTicketId = ticket.id
        } else {
          await tx.risk.update({ where: { id: approval.riskId }, data: { acceptanceStatus: 'REJECTED' } })
        }
        await riskAuditWrite(tx, {
          riskId: approval.riskId,
          eventType: 'APPROVAL_DECIDED',
          summary: approving ? 'Riesgo aprobado' : 'Riesgo rechazado',
          actor,
          metadata: {
            approvalId: approval.id,
            decision: approving ? 'APPROVED' : 'REJECTED',
            ...(parsed.data.comment ? { comment: parsed.data.comment } : {}),
          },
        })
        if (createdTicketId) {
          await riskAuditWrite(tx, {
            riskId: approval.riskId,
            eventType: 'TICKET_CREATED',
            summary: 'Ticket de seguimiento creado',
            actor,
            metadata: { ticketId: createdTicketId, approvalId: approval.id },
          })
        }
        const level = riskLevelFor(approval.risk.inherentImpact, approval.risk.inherentProbability)
        await createNotificationIfAbsent(tx, {
          userId: approval.requestedById,
          title: `${approval.risk.code ? `Riesgo ${approval.risk.code}` : 'Riesgo'} ${approving ? 'aprobado' : 'rechazado'}`,
          body: approving
            ? `«${approval.risk.name}» fue aprobado y aceptado; se generó un ticket de seguimiento.`
            : `«${approval.risk.name}» fue rechazado por ${actor.name} (nivel inherente ${riskLevelNames[level]}).${parsed.data.comment ? ` Motivo: ${parsed.data.comment}` : ''}`,
          link: approvalNotificationLink(approval.id),
        }, { companyId: approval.risk.process.companyId })
        return { kind: 'DECIDED' as const }
      })
      if (settled.kind === 'NOT_FOUND') {
        response.status(404).json({ error: 'Approval not found' })
        return
      }
      if (settled.kind === 'INACTIVE') {
        response.status(409).json({ error: 'The risk owner is inactive or no longer belongs to the company' })
        return
      }
      if (settled.kind === 'OUTDATED') {
        response.status(409).json({ error: 'This approval is outdated; request a new approval before deciding', reason: 'OUTDATED_APPROVAL' })
        return
      }
      if (settled.kind === 'ALREADY_DECIDED') {
        response.status(409).json({ error: 'This approval was already decided' })
        return
      }
    } catch (decisionError) {
      // Si la creación del ticket u otra escritura falla, la transacción revierte TODO: el ciclo
      // sigue PENDING con su openKey y el dueño puede reintentar la decisión sin perder datos ni
      // duplicar tickets (el índice único de ticketId corta cualquier duplicado residual).
      console.error('[risk-approvals] decision could not be persisted', decisionError)
      response.status(500).json({ error: 'The approval decision could not be saved; it can be retried' })
      return
    }
    const updated = await db.riskApproval.findUnique({ where: { id: approvalId }, include: riskApprovalInclude })
    // El ticket enlazado se relee con su include para devolver la referencia al riesgo de origen
    // ya resuelta (riskApprovals), que se calcula después de unirlo al ciclo.
    const finalTicket = updated?.ticketId
      ? (await db.ticket.findUnique({ where: { id: updated.ticketId }, include: ticketInclude })) ?? null
      : null
    response.json({ approval: updated ? riskApprovalView(updated) : null, ticket: finalTicket ? ticketView(finalTicket) : null })
  }))

  // ---- Solicitudes de asignacion de tickets ----
  // Fase 2 expone lectura y decisiones; las rutas de alta de tickets y actividades se conectan en
  // Fase 3. El servicio centralizado ya queda disponible para esas transacciones futuras.
  app.get('/api/ticket-assignment-approvals', authMiddleware, asyncHandler(async (request, response) => {
    const parsed = ticketAssignmentApprovalQuerySchema.safeParse(request.query)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid assignment approval filters', details: parsed.error.issues })
      return
    }
    try {
      const approvals = await listTicketAssignmentApprovals(db, request.user!, parsed.data.status as TicketAssignmentApprovalStatus | undefined)
      response.json({ approvals })
    } catch (error) {
      if (ticketAssignmentApprovalErrorResponse(response, error)) return
      throw error
    }
  }))

  app.get('/api/ticket-assignment-approvals/:id', authMiddleware, asyncHandler(async (request, response) => {
    try {
      const approval = await getTicketAssignmentApproval(db, String(request.params.id), request.user!)
      response.json({ approval })
    } catch (error) {
      if (ticketAssignmentApprovalErrorResponse(response, error)) return
      throw error
    }
  }))

  app.post('/api/ticket-assignment-approvals/:id/decision', authMiddleware, asyncHandler(async (request, response) => {
    const parsed = ticketAssignmentApprovalDecisionSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid assignment approval decision', details: parsed.error.issues })
      return
    }
    try {
      const approval = await decideTicketAssignmentApproval(db, { id: String(request.params.id), decision: parsed.data.decision, comment: parsed.data.comment, actor: request.user! })
      response.json({ approval })
    } catch (error) {
      if (ticketAssignmentApprovalErrorResponse(response, error)) return
      throw error
    }
  }))

  app.post('/api/ticket-assignment-approvals/:id/cancel', authMiddleware, asyncHandler(async (request, response) => {
    const parsed = ticketAssignmentApprovalCancelSchema.safeParse(request.body ?? {})
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid assignment approval cancellation', details: parsed.error.issues })
      return
    }
    try {
      const approval = await cancelTicketAssignmentApproval(db, { id: String(request.params.id), comment: parsed.data.comment, actor: request.user! })
      response.json({ approval })
    } catch (error) {
      if (ticketAssignmentApprovalErrorResponse(response, error)) return
      throw error
    }
  }))

  app.post('/api/processes/:processId/risks/:riskId/approvals', authMiddleware, asyncHandler(async (request, response) => {
    const process = await findAccessibleProcess(request, String(request.params.processId))
    if (!process) {
      response.status(404).json({ error: 'Process not found' })
      return
    }
    const risk = await db.risk.findUnique({ where: { id: String(request.params.riskId) }, include: riskInclude })
    if (!risk || risk.processId !== process.id) {
      response.status(404).json({ error: 'Risk not found' })
      return
    }
    const user = request.user!
    // Reenviar puede el dueño del riesgo o un autorizado de escritura de su empresa; crear el
    // riesgo no da derecho a aprobarlo por sí solo (solo a pedir la revisión del dueño).
    const isOwner = risk.riskOwner?.id === user.id
    const isCompanyWriter = user.role === Role.SUPERUSER || (user.role === Role.COMPANY_ADMIN && process.companyId === user.companyId)
    if (!isOwner && !isCompanyWriter) {
      response.status(403).json({ error: 'Only the risk owner or a company admin can request approval' })
      return
    }
    const approvalOwnerId = risk.riskOwner?.id
    if (!approvalOwnerId) {
      response.status(400).json({ error: 'Assign a risk owner before requesting approval' })
      return
    }
    const openCycle = await db.riskApproval.findFirst({ where: { riskId: risk.id, status: 'PENDING' }, select: { id: true } })
    if (openCycle) {
      response.status(409).json({ error: 'This risk already has a pending approval' })
      return
    }
    try {
      // Ciclo + notificación + evento APPROVAL_REQUESTED comparten transacción: el índice único
      // de openKey sigue coordinando los reenvíos simultáneos (uno gana, el otro recibe 409).
       const approval = await db.$transaction((tx) => createRiskApprovalCycle(tx, { riskId: risk.id, requestedById: user.id, riskOwnerId: approvalOwnerId, companyId: process.companyId, actor: user, process: { id: process.id, name: process.name, code: process.code, companyId: process.companyId, type: process.type }, risk }))
      const created = await db.riskApproval.findUnique({ where: { id: approval.id }, include: riskApprovalInclude })
      response.status(201).json({ approval: created ? riskApprovalView(created) : null })
    } catch (cycleError) {
      // Dos reenvíos simultáneos chocan en el índice único de openKey: solo uno gana.
      if (isUniqueConstraintError(cycleError)) {
        response.status(409).json({ error: 'This risk already has a pending approval' })
        return
      }
      throw cycleError
    }
  }))

  // ---- Notificaciones in-app ----

  app.get('/api/notifications', authMiddleware, asyncHandler(async (request, response) => {
    const userId = request.user!.id
    const [notifications, unread] = await Promise.all([
      db.notification.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 30 }),
      db.notification.count({ where: { userId, readAt: null } }),
    ])
    response.json({ notifications, unread })
  }))

  app.patch('/api/notifications/:id', authMiddleware, asyncHandler(async (request, response) => {
    const existing = await db.notification.findUnique({ where: { id: String(request.params.id) } })
    if (!existing || existing.userId !== request.user!.id) {
      response.status(404).json({ error: 'Notification not found' })
      return
    }
    const notification = existing.readAt ? existing : await db.notification.update({ where: { id: existing.id }, data: { readAt: new Date() } })
    response.json({ notification })
  }))

  app.post('/api/notifications/read-all', authMiddleware, asyncHandler(async (request, response) => {
    await db.notification.updateMany({ where: { userId: request.user!.id, readAt: null }, data: { readAt: new Date() } })
    response.status(204).send()
  }))

  app.post('/api/processes/:processId/risks/:riskId/controls', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const parsed = riskControlCreateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid control data', details: parsed.error.issues })
      return
    }
    const process = await findAccessibleProcess(request, String(request.params.processId))
    if (!process) {
      response.status(404).json({ error: 'Process not found' })
      return
    }
    const risk = await db.risk.findUnique({ where: { id: String(request.params.riskId) }, include: riskInclude })
    if (!risk || risk.processId !== process.id) {
      response.status(404).json({ error: 'Risk not found' })
      return
    }
    // Orden de gestión: el paso 3 solo se habilita con evaluación inherente completa, tratamiento
    // y riesgo aceptado por el ciclo autorizado.
    const stageLock = riskStageLockError(risk)
    if (stageLock) {
      response.status(409).json({ error: stageLock })
      return
    }
    const control = await db.$transaction(async (tx) => {
      const created = await tx.riskControl.create({ data: { riskId: risk.id, ...parsed.data } })
      await riskAuditWrite(tx, {
        riskId: risk.id,
        eventType: 'CONTROL_CREATED',
        summary: 'Control agregado',
        actor: request.user!,
        changes: controlAuditChanges(null, created),
        metadata: { controlId: created.id },
      })
       return created
     })
    response.status(201).json({ control })
  }))

  app.patch('/api/processes/:processId/risks/:riskId/controls/:controlId', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const parsed = riskControlUpdateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid control data', details: parsed.error.issues })
      return
    }
    const process = await findAccessibleProcess(request, String(request.params.processId))
    if (!process) {
      response.status(404).json({ error: 'Process not found' })
      return
    }
    const risk = await db.risk.findUnique({ where: { id: String(request.params.riskId) }, include: riskInclude })
    if (!risk || risk.processId !== process.id) {
      response.status(404).json({ error: 'Risk not found' })
      return
    }
    // La edición comparte el gate del alta: el orden evaluación → tratamiento → aceptación →
    // controles rige también para modificar un control ya existente. La baja (DELETE) no pasa por
    // este filtro, de modo que un control heredado siempre se puede retirar.
    const stageLock = riskStageLockError(risk)
    if (stageLock) {
      response.status(409).json({ error: stageLock })
      return
    }
    const existing = await db.riskControl.findUnique({ where: { id: String(request.params.controlId) } })
    if (!existing || existing.riskId !== risk.id) {
      response.status(404).json({ error: 'Control not found' })
      return
    }
    const control = await db.$transaction(async (tx) => {
      const updated = await tx.riskControl.update({ where: { id: existing.id }, data: parsed.data })
      const changes = controlAuditChanges(existing, updated)
      // Una edición que no varía nada (eco del valor guardado) no genera evento.
      if (changes.length > 0) {
        await riskAuditWrite(tx, {
          riskId: risk.id,
          eventType: 'CONTROL_UPDATED',
          summary: 'Control modificado',
          actor: request.user!,
          changes,
          metadata: { controlId: updated.id },
        })
      }
      return updated
    })
    response.json({ control })
  }))

  app.delete('/api/processes/:processId/risks/:riskId/controls/:controlId', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const process = await findAccessibleProcess(request, String(request.params.processId))
    if (!process) {
      response.status(404).json({ error: 'Process not found' })
      return
    }
    const risk = await db.risk.findUnique({ where: { id: String(request.params.riskId) }, include: riskInclude })
    if (!risk || risk.processId !== process.id) {
      response.status(404).json({ error: 'Risk not found' })
      return
    }
    const existing = await db.riskControl.findUnique({ where: { id: String(request.params.controlId) } })
    if (!existing || existing.riskId !== risk.id) {
      response.status(404).json({ error: 'Control not found' })
      return
    }
    await db.$transaction(async (tx) => {
      await tx.riskControl.delete({ where: { id: existing.id } })
      await riskAuditWrite(tx, {
        riskId: risk.id,
        eventType: 'CONTROL_DELETED',
        summary: 'Control eliminado',
        actor: request.user!,
        changes: controlAuditChanges(existing, null),
        metadata: { controlId: existing.id },
      })
    })
    response.status(204).send()
  }))

  app.post('/api/processes/:processId/risks/:riskId/evidences', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const parsed = riskEvidenceCreateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid evidence data', details: parsed.error.issues })
      return
    }
    const process = await findAccessibleProcess(request, String(request.params.processId))
    if (!process) {
      response.status(404).json({ error: 'Process not found' })
      return
    }
    const risk = await db.risk.findUnique({ where: { id: String(request.params.riskId) }, include: riskInclude })
    if (!risk || risk.processId !== process.id) {
      response.status(404).json({ error: 'Risk not found' })
      return
    }
    const evidence = await db.$transaction(async (tx) => {
      const created = await tx.riskEvidence.create({ data: { riskId: risk.id, ...parsed.data } })
      await riskAuditWrite(tx, {
        riskId: risk.id,
        eventType: 'EVIDENCE_CREATED',
        summary: 'Evidencia agregada',
        actor: request.user!,
        changes: evidenceAuditChanges(null, created),
        metadata: { evidenceId: created.id },
      })
      return created
    })
    response.status(201).json({ evidence })
  }))

  app.patch('/api/processes/:processId/risks/:riskId/evidences/:evidenceId', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const parsed = riskEvidenceUpdateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid evidence data', details: parsed.error.issues })
      return
    }
    const process = await findAccessibleProcess(request, String(request.params.processId))
    if (!process) {
      response.status(404).json({ error: 'Process not found' })
      return
    }
    const risk = await db.risk.findUnique({ where: { id: String(request.params.riskId) }, include: riskInclude })
    if (!risk || risk.processId !== process.id) {
      response.status(404).json({ error: 'Risk not found' })
      return
    }
    const existing = await db.riskEvidence.findUnique({ where: { id: String(request.params.evidenceId) } })
    if (!existing || existing.riskId !== risk.id) {
      response.status(404).json({ error: 'Evidence not found' })
      return
    }
    const evidence = await db.$transaction(async (tx) => {
      const updated = await tx.riskEvidence.update({ where: { id: existing.id }, data: parsed.data })
      const changes = evidenceAuditChanges(existing, updated)
      if (changes.length > 0) {
        await riskAuditWrite(tx, {
          riskId: risk.id,
          eventType: 'EVIDENCE_UPDATED',
          summary: 'Evidencia actualizada',
          actor: request.user!,
          changes,
          metadata: { evidenceId: updated.id },
        })
      }
      return updated
    })
    response.json({ evidence })
  }))

  app.delete('/api/processes/:processId/risks/:riskId/evidences/:evidenceId', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const process = await findAccessibleProcess(request, String(request.params.processId))
    if (!process) {
      response.status(404).json({ error: 'Process not found' })
      return
    }
    const risk = await db.risk.findUnique({ where: { id: String(request.params.riskId) }, include: riskInclude })
    if (!risk || risk.processId !== process.id) {
      response.status(404).json({ error: 'Risk not found' })
      return
    }
    const existing = await db.riskEvidence.findUnique({ where: { id: String(request.params.evidenceId) } })
    if (!existing || existing.riskId !== risk.id) {
      response.status(404).json({ error: 'Evidence not found' })
      return
    }
    await db.$transaction(async (tx) => {
      await tx.riskEvidence.delete({ where: { id: existing.id } })
      await riskAuditWrite(tx, {
        riskId: risk.id,
        eventType: 'EVIDENCE_DELETED',
        summary: 'Evidencia eliminada',
        actor: request.user!,
        changes: evidenceAuditChanges(existing, null),
        metadata: { evidenceId: existing.id },
      })
    })
    response.status(204).send()
  }))

  /**
   * Evidencia PDF del plan de mitigación de un riesgo: los PDF de TODOS los tickets de las
   * actividades de sus planes (los tickets de un plan existen mientras exista la actividad; el
   * enlace es ticket.actionItemId -> actionItem.actionPlan.riskId). Alimenta la sección de
   * evidencias del panel de riesgo, donde antes se listaba RiskEvidence: esos registros manuales
   * se conservan en base de datos y su API de más arriba no cambia.
   *
   * Visibilidad: primero el proceso (empresa) y después la de cada ticket (scopeForUser), igual
   * que el resto de rutas de tickets: cada fila que aparece aquí es una fila cuyo ticket el
   * usuario puede abrir y descargar, de modo que nunca se cuelan archivos de tickets ajenos.
   */
  app.get('/api/processes/:processId/risks/:riskId/plan-evidence', authMiddleware, asyncHandler(async (request, response) => {
    const process = await findAccessibleProcess(request, String(request.params.processId))
    if (!process) {
      response.status(404).json({ error: 'Process not found' })
      return
    }
    const risk = await db.risk.findUnique({ where: { id: String(request.params.riskId) }, select: { id: true, processId: true } })
    if (!risk || risk.processId !== process.id) {
      response.status(404).json({ error: 'Risk not found' })
      return
    }
    const evidence = await db.ticketEvidenceFile.findMany({
      where: { ticket: { AND: [scopeForUser(request), { actionItem: { actionPlan: { riskId: risk.id } } }] } },
      include: evidenceInclude,
      orderBy: { createdAt: 'desc' },
    })
    response.json({ evidence: evidence.map(evidenceView) })
  }))

  /**
   * Actividades del plan de mitigación de un riesgo, para el paso 3 del panel de riesgos. Una
   * actividad es un ActionItem de un plan de acción vinculado al riesgo (ActionPlan.riskId); el
   * modelo permite varios planes por riesgo, así que la lista concatena los ítems de todos ellos
   * en orden de creación. El acceso es el mismo que plan-evidence: proceso visible para la sesión
   * y riesgo que pertenezca exactamente a ese proceso.
   */
  const mitigationActivityInclude = {
    responsible: { select: { id: true, name: true, isActive: true } },
    ticket: { select: { id: true, status: true } },
  } as const

  const mitigationActivityView = (item: Prisma.ActionItemGetPayload<{ include: typeof mitigationActivityInclude }>) => ({
    id: item.id,
    title: item.title,
    description: item.description,
    status: item.status,
    dueDate: item.dueDate,
    responsible: item.responsible,
    ticket: item.ticket,
    createdAt: item.createdAt,
  })

  app.get('/api/processes/:processId/risks/:riskId/plan-activities', authMiddleware, asyncHandler(async (request, response) => {
    const process = await findAccessibleProcess(request, String(request.params.processId))
    if (!process) {
      response.status(404).json({ error: 'Process not found' })
      return
    }
    const risk = await db.risk.findUnique({ where: { id: String(request.params.riskId) }, select: { id: true, processId: true } })
    if (!risk || risk.processId !== process.id) {
      response.status(404).json({ error: 'Risk not found' })
      return
    }
    const plans = await db.actionPlan.findMany({
      where: { riskId: risk.id },
      select: { id: true, items: { include: mitigationActivityInclude, orderBy: { createdAt: 'asc' } } },
      orderBy: { createdAt: 'asc' },
    })
    response.json({ activities: plans.flatMap((plan) => plan.items).map(mitigationActivityView) })
  }))

  /**
   * Agrega una actividad al plan de mitigación del riesgo desde el paso 3 del panel, sin pasar
   * por la vinculación manual de planes. El plan "primario" del riesgo es el más antiguo con
   * riskId = riesgo (el modelo permite varios; la lista de actividades los concatena igual). Si
   * el riesgo todavía no tiene plan, se crea uno nuevo ligado al riesgo (ActionPlan.diagnosticId
   * es NOT NULL en el modelo, así que el plan nace bajo el diagnóstico más reciente de la
   * empresa; sin diagnóstico no hay dónde anclarlo y la petición se rechaza con 400). Los planes
   * existentes nunca se renombran ni se duplican.
   *
   * La actividad nace PENDING con prioridad MEDIUM y su ticket en la MISMA transacción, más el
   * aviso de asignación al responsable (link idempotente tickets/<id>): si el aviso falla, no
   * queda actividad sin ticket ni ticket sin actividad. Como empieza PENDING, no puede cerrar la
   * mitigación, así que aquí no corre notifyMitigationPlanCompleted.
   */
  app.post('/api/processes/:processId/risks/:riskId/plan-activities', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const parsed = mitigationActivityCreateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid mitigation activity data', details: parsed.error.issues })
      return
    }
    const process = await findAccessibleProcess(request, String(request.params.processId))
    if (!process) {
      response.status(404).json({ error: 'Process not found' })
      return
    }
    const risk = await db.risk.findUnique({ where: { id: String(request.params.riskId) }, select: { id: true, processId: true, code: true, name: true, ...riskStageSelect } })
    if (!risk || risk.processId !== process.id) {
      response.status(404).json({ error: 'Risk not found' })
      return
    }
    // Gate de etapas: mientras el riesgo no esté aceptado no se agregan actividades de su plan
    // (alta que además crea un ActionPlan cuando todavía no existe ninguno).
    const stageLock = riskStageLockError(risk)
    if (stageLock) {
      response.status(409).json({ error: stageLock })
      return
    }
    const responsible = await resolveUserInCompany(parsed.data.responsibleId, process.companyId, 'responsible')
    if (!responsible.ok) {
      response.status(responsible.status).json({ error: responsible.error })
      return
    }
    const existingPlan = await db.actionPlan.findFirst({ where: { riskId: risk.id }, orderBy: { createdAt: 'asc' }, select: { id: true } })
    let diagnosticId: string | null = null
    if (!existingPlan) {
      const diagnostic = await db.qualityDiagnostic.findFirst({
        where: { companyId: process.companyId },
        orderBy: { createdAt: 'desc' },
        select: { id: true },
      })
      if (!diagnostic) {
        response.status(400).json({
          error: 'Esta empresa no tiene un análisis estratégico. Selecciona uno existente o crea uno nuevo antes de agregar actividades de mitigación.',
          reason: 'DIAGNOSTIC_REQUIRED',
        })
        return
      }
      diagnosticId = diagnostic.id
    }
     const { item, assignmentApproval } = await db.$transaction(async (tx) => {
      const actionPlanId = existingPlan?.id ?? (await tx.actionPlan.create({
        data: {
          diagnosticId: diagnosticId!,
          riskId: risk.id,
          title: `Plan de mitigación ${risk.code ?? risk.name}`,
          description: `Actividades de mitigación del riesgo ${risk.code ?? risk.name}.`,
          status: 'ACTIVE',
          createdById: request.user!.id,
        },
        select: { id: true },
      })).id
      const created = await tx.actionItem.create({
        data: {
          actionPlanId,
          title: parsed.data.title,
          description: parsed.data.description ?? parsed.data.title,
          priority: Priority.MEDIUM,
          status: ActionItemStatus.PENDING,
           responsibleId: null,
          dueDate: parsed.data.dueDate,
        },
        include: mitigationActivityInclude,
      })
       const ticket = await tx.ticket.create({
        data: ticketDataFromActionItem({
          title: created.title,
          description: created.description,
          status: created.status,
          priority: created.priority,
          responsibleId: created.responsibleId,
          dueDate: created.dueDate,
          actionItemId: created.id,
          createdById: request.user!.id,
         }, null),
        include: ticketInclude,
      })
       await ticketAuditWrite(tx, {
         ticketId: ticket.id,
         eventType: TicketAuditEventType.TICKET_CREATED,
        summary: 'Ticket de mitigacion creado',
        actor: request.user!,
        changes: ticketAuditCreatedChanges(ticketAuditSnapshot(ticket)),
         metadata: { actionItemId: ticket.actionItemId, origin: 'MITIGATION_ACTIVITY' },
       })
       const createdAssignmentApproval = await createTicketAssignmentApproval(tx, {
         ticketId: ticket.id,
         requestedById: request.user!.id,
         proposedAssigneeId: responsible.userId!,
         source: TicketAssignmentApprovalSource.ACTION_ITEM,
         actor: request.user!,
       })
      // Relectura tras crear el ticket: la actividad recién escrita se leyó antes de que el
      // ticket existiera, y la respuesta debe mostrarlo ya asociado.
      const refreshed = await tx.actionItem.findUnique({ where: { id: created.id }, include: mitigationActivityInclude })
       return { item: refreshed ?? created, assignmentApproval: createdAssignmentApproval }
     })
     response.status(201).json({ activity: mitigationActivityView(item), assignmentApproval })
  }))

  app.get('/api/kpis', authMiddleware, asyncHandler(async (request, response) => {
    const parsed = kpiCatalogQuerySchema.safeParse(request.query)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid KPI filters', details: parsed.error.issues })
      return
    }
    if (parsed.data.companyId && request.user?.role !== Role.SUPERUSER && parsed.data.companyId !== request.user?.companyId) {
      response.status(404).json({ error: 'Company not found' })
      return
    }
    const companyId = parsed.data.companyId ?? (request.user?.role === Role.SUPERUSER ? undefined : request.user?.companyId)
    if (!companyId && request.user?.role !== Role.SUPERUSER) {
      response.status(400).json({ error: 'A company is required' })
      return
    }
    const kpis = await db.kpi.findMany({
      where: {
        ...(companyId ? { process: { companyId } } : {}),
        ...(parsed.data.search ? {
          OR: [
            { name: { contains: parsed.data.search, mode: 'insensitive' } },
            { description: { contains: parsed.data.search, mode: 'insensitive' } },
          ],
        } : {}),
      },
      include: kpiInclude,
      orderBy: { name: 'asc' },
    })
    response.json({ kpis: kpis.map(kpiView) })
  }))

  app.get('/api/processes/:processId/kpis', authMiddleware, asyncHandler(async (request, response) => {
    const parsed = kpiQuerySchema.safeParse(request.query)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid KPI filters', details: parsed.error.issues })
      return
    }
    const process = await findAccessibleProcess(request, String(request.params.processId))
    if (!process) {
      response.status(404).json({ error: 'Process not found' })
      return
    }
    const links = await db.processKpi.findMany({
      where: {
        processId: process.id,
        ...(parsed.data.search ? {
          kpi: {
            OR: [
              { name: { contains: parsed.data.search, mode: 'insensitive' } },
              { description: { contains: parsed.data.search, mode: 'insensitive' } },
            ],
          },
        } : {}),
      },
      include: { kpi: { include: kpiInclude } },
      orderBy: { linkedAt: 'asc' },
    })
    response.json({ kpis: links.map((link) => kpiView(link.kpi)) })
  }))

  app.post('/api/processes/:processId/kpis', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const parsed = kpiCreateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid KPI data', details: parsed.error.issues })
      return
    }
    const process = await findAccessibleProcess(request, String(request.params.processId))
    if (!process) {
      response.status(404).json({ error: 'Process not found' })
      return
    }
    const reportResponsible = await resolveResponsible(parsed.data.reportResponsibleId, process.companyId)
    if (!reportResponsible.ok) {
      response.status(reportResponsible.status).json({ error: reportResponsible.error })
      return
    }
    const monitorResponsible = await resolveResponsible(parsed.data.monitorResponsibleId, process.companyId)
    if (!monitorResponsible.ok) {
      response.status(monitorResponsible.status).json({ error: monitorResponsible.error })
      return
    }
    const kpi = await runInTransaction(db, async (tx) => {
      if (reportResponsible.responsibleId) await assertActiveAssignmentUser(tx, reportResponsible.responsibleId, process.companyId, 'Responsible')
      if (monitorResponsible.responsibleId) await assertActiveAssignmentUser(tx, monitorResponsible.responsibleId, process.companyId, 'Responsible')
       const kpi = await tx.kpi.create({
         data: {
           processId: process.id,
          name: parsed.data.name,
          description: parsed.data.description,
          frequency: parsed.data.frequency,
          target: parsed.data.target,
          formula: parsed.data.formula,
          dataSource: parsed.data.dataSource,
          unit: parsed.data.unit,
          reportResponsibleId: reportResponsible.responsibleId,
          monitorResponsibleId: monitorResponsible.responsibleId,
          greenThreshold: parsed.data.greenThreshold ?? null,
          yellowThreshold: parsed.data.yellowThreshold ?? null,
          redThreshold: parsed.data.redThreshold ?? null,
         },
         include: kpiInclude,
       })
       await tx.processKpi.create({ data: { processId: process.id, kpiId: kpi.id } })
       return kpi
    })
    response.status(201).json({ kpi: kpiView(kpi) })
  }))

  app.patch('/api/processes/:processId/kpis/:kpiId', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const parsed = kpiUpdateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid KPI data', details: parsed.error.issues })
      return
    }
    const process = await findAccessibleProcess(request, String(request.params.processId))
    if (!process) {
      response.status(404).json({ error: 'Process not found' })
      return
    }
    const existingLink = await db.processKpi.findUnique({ where: { processId_kpiId: { processId: process.id, kpiId: String(request.params.kpiId) } }, include: { kpi: { include: kpiInclude } } })
    if (!existingLink) {
      response.status(404).json({ error: 'KPI not found' })
      return
    }
    const existing = existingLink.kpi
    if (parsed.data.reportResponsibleId !== undefined) {
      const responsible = await resolveResponsible(parsed.data.reportResponsibleId, process.companyId)
      if (!responsible.ok) {
        response.status(responsible.status).json({ error: responsible.error })
        return
      }
    }
    if (parsed.data.monitorResponsibleId !== undefined) {
      const responsible = await resolveResponsible(parsed.data.monitorResponsibleId, process.companyId)
      if (!responsible.ok) {
        response.status(responsible.status).json({ error: responsible.error })
        return
      }
    }
    const data: Prisma.KpiUncheckedUpdateInput = {}
    if (parsed.data.name !== undefined) data.name = parsed.data.name
    if (parsed.data.description !== undefined) data.description = parsed.data.description
    if (parsed.data.frequency !== undefined) data.frequency = parsed.data.frequency
    if (parsed.data.target !== undefined) data.target = parsed.data.target
    if (parsed.data.formula !== undefined) data.formula = parsed.data.formula
    if (parsed.data.dataSource !== undefined) data.dataSource = parsed.data.dataSource
    if (parsed.data.unit !== undefined) data.unit = parsed.data.unit
    if (parsed.data.reportResponsibleId !== undefined) data.reportResponsibleId = parsed.data.reportResponsibleId
    if (parsed.data.monitorResponsibleId !== undefined) data.monitorResponsibleId = parsed.data.monitorResponsibleId
    if (parsed.data.greenThreshold !== undefined) data.greenThreshold = parsed.data.greenThreshold
    if (parsed.data.yellowThreshold !== undefined) data.yellowThreshold = parsed.data.yellowThreshold
    if (parsed.data.redThreshold !== undefined) data.redThreshold = parsed.data.redThreshold
    const kpi = await runInTransaction(db, async (tx) => {
      if (typeof data.reportResponsibleId === 'string') await assertActiveAssignmentUser(tx, data.reportResponsibleId, process.companyId, 'Responsible')
      if (typeof data.monitorResponsibleId === 'string') await assertActiveAssignmentUser(tx, data.monitorResponsibleId, process.companyId, 'Responsible')
      return tx.kpi.update({ where: { id: existing.id }, data, include: kpiInclude })
    })
    response.json({ kpi: kpiView(kpi) })
  }))

  app.delete('/api/processes/:processId/kpis/:kpiId', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const process = await findAccessibleProcess(request, String(request.params.processId))
    if (!process) {
      response.status(404).json({ error: 'Process not found' })
      return
    }
    const existingLink = await db.processKpi.findUnique({ where: { processId_kpiId: { processId: process.id, kpiId: String(request.params.kpiId) } }, select: { kpiId: true } })
    if (!existingLink) {
      response.status(404).json({ error: 'KPI not found' })
      return
    }
    await db.processKpi.delete({ where: { processId_kpiId: { processId: process.id, kpiId: existingLink.kpiId } } })
    response.status(204).send()
  }))

  app.get('/api/processes/:processId/indicators', authMiddleware, asyncHandler(async (request, response) => {
    const process = await findAccessibleProcess(request, String(request.params.processId))
    if (!process) {
      response.status(404).json({ error: 'Process not found' })
      return
    }
    const indicators = await db.processIndicator.findMany({ where: { processId: process.id }, include: processIndicatorInclude, orderBy: { createdAt: 'asc' } })
    response.json({ indicators: indicators.map(processIndicatorView) })
  }))

  app.post('/api/processes/:processId/indicators', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const parsed = processIndicatorCreateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid process indicator data', details: parsed.error.issues })
      return
    }
    const process = await findAccessibleProcess(request, String(request.params.processId))
    if (!process) {
      response.status(404).json({ error: 'Process not found' })
      return
    }
    const reportResponsible = await resolveResponsible(parsed.data.reportResponsibleId, process.companyId)
    if (!reportResponsible.ok) {
      response.status(reportResponsible.status).json({ error: reportResponsible.error })
      return
    }
    const monitorResponsible = await resolveResponsible(parsed.data.monitorResponsibleId, process.companyId)
    if (!monitorResponsible.ok) {
      response.status(monitorResponsible.status).json({ error: monitorResponsible.error })
      return
    }
    const indicator = await runInTransaction(db, async (tx) => {
      if (typeof tx.$queryRaw === 'function') await tx.$queryRaw`SELECT "id" FROM "Process" WHERE "id" = ${process.id} FOR UPDATE`
      await assertUniqueProcessIndicatorName(tx, process.id, parsed.data.name)
      if (reportResponsible.responsibleId) await assertActiveAssignmentUser(tx, reportResponsible.responsibleId, process.companyId, 'Responsible')
      if (monitorResponsible.responsibleId) await assertActiveAssignmentUser(tx, monitorResponsible.responsibleId, process.companyId, 'Responsible')
      return tx.processIndicator.create({ data: { ...processIndicatorCreateDataOf(parsed.data, process.id), reportResponsibleId: reportResponsible.responsibleId, monitorResponsibleId: monitorResponsible.responsibleId }, include: processIndicatorInclude })
    })
    response.status(201).json({ indicator: processIndicatorView(indicator) })
  }))

  app.patch('/api/processes/:processId/indicators/:indicatorId', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const parsed = processIndicatorUpdateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid process indicator data', details: parsed.error.issues })
      return
    }
    const process = await findAccessibleProcess(request, String(request.params.processId))
    if (!process) {
      response.status(404).json({ error: 'Process not found' })
      return
    }
    const existing = await db.processIndicator.findUnique({ where: { id: String(request.params.indicatorId) }, include: processIndicatorInclude })
    if (!existing || existing.processId !== process.id) {
      response.status(404).json({ error: 'Process indicator not found' })
      return
    }
    const reportResponsible = parsed.data.reportResponsibleId === undefined ? null : await resolveResponsible(parsed.data.reportResponsibleId, process.companyId)
    if (reportResponsible && !reportResponsible.ok) {
      response.status(reportResponsible.status).json({ error: reportResponsible.error })
      return
    }
    const monitorResponsible = parsed.data.monitorResponsibleId === undefined ? null : await resolveResponsible(parsed.data.monitorResponsibleId, process.companyId)
    if (monitorResponsible && !monitorResponsible.ok) {
      response.status(monitorResponsible.status).json({ error: monitorResponsible.error })
      return
    }
    const indicator = await runInTransaction(db, async (tx) => {
      if (typeof tx.$queryRaw === 'function') await tx.$queryRaw`SELECT "id" FROM "Process" WHERE "id" = ${process.id} FOR UPDATE`
      if (parsed.data.name !== undefined) await assertUniqueProcessIndicatorName(tx, process.id, parsed.data.name, existing.id)
      if (reportResponsible?.ok && reportResponsible.responsibleId) await assertActiveAssignmentUser(tx, reportResponsible.responsibleId, process.companyId, 'Responsible')
      if (monitorResponsible?.ok && monitorResponsible.responsibleId) await assertActiveAssignmentUser(tx, monitorResponsible.responsibleId, process.companyId, 'Responsible')
      const data = processIndicatorUpdateDataOf(parsed.data)
      if (reportResponsible?.ok) data.reportResponsibleId = reportResponsible.responsibleId
      if (monitorResponsible?.ok) data.monitorResponsibleId = monitorResponsible.responsibleId
      return tx.processIndicator.update({ where: { id: existing.id }, data, include: processIndicatorInclude })
    })
    response.json({ indicator: processIndicatorView(indicator) })
  }))

  app.delete('/api/processes/:processId/indicators/:indicatorId', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const process = await findAccessibleProcess(request, String(request.params.processId))
    if (!process) {
      response.status(404).json({ error: 'Process not found' })
      return
    }
    const existing = await db.processIndicator.findUnique({ where: { id: String(request.params.indicatorId) }, select: { id: true, processId: true } })
    if (!existing || existing.processId !== process.id) {
      response.status(404).json({ error: 'Process indicator not found' })
      return
    }
    await db.processIndicator.delete({ where: { id: existing.id } })
    response.status(204).send()
  }))

  app.get('/api/processes/:processId/procedures', authMiddleware, asyncHandler(async (request, response) => {
    const parsed = procedureQuerySchema.safeParse(request.query)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid procedure filters', details: parsed.error.issues })
      return
    }
    const process = await findAccessibleProcess(request, String(request.params.processId))
    if (!process) {
      response.status(404).json({ error: 'Process not found' })
      return
    }
    const where: Prisma.ProcedureWhereInput = {
      processId: process.id,
      ...(parsed.data.status ? { status: parsed.data.status } : {}),
      ...(parsed.data.search ? {
        OR: [
          { code: { contains: parsed.data.search, mode: 'insensitive' } },
          { name: { contains: parsed.data.search, mode: 'insensitive' } },
        ],
      } : {}),
    }
    const procedures = await db.procedure.findMany({ where, include: procedureInclude, orderBy: [{ code: 'asc' }, { name: 'asc' }] })
    response.json({ procedures: procedures.map(procedureView) })
  }))

  app.get('/api/processes/:processId/procedures/next-code', authMiddleware, asyncHandler(async (request, response) => {
    const process = await findAccessibleProcess(request, String(request.params.processId))
    if (!process) {
      response.status(404).json({ error: 'Process not found' })
      return
    }
    const existing = await db.procedure.findMany({ where: { process: { companyId: process.companyId } }, select: { code: true } })
    response.json({ code: nextProcedureCode(existing.map((procedure) => procedure.code)) })
  }))

  app.post('/api/processes/:processId/procedures', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const parsed = procedureCreateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid procedure data', details: parsed.error.issues })
      return
    }
    const process = await findAccessibleProcess(request, String(request.params.processId))
    if (!process) {
      response.status(404).json({ error: 'Process not found' })
      return
    }
    if (parsed.data.steps?.some((step) => step.id)) {
      response.status(400).json({ error: 'New procedure steps cannot include ids' })
      return
    }
    const responsible = await resolveResponsible(parsed.data.responsibleId, process.companyId)
    if (!responsible.ok) {
      response.status(responsible.status).json({ error: responsible.error })
      return
    }
    const actor = request.user ? { id: request.user.id, name: request.user.name, email: request.user.email } : null
    const procedure = await withProcedureCodeLock(process.companyId, () => db.$transaction(async (tx) => {
      if (typeof tx.$queryRaw === 'function') {
        await tx.$queryRaw`
          WITH advisory_lock AS MATERIALIZED (
            SELECT pg_advisory_xact_lock(hashtext(${`procedure-code:${process.companyId}`}))
          )
          SELECT true AS locked
          FROM advisory_lock
        `
      }
      const existing = await tx.procedure.findMany({ where: { process: { companyId: process.companyId } }, select: { code: true } })
      const code = nextProcedureCode(existing.map((item) => item.code))
      if (responsible.responsibleId) await assertActiveAssignmentUser(tx, responsible.responsibleId, process.companyId, 'Responsible')
      const created = await tx.procedure.create({
        data: {
          processId: process.id,
          code,
          name: parsed.data.name,
          objective: parsed.data.objective,
          scope: parsed.data.scope,
          description: parsed.data.description ?? null,
          responsibleId: responsible.responsibleId,
        },
        include: procedureInclude,
      })
      if (parsed.data.steps) await syncProcedureSteps(tx, created.id, process.companyId, parsed.data.steps)
      if (parsed.data.indicators) await syncProcedureIndicators(tx, created.id, process.companyId, parsed.data.indicators)
      if (parsed.data.kpis && parsed.data.kpis.length > 0) await syncProcedureKpis(tx, created.id, process, parsed.data.kpis)
      const complete = await tx.procedure.findUnique({ where: { id: created.id }, include: procedureInclude })
      if (!complete) throw new Error('Procedure not found after creation')
      await procedureHistoryWrite(tx, { procedure: complete, action: 'CREATED', actor, snapshot: procedureSnapshot(complete) })
      return complete
    }))
    response.status(201).json({ procedure: procedureView(procedure) })
  }))

  app.patch('/api/processes/:processId/procedures/:procedureId', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const parsed = procedureUpdateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid procedure data', details: parsed.error.issues })
      return
    }
    const process = await findAccessibleProcess(request, String(request.params.processId))
    if (!process) {
      response.status(404).json({ error: 'Process not found' })
      return
    }
    const existing = await db.procedure.findUnique({ where: { id: String(request.params.procedureId) }, include: procedureInclude })
    if (!existing || existing.processId !== process.id) {
      response.status(404).json({ error: 'Procedure not found' })
      return
    }
    // Solo el borrador es editable: en revisión el contenido está congelado y lo aprobado jamás se
    // sobrescribe (para cambiarlo hay que abrir una nueva revisión desde el endpoint de estado).
    if (existing.status !== ProcedureStatus.DRAFT) {
      response.status(409).json({ error: 'Only a draft procedure can be edited' })
      return
    }
    if (parsed.data.code !== undefined && parsed.data.code !== null && parsed.data.code !== existing.code) {
      response.status(409).json({ error: 'Procedure codes are generated by the server and cannot be changed' })
      return
    }
    const data: Prisma.ProcedureUncheckedUpdateInput = {}
    if (parsed.data.name !== undefined) data.name = parsed.data.name
    if (parsed.data.objective !== undefined) data.objective = parsed.data.objective
    if (parsed.data.scope !== undefined) data.scope = parsed.data.scope
    if (parsed.data.description !== undefined) data.description = parsed.data.description
    if (parsed.data.responsibleId !== undefined) {
      const resolved = await resolveResponsible(parsed.data.responsibleId, process.companyId)
      if (!resolved.ok) {
        response.status(resolved.status).json({ error: resolved.error })
        return
      }
      data.responsibleId = resolved.responsibleId
    }
    const changes = updatedProcedureChanges(existing, data)
    // Sin cambios reales no se escribe historial (mismo criterio que updateProcessWithVersion).
    const collectionChanges: ProcessChangeItem[] = [
      ...(parsed.data.steps !== undefined ? [{ field: 'steps', label: 'Pasos', previousValue: existing.steps.length, newValue: parsed.data.steps.length }] : []),
      ...(parsed.data.kpis !== undefined ? [{ field: 'kpis', label: 'KPI vinculados', previousValue: existing.kpis.length, newValue: parsed.data.kpis.length }] : []),
    ]
    if (changes.length === 0 && collectionChanges.length === 0) {
      response.json({ procedure: procedureView(existing) })
      return
    }
    const actor = request.user ? { id: request.user.id, name: request.user.name, email: request.user.email } : null
    const procedure = await db.$transaction(async (tx) => {
      if (typeof data.responsibleId === 'string') await assertActiveAssignmentUser(tx, data.responsibleId, process.companyId, 'Responsible')
      if (changes.length > 0) await tx.procedure.update({ where: { id: existing.id }, data, include: procedureInclude })
      if (parsed.data.steps !== undefined) await syncProcedureSteps(tx, existing.id, process.companyId, parsed.data.steps)
      if (parsed.data.kpis !== undefined) await syncProcedureKpis(tx, existing.id, process, parsed.data.kpis)
      const complete = await tx.procedure.findUnique({ where: { id: existing.id }, include: procedureInclude })
      if (!complete) throw new Error('Procedure not found after update')
      await procedureHistoryWrite(tx, { procedure: complete, action: 'UPDATED', actor, changes: [...changes, ...collectionChanges], snapshot: procedureSnapshot(complete) })
      return complete
    })
    response.json({ procedure: procedureView(procedure) })
  }))

  app.get('/api/processes/:processId/procedures/:procedureId/indicators', authMiddleware, asyncHandler(async (request, response) => {
    const process = await findAccessibleProcess(request, String(request.params.processId))
    if (!process) {
      response.status(404).json({ error: 'Process not found' })
      return
    }
    const procedure = await db.procedure.findUnique({ where: { id: String(request.params.procedureId) }, include: procedureInclude })
    if (!procedure || procedure.processId !== process.id) {
      response.status(404).json({ error: 'Procedure not found' })
      return
    }
    response.json({ indicators: procedure.indicators.map(procedureIndicatorView) })
  }))

  app.post('/api/processes/:processId/procedures/:procedureId/indicators', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const parsed = procedureIndicatorCreateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid procedure indicator data', details: parsed.error.issues })
      return
    }
    const process = await findAccessibleProcess(request, String(request.params.processId))
    if (!process) {
      response.status(404).json({ error: 'Process not found' })
      return
    }
    const procedureId = String(request.params.procedureId)
    const existing = await db.procedure.findUnique({ where: { id: procedureId }, include: procedureInclude })
    if (!existing || existing.processId !== process.id) {
      response.status(404).json({ error: 'Procedure not found' })
      return
    }
    if (existing.status !== ProcedureStatus.DRAFT) {
      response.status(409).json({ error: 'Only a draft procedure can be edited' })
      return
    }
    const actor = request.user ? { id: request.user.id, name: request.user.name, email: request.user.email } : null
    const indicator = await db.$transaction(async (tx) => {
      if (typeof tx.$queryRaw === 'function') await tx.$queryRaw`SELECT "id" FROM "Procedure" WHERE "id" = ${procedureId} FOR UPDATE`
      const current = await tx.procedure.findUnique({ where: { id: procedureId }, include: procedureInclude })
      if (!current || current.processId !== process.id) throw new UserAssignmentError(404, 'Procedure not found')
      if (current.status !== ProcedureStatus.DRAFT) throw new UserAssignmentError(409, 'Only a draft procedure can be edited')
      if (parsed.data.reportResponsibleId) await assertActiveAssignmentUser(tx, parsed.data.reportResponsibleId, process.companyId, 'Responsible')
      if (parsed.data.monitorResponsibleId) await assertActiveAssignmentUser(tx, parsed.data.monitorResponsibleId, process.companyId, 'Responsible')
      await assertUniqueProcedureIndicatorName(tx, procedureId, parsed.data.name)
      const created = await tx.procedureIndicator.create({ data: procedureIndicatorCreateDataOf(parsed.data, procedureId), include: procedureIndicatorInclude })
      const complete = await tx.procedure.findUnique({ where: { id: procedureId }, include: procedureInclude })
      if (!complete) throw new Error('Procedure not found after indicator creation')
      await procedureHistoryWrite(tx, {
        procedure: complete,
        action: 'UPDATED',
        actor,
        changes: [{ field: 'indicators', label: 'Indicadores propios', previousValue: current.indicators.length, newValue: complete.indicators.length }],
        snapshot: procedureSnapshot(complete),
      })
       return created
    })
    response.status(201).json({ indicator: procedureIndicatorView(indicator) })
  }))

  app.patch('/api/processes/:processId/procedures/:procedureId/indicators/:indicatorId', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const parsed = procedureIndicatorUpdateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid procedure indicator data', details: parsed.error.issues })
      return
    }
    const process = await findAccessibleProcess(request, String(request.params.processId))
    if (!process) {
      response.status(404).json({ error: 'Process not found' })
      return
    }
    const procedureId = String(request.params.procedureId)
    const indicatorId = String(request.params.indicatorId)
    const existing = await db.procedure.findUnique({ where: { id: procedureId }, include: procedureInclude })
    if (!existing || existing.processId !== process.id) {
      response.status(404).json({ error: 'Procedure not found' })
      return
    }
    const currentIndicator = existing.indicators.find((item) => item.id === indicatorId)
    if (!currentIndicator) {
      response.status(404).json({ error: 'Procedure indicator not found' })
      return
    }
    if (existing.status !== ProcedureStatus.DRAFT) {
      response.status(409).json({ error: 'Only a draft procedure can be edited' })
      return
    }
    const data = procedureIndicatorUpdateDataOf(parsed.data)
    const actor = request.user ? { id: request.user.id, name: request.user.name, email: request.user.email } : null
    const indicator = await db.$transaction(async (tx) => {
      if (typeof tx.$queryRaw === 'function') await tx.$queryRaw`SELECT "id" FROM "Procedure" WHERE "id" = ${procedureId} FOR UPDATE`
      const current = await tx.procedure.findUnique({ where: { id: procedureId }, include: procedureInclude })
      if (!current || current.processId !== process.id) throw new UserAssignmentError(404, 'Procedure not found')
      if (current.status !== ProcedureStatus.DRAFT) throw new UserAssignmentError(409, 'Only a draft procedure can be edited')
      if (data.name !== undefined) await assertUniqueProcedureIndicatorName(tx, procedureId, data.name, indicatorId)
      if (data.reportResponsibleId) await assertActiveAssignmentUser(tx, data.reportResponsibleId, process.companyId, 'Responsible')
      if (data.monitorResponsibleId) await assertActiveAssignmentUser(tx, data.monitorResponsibleId, process.companyId, 'Responsible')
      await tx.procedureIndicator.update({ where: { id: indicatorId }, data, include: procedureIndicatorInclude })
      const complete = await tx.procedure.findUnique({ where: { id: procedureId }, include: procedureInclude })
      if (!complete) throw new Error('Procedure not found after indicator update')
      await procedureHistoryWrite(tx, {
        procedure: complete,
        action: 'UPDATED',
        actor,
        changes: [{ field: 'indicators', label: 'Indicadores propios', previousValue: current.indicators.length, newValue: complete.indicators.length }],
        snapshot: procedureSnapshot(complete),
      })
      const updated = complete.indicators.find((item) => item.id === indicatorId)
      if (!updated) throw new Error('Procedure indicator not found after update')
       return updated
    })
    response.json({ indicator: procedureIndicatorView(indicator) })
  }))

  app.delete('/api/processes/:processId/procedures/:procedureId/indicators/:indicatorId', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const process = await findAccessibleProcess(request, String(request.params.processId))
    if (!process) {
      response.status(404).json({ error: 'Process not found' })
      return
    }
    const procedureId = String(request.params.procedureId)
    const indicatorId = String(request.params.indicatorId)
    const existing = await db.procedure.findUnique({ where: { id: procedureId }, include: procedureInclude })
    if (!existing || existing.processId !== process.id) {
      response.status(404).json({ error: 'Procedure not found' })
      return
    }
    if (!existing.indicators.some((item) => item.id === indicatorId)) {
      response.status(404).json({ error: 'Procedure indicator not found' })
      return
    }
    if (existing.status !== ProcedureStatus.DRAFT) {
      response.status(409).json({ error: 'Only a draft procedure can be edited' })
      return
    }
    const actor = request.user ? { id: request.user.id, name: request.user.name, email: request.user.email } : null
    await db.$transaction(async (tx) => {
      if (typeof tx.$queryRaw === 'function') await tx.$queryRaw`SELECT "id" FROM "Procedure" WHERE "id" = ${procedureId} FOR UPDATE`
      const current = await tx.procedure.findUnique({ where: { id: procedureId }, include: procedureInclude })
      if (!current || current.processId !== process.id) throw new UserAssignmentError(404, 'Procedure not found')
      if (current.status !== ProcedureStatus.DRAFT) throw new UserAssignmentError(409, 'Only a draft procedure can be edited')
      if (!current.indicators.some((item) => item.id === indicatorId)) throw new UserAssignmentError(404, 'Procedure indicator not found')
      await tx.procedureIndicator.delete({ where: { id: indicatorId } })
      const complete = await tx.procedure.findUnique({ where: { id: procedureId }, include: procedureInclude })
      if (!complete) throw new Error('Procedure not found after indicator deletion')
      await procedureHistoryWrite(tx, {
        procedure: complete,
        action: 'UPDATED',
        actor,
        changes: [{ field: 'indicators', label: 'Indicadores propios', previousValue: current.indicators.length, newValue: complete.indicators.length }],
        snapshot: procedureSnapshot(complete),
      })
    })
    response.status(204).send()
  }))

  app.post('/api/processes/:processId/procedures/:procedureId/status', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const parsed = procedureStatusChangeSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid status change', details: parsed.error.issues })
      return
    }
    const process = await findAccessibleProcess(request, String(request.params.processId))
    if (!process) {
      response.status(404).json({ error: 'Process not found' })
      return
    }
    const existing = await db.procedure.findUnique({ where: { id: String(request.params.procedureId) }, include: procedureInclude })
    if (!existing || existing.processId !== process.id) {
      response.status(404).json({ error: 'Procedure not found' })
      return
    }
    if (!canTransitionProcedure(existing.status, parsed.data.status)) {
      response.status(409).json({ error: 'Invalid procedure status transition' })
      return
    }
    // La versión del documento avanza solo al aprobar: cada aprobación es una revisión nueva
    // (1.0 -> 2.0 con el mismo helper de versionado de los procesos).
    const version = parsed.data.status === ProcedureStatus.APPROVED ? nextProcessVersion(existing.version) : existing.version
    const changes: ProcessChangeItem[] = [
      { field: 'status', label: 'Estado', previousValue: existing.status, newValue: parsed.data.status },
      ...(parsed.data.comment ? [{ field: 'comment', label: 'Comentario', previousValue: null, newValue: parsed.data.comment }] : []),
    ]
    const actor = request.user ? { id: request.user.id, name: request.user.name, email: request.user.email } : null
    const procedure = await db.$transaction(async (tx) => {
      const updated = await tx.procedure.update({
        where: { id: existing.id },
        data: { status: parsed.data.status, version },
        include: procedureInclude,
      })
      await procedureHistoryWrite(tx, { procedure: updated, action: 'STATUS_CHANGED', actor, changes, snapshot: procedureSnapshot(updated) })
      return updated
    })
    response.json({ procedure: procedureView(procedure) })
  }))

  app.get('/api/processes/:processId/procedures/:procedureId/history', authMiddleware, asyncHandler(async (request, response) => {
    const parsedIds = z.object({ processId: idReference, procedureId: idReference }).safeParse({
      processId: String(request.params.processId),
      procedureId: String(request.params.procedureId),
    })
    if (!parsedIds.success) {
      response.status(400).json({ error: 'Invalid procedure id' })
      return
    }
    const parsedQuery = procedureHistoryQuerySchema.safeParse(request.query)
    if (!parsedQuery.success) {
      response.status(400).json({ error: 'Invalid history query' })
      return
    }
    const process = await findAccessibleProcess(request, parsedIds.data.processId)
    if (!process) {
      response.status(404).json({ error: 'Process not found' })
      return
    }
    const procedure = await db.procedure.findUnique({ where: { id: parsedIds.data.procedureId }, select: { id: true, processId: true } })
    if (!procedure || procedure.processId !== process.id) {
      response.status(404).json({ error: 'Procedure not found' })
      return
    }
    const { page, pageSize, action } = parsedQuery.data
    const where = { procedureId: procedure.id, ...(action ? { action } : {}) }
    const [total, versions] = await Promise.all([
      db.procedureVersion.count({ where }),
      db.procedureVersion.findMany({
        where,
        include: procedureVersionInclude,
        orderBy: [{ changedAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ])
    response.json({ versions: versions.map(procedureVersionView), total, page, pageSize })
  }))

  app.delete('/api/processes/:processId/procedures/:procedureId', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const process = await findAccessibleProcess(request, String(request.params.processId))
    if (!process) {
      response.status(404).json({ error: 'Process not found' })
      return
    }
    const existing = await db.procedure.findUnique({ where: { id: String(request.params.procedureId) }, include: procedureInclude })
    if (!existing || existing.processId !== process.id) {
      response.status(404).json({ error: 'Procedure not found' })
      return
    }
    // Lo aprobado no se borra jamás: si el procedimiento llegó a aprobarse, su baja es el estado
    // OBSOLETE; el borrado queda para documentos que nunca se aprobaron.
    const approvedVersion = await db.procedureVersion.findFirst({
      where: { procedureId: existing.id, status: ProcedureStatus.APPROVED },
      select: { id: true },
    })
    if (approvedVersion) {
      response.status(409).json({ error: 'The procedure has approved versions; mark it obsolete instead' })
      return
    }
    // Sin versiones aprobadas se retira el borrador completo: sus filas de historial acompañan en la
    // misma transacción porque la clave foránea es Restrict.
    await db.$transaction(async (tx) => {
      await tx.procedureVersion.deleteMany({ where: { procedureId: existing.id } })
      await tx.procedure.delete({ where: { id: existing.id } })
    })
    response.status(204).send()
  }))

  // ---- Rutas del módulo Auditorías de calidad ----
  // Contrato de acceso idéntico al de procedimientos: el proceso debe ser visible para la sesión
  // (404 si no lo es, sin filtrar existencia de recursos ajenos) y toda escritura exige
  // userWriteGuard (SUPERUSER o COMPANY_ADMIN). CLOSED y CANCELLED son terminales y bloquean
  // todas las escrituras sobre la auditoría, sus hallazgos y sus evidencias. El bloqueo se
  // re-valida dentro de la transacción con SELECT ... FOR UPDATE para cerrar la ventana de
  // concurrentes entre el cierre y una escritura en vuelo.

  const findAccessibleAudit = async (request: Request, processId: string, auditId: string) => {
    const process = await findAccessibleProcess(request, processId)
    if (!process) return null
    const audit = await db.audit.findUnique({ where: { id: auditId }, include: auditInclude })
    return audit && audit.processId === process.id ? audit : null
  }

  const auditActorOf = (request: Request): RiskAuditActor | null =>
    request.user ? { id: request.user.id, name: request.user.name, email: request.user.email } : null

  /**
   * Bloquea la fila de la auditoría y relee su estado dentro de la transacción. Devuelve null si
   * la auditoría ya no existe o está en estado terminal (cerrada o cancelada), de modo que una
   * escritura concurrente que arrive después del cierre recibe 409 en lugar de colar cambios.
   */
  const lockAuditForWrite = async (tx: Prisma.TransactionClient, auditId: string): Promise<AuditWithInclude | null> => {
    if (typeof tx.$queryRaw === 'function') {
      await tx.$queryRaw`SELECT "id" FROM "Audit" WHERE "id" = ${auditId} FOR UPDATE`
    }
    const audit = await tx.audit.findUnique({ where: { id: auditId }, include: auditInclude })
    if (!audit || isTerminalAuditStatus(audit.status) || audit.storageDeletionRequestedAt) return null
    const plan = tx.auditPlan ? await tx.auditPlan.findUnique({ where: { auditId }, select: { status: true } }) : null
    if (plan?.status === 'FINALIZADO') return null
    return audit
  }

  /**
   * Excepción explícita para CAPA: no reabre la auditoría ni permite escrituras generales. Solo
   * devuelve la auditoría cerrada cuando existe un seguimiento activo y el hallazgo sigue sin
   * verificar. Las rutas que usan este lock siguen validando el estado final de cada recurso.
   */
  const lockAuditForFollowUpWrite = async (tx: Prisma.TransactionClient, auditId: string, findingId: string): Promise<AuditWithInclude | null> => {
    if (typeof tx.$queryRaw === 'function') await tx.$queryRaw`SELECT "id" FROM "Audit" WHERE "id" = ${auditId} FOR UPDATE`
    const audit = await tx.audit.findUnique({ where: { id: auditId }, include: auditInclude })
    if (!audit || audit.status === AuditStatus.CANCELLED || audit.storageDeletionRequestedAt) return null
    const plan = tx.auditPlan ? await tx.auditPlan.findUnique({ where: { auditId }, select: { status: true } }) : null
    if (plan?.status === 'FINALIZADO') return null
    if (!isTerminalAuditStatus(audit.status)) return audit
    const followUp = await tx.auditFollowUp.findUnique({ where: { auditId }, select: { id: true, status: true } })
    if (!followUp || !isActiveAuditFollowUpStatus(followUp.status)) return null
    const finding = await tx.auditFinding.findUnique({ where: { id: findingId }, select: { auditId: true, status: true } })
    if (!finding || finding.auditId !== auditId || finding.status === AuditFindingStatus.VERIFIED) return null
    return audit
  }

  const auditHasActiveFollowUp = async (client: PrismaClient | Prisma.TransactionClient, auditId: string, findingId: string) => {
    const followUp = await client.auditFollowUp.findUnique({ where: { auditId }, select: { status: true } })
    if (!followUp || !isActiveAuditFollowUpStatus(followUp.status)) return false
    const finding = await client.auditFinding.findUnique({ where: { id: findingId }, select: { auditId: true, status: true } })
    return Boolean(finding && finding.auditId === auditId && finding.status !== AuditFindingStatus.VERIFIED)
  }

  /**
   * Resuelve una auditoría por su id comprobando que su proceso sea visible para la sesión. Es la
   * puerta de entrada de las rutas top-level (/api/audits/...): el proceso se deriva de la propia
   * auditoría, de modo que el cliente no necesita conocerlo para leer ni para escribir.
   */
  const findCompanyAudit = async (request: Request, auditId: string) => {
    const parsed = idReference.safeParse(auditId)
    if (!parsed.success) return null
    const audit = await db.audit.findUnique({ where: { id: parsed.data }, include: auditInclude })
    if (!audit) return null
    const process = await findAccessibleProcess(request, audit.processId)
    return process && audit.processId === process.id ? audit : null
  }

  type AuditChecklistActivityResolution =
    | { ok: true; context: AuditChecklistContextActivity }
    | { ok: false; status: 404 | 409; error: string }

  const customProcessNotePrefix = '[EVIDENTIA:PROCESO_NO_CATALOGADO] '
  const customProcessFromActivityNotes = (notes: string | null | undefined): string | null => {
    const line = notes?.split('\n').find((item) => item.startsWith(customProcessNotePrefix) && item.slice(customProcessNotePrefix.length).trim())
    return line ? line.slice(customProcessNotePrefix.length).trim() : null
  }

  const resolveAuditChecklistActivity = async (audit: AuditWithInclude, activityId: string, requestedDimension: AuditChecklistContextActivity['requestedDimension']): Promise<AuditChecklistActivityResolution> => {
    const plan = await db.auditPlan.findUnique({
      where: { auditId: audit.id },
      select: {
        status: true,
        activities: {
          where: { id: activityId },
          select: {
            id: true,
            type: true,
            description: true,
            notes: true,
            status: true,
            processId: true,
            process: { select: { id: true, companyId: true, code: true, name: true, objective: true, description: true } },
          },
        },
      },
    })
    if (!plan) return { ok: false, status: 409, error: 'Contextual checklist generation requires an audit plan' }
    if (plan.status !== 'APPROVED') return { ok: false, status: 409, error: 'Contextual checklist generation requires an approved audit plan' }
    const activity = plan.activities[0]
    if (!activity) return { ok: false, status: 404, error: 'Audit plan activity not found' }
    if (activity.status !== 'IN_PROGRESS') return { ok: false, status: 409, error: 'Contextual checklist generation requires an in-progress activity' }

    if (activity.process) {
      if (activity.process.companyId !== audit.process.companyId) return { ok: false, status: 404, error: 'Activity process not found' }
      if (activity.process.id !== audit.processId) {
        const relation = await db.auditProcess.findFirst({ where: { auditId: audit.id, processId: activity.process.id }, select: { auditId: true } })
        if (!relation) return { ok: false, status: 409, error: 'Activity process is not related to this audit' }
      }
    } else if (activity.processId) {
      return { ok: false, status: 404, error: 'Activity process not found' }
    }

    return {
      ok: true,
      context: {
        id: activity.id,
        type: activity.type,
        typeLabel: auditPlanActivityTypeLabels[activity.type],
        description: activity.description,
        process: activity.process
          ? {
              id: activity.process.id,
              code: activity.process.code,
              name: activity.process.name,
              objective: activity.process.objective,
              description: activity.process.description,
            }
          : null,
        customProcess: customProcessFromActivityNotes(activity.notes),
        requestedDimension,
      },
    }
  }

  const buildAuditChecklistContext = async (audit: AuditWithInclude, maxQuestions: number, activity?: AuditChecklistContextActivity): Promise<AuditChecklistContext> => {
    const clip = (value: string | null | undefined, max: number) => (value ?? '').trim().slice(0, max)
    const [processLinks, procedureLinks] = await Promise.all([
      db.auditProcess.findMany({ where: { auditId: audit.id }, select: { processId: true } }),
      db.auditProcedure.findMany({ where: { auditId: audit.id }, select: { procedureId: true } }),
    ])
    const processIds = activity
      ? [activity.process?.id ?? audit.processId]
      : [...new Set([audit.processId, ...processLinks.map((link) => link.processId)])].slice(0, 20)
    const procedureIds = activity
      ? (activity.process ? [...new Set(procedureLinks.map((link) => link.procedureId))].slice(0, 30) : [])
      : [...new Set(procedureLinks.map((link) => link.procedureId))].slice(0, 30)
    const [processes, procedures, existingItems] = await Promise.all([
      db.process.findMany({
        where: { id: { in: processIds }, companyId: audit.process.companyId },
        select: {
          id: true,
          code: true,
          name: true,
          objective: true,
          description: true,
          sipocSuppliers: { select: { id: true, description: true }, orderBy: { createdAt: 'asc' }, take: 20 },
          sipocInputs: { select: { id: true, description: true }, orderBy: { createdAt: 'asc' }, take: 20 },
          sipocProcesses: { select: { id: true, description: true }, orderBy: { createdAt: 'asc' }, take: 20 },
          sipocOutputs: { select: { id: true, description: true }, orderBy: { createdAt: 'asc' }, take: 20 },
          sipocCustomers: { select: { id: true, description: true }, orderBy: { createdAt: 'asc' }, take: 20 },
          risks: {
            select: {
              id: true,
              code: true,
              name: true,
              description: true,
              riskType: true,
              bpmnActivity: true,
              controls: { select: { id: true, description: true, evaluation: true }, orderBy: { createdAt: 'asc' }, take: 10 },
            },
            orderBy: { createdAt: 'asc' },
            take: 20,
          },
        },
        orderBy: [{ code: 'asc' }, { name: 'asc' }],
        take: 20,
      }),
      db.procedure.findMany({
        where: {
          id: { in: procedureIds },
          process: { companyId: audit.process.companyId },
          ...(activity?.process ? { processId: activity.process.id } : {}),
        },
        select: { id: true, processId: true, code: true, name: true, objective: true, scope: true, description: true, status: true, version: true },
        orderBy: [{ code: 'asc' }, { name: 'asc' }],
        take: 30,
      }),
      db.auditChecklistItem.findMany({
        where: { checklist: { auditId: audit.id } },
        select: { description: true },
        orderBy: [{ createdAt: 'asc' }],
        take: 50,
      }),
    ])

    const sources = new Map<string, { id: string; type: AuditChecklistAISourceType; label: string }>()
    const addSource = (id: string, type: AuditChecklistAISourceType, label: string) => sources.set(`${type}:${id}`, { id, type, label: clip(label, 240) })
    const sipocRows = (process: (typeof processes)[number]) => [
      ...process.sipocSuppliers.map((row) => ({ id: row.id, type: 'SUPPLIER' as const, description: row.description })),
      ...process.sipocInputs.map((row) => ({ id: row.id, type: 'INPUT' as const, description: row.description })),
      ...process.sipocProcesses.map((row) => ({ id: row.id, type: 'PROCESS' as const, description: row.description })),
      ...process.sipocOutputs.map((row) => ({ id: row.id, type: 'OUTPUT' as const, description: row.description })),
      ...process.sipocCustomers.map((row) => ({ id: row.id, type: 'CUSTOMER' as const, description: row.description })),
    ]
    const contextProcesses = processes.map((process) => {
      addSource(process.id, 'PROCESS', `${process.code ?? 'Proceso'} · ${process.name}`)
      const includeTechnicalProcessContext = !activity || activity.process !== null
      const sipoc = includeTechnicalProcessContext ? sipocRows(process).map((row) => {
        addSource(row.id, 'SIPOC', `${process.name} · SIPOC ${row.type}`)
        return { id: row.id, type: row.type, description: clip(row.description, 500) }
      }) : []
      const risks = includeTechnicalProcessContext ? process.risks.map((risk) => {
        addSource(risk.id, 'RISK', `${process.name} · Riesgo ${risk.code ?? risk.name}`)
        const controls = risk.controls.map((control) => {
          addSource(control.id, 'CONTROL', `${process.name} · Control de ${risk.name}`)
          return { id: control.id, description: clip(control.description, 700), evaluation: control.evaluation }
        })
        return {
          id: risk.id,
          code: risk.code,
          name: clip(risk.name, 240),
          description: clip(risk.description, 1000),
          riskType: clip(risk.riskType, 120),
          bpmnActivity: clip(risk.bpmnActivity, 300),
          controls,
        }
      }) : []
      return {
        id: process.id,
        code: process.code,
        name: clip(process.name, 240),
        objective: clip(process.objective, 1200),
        description: process.description ? clip(process.description, 1200) : null,
        sipoc,
        risks,
      }
    })
    const relevantProcedures = activity
      ? (activity.process ? procedures.filter((procedure) => procedure.processId === activity.process?.id) : [])
      : procedures
    const contextProcedures = relevantProcedures.map((procedure) => {
      addSource(procedure.id, 'PROCEDURE', `${procedure.code} · ${procedure.name}`)
      return {
        id: procedure.id,
        processId: procedure.processId,
        code: procedure.code,
        name: clip(procedure.name, 240),
        objective: clip(procedure.objective, 1200),
        scope: clip(procedure.scope, 1200),
        description: procedure.description ? clip(procedure.description, 2000) : null,
        status: procedure.status,
        version: procedure.version,
      }
    })
    const context: AuditChecklistContext = {
      audit: {
        title: clip(audit.title, 240),
        objectives: audit.objectives ? clip(audit.objectives, 1600) : null,
        scope: clip(audit.scope, 1600),
        criteria: clip(audit.criteria, 1600),
      },
      processes: contextProcesses,
      procedures: contextProcedures,
      sources: [...sources.values()],
      existingQuestions: existingItems.map((item) => clip(item.description, 500)),
      maxQuestions,
    }
    if (activity) {
      context.activity = {
        ...activity,
        description: activity.description ? clip(activity.description, 1600) : null,
        process: activity.process
          ? {
              ...activity.process,
              name: clip(activity.process.name, 240),
              objective: clip(activity.process.objective, 1200),
              description: activity.process.description ? clip(activity.process.description, 1200) : null,
            }
          : null,
      }
    }
    return context
  }

  /**
   * Delega una ruta anidada (/api/processes/:processId/audits/...) desde su variante top-level
   * (/api/audits/...): resuelve la auditoría, comprueba el acceso y rellena req.params.processId
   * para que el handler existente ejecute exactamente la misma lógica y validaciones.
   */
  const withAuditProcessParam = (handler: RequestHandler): RequestHandler => async (request, response, next) => {
    const audit = await findCompanyAudit(request, String(request.params.auditId))
    if (!audit) {
      response.status(404).json({ error: 'Audit not found' })
      return
    }
    request.params.processId = audit.processId
    return handler(request, response, next)
  }

  /** Ítems obligatorios que siguen sin evaluación: bloquean el cierre de la auditoría. */
  const pendingRequiredItems = (client: Prisma.TransactionClient | PrismaClient, auditId: string) =>
    client.auditChecklistItem.count({
      where: { required: true, result: 'PENDING', checklist: { auditId } },
    })

  /** Ítems NON_CONFORM sin al menos un hallazgo NONCONFORMITY de la misma auditoría. */
  const pendingChecklistFindingLinks = async (client: Prisma.TransactionClient | PrismaClient, auditId: string) => {
    const [items, findings] = await Promise.all([
      client.auditChecklistItem.findMany({ where: { result: 'NON_CONFORM', checklist: { auditId } }, select: { id: true } }),
      client.auditFinding.findMany({ where: { auditId, type: 'NONCONFORMITY' }, select: { itemId: true } }),
    ])
    const linkedItemIds = new Set(findings.map((finding) => finding.itemId).filter((itemId): itemId is string => Boolean(itemId)))
    return items.filter((item) => !linkedItemIds.has(item.id)).length
  }

  /** Estados de archivos de evidencia que no permiten cerrar la auditoría. */
  const pendingAuditEvidenceFiles = (client: Prisma.TransactionClient | PrismaClient, auditId: string, storageState: 'PENDING' | 'FAILED' | 'DELETE_PENDING') =>
    client.auditEvidenceFile.count({ where: { auditId, storageState } })

  /**
   * Acciones correctivas obligatorias sin estado final. Mientras existan, el hallazgo no puede
   * resolverse: la verificación siempre se apoya en acciones terminadas (COMPLETED o CANCELLED),
   * nunca en un cierre automático.
   */
  const pendingRequiredActions = (client: Prisma.TransactionClient | PrismaClient, findingId: string) =>
    client.auditCorrectiveAction.count({
      where: { findingId, required: true, status: { notIn: ['COMPLETED', 'CANCELLED'] } },
    })

  /** Acciones correctivas obligatorias abiertas en cualquier hallazgo de la auditoría. */
  const pendingAuditActions = (client: Prisma.TransactionClient | PrismaClient, auditId: string) =>
    client.auditCorrectiveAction.count({
      where: { finding: { auditId }, required: true, status: { notIn: ['COMPLETED', 'CANCELLED'] } },
    })

  /** Actividades sin ejecución final o canceladas sin justificación escrita. */
  const pendingAuditActivities = async (client: Prisma.TransactionClient | PrismaClient, auditId: string) => {
    const plan = await client.auditPlan.findUnique({ where: { auditId }, select: { activities: { select: { status: true, notes: true } } } })
    if (!plan) return 0
    return plan.activities.filter((activity) => activity.status === 'PLANNED' || activity.status === 'IN_PROGRESS' || (activity.status === 'CANCELLED' && !activity.notes?.trim())).length
  }

  /** La independencia de todos los integrantes activos debe tener un resultado definitivo. */
  const pendingAuditIndependence = (client: Prisma.TransactionClient | PrismaClient, auditId: string) =>
    client.auditTeamMember.count({ where: { auditId, isActive: true, independenceStatus: { in: ['PENDING', 'CONFLICT'] } } })

  /** Hallazgos no verificados requieren responsable, plazo y una acción formalmente planificada. */
  const pendingAuditFollowUpPlanning = async (client: Prisma.TransactionClient | PrismaClient, auditId: string) => {
    const findings = await client.auditFinding.findMany({
      where: { auditId, status: { not: AuditFindingStatus.VERIFIED } },
      select: {
        id: true,
        responsibleId: true,
        dueDate: true,
        actions: { where: { required: true, status: { not: AuditCorrectiveActionStatus.CANCELLED } }, select: { responsibleId: true, dueDate: true, implementationPlan: true } },
      },
    })
    if (findings.length === 0) return 0
    const userIds = [...new Set(findings.flatMap((finding) => [finding.responsibleId, ...finding.actions.map((action) => action.responsibleId)]).filter((id): id is string => Boolean(id)))]
    const activeUsers = new Set(userIds.length > 0 ? (await client.user.findMany({ where: { id: { in: userIds }, isActive: true }, select: { id: true } })).map((user) => user.id) : [])
    return findings.filter((finding) => {
      const findingReady = Boolean(finding.responsibleId && activeUsers.has(finding.responsibleId) && finding.dueDate)
      const treatmentReady = finding.actions.some((action) => Boolean(action.responsibleId && activeUsers.has(action.responsibleId) && action.dueDate && action.implementationPlan?.trim()))
      return !findingReady || !treatmentReady
    }).length
  }

  /** No se puede cerrar una auditoría con una no conformidad resuelta sin verificación de eficacia. */
  const pendingAuditEfficacy = async (client: Prisma.TransactionClient | PrismaClient, auditId: string) => {
    const findings = await client.auditFinding.findMany({
      where: { auditId, type: 'NONCONFORMITY', status: 'RESOLVED' },
      select: { efficacyVerification: true },
    })
    return findings.filter((finding) => !finding.efficacyVerification?.trim()).length
  }

  /** Informe aprobado, PDF disponible y snapshot vigente frente al expediente oficial. */
  const auditReportClosureGate = async (client: Prisma.TransactionClient | PrismaClient, auditId: string) => {
    const report = await client.auditReport.findUnique({
      where: { auditId },
      select: {
        status: true,
        approvedVersion: { select: { snapshotHash: true, snapshot: true, pdfEvidenceFile: { select: { storageState: true } } } },
      },
    })
    if (!report || report.status !== 'APPROVED' || !report.approvedVersion || report.approvedVersion.pdfEvidenceFile?.storageState !== 'READY') return { reason: 'REPORT_PENDING' as const }
    const snapshot = report.approvedVersion.snapshot
    const currentFingerprint = await auditReportSourceFingerprint(client, auditId, snapshot)
    const sourceFingerprint = snapshot && typeof snapshot === 'object' && !Array.isArray(snapshot) && 'sourceFingerprint' in snapshot && typeof snapshot.sourceFingerprint === 'string' ? snapshot.sourceFingerprint : null
    if (!sourceFingerprint || sourceFingerprint !== currentFingerprint) return { reason: 'REPORT_STALE' as const }
    return null
  }

  /** Structured efficacy evaluations supersede the legacy free-text gate when a workflow v1 action exists. */
  const structuredFindingEfficacyGate = async (client: Prisma.TransactionClient | PrismaClient, findingId: string) => {
    if (!client.auditEfficacyEvaluation || !client.auditCorrectiveAction) return null
     const actions = await client.auditCorrectiveAction.findMany({ where: { findingId, required: true, workflowVersion: 1, efficacyEvaluationId: null, status: AuditCorrectiveActionStatus.COMPLETED }, select: { id: true, title: true } })
    for (const action of actions) {
      const latest = await client.auditEfficacyEvaluation.findFirst({ where: { findingId, actionId: action.id, status: AuditEfficacyEvaluationStatus.COMPLETED }, orderBy: [{ completedAt: 'desc' }, { createdAt: 'desc' }], select: { outcome: true } })
      if (!latest) return { reason: 'EFFICACY_EVALUATION_PENDING' as const, error: `The completed corrective action «${action.title}» requires a completed efficacy evaluation` }
      if (latest.outcome !== AuditEfficacyOutcome.EFFECTIVE) return { reason: 'EFFICACY_NOT_SATISFACTORY' as const, error: `The latest efficacy evaluation for «${action.title}» is not effective` }
    }
    return null
  }

  /**
   * Valida los procesos y procedimientos que se quieren vincular a una auditoría: todos deben
   * pertenecer a la empresa del proceso principal (sin referencias cruzadas entre empresas). El
   * proceso principal se deduplica y no se guarda como vínculo (siempre aparece en la vista).
   */
  const validateAuditRelations = async (companyId: string, processId: string, data: { processIds?: string[]; procedureIds?: string[] }) => {
    const processIds = [...new Set(data.processIds ?? [])].filter((id) => id !== processId)
    const procedureIds = [...new Set(data.procedureIds ?? [])]
    if (processIds.length > 0) {
      const count = await db.process.count({ where: { id: { in: processIds }, companyId } })
      if (count !== processIds.length) return { ok: false as const, status: 404, error: 'One or more related processes were not found in this company' }
    }
    if (procedureIds.length > 0) {
      const procedures = await db.procedure.findMany({
        where: { id: { in: procedureIds } },
        select: { id: true, process: { select: { companyId: true } } },
      })
      if (procedures.length !== procedureIds.length || procedures.some((procedure) => procedure.process.companyId !== companyId)) {
        return { ok: false as const, status: 404, error: 'One or more related procedures were not found in this company' }
      }
    }
    return { ok: true as const, processIds, procedureIds }
  }

  /** Sustituye el conjunto de vínculos sin duplicados y sin reescribir los que ya están iguales. */
  const syncAuditRelations = async (tx: Prisma.TransactionClient, auditId: string, processIds: string[], procedureIds: string[]) => {
    const [existingProcesses, existingProcedures] = await Promise.all([
      tx.auditProcess.findMany({ where: { auditId }, select: { processId: true } }),
      tx.auditProcedure.findMany({ where: { auditId }, select: { procedureId: true } }),
    ])
    const currentProcessIds = existingProcesses.map((row) => row.processId)
    const currentProcedureIds = existingProcedures.map((row) => row.procedureId)
    const removeProcessIds = currentProcessIds.filter((id) => !processIds.includes(id))
    const addProcessIds = processIds.filter((id) => !currentProcessIds.includes(id))
    const removeProcedureIds = currentProcedureIds.filter((id) => !procedureIds.includes(id))
    const addProcedureIds = procedureIds.filter((id) => !currentProcedureIds.includes(id))
    if (removeProcessIds.length > 0) await tx.auditProcess.deleteMany({ where: { auditId, processId: { in: removeProcessIds } } })
    if (removeProcedureIds.length > 0) await tx.auditProcedure.deleteMany({ where: { auditId, procedureId: { in: removeProcedureIds } } })
    if (addProcessIds.length > 0) {
      await tx.auditProcess.createMany({ data: addProcessIds.map((processId) => ({ auditId, processId })), skipDuplicates: true })
    }
    if (addProcedureIds.length > 0) {
      await tx.auditProcedure.createMany({ data: addProcedureIds.map((procedureId) => ({ auditId, procedureId })), skipDuplicates: true })
    }
    return { changed: addProcessIds.length + removeProcessIds.length + addProcedureIds.length + removeProcedureIds.length > 0, addedProcessIds: addProcessIds, removedProcessIds: removeProcessIds, addedProcedureIds: addProcedureIds, removedProcedureIds: removeProcedureIds } as const
  }

  /**
   * Resuelve los vínculos opcionales de un hallazgo (ítem de checklist, proceso y procedimiento)
   * contra la auditoría y su empresa. Un id que no pertenezca responde 404 sin filtrar existencia.
   */
  const resolveFindingLinks = async (audit: { id: string; processId: string; process: { companyId: string } }, data: { itemId?: string | null; processId?: string | null; procedureId?: string | null }) => {
    let itemId: string | null = null
    let itemDescription: string | null = null
    let processId: string | null = null
    let processName: string | null = null
    let procedureId: string | null = null
    let procedureName: string | null = null
    let procedureProcessId: string | null = null
    if (data.itemId !== undefined) {
      if (data.itemId) {
        const item = await db.auditChecklistItem.findFirst({
          where: { id: data.itemId, checklist: { auditId: audit.id } },
          select: { id: true, description: true },
        })
        if (!item) return { ok: false as const, status: 404 as const, error: 'Checklist item not found' }
        itemId = item.id
        itemDescription = item.description
      }
    }
    if (data.processId !== undefined) {
      if (data.processId) {
        // El proceso del hallazgo debe ser el principal o uno de los relacionados con la auditoría.
        const related = await db.auditProcess.findFirst({ where: { auditId: audit.id, processId: data.processId }, select: { processId: true } })
        if (data.processId !== audit.processId && !related) {
          return { ok: false as const, status: 404 as const, error: 'Process not found for this audit' }
        }
        const process = await db.process.findFirst({ where: { id: data.processId, companyId: audit.process.companyId }, select: { id: true, name: true } })
        if (!process) return { ok: false as const, status: 404 as const, error: 'Process not found for this audit' }
        processId = process.id
        processName = process.name
      }
    }
    if (data.procedureId !== undefined) {
      if (data.procedureId) {
        const [procedure, auditProcedure] = await Promise.all([
          db.procedure.findFirst({
            where: { id: data.procedureId, process: { companyId: audit.process.companyId } },
            select: { id: true, name: true, processId: true },
          }),
          db.auditProcedure.findFirst({
            where: { auditId: audit.id, procedureId: data.procedureId },
            select: { procedureId: true },
          }),
        ])
        if (!procedure || !auditProcedure) return { ok: false as const, status: 404 as const, error: 'Procedure not found for this audit' }
        procedureId = procedure.id
        procedureName = procedure.name
        procedureProcessId = procedure.processId
      }
    }
    if (processId && procedureProcessId && processId !== procedureProcessId) {
      return { ok: false as const, status: 400 as const, error: 'The finding process and procedure must belong to the same process' }
    }
    return { ok: true as const, itemId, itemDescription, processId, processName, procedureId, procedureName }
  }

  app.get('/api/processes/:processId/audits', authMiddleware, asyncHandler(async (request, response) => {
    const parsed = auditQuerySchema.safeParse(request.query)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid audit filters', details: parsed.error.issues })
      return
    }
    const process = await findAccessibleProcess(request, String(request.params.processId))
    if (!process) {
      response.status(404).json({ error: 'Process not found' })
      return
    }
    const where: Prisma.AuditWhereInput = {
      processId: process.id,
      ...(parsed.data.status ? { status: parsed.data.status } : {}),
      ...(parsed.data.search ? {
        OR: [
          { code: { contains: parsed.data.search, mode: 'insensitive' } },
          { title: { contains: parsed.data.search, mode: 'insensitive' } },
        ],
      } : {}),
    }
    const audits = await db.audit.findMany({ where, include: auditInclude, orderBy: [{ code: 'asc' }, { createdAt: 'desc' }] })
    response.json({ audits: audits.map(auditView) })
  }))

  const createAuditHandler = asyncHandler(async (request, response) => {
    const parsed = auditCreateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid audit data', details: parsed.error.issues })
      return
    }
    const process = await findAccessibleProcess(request, String(request.params.processId))
    if (!process) {
      response.status(404).json({ error: 'Process not found' })
      return
    }
    const leadAuditor = await resolveUserInCompany(parsed.data.leadAuditorId, process.companyId, 'lead auditor')
    if (!leadAuditor.ok) {
      response.status(leadAuditor.status).json({ error: leadAuditor.error })
      return
    }
    const responsible = await resolveUserInCompany(parsed.data.responsibleId, process.companyId, 'audit responsible')
    if (!responsible.ok) {
      response.status(responsible.status).json({ error: responsible.error })
      return
    }
    const relations = await validateAuditRelations(process.companyId, process.id, parsed.data)
    if (!relations.ok) {
      response.status(relations.status).json({ error: relations.error })
      return
    }
    const actor = auditActorOf(request)
    const audit = await createAuditWithCode(db, actor!, process.id, process.companyId, {
      title: parsed.data.title,
      auditType: parsed.data.auditType,
      scope: parsed.data.scope,
      objectives: parsed.data.objectives || null,
      criteria: parsed.data.criteria,
      plannedDate: parsed.data.plannedDate || null,
      plannedEndDate: parsed.data.plannedEndDate || null,
      leadAuditorId: leadAuditor.userId,
      responsibleId: responsible.userId,
    }, { processIds: relations.processIds, procedureIds: relations.procedureIds })
    response.status(201).json({ audit: auditView(audit) })
  })
  app.post('/api/processes/:processId/audits', authMiddleware, userWriteGuard, createAuditHandler)

  // Variante top-level del alta: el proceso principal viaja en el cuerpo (processId) y se traduce
  // al parámetro de ruta para reutilizar el mismo handler y las mismas validaciones.
  app.post('/api/audits', authMiddleware, userWriteGuard, asyncHandler(async (request, response, next) => {
    const parsedProcess = idReference.safeParse((request.body as { processId?: unknown } | undefined)?.processId)
    if (!parsedProcess.success) {
      response.status(400).json({ error: 'A valid processId is required' })
      return
    }
    request.params.processId = parsedProcess.data
    return createAuditHandler(request, response, next)
  }))

  app.get('/api/processes/:processId/audits/:auditId', authMiddleware, asyncHandler(async (request, response) => {
    const parsedIds = z.object({ processId: idReference, auditId: idReference }).safeParse({
      processId: String(request.params.processId),
      auditId: String(request.params.auditId),
    })
    if (!parsedIds.success) {
      response.status(400).json({ error: 'Invalid audit id' })
      return
    }
    const audit = await findAccessibleAudit(request, parsedIds.data.processId, parsedIds.data.auditId)
    if (!audit) {
      response.status(404).json({ error: 'Audit not found' })
      return
    }
    response.json({ audit: auditView(audit) })
  }))

  const updateAuditHandler = asyncHandler(async (request, response) => {
    const parsedIds = z.object({ processId: idReference, auditId: idReference }).safeParse({
      processId: String(request.params.processId),
      auditId: String(request.params.auditId),
    })
    if (!parsedIds.success) {
      response.status(400).json({ error: 'Invalid audit id' })
      return
    }
    const parsed = auditUpdateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid audit data', details: parsed.error.issues })
      return
    }
    const process = await findAccessibleProcess(request, parsedIds.data.processId)
    if (!process) {
      response.status(404).json({ error: 'Process not found' })
      return
    }
    const existing = await db.audit.findUnique({ where: { id: parsedIds.data.auditId }, include: auditInclude })
    if (!existing || existing.processId !== process.id) {
      response.status(404).json({ error: 'Audit not found' })
      return
    }
    // Cerrada o cancelada, la auditoría queda congelada: para cambiar algo hay que trabajar sobre
    // una auditoría viva; el estado terminal no se reabre desde esta ruta.
    if (isTerminalAuditStatus(existing.status)) {
      response.status(409).json({ error: 'This audit is closed; no further changes are allowed' })
      return
    }
    const data: Prisma.AuditUncheckedUpdateInput = {}
    const people: { leadAuditor?: string | null; responsible?: string | null } = {}
    if (parsed.data.title !== undefined) data.title = parsed.data.title
    if (parsed.data.auditType !== undefined) data.auditType = parsed.data.auditType
    if (parsed.data.scope !== undefined) data.scope = parsed.data.scope
    if (parsed.data.objectives !== undefined) data.objectives = parsed.data.objectives || null
    if (parsed.data.criteria !== undefined) data.criteria = parsed.data.criteria
    if (parsed.data.plannedDate !== undefined) data.plannedDate = parsed.data.plannedDate || null
    if (parsed.data.plannedEndDate !== undefined) data.plannedEndDate = parsed.data.plannedEndDate || null
    if (parsed.data.leadAuditorId !== undefined) {
      const leadAuditor = await resolveUserInCompany(parsed.data.leadAuditorId, process.companyId, 'lead auditor')
      if (!leadAuditor.ok) {
        response.status(leadAuditor.status).json({ error: leadAuditor.error })
        return
      }
      data.leadAuditorId = leadAuditor.userId
      people.leadAuditor = leadAuditor.userId
        ? await db.user.findUnique({ where: { id: leadAuditor.userId }, select: { name: true } }).then((user) => user?.name ?? null)
        : null
    }
    if (parsed.data.responsibleId !== undefined) {
      const responsible = await resolveUserInCompany(parsed.data.responsibleId, process.companyId, 'audit responsible')
      if (!responsible.ok) {
        response.status(responsible.status).json({ error: responsible.error })
        return
      }
      data.responsibleId = responsible.userId
      people.responsible = responsible.userId
        ? await db.user.findUnique({ where: { id: responsible.userId }, select: { name: true } }).then((user) => user?.name ?? null)
        : null
    }
    const changes = updatedAuditChanges(existing, data, people)
    // Sin cambios reales no se escribe historial (mismo criterio que el resto de módulos).
    if (changes.length === 0) {
      response.json({ audit: auditView(existing) })
      return
    }
    const actor = auditActorOf(request)
    const audit = await db.$transaction(async (tx) => {
      const locked = await lockAuditForWrite(tx, existing.id)
      if (!locked) return null
      if (typeof data.leadAuditorId === 'string') await assertActiveAssignmentUser(tx, data.leadAuditorId, process.companyId, 'Lead auditor')
      if (typeof data.responsibleId === 'string') await assertActiveAssignmentUser(tx, data.responsibleId, process.companyId, 'Audit responsible')
      const updated = await tx.audit.update({ where: { id: existing.id }, data, include: auditInclude })
      await auditEventWrite(tx, {
        auditId: updated.id,
        eventType: 'AUDIT_UPDATED',
        summary: 'Auditoría actualizada',
        actor,
        changes,
      })
      return updated
    })
    if (!audit) {
      response.status(409).json({ error: 'This audit is closed; no further changes are allowed' })
      return
    }
    response.json({ audit: auditView(audit) })
  })
  app.patch('/api/processes/:processId/audits/:auditId', authMiddleware, userWriteGuard, updateAuditHandler)
  app.patch('/api/audits/:auditId', authMiddleware, userWriteGuard, withAuditProcessParam(updateAuditHandler))

  const changeAuditStatusHandler = asyncHandler(async (request, response) => {
    const parsedIds = z.object({ processId: idReference, auditId: idReference }).safeParse({
      processId: String(request.params.processId),
      auditId: String(request.params.auditId),
    })
    if (!parsedIds.success) {
      response.status(400).json({ error: 'Invalid audit id' })
      return
    }
    const parsed = auditStatusChangeSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid status change', details: parsed.error.issues })
      return
    }
    const process = await findAccessibleProcess(request, parsedIds.data.processId)
    if (!process) {
      response.status(404).json({ error: 'Process not found' })
      return
    }
    const existing = await db.audit.findUnique({ where: { id: parsedIds.data.auditId }, include: auditInclude })
    if (!existing || existing.processId !== process.id) {
      response.status(404).json({ error: 'Audit not found' })
      return
    }
    if (!canTransitionAudit(existing.status, parsed.data.status)) {
      response.status(409).json({ error: 'Invalid audit status transition' })
      return
    }
    // Cerrarse exige resumen: es el acta de cierre de la auditoría.
    if (parsed.data.status === AuditStatus.CLOSED && (!parsed.data.summary || parsed.data.summary.trim().length < 3)) {
      response.status(400).json({ error: 'Closing an audit requires a summary with at least 3 characters' })
      return
    }
    const data: Prisma.AuditUncheckedUpdateInput = { status: parsed.data.status }
    if (parsed.data.status === AuditStatus.IN_PROGRESS && !existing.startDate) data.startDate = new Date()
    if (parsed.data.status === AuditStatus.CLOSED || parsed.data.status === AuditStatus.CANCELLED) data.endDate = new Date()
    if (parsed.data.status === AuditStatus.CLOSED) data.summary = parsed.data.summary!.trim()
    const actor = auditActorOf(request)
    // El tipo de retorno se anota a mano: con la inferencia del genérico de $transaction,
    // 'blocked' in result no estrecha la unión y typeof result.blocked queda con undefined.
    type AuditStatusChangeResult =
      | null
      | { blocked: 'CHECKLIST_PENDING' | 'CHECKLIST_FINDING_MISSING' | 'ACTIVITIES_PENDING' | 'INDEPENDENCE_PENDING' | 'ACTIONS_PENDING' | 'FOLLOW_UP_PLAN_PENDING' | 'FOLLOW_UP_RESPONSIBLE_REQUIRED' | 'EFFICACY_PENDING' | 'REPORT_PENDING' | 'REPORT_STALE' | 'EVIDENCE_PENDING' | 'EVIDENCE_FAILED' | 'EVIDENCE_DELETE_PENDING'; pending: number }
      | { invalidTransition: true }
      | { audit: AuditWithInclude }
    const result = await db.$transaction(async (tx): Promise<AuditStatusChangeResult> => {
      const locked = await lockAuditForWrite(tx, existing.id)
      if (!locked) return null
      if (!canTransitionAudit(locked.status, parsed.data.status)) return { invalidTransition: true }
      // Gate de cierre: todos los recuentos ocurren DESPUÉS de bloquear la fila de la auditoría.
      // Las escrituras de ítems, hallazgos, acciones y archivos pasan por ese mismo lock, así que
      // no se cuela una creación o eliminación concurrente mientras se decide el cierre.
      if (parsed.data.status === AuditStatus.CLOSED) {
        const reportGate = await auditReportClosureGate(tx, existing.id)
        if (reportGate) return { blocked: reportGate.reason, pending: 1 }
        const activities = await pendingAuditActivities(tx, existing.id)
        if (activities > 0) return { blocked: 'ACTIVITIES_PENDING' as const, pending: activities }
        const independence = await pendingAuditIndependence(tx, existing.id)
        if (independence > 0) return { blocked: 'INDEPENDENCE_PENDING' as const, pending: independence }
        const pending = await pendingRequiredItems(tx, existing.id)
        if (pending > 0) return { blocked: 'CHECKLIST_PENDING' as const, pending }
        const missingFindings = await pendingChecklistFindingLinks(tx, existing.id)
        if (missingFindings > 0) return { blocked: 'CHECKLIST_FINDING_MISSING' as const, pending: missingFindings }
        const pendingActions = await pendingAuditActions(tx, existing.id)
        if (pendingActions > 0) {
          const activeFollowUp = await tx.auditFollowUp.findUnique({ where: { auditId: existing.id }, select: { status: true } })
          if (!activeFollowUp || !isActiveAuditFollowUpStatus(activeFollowUp.status)) return { blocked: 'ACTIONS_PENDING' as const, pending: pendingActions }
        }
        const followUpPlan = await pendingAuditFollowUpPlanning(tx, existing.id)
        if (followUpPlan > 0) {
          if (!locked.responsibleId) return { blocked: 'FOLLOW_UP_RESPONSIBLE_REQUIRED' as const, pending: followUpPlan }
          try {
            await assertActiveAssignmentUser(tx, locked.responsibleId, locked.process.companyId, 'Audit responsible')
          } catch {
            return { blocked: 'FOLLOW_UP_RESPONSIBLE_REQUIRED' as const, pending: followUpPlan }
          }
          const followUp = await tx.auditFollowUp.findUnique({ where: { auditId: existing.id } })
          const followUpScope = `Seguimiento CAPA de ${followUpPlan} hallazgo(s) pendiente(s) al cierre`
          const enabled = followUp
            ? await tx.auditFollowUp.update({ where: { id: followUp.id }, data: { status: 'ENABLED', scope: followUpScope, responsibleId: locked.responsibleId, enabledById: request.user!.id, enabledAt: new Date(), completedById: null, completedAt: null }, select: { id: true } })
            : await tx.auditFollowUp.create({ data: { auditId: existing.id, scope: followUpScope, responsibleId: locked.responsibleId, enabledById: request.user!.id }, select: { id: true } })
          await auditEventWrite(tx, { auditId: existing.id, eventType: AuditEventType.AUDIT_FOLLOW_UP_ENABLED, summary: 'Seguimiento CAPA habilitado durante el cierre', actor, metadata: { followUpId: enabled.id, pendingFindings: followUpPlan } })
        }
        const pendingEfficacy = await pendingAuditEfficacy(tx, existing.id)
        if (pendingEfficacy > 0) return { blocked: 'EFFICACY_PENDING' as const, pending: pendingEfficacy }
        const pendingEvidence = await pendingAuditEvidenceFiles(tx, existing.id, 'PENDING')
        if (pendingEvidence > 0) return { blocked: 'EVIDENCE_PENDING' as const, pending: pendingEvidence }
        const failedEvidence = await pendingAuditEvidenceFiles(tx, existing.id, 'FAILED')
        if (failedEvidence > 0) return { blocked: 'EVIDENCE_FAILED' as const, pending: failedEvidence }
        const deletingEvidence = await pendingAuditEvidenceFiles(tx, existing.id, 'DELETE_PENDING')
        if (deletingEvidence > 0) return { blocked: 'EVIDENCE_DELETE_PENDING' as const, pending: deletingEvidence }
      }
      const updateData = { ...data }
      if (parsed.data.status === AuditStatus.IN_PROGRESS) {
        if (locked.startDate) delete updateData.startDate
        else updateData.startDate = new Date()
      }
      const changes: RiskAuditChange[] = [
        { field: 'status', label: 'Estado', previousValue: locked.status, newValue: parsed.data.status },
        ...(parsed.data.summary && parsed.data.status === AuditStatus.CLOSED
          ? [{ field: 'summary', label: 'Resumen de cierre', previousValue: auditValue(locked.summary), newValue: auditValue(parsed.data.summary.trim()) }]
          : []),
      ]
      const updated = await tx.audit.update({ where: { id: existing.id }, data: updateData, include: auditInclude })
      await auditEventWrite(tx, {
        auditId: updated.id,
        eventType: 'STATUS_CHANGED',
        summary: `Auditoría ${auditStatusNames[parsed.data.status]}`,
        actor,
        changes,
        metadata: { previousStatus: existing.status, newStatus: parsed.data.status },
      })
      await evaluateAuditPlanCompletion(tx, existing.id, actor as AuditPlanCompletionActor)
      return { audit: updated }
    })
    if (!result) {
      response.status(409).json({ error: 'This audit is closed; no further changes are allowed' })
      return
    }
    if ('invalidTransition' in result) {
      response.status(409).json({ error: 'Invalid audit status transition' })
      return
    }
    if ('blocked' in result) {
      const blockedMessages: Record<typeof result.blocked, string> = {
        CHECKLIST_PENDING: `The audit cannot be closed while ${result.pending} required checklist item(s) are still pending`,
        CHECKLIST_FINDING_MISSING: `The audit cannot be closed while ${result.pending} nonconform checklist item(s) have no linked finding`,
        ACTIONS_PENDING: `The audit cannot be closed while ${result.pending} required corrective action(s) remain open`,
        ACTIVITIES_PENDING: `The audit cannot be closed while ${result.pending} planned activity(ies) remain unfinished or unjustified`,
        INDEPENDENCE_PENDING: `The audit cannot be closed while ${result.pending} active auditor independence declaration(s) remain unresolved`,
        FOLLOW_UP_PLAN_PENDING: `The audit cannot be closed while ${result.pending} finding(s) lack an active responsible, due date or formal treatment plan`,
        FOLLOW_UP_RESPONSIBLE_REQUIRED: 'The audit cannot be closed with pending findings until an active audit responsible is assigned for CAPA follow-up',
        EFFICACY_PENDING: `The audit cannot be closed while ${result.pending} resolved nonconformity(ies) lack an efficacy verification`,
        REPORT_PENDING: 'The audit cannot be closed until the report is approved and its official PDF is available',
        REPORT_STALE: 'The audit cannot be closed because the approved report is out of date with the official audit record',
        EVIDENCE_PENDING: `The audit cannot be closed while ${result.pending} evidence file(s) are pending storage synchronization`,
        EVIDENCE_FAILED: `The audit cannot be closed while ${result.pending} evidence file(s) have a failed storage operation`,
        EVIDENCE_DELETE_PENDING: `The audit cannot be closed while ${result.pending} evidence file deletion(s) are pending`,
      }
      response.status(409).json({
        error: blockedMessages[result.blocked],
        reason: result.blocked,
        pending: result.pending,
      })
      return
    }
    response.json({ audit: auditView(result.audit) })
  })
  app.post('/api/processes/:processId/audits/:auditId/status', authMiddleware, userWriteGuard, changeAuditStatusHandler)
  app.post('/api/audits/:auditId/status', authMiddleware, userWriteGuard, withAuditProcessParam(changeAuditStatusHandler))

  const getAuditHistoryHandler = asyncHandler(async (request, response) => {
    const parsedIds = z.object({ processId: idReference, auditId: idReference }).safeParse({
      processId: String(request.params.processId),
      auditId: String(request.params.auditId),
    })
    if (!parsedIds.success) {
      response.status(400).json({ error: 'Invalid audit id' })
      return
    }
    const parsedQuery = auditHistoryQuerySchema.safeParse(request.query)
    if (!parsedQuery.success) {
      response.status(400).json({ error: 'Invalid history query' })
      return
    }
    const audit = await findAccessibleAudit(request, parsedIds.data.processId, parsedIds.data.auditId)
    if (!audit) {
      response.status(404).json({ error: 'Audit not found' })
      return
    }
    const { page, pageSize, eventType, from, to } = parsedQuery.data
    const where = {
      auditId: audit.id,
      ...(eventType ? { eventType } : {}),
      ...((from || to) ? { occurredAt: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}),
    }
    const [total, events] = await Promise.all([
      db.auditEvent.count({ where }),
      db.auditEvent.findMany({
        where,
        include: auditEventInclude,
        orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ])
    response.json({ events: events.map(auditEventView), total, page, pageSize })
  })
  app.get('/api/processes/:processId/audits/:auditId/history', authMiddleware, getAuditHistoryHandler)
  app.get('/api/audits/:auditId/history', authMiddleware, withAuditProcessParam(getAuditHistoryHandler))

  const deleteAuditHandler = asyncHandler(async (request, response) => {
    const parsedIds = z.object({ processId: idReference, auditId: idReference }).safeParse({
      processId: String(request.params.processId),
      auditId: String(request.params.auditId),
    })
    if (!parsedIds.success) {
      response.status(400).json({ error: 'Invalid audit id' })
      return
    }
    const process = await findAccessibleProcess(request, parsedIds.data.processId)
    if (!process) {
      response.status(404).json({ error: 'Process not found' })
      return
    }
    const existing = await db.audit.findUnique({ where: { id: parsedIds.data.auditId }, select: { id: true, processId: true, code: true, status: true, storageDeletionRequestedAt: true } })
    if (!existing || existing.processId !== process.id) {
      response.status(404).json({ error: 'Audit not found' })
      return
    }
    if (existing.storageDeletionRequestedAt) {
      response.status(409).json({ error: 'This audit has a legacy storage deletion pending; it must be resolved before the audit can be removed', reason: 'LEGACY_STORAGE_OPERATION_PENDING' })
      return
    }
    if (isTerminalAuditStatus(existing.status)) {
      response.status(409).json({ error: 'This audit is closed; no further changes are allowed' })
      return
    }
    // Una auditoría con hallazgos no se borra: su baja es CANCELLED, que conserva la evidencia
    // del seguimiento. El borrado queda para auditorías que nunca registraron hallazgos.
    const finding = await db.auditFinding.findFirst({ where: { auditId: existing.id }, select: { id: true } })
    if (finding) {
      response.status(409).json({ error: 'The audit has findings; cancel it instead' })
      return
    }
    // La auditoría permanece viva mientras el outbox elimina sus evidencias. Esto permite recuperar
    // una operación pendiente incluso si la auditoría pasa después a un estado terminal.
    const deletion = await db.$transaction(async (tx): Promise<{ blocked: true; evidenceFileId: string } | { unavailable: true; evidenceFileId: string } | { invalidKey: true; evidenceFileId: string } | false | null | { deleted: true; files: Array<{ storedName: string | null; storageProvider: 'LOCAL' | 'R2' | 'GOOGLE_DRIVE' }> }> => {
      const locked = await lockAuditForWrite(tx, existing.id)
      if (!locked) return null
      const lockedFinding = await tx.auditFinding.findFirst({ where: { auditId: existing.id }, select: { id: true } })
      if (lockedFinding) return false
      const files = await tx.auditEvidenceFile.findMany({ where: { auditId: existing.id }, select: { id: true, storedName: true, storageProvider: true } })
      if (files.some((file) => file.storageProvider === 'GOOGLE_DRIVE')) {
        const legacyDriveFile = files.find((file) => file.storageProvider === 'GOOGLE_DRIVE')!
        return { blocked: true, evidenceFileId: legacyDriveFile.id }
      }
      const unavailableR2File = files.find((file) => file.storageProvider === 'R2' && evidenceStorage.kind !== 'R2')
      if (unavailableR2File) return { unavailable: true, evidenceFileId: unavailableR2File.id }
      const invalidR2File = files.find((file) => file.storageProvider === 'R2' && !isEvidenceObjectKeyFor(file.storedName, { companyId: process.companyId, module: 'audits', resourceId: existing.id }))
      if (invalidR2File) return { invalidKey: true, evidenceFileId: invalidR2File.id }
      await tx.auditEvidenceFile.deleteMany({ where: { auditId: existing.id } })
      await tx.auditEvidence.deleteMany({ where: { auditId: existing.id } })
      await tx.auditEvent.deleteMany({ where: { auditId: existing.id } })
      await tx.audit.delete({ where: { id: existing.id } })
      return { deleted: true, files }
    })
    if (deletion === null) {
      response.status(409).json({ error: 'This audit is closed; no further changes are allowed' })
      return
    }
    if (deletion === false) {
      response.status(409).json({ error: 'The audit has findings; cancel it instead' })
      return
    }
    if ('blocked' in deletion) {
      response.status(409).json({ error: 'A legacy Google Drive evidence is preserved and cannot be deleted by the retired provider', reason: 'DRIVE_EVIDENCE_PRESERVED', evidenceFileId: deletion.evidenceFileId })
      return
    }
    if ('unavailable' in deletion) {
      response.status(503).json({ error: 'El proveedor R2 de esta evidencia no está configurado en el servidor', reason: 'R2_PROVIDER_REQUIRED', evidenceFileId: deletion.evidenceFileId })
      return
    }
    if ('invalidKey' in deletion) {
      response.status(422).json({ error: 'La clave R2 de evidencia no pertenece a la auditoría autorizada', evidenceFileId: deletion.evidenceFileId })
      return
    }
    for (const file of deletion.files) {
      const provider = file.storageProvider === 'R2' ? evidenceStorage : localEvidenceStorage
      const objectKeyContext = file.storageProvider === 'R2'
        ? { companyId: process.companyId, module: 'audits' as const, resourceId: existing.id }
        : undefined
      await provider.remove({ storedName: file.storedName, objectKeyContext }).catch((error) => console.error('[evidence] no se pudo borrar el archivo tras eliminar la auditoría', { auditId: existing.id, storedName: file.storedName, provider: file.storageProvider, error }))
    }
    response.status(204).send()
  })
  app.delete('/api/processes/:processId/audits/:auditId', authMiddleware, userWriteGuard, deleteAuditHandler)
  app.delete('/api/audits/:auditId', authMiddleware, userWriteGuard, withAuditProcessParam(deleteAuditHandler))

  const listAuditFindingsHandler = asyncHandler(async (request, response) => {
    const parsedIds = z.object({ processId: idReference, auditId: idReference }).safeParse({
      processId: String(request.params.processId),
      auditId: String(request.params.auditId),
    })
    if (!parsedIds.success) {
      response.status(400).json({ error: 'Invalid audit id' })
      return
    }
    const audit = await findAccessibleAudit(request, parsedIds.data.processId, parsedIds.data.auditId)
    if (!audit) {
      response.status(404).json({ error: 'Audit not found' })
      return
    }
    const findings = await db.auditFinding.findMany({
      where: { auditId: audit.id },
      include: auditFindingInclude,
      orderBy: [{ createdAt: 'asc' }],
    })
    response.json({ findings: findings.map(auditFindingView) })
  })
  app.get('/api/processes/:processId/audits/:auditId/findings', authMiddleware, listAuditFindingsHandler)
  app.get('/api/audits/:auditId/findings', authMiddleware, withAuditProcessParam(listAuditFindingsHandler))

  const createAuditFindingHandler = asyncHandler(async (request, response) => {
    const parsedIds = z.object({ processId: idReference, auditId: idReference }).safeParse({
      processId: String(request.params.processId),
      auditId: String(request.params.auditId),
    })
    if (!parsedIds.success) {
      response.status(400).json({ error: 'Invalid audit id' })
      return
    }
    const parsed = auditFindingCreateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid finding data', details: parsed.error.issues })
      return
    }
    const process = await findAccessibleProcess(request, parsedIds.data.processId)
    if (!process) {
      response.status(404).json({ error: 'Process not found' })
      return
    }
    const existing = await db.audit.findUnique({ where: { id: parsedIds.data.auditId }, include: auditInclude })
    if (!existing || existing.processId !== process.id) {
      response.status(404).json({ error: 'Audit not found' })
      return
    }
    if (isTerminalAuditStatus(existing.status)) {
      response.status(409).json({ error: 'This audit is closed; no further changes are allowed' })
      return
    }
    const responsible = await resolveUserInCompany(parsed.data.responsibleId, process.companyId, 'finding responsible')
    if (!responsible.ok) {
      response.status(responsible.status).json({ error: responsible.error })
      return
    }
    const links = await resolveFindingLinks(existing, parsed.data)
    if (!links.ok) {
      response.status(links.status).json({ error: links.error })
      return
    }
    if (parsed.data.itemId) {
      const checklistItem = await db.auditChecklistItem.findFirst({
        where: { id: parsed.data.itemId, checklist: { auditId: existing.id } },
        select: { result: true },
      })
      if (!checklistItem || checklistItem.result !== AuditChecklistResult.NON_CONFORM) {
        response.status(409).json({ error: 'A finding from a checklist question requires a NON_CONFORM result', reason: 'CHECKLIST_ITEM_MUST_BE_NON_CONFORM' })
        return
      }
      if (parsed.data.type !== 'NONCONFORMITY') {
        response.status(409).json({ error: 'A finding from a checklist question must be a NONCONFORMITY', reason: 'CHECKLIST_FINDING_TYPE_REQUIRED' })
        return
      }
    }
    const actor = auditActorOf(request)
    const findingResult = await db.$transaction(async (tx) => {
      const locked = await lockAuditForWrite(tx, existing.id)
      if (!locked) return null
      if (parsed.data.type === 'NONCONFORMITY' && links.itemId) {
        const duplicate = await tx.auditFinding.findFirst({
          where: { auditId: existing.id, itemId: links.itemId, type: 'NONCONFORMITY' },
          select: { id: true },
        })
        if (duplicate) return { duplicate: true as const }
      }
      if (typeof responsible.userId === 'string') await assertActiveAssignmentUser(tx, responsible.userId, process.companyId, 'Finding responsible')
      const created = await tx.auditFinding.create({
        data: {
          auditId: existing.id,
          title: parsed.data.title,
          description: parsed.data.description,
          type: parsed.data.type,
          severity: parsed.data.severity,
          dueDate: parsed.data.dueDate || null,
          responsibleId: responsible.userId,
          itemId: links.itemId,
          processId: links.processId,
          procedureId: links.procedureId,
        },
        include: auditFindingInclude,
      })
      await auditEventWrite(tx, {
        auditId: existing.id,
        eventType: 'FINDING_CREATED',
        summary: `Hallazgo «${created.title}» creado`,
        actor,
        changes: findingAuditChanges(null, {
          title: created.title,
          description: created.description,
          type: created.type,
          severity: created.severity,
          dueDate: created.dueDate,
          responsibleName: created.responsible?.name ?? null,
          itemId: created.itemId,
          processId: created.processId,
          procedureId: created.procedureId,
        }),
        metadata: {
          findingId: created.id,
          ...(links.itemId ? { itemId: links.itemId } : {}),
          ...(links.processId ? { linkedProcessId: links.processId } : {}),
          ...(links.procedureId ? { linkedProcedureId: links.procedureId } : {}),
        },
      })
      return { finding: created }
    })
    if (!findingResult) {
      response.status(409).json({ error: 'This audit is closed; no further changes are allowed' })
      return
    }
    if ('duplicate' in findingResult) {
      response.status(409).json({ error: 'A nonconformity finding already exists for this checklist item', reason: 'DUPLICATE_NON_CONFORMITY_FINDING' })
      return
    }
    response.status(201).json({ finding: auditFindingView(findingResult.finding) })
  })
  app.post('/api/processes/:processId/audits/:auditId/findings', authMiddleware, userWriteGuard, createAuditFindingHandler)
  app.post('/api/audits/:auditId/findings', authMiddleware, userWriteGuard, withAuditProcessParam(createAuditFindingHandler))

  const updateAuditFindingHandler = asyncHandler(async (request, response) => {
    const parsedIds = z.object({ processId: idReference, auditId: idReference, findingId: idReference }).safeParse({
      processId: String(request.params.processId),
      auditId: String(request.params.auditId),
      findingId: String(request.params.findingId),
    })
    if (!parsedIds.success) {
      response.status(400).json({ error: 'Invalid finding id' })
      return
    }
    const parsed = auditFindingUpdateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid finding data', details: parsed.error.issues })
      return
    }
    const process = await findAccessibleProcess(request, parsedIds.data.processId)
    if (!process) {
      response.status(404).json({ error: 'Process not found' })
      return
    }
    const audit = await db.audit.findUnique({ where: { id: parsedIds.data.auditId }, select: { id: true, processId: true, status: true } })
    if (!audit || audit.processId !== process.id) {
      response.status(404).json({ error: 'Audit not found' })
      return
    }
    const existing = await db.auditFinding.findUnique({ where: { id: parsedIds.data.findingId }, include: auditFindingInclude })
    if (!existing || existing.auditId !== audit.id) {
      response.status(404).json({ error: 'Finding not found' })
      return
    }
    if (isTerminalAuditStatus(audit.status)) {
      response.status(409).json({ error: 'This audit is closed; no further changes are allowed' })
      return
    }
    // Un hallazgo verificado queda congelado: la verificación es el veredicto final del seguimiento.
    if (existing.status === AuditFindingStatus.VERIFIED) {
      response.status(409).json({ error: 'A verified finding cannot be edited' })
      return
    }
    if (parsed.data.efficacyVerification !== undefined) {
      const structuredEvaluationExists = (existing.efficacyEvaluations?.length ?? 0) > 0
      const structuredActionGate = await structuredFindingEfficacyGate(db, existing.id)
      if (structuredEvaluationExists || structuredActionGate) {
        response.status(409).json({ error: 'Use the structured efficacy evaluation flow for this corrective action', reason: 'STRUCTURED_EFFICACY_REQUIRED' })
        return
      }
    }
    const data: Prisma.AuditFindingUncheckedUpdateInput = {}
    if (parsed.data.title !== undefined) data.title = parsed.data.title
    if (parsed.data.description !== undefined) data.description = parsed.data.description
    if (parsed.data.type !== undefined) data.type = parsed.data.type
    if (parsed.data.severity !== undefined) data.severity = parsed.data.severity
    if (parsed.data.dueDate !== undefined) data.dueDate = parsed.data.dueDate || null
    if (parsed.data.efficacyVerification !== undefined) data.efficacyVerification = parsed.data.efficacyVerification || null
    if (parsed.data.responsibleId !== undefined) {
      const responsible = await resolveUserInCompany(parsed.data.responsibleId, process.companyId, 'finding responsible')
      if (!responsible.ok) {
        response.status(responsible.status).json({ error: responsible.error })
        return
      }
      data.responsibleId = responsible.userId
    }
    const links = await resolveFindingLinks({ id: audit.id, processId: audit.processId, process: { companyId: process.companyId } }, parsed.data)
    if (!links.ok) {
      response.status(links.status).json({ error: links.error })
      return
    }
    if (parsed.data.itemId !== undefined) {
      data.itemId = links.itemId
    }
    if (parsed.data.processId !== undefined) {
      data.processId = links.processId
    }
    if (parsed.data.procedureId !== undefined) {
      data.procedureId = links.procedureId
    }
    const nextResponsibleName = data.responsibleId !== undefined
      ? (data.responsibleId
          ? await db.user.findUnique({ where: { id: String(data.responsibleId) }, select: { name: true } }).then((user) => user?.name ?? null)
          : null)
      : undefined
    const changes = findingAuditChanges({
      title: existing.title,
      description: existing.description,
      type: existing.type,
      severity: existing.severity,
      dueDate: existing.dueDate,
      responsibleName: existing.responsible?.name ?? null,
      itemId: existing.itemId,
      itemDescription: existing.item?.description ?? null,
      processId: existing.processId,
      processName: existing.process?.name ?? null,
      procedureId: existing.procedureId,
      procedureName: existing.procedure?.name ?? null,
      efficacyVerification: existing.efficacyVerification,
    }, {
      ...(data.title !== undefined ? { title: String(data.title) } : {}),
      ...(data.description !== undefined ? { description: String(data.description) } : {}),
      ...(data.type !== undefined ? { type: String(data.type) } : {}),
      ...(data.severity !== undefined ? { severity: String(data.severity) } : {}),
      ...(data.dueDate !== undefined ? { dueDate: (data.dueDate as Date | null) ?? null } : {}),
      ...(nextResponsibleName !== undefined ? { responsibleName: nextResponsibleName } : {}),
      ...(data.itemId !== undefined ? { itemId: data.itemId as string | null } : {}),
      ...(data.processId !== undefined ? { processId: data.processId as string | null } : {}),
      ...(data.procedureId !== undefined ? { procedureId: data.procedureId as string | null } : {}),
      ...(data.efficacyVerification !== undefined ? { efficacyVerification: data.efficacyVerification as string | null } : {}),
    })
    if (changes.length === 0) {
      response.json({ finding: auditFindingView(existing) })
      return
    }
    const actor = auditActorOf(request)
    type FindingUpdateResult =
      | null
      | { conflict: true }
      | { blocked: 'NON_CONFORMITY_FINDING_REQUIRED' }
      | { blocked: 'STRUCTURED_EFFICACY_REQUIRED' }
      | { finding: AuditFindingWithInclude; completion: AuditPlanCompletionSummary | null }
    const result = await db.$transaction(async (tx): Promise<FindingUpdateResult> => {
      const locked = await lockAuditForWrite(tx, audit.id)
      if (!locked) return null
      const lockedFinding = await tx.auditFinding.findUnique({ where: { id: existing.id }, include: auditFindingInclude })
      if (!lockedFinding || lockedFinding.auditId !== audit.id || lockedFinding.status === AuditFindingStatus.VERIFIED) return { conflict: true }
      if (data.efficacyVerification !== undefined) {
        const structuredActionGate = await structuredFindingEfficacyGate(tx, lockedFinding.id)
        if ((lockedFinding.efficacyEvaluations?.length ?? 0) > 0 || structuredActionGate) return { blocked: 'STRUCTURED_EFFICACY_REQUIRED' }
      }
      const nextType = data.type ?? lockedFinding.type
      const nextItemId = data.itemId !== undefined ? data.itemId : lockedFinding.itemId
      if (lockedFinding.type === 'NONCONFORMITY' && lockedFinding.itemId && (nextType !== 'NONCONFORMITY' || nextItemId !== lockedFinding.itemId)) {
        const linkedItem = await tx.auditChecklistItem.findFirst({
          where: { id: lockedFinding.itemId, result: 'NON_CONFORM', checklist: { auditId: audit.id } },
          select: { id: true },
        })
        if (linkedItem) {
          const siblingFindings = await tx.auditFinding.findMany({
            where: { auditId: audit.id, type: 'NONCONFORMITY' },
            select: { id: true, itemId: true },
          })
          const remaining = siblingFindings.filter((finding) => finding.itemId === lockedFinding.itemId && finding.id !== lockedFinding.id)
          if (remaining.length === 0) return { blocked: 'NON_CONFORMITY_FINDING_REQUIRED' }
        }
      }
      if (typeof data.responsibleId === 'string') await assertActiveAssignmentUser(tx, data.responsibleId, process.companyId, 'Finding responsible')
      const updated = await tx.auditFinding.update({ where: { id: existing.id }, data, include: auditFindingInclude })
      await auditEventWrite(tx, {
        auditId: audit.id,
        eventType: 'FINDING_UPDATED',
        summary: `Hallazgo «${updated.title}» actualizado`,
        actor,
        changes,
        metadata: { findingId: updated.id },
      })
      const completion = await evaluateAuditPlanCompletion(tx, audit.id, actor as AuditPlanCompletionActor)
      return { finding: updated, completion: completion?.summary ?? null }
    })
    if (!result) {
      response.status(409).json({ error: 'This audit is closed; no further changes are allowed' })
      return
    }
    if ('conflict' in result) {
      response.status(409).json({ error: 'The finding changed before this update was applied; reload and try again' })
      return
    }
    if ('blocked' in result) {
      if (result.blocked === 'STRUCTURED_EFFICACY_REQUIRED') {
        response.status(409).json({ error: 'Use the structured efficacy evaluation flow for this corrective action', reason: result.blocked })
        return
      }
      response.status(409).json({ error: 'The last valid nonconformity finding for a NON_CONFORM checklist item cannot be unlinked or retyped', reason: result.blocked })
      return
    }
    response.json({ finding: auditFindingView(result.finding), completion: result.completion })
  })
  app.patch('/api/processes/:processId/audits/:auditId/findings/:findingId', authMiddleware, userWriteGuard, updateAuditFindingHandler)
  app.patch('/api/audits/:auditId/findings/:findingId', authMiddleware, userWriteGuard, withAuditProcessParam(updateAuditFindingHandler))

  const changeAuditFindingStatusHandler = asyncHandler(async (request, response) => {
    const parsedIds = z.object({ processId: idReference, auditId: idReference, findingId: idReference }).safeParse({
      processId: String(request.params.processId),
      auditId: String(request.params.auditId),
      findingId: String(request.params.findingId),
    })
    if (!parsedIds.success) {
      response.status(400).json({ error: 'Invalid finding id' })
      return
    }
    const parsed = auditFindingStatusChangeSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid status change', details: parsed.error.issues })
      return
    }
    const process = await findAccessibleProcess(request, parsedIds.data.processId)
    if (!process) {
      response.status(404).json({ error: 'Process not found' })
      return
    }
    const audit = await db.audit.findUnique({ where: { id: parsedIds.data.auditId }, select: { id: true, processId: true, status: true } })
    if (!audit || audit.processId !== process.id) {
      response.status(404).json({ error: 'Audit not found' })
      return
    }
    const existing = await db.auditFinding.findUnique({ where: { id: parsedIds.data.findingId }, include: auditFindingInclude })
    if (!existing || existing.auditId !== audit.id) {
      response.status(404).json({ error: 'Finding not found' })
      return
    }
    if (isTerminalAuditStatus(audit.status) && !(await auditHasActiveFollowUp(db, audit.id, existing.id))) {
      response.status(409).json({ error: 'This audit is closed; no further changes are allowed' })
      return
    }
    if (!canTransitionAuditFinding(existing.status, parsed.data.status)) {
      response.status(409).json({ error: 'Invalid finding status transition' })
      return
    }
    // RESOLVED exige resolución (también validada en Zod); VERIFIED registra actor y fecha del
    // verificador, que salen de la sesión y nunca del cuerpo. Para las No conformidades, además,
    // exige la verificación de eficacia ya registrada en el hallazgo (se guarda con PATCH).
    if (parsed.data.status === AuditFindingStatus.RESOLVED && (!parsed.data.resolution || parsed.data.resolution.trim().length < 3)) {
      response.status(400).json({ error: 'Resolving a finding requires a resolution with at least 3 characters' })
      return
    }
    if (parsed.data.status === AuditFindingStatus.VERIFIED && !existing.resolution) {
      response.status(400).json({ error: 'A finding must be resolved before it can be verified' })
      return
    }
    if (parsed.data.status === AuditFindingStatus.VERIFIED && existing.type === 'NONCONFORMITY' && (!existing.efficacyVerification || existing.efficacyVerification.trim().length < 3)) {
      response.status(400).json({ error: 'A nonconformity requires an efficacy verification of at least 3 characters before it can be verified' })
      return
    }
    if (parsed.data.status === AuditFindingStatus.VERIFIED && existing.type === 'NONCONFORMITY') {
      const efficacyGate = await structuredFindingEfficacyGate(db, existing.id)
      if (efficacyGate) {
        response.status(409).json({ error: efficacyGate.error, reason: efficacyGate.reason })
        return
      }
    }
    const data: Prisma.AuditFindingUncheckedUpdateInput = { status: parsed.data.status }
    const actor = auditActorOf(request)
    type FindingStatusChangeResult =
      | null
      | { conflict: true }
      | { blocked: 'ACTIONS_PENDING'; pending: number }
      | { blocked: 'EFFICACY_EVALUATION_PENDING' | 'EFFICACY_NOT_SATISFACTORY'; error: string }
      | { finding: AuditFindingWithInclude }
    const result = await db.$transaction(async (tx): Promise<FindingStatusChangeResult> => {
      const locked = isTerminalAuditStatus(audit.status)
        ? await lockAuditForFollowUpWrite(tx, audit.id, existing.id)
        : await lockAuditForWrite(tx, audit.id)
      if (!locked) return null
      const lockedFinding = await tx.auditFinding.findUnique({ where: { id: existing.id }, include: auditFindingInclude })
      if (!lockedFinding || lockedFinding.auditId !== audit.id || !canTransitionAuditFinding(lockedFinding.status, parsed.data.status)) {
        return { conflict: true }
      }
      if (parsed.data.status === AuditFindingStatus.VERIFIED && !lockedFinding.resolution) return { conflict: true }
      if (parsed.data.status === AuditFindingStatus.VERIFIED && lockedFinding.type === 'NONCONFORMITY' && (!lockedFinding.efficacyVerification || lockedFinding.efficacyVerification.trim().length < 3)) {
        return { conflict: true }
      }
      if (parsed.data.status === AuditFindingStatus.VERIFIED && lockedFinding.type === 'NONCONFORMITY') {
        const efficacyGate = await structuredFindingEfficacyGate(tx, lockedFinding.id)
        if (efficacyGate) return { blocked: efficacyGate.reason, error: efficacyGate.error }
      }
      if (parsed.data.status === AuditFindingStatus.RESOLVED) {
        data.resolution = parsed.data.resolution!.trim()
      }
      if (parsed.data.status === AuditFindingStatus.VERIFIED) {
        data.verifiedById = request.user?.id ?? null
        data.verifiedAt = new Date()
        if (lockedFinding.type === 'NONCONFORMITY') {
          data.efficacyVerifiedById = request.user?.id ?? null
          data.efficacyVerifiedAt = data.verifiedAt
        }
      }
      // Gate de acciones correctivas: ninguna obligatoria sin estado final impide resolver el
      // hallazgo. El recuento ocurre con la fila de la auditoría bloqueada, de modo que no se
      // cuela una creación concurrente de acciones mientras se resuelve.
      if (parsed.data.status === AuditFindingStatus.RESOLVED || parsed.data.status === AuditFindingStatus.VERIFIED) {
        const pending = await pendingRequiredActions(tx, lockedFinding.id)
        if (pending > 0) return { blocked: 'ACTIONS_PENDING' as const, pending }
      }
      const changes: RiskAuditChange[] = [
        { field: 'status', label: 'Estado del hallazgo', previousValue: lockedFinding.status, newValue: parsed.data.status },
      ]
      if (parsed.data.status === AuditFindingStatus.RESOLVED) {
        changes.push({ field: 'resolution', label: 'Resolución', previousValue: auditValue(lockedFinding.resolution), newValue: auditValue(data.resolution) })
      }
      if (parsed.data.status === AuditFindingStatus.VERIFIED) {
        changes.push({ field: 'verifiedAt', label: 'Verificado', previousValue: auditValue(lockedFinding.verifiedAt), newValue: auditValue(data.verifiedAt) })
        if (lockedFinding.type === 'NONCONFORMITY') {
          changes.push({ field: 'efficacyVerifiedAt', label: 'Eficacia verificada', previousValue: auditValue(lockedFinding.efficacyVerifiedAt), newValue: auditValue(data.efficacyVerifiedAt) })
        }
      }
      const updated = await tx.auditFinding.update({ where: { id: existing.id }, data, include: auditFindingInclude })
      await auditEventWrite(tx, {
        auditId: audit.id,
        eventType: 'FINDING_STATUS_CHANGED',
        summary: `Hallazgo «${updated.title}» ${auditFindingStatusNames[parsed.data.status].toLowerCase()}`,
        actor,
        changes,
        metadata: { findingId: updated.id, previousStatus: existing.status, newStatus: parsed.data.status },
      })
      await evaluateAuditPlanCompletion(tx, audit.id, actor)
      return { finding: updated }
    })
    if (!result) {
      response.status(409).json({ error: 'This audit is closed; no further changes are allowed' })
      return
    }
    if ('conflict' in result) {
      response.status(409).json({ error: 'The finding changed before this transition was applied; reload and try again' })
      return
    }
    if ('blocked' in result) {
      if (result.blocked === 'EFFICACY_EVALUATION_PENDING' || result.blocked === 'EFFICACY_NOT_SATISFACTORY') {
        response.status(409).json({ error: result.error, reason: result.blocked })
        return
      }
      if ('pending' in result) {
        response.status(409).json({
           error: `The finding cannot be ${parsed.data.status === AuditFindingStatus.VERIFIED ? 'verified' : 'resolved'} while ${result.pending} required corrective action(s) are still open`,
          reason: result.blocked,
          pending: result.pending,
        })
      }
      return
    }
    response.json({ finding: auditFindingView(result.finding) })
  })
  app.post('/api/processes/:processId/audits/:auditId/findings/:findingId/status', authMiddleware, userWriteGuard, changeAuditFindingStatusHandler)
  app.post('/api/audits/:auditId/findings/:findingId/status', authMiddleware, userWriteGuard, withAuditProcessParam(changeAuditFindingStatusHandler))

  const deleteAuditFindingHandler = asyncHandler(async (request, response) => {
    const parsedIds = z.object({ processId: idReference, auditId: idReference, findingId: idReference }).safeParse({
      processId: String(request.params.processId),
      auditId: String(request.params.auditId),
      findingId: String(request.params.findingId),
    })
    if (!parsedIds.success) {
      response.status(400).json({ error: 'Invalid finding id' })
      return
    }
    const process = await findAccessibleProcess(request, parsedIds.data.processId)
    if (!process) {
      response.status(404).json({ error: 'Process not found' })
      return
    }
    const audit = await db.audit.findUnique({ where: { id: parsedIds.data.auditId }, select: { id: true, processId: true, status: true } })
    if (!audit || audit.processId !== process.id) {
      response.status(404).json({ error: 'Audit not found' })
      return
    }
    const existing = await db.auditFinding.findUnique({ where: { id: parsedIds.data.findingId }, select: { id: true, title: true, auditId: true, itemId: true, type: true } })
    if (!existing || existing.auditId !== audit.id) {
      response.status(404).json({ error: 'Finding not found' })
      return
    }
    if (isTerminalAuditStatus(audit.status)) {
      response.status(409).json({ error: 'This audit is closed; no further changes are allowed' })
      return
    }
    // Un hallazgo verificado no se borra: la verificación es el veredicto final del seguimiento.
    const verified = await db.auditFinding.findUnique({ where: { id: existing.id }, select: { status: true } })
    if (verified?.status === AuditFindingStatus.VERIFIED) {
      response.status(409).json({ error: 'A verified finding cannot be deleted' })
      return
    }
    // Un hallazgo con acciones correctivas tampoco se borra: la trazabilidad del seguimiento
    // (acciones y su progreso) sobrevive al hallazgo, que además es Restrict en el esquema.
    const action = await db.auditCorrectiveAction.findFirst({ where: { findingId: existing.id }, select: { id: true } })
    if (action) {
      response.status(409).json({ error: 'The finding has corrective actions; resolve or cancel it instead' })
      return
    }
    const actor = auditActorOf(request)
    type DeleteFindingResult = false | true | { blocked: 'NON_CONFORMITY_FINDING_REQUIRED' | 'FINDING_LINKED_TO_ACTIVITY' }
    const deleted = await db.$transaction(async (tx): Promise<DeleteFindingResult> => {
      const locked = await lockAuditForWrite(tx, audit.id)
      if (!locked) return false
      if (existing.type === 'NONCONFORMITY' && existing.itemId) {
        const linkedItem = await tx.auditChecklistItem.findFirst({
          where: { id: existing.itemId, result: 'NON_CONFORM', checklist: { auditId: audit.id } },
          select: { id: true },
        })
        if (linkedItem) {
          const siblingFindings = await tx.auditFinding.findMany({
            where: { auditId: audit.id, type: 'NONCONFORMITY' },
            select: { id: true, itemId: true },
          })
          const remaining = siblingFindings.filter((finding) => finding.itemId === existing.itemId && finding.id !== existing.id)
          if (remaining.length === 0) return { blocked: 'NON_CONFORMITY_FINDING_REQUIRED' }
        }
      }
      const activityLink = await tx.auditPlanActivityFinding.findFirst({
        where: { findingId: existing.id },
        select: { id: true },
      })
      if (activityLink) return { blocked: 'FINDING_LINKED_TO_ACTIVITY' }
      // Las evidencias ancladas al hallazgo sobreviven con findingId en null (SET NULL en el
      // esquema): la evidencia documental no se pierde al retirar el hallazgo.
      await tx.auditEvidence.updateMany({ where: { findingId: existing.id }, data: { findingId: null } })
      await tx.auditEvidenceFile.updateMany({ where: { findingId: existing.id }, data: { findingId: null } })
      await tx.auditFinding.delete({ where: { id: existing.id } })
      await auditEventWrite(tx, {
        auditId: audit.id,
        eventType: 'FINDING_DELETED',
        summary: `Hallazgo «${existing.title}» eliminado`,
        actor,
        metadata: { findingId: existing.id },
      })
      await evaluateAuditPlanCompletion(tx, audit.id, actor)
      return true
    })
    if (!deleted) {
      response.status(409).json({ error: 'This audit is closed; no further changes are allowed' })
      return
    }
    if (typeof deleted === 'object' && deleted !== null && 'blocked' in deleted) {
      if (deleted.blocked === 'FINDING_LINKED_TO_ACTIVITY') {
        response.status(409).json({ error: 'A finding linked to an audit activity cannot be deleted', reason: deleted.blocked })
        return
      }
      response.status(409).json({ error: 'The last valid nonconformity finding for a NON_CONFORM checklist item cannot be deleted', reason: deleted.blocked })
      return
    }
    response.status(204).send()
  })
  app.delete('/api/processes/:processId/audits/:auditId/findings/:findingId', authMiddleware, userWriteGuard, deleteAuditFindingHandler)
  app.delete('/api/audits/:auditId/findings/:findingId', authMiddleware, userWriteGuard, withAuditProcessParam(deleteAuditFindingHandler))

  const listAuditEvidencesHandler = asyncHandler(async (request, response) => {
    const parsedIds = z.object({ processId: idReference, auditId: idReference }).safeParse({
      processId: String(request.params.processId),
      auditId: String(request.params.auditId),
    })
    if (!parsedIds.success) {
      response.status(400).json({ error: 'Invalid audit id' })
      return
    }
    const audit = await findAccessibleAudit(request, parsedIds.data.processId, parsedIds.data.auditId)
    if (!audit) {
      response.status(404).json({ error: 'Audit not found' })
      return
    }
    const evidences = await db.auditEvidence.findMany({
      where: { auditId: audit.id },
      orderBy: [{ createdAt: 'asc' }],
    })
    response.json({ evidences: evidences.map(auditEvidenceView) })
  })
  app.get('/api/processes/:processId/audits/:auditId/evidences', authMiddleware, listAuditEvidencesHandler)
  app.get('/api/audits/:auditId/evidences', authMiddleware, withAuditProcessParam(listAuditEvidencesHandler))

  const createAuditEvidenceHandler = asyncHandler(async (request, response) => {
    const parsedIds = z.object({ processId: idReference, auditId: idReference }).safeParse({
      processId: String(request.params.processId),
      auditId: String(request.params.auditId),
    })
    if (!parsedIds.success) {
      response.status(400).json({ error: 'Invalid audit id' })
      return
    }
    const parsed = auditEvidenceCreateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid evidence data', details: parsed.error.issues })
      return
    }
    const process = await findAccessibleProcess(request, parsedIds.data.processId)
    if (!process) {
      response.status(404).json({ error: 'Process not found' })
      return
    }
    const existing = await db.audit.findUnique({ where: { id: parsedIds.data.auditId }, select: { id: true, processId: true, status: true } })
    if (!existing || existing.processId !== process.id) {
      response.status(404).json({ error: 'Audit not found' })
      return
    }
    if (isTerminalAuditStatus(existing.status)) {
      response.status(409).json({ error: 'This audit is closed; no further changes are allowed' })
      return
    }
    // El hallazgo de destino, si viene, debe pertenecer exactamente a esta auditoría: no se
    // admiten referencias cruzadas entre empresas o auditorías (404 sin filtrar existencia).
    if (parsed.data.findingId) {
      const finding = await db.auditFinding.findFirst({
        where: { id: parsed.data.findingId, auditId: existing.id },
        select: { id: true },
      })
      if (!finding) {
        response.status(404).json({ error: 'Finding not found' })
        return
      }
    }
    let linkedAction: { id: string; findingId: string; status: AuditCorrectiveActionStatus } | null = null
    if (parsed.data.actionId) {
      linkedAction = await db.auditCorrectiveAction.findFirst({ where: { id: parsed.data.actionId, finding: { auditId: existing.id } }, select: { id: true, findingId: true, status: true } })
      if (!linkedAction) { response.status(404).json({ error: 'Corrective action not found' }); return }
      if (linkedAction.status === AuditCorrectiveActionStatus.COMPLETED || linkedAction.status === AuditCorrectiveActionStatus.CANCELLED) { response.status(409).json({ error: 'A terminal corrective action cannot receive evidence' }); return }
      if (parsed.data.findingId && parsed.data.findingId !== linkedAction.findingId) { response.status(400).json({ error: 'The evidence finding and corrective action must belong to the same finding' }); return }
    }
    const actor = auditActorOf(request)
    const evidence = await db.$transaction(async (tx) => {
      const locked = await lockAuditForWrite(tx, existing.id)
      if (!locked) return null
      if (linkedAction) {
        const lockedAction = await tx.auditCorrectiveAction.findUnique({ where: { id: linkedAction.id }, select: { id: true, findingId: true, status: true } })
        if (!lockedAction || lockedAction.findingId !== linkedAction.findingId || lockedAction.status === AuditCorrectiveActionStatus.COMPLETED || lockedAction.status === AuditCorrectiveActionStatus.CANCELLED) return null
      }
      const created = await tx.auditEvidence.create({
        data: {
          auditId: existing.id,
          findingId: parsed.data.findingId || null,
          actionId: parsed.data.actionId || null,
          name: parsed.data.name,
          description: parsed.data.description,
          url: parsed.data.url,
        },
      })
      await auditEventWrite(tx, {
        auditId: existing.id,
        eventType: 'EVIDENCE_CREATED',
        summary: `Evidencia «${created.name}» registrada`,
        actor,
        changes: auditEvidenceAuditChanges(null, created),
        metadata: { evidenceId: created.id, ...(created.findingId ? { findingId: created.findingId } : {}), ...(created.actionId ? { actionId: created.actionId } : {}) },
      })
      return created
    })
    if (!evidence) {
      response.status(409).json({ error: 'This audit is closed; no further changes are allowed' })
      return
    }
    response.status(201).json({ evidence: auditEvidenceView(evidence) })
  })
  app.post('/api/processes/:processId/audits/:auditId/evidences', authMiddleware, userWriteGuard, createAuditEvidenceHandler)
  app.post('/api/audits/:auditId/evidences', authMiddleware, userWriteGuard, withAuditProcessParam(createAuditEvidenceHandler))

  const updateAuditEvidenceHandler = asyncHandler(async (request, response) => {
    const parsedIds = z.object({ processId: idReference, auditId: idReference, evidenceId: idReference }).safeParse({
      processId: String(request.params.processId),
      auditId: String(request.params.auditId),
      evidenceId: String(request.params.evidenceId),
    })
    if (!parsedIds.success) {
      response.status(400).json({ error: 'Invalid evidence id' })
      return
    }
    const parsed = auditEvidenceUpdateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid evidence data', details: parsed.error.issues })
      return
    }
    const process = await findAccessibleProcess(request, parsedIds.data.processId)
    if (!process) {
      response.status(404).json({ error: 'Process not found' })
      return
    }
    const audit = await db.audit.findUnique({ where: { id: parsedIds.data.auditId }, select: { id: true, processId: true, status: true } })
    if (!audit || audit.processId !== process.id) {
      response.status(404).json({ error: 'Audit not found' })
      return
    }
    const existing = await db.auditEvidence.findUnique({ where: { id: parsedIds.data.evidenceId } })
    if (!existing || existing.auditId !== audit.id) {
      response.status(404).json({ error: 'Evidence not found' })
      return
    }
    const efficacyEvidenceLink = await db.auditEfficacyEvaluationEvidence?.findFirst({ where: { evidenceId: existing.id }, select: { id: true } })
    if (efficacyEvidenceLink) {
      response.status(409).json({ error: 'Evidence linked to an efficacy evaluation cannot be modified', reason: 'EVIDENCE_LINKED_TO_EFFICACY_EVALUATION' })
      return
    }
    if (isTerminalAuditStatus(audit.status)) {
      response.status(409).json({ error: 'This audit is closed; no further changes are allowed' })
      return
    }
    const data: Prisma.AuditEvidenceUncheckedUpdateInput = {}
    if (parsed.data.name !== undefined) data.name = parsed.data.name
    if (parsed.data.description !== undefined) data.description = parsed.data.description
    if (parsed.data.url !== undefined) data.url = parsed.data.url
    if (parsed.data.findingId !== undefined) {
      if (parsed.data.findingId) {
        const finding = await db.auditFinding.findFirst({
          where: { id: parsed.data.findingId, auditId: audit.id },
          select: { id: true },
        })
        if (!finding) {
          response.status(404).json({ error: 'Finding not found' })
          return
        }
        data.findingId = parsed.data.findingId
      } else {
        data.findingId = null
      }
    }
    if (parsed.data.actionId !== undefined) {
      if (parsed.data.actionId) {
        const action = await db.auditCorrectiveAction.findFirst({ where: { id: parsed.data.actionId, finding: { auditId: audit.id } }, select: { id: true, findingId: true, status: true } })
        if (!action) { response.status(404).json({ error: 'Corrective action not found' }); return }
        if (action.status === AuditCorrectiveActionStatus.COMPLETED || action.status === AuditCorrectiveActionStatus.CANCELLED) { response.status(409).json({ error: 'A terminal corrective action cannot receive evidence' }); return }
        const nextFindingId = parsed.data.findingId !== undefined ? parsed.data.findingId : existing.findingId
        if (nextFindingId && nextFindingId !== action.findingId) { response.status(400).json({ error: 'The evidence finding and corrective action must belong to the same finding' }); return }
      } else if (existing.actionId) {
        const action = await db.auditCorrectiveAction.findUnique({ where: { id: existing.actionId }, select: { status: true } })
        if (action?.status === AuditCorrectiveActionStatus.COMPLETED || action?.status === AuditCorrectiveActionStatus.CANCELLED) { response.status(409).json({ error: 'Evidence linked to a terminal corrective action cannot be detached' }); return }
      }
      data.actionId = parsed.data.actionId || null
    }
    const changes = auditEvidenceAuditChanges(existing, {
      ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
      ...(parsed.data.description !== undefined ? { description: parsed.data.description } : {}),
      ...(parsed.data.url !== undefined ? { url: parsed.data.url } : {}),
      ...(parsed.data.findingId !== undefined ? { findingId: parsed.data.findingId } : {}),
      ...(parsed.data.actionId !== undefined ? { actionId: parsed.data.actionId } : {}),
    })
    if (changes.length === 0) {
      response.json({ evidence: auditEvidenceView(existing) })
      return
    }
    const actor = auditActorOf(request)
    const evidence = await db.$transaction(async (tx) => {
      const locked = await lockAuditForWrite(tx, audit.id)
      if (!locked) return null
      if (data.actionId) {
        const linkedAction = await tx.auditCorrectiveAction.findUnique({ where: { id: String(data.actionId) }, select: { status: true } })
        if (!linkedAction || linkedAction.status === AuditCorrectiveActionStatus.COMPLETED || linkedAction.status === AuditCorrectiveActionStatus.CANCELLED) return null
      }
      const updated = await tx.auditEvidence.update({ where: { id: existing.id }, data })
      await auditEventWrite(tx, {
        auditId: audit.id,
        eventType: 'EVIDENCE_UPDATED',
        summary: `Evidencia «${updated.name}» actualizada`,
        actor,
        changes,
        metadata: { evidenceId: updated.id, ...(updated.findingId ? { findingId: updated.findingId } : {}), ...(updated.actionId ? { actionId: updated.actionId } : {}) },
      })
      return updated
    })
    if (!evidence) {
      response.status(409).json({ error: 'This audit is closed; no further changes are allowed' })
      return
    }
    response.json({ evidence: auditEvidenceView(evidence) })
  })
  app.patch('/api/processes/:processId/audits/:auditId/evidences/:evidenceId', authMiddleware, userWriteGuard, updateAuditEvidenceHandler)
  app.patch('/api/audits/:auditId/evidences/:evidenceId', authMiddleware, userWriteGuard, withAuditProcessParam(updateAuditEvidenceHandler))

  const deleteAuditEvidenceHandler = asyncHandler(async (request, response) => {
    const parsedIds = z.object({ processId: idReference, auditId: idReference, evidenceId: idReference }).safeParse({
      processId: String(request.params.processId),
      auditId: String(request.params.auditId),
      evidenceId: String(request.params.evidenceId),
    })
    if (!parsedIds.success) {
      response.status(400).json({ error: 'Invalid evidence id' })
      return
    }
    const process = await findAccessibleProcess(request, parsedIds.data.processId)
    if (!process) {
      response.status(404).json({ error: 'Process not found' })
      return
    }
    const audit = await db.audit.findUnique({ where: { id: parsedIds.data.auditId }, select: { id: true, processId: true, status: true } })
    if (!audit || audit.processId !== process.id) {
      response.status(404).json({ error: 'Audit not found' })
      return
    }
    const existing = await db.auditEvidence.findUnique({ where: { id: parsedIds.data.evidenceId } })
    if (!existing || existing.auditId !== audit.id) {
      response.status(404).json({ error: 'Evidence not found' })
      return
    }
    if (isTerminalAuditStatus(audit.status)) {
      response.status(409).json({ error: 'This audit is closed; no further changes are allowed' })
      return
    }
    const actor = auditActorOf(request)
    type DeleteAuditEvidenceResult = false | true | { blocked: 'EVIDENCE_LINKED_TO_ACTIVITY' | 'EVIDENCE_LINKED_TO_TERMINAL_ACTION' | 'EVIDENCE_LINKED_TO_EFFICACY_EVALUATION' }
    const deleted = await db.$transaction(async (tx): Promise<DeleteAuditEvidenceResult> => {
      const locked = await lockAuditForWrite(tx, audit.id)
      if (!locked) return false
      const activityLink = await tx.auditPlanActivityEvidence.findFirst({
        where: { evidenceId: existing.id },
        select: { id: true },
      })
      if (activityLink) return { blocked: 'EVIDENCE_LINKED_TO_ACTIVITY' }
      const efficacyLink = await tx.auditEfficacyEvaluationEvidence?.findFirst({ where: { evidenceId: existing.id }, select: { id: true } })
      if (efficacyLink) return { blocked: 'EVIDENCE_LINKED_TO_EFFICACY_EVALUATION' }
      if (existing.actionId) {
        const action = await tx.auditCorrectiveAction.findUnique({ where: { id: existing.actionId }, select: { status: true } })
        if (action?.status === AuditCorrectiveActionStatus.COMPLETED || action?.status === AuditCorrectiveActionStatus.CANCELLED) return { blocked: 'EVIDENCE_LINKED_TO_TERMINAL_ACTION' }
      }
      await tx.auditEvidence.delete({ where: { id: existing.id } })
      await auditEventWrite(tx, {
        auditId: audit.id,
        eventType: 'EVIDENCE_DELETED',
        summary: `Evidencia «${existing.name}» eliminada`,
        actor,
        changes: auditEvidenceAuditChanges(existing, {}),
         metadata: { evidenceId: existing.id, ...(existing.findingId ? { findingId: existing.findingId } : {}), ...(existing.actionId ? { actionId: existing.actionId } : {}) },
      })
      return true
    })
    if (!deleted) {
      response.status(409).json({ error: 'This audit is closed; no further changes are allowed' })
      return
    }
    if (typeof deleted === 'object' && deleted.blocked === 'EVIDENCE_LINKED_TO_ACTIVITY') {
      response.status(409).json({ error: 'Evidence linked to an audit activity cannot be deleted', reason: deleted.blocked })
      return
    }
    if (typeof deleted === 'object' && deleted.blocked === 'EVIDENCE_LINKED_TO_TERMINAL_ACTION') {
      response.status(409).json({ error: 'Evidence linked to a terminal corrective action cannot be deleted', reason: deleted.blocked })
      return
    }
    if (typeof deleted === 'object' && deleted.blocked === 'EVIDENCE_LINKED_TO_EFFICACY_EVALUATION') {
      response.status(409).json({ error: 'Evidence linked to an efficacy evaluation cannot be deleted', reason: deleted.blocked })
      return
    }
    response.status(204).send()
  })
  app.delete('/api/processes/:processId/audits/:auditId/evidences/:evidenceId', authMiddleware, userWriteGuard, deleteAuditEvidenceHandler)
  app.delete('/api/audits/:auditId/evidences/:evidenceId', authMiddleware, userWriteGuard, withAuditProcessParam(deleteAuditEvidenceHandler))

  // ---- Aseguramiento de Calidad: rutas top-level ----
  // Listado transversal de auditorías de la empresa con indicadores server-side (hallazgos,
  // acciones y checklist) para el panel de Calidad. El scope de empresa es el mismo que en el
  // resto de rutas top-level: scopeForCompany para usuarios de empresa, sin filtro para SUPERUSER.
  app.get('/api/audits', authMiddleware, asyncHandler(async (request, response) => {
    const parsed = auditQuerySchema.safeParse(request.query)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid audit filters', details: parsed.error.issues })
      return
    }
    const { status, search, processId } = parsed.data
    const where: Prisma.AuditWhereInput = {
      process: {
        company: scopeForCompany(request),
        ...(processId ? { id: processId } : {}),
      },
      ...(status ? { status } : {}),
      ...(search ? {
        OR: [
          { code: { contains: search, mode: 'insensitive' } },
          { title: { contains: search, mode: 'insensitive' } },
        ],
      } : {}),
    }
    const audits = await db.audit.findMany({
      where,
      include: {
        ...auditInclude,
        checklists: { include: checklistInclude },
        findings: {
          include: { actions: { select: { status: true, required: true } } },
        },
      },
      orderBy: [{ code: 'asc' }, { createdAt: 'desc' }],
    })
    response.json({
      audits: audits.map((audit) => {
        const allItems = audit.checklists.flatMap((checklist) => checklist.items)
        const requiredPending = allItems.filter((item) => item.required && item.result === 'PENDING').length
        const openFindings = audit.findings.filter((finding) => finding.status !== 'VERIFIED').length
        const openActions = audit.findings.flatMap((finding) => finding.actions).filter((action) => action.required && !['COMPLETED', 'CANCELLED'].includes(action.status)).length
        return {
          ...auditView(audit as unknown as AuditWithInclude),
          indicators: {
            findings: audit.findings.length,
            openFindings,
            checklistTotal: allItems.length,
            checklistRequiredPending: requiredPending,
            openRequiredActions: openActions,
          },
        }
  }),
})

  }))

  // Detalle completo de una auditoría (checklists, hallazgos con acciones, evidencias en disco y
  // relaciones) para la vista de seguimiento sin ir y volver a la lista.
  app.get('/api/audits/:auditId', authMiddleware, asyncHandler(async (request, response) => {
    const audit = await findCompanyAudit(request, String(request.params.auditId))
    if (!audit) {
      response.status(404).json({ error: 'Audit not found' })
      return
    }
    const full = await db.audit.findUnique({ where: { id: audit.id }, include: auditDetailInclude })
    if (!full) {
      response.status(404).json({ error: 'Audit not found' })
      return
    }
    response.json({ audit: auditDetailView(full) })
  }))

  // Sustituye el conjunto de procesos y procedimientos relacionados con la auditoría. El proceso
  // principal no se toca (sigue siendo el ancla del código y del tenant); los demás se validan
  // contra la empresa y se registran en el historial.
  app.put('/api/audits/:auditId/relations', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const parsed = auditRelationsUpdateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid relations data', details: parsed.error.issues })
      return
    }
    const audit = await findCompanyAudit(request, String(request.params.auditId))
    if (!audit) {
      response.status(404).json({ error: 'Audit not found' })
      return
    }
    if (isTerminalAuditStatus(audit.status)) {
      response.status(409).json({ error: 'This audit is closed; no further changes are allowed' })
      return
    }
    const companyId = audit.process.companyId
    const relations = await validateAuditRelations(companyId, audit.processId, parsed.data)
    if (!relations.ok) {
      response.status(relations.status).json({ error: relations.error })
      return
    }
    const actor = auditActorOf(request)
    const result = await db.$transaction(async (tx) => {
      const locked = await lockAuditForWrite(tx, audit.id)
      if (!locked) return null
      const sync = await syncAuditRelations(tx, audit.id, relations.processIds, relations.procedureIds)
      if (sync.changed) {
        await auditEventWrite(tx, {
          auditId: audit.id,
          eventType: 'AUDIT_RELATIONS_UPDATED',
          summary: 'Relaciones de procesos y procedimientos actualizadas',
          actor,
          metadata: {
            addedProcessIds: sync.addedProcessIds,
            removedProcessIds: sync.removedProcessIds,
            addedProcedureIds: sync.addedProcedureIds,
            removedProcedureIds: sync.removedProcedureIds,
          },
        })
      }
      const full = await tx.audit.findUnique({ where: { id: audit.id }, include: auditRelationsInclude })
      return full
    })
    if (!result) {
      response.status(409).json({ error: 'This audit is closed; no further changes are allowed' })
      return
    }
    response.json({ relations: auditRelationsView(result as unknown as AuditWithRelations) })
  }))

  // ---- Listas de verificación ----
  app.post('/api/audits/:auditId/checklists/generate', authMiddleware, userWriteGuard, aiAnalysisLimiter, asyncHandler(async (request, response) => {
    const auditId = idReference.safeParse(String(request.params.auditId))
    if (!auditId.success) {
      response.status(400).json({ error: 'Invalid audit id' })
      return
    }
    const parsed = auditChecklistAIGenerationRequestSchema.safeParse(request.body ?? {})
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid checklist generation data', details: parsed.error.issues })
      return
    }
    const audit = await findCompanyAudit(request, auditId.data)
    if (!audit) {
      response.status(404).json({ error: 'Audit not found' })
      return
    }
    try {
      let activity: AuditChecklistContextActivity | undefined
      if (parsed.data.activityId) {
        const resolved = await resolveAuditChecklistActivity(audit, parsed.data.activityId, parsed.data.dimension ?? null)
        if (!resolved.ok) {
          response.status(resolved.status).json({ error: resolved.error })
          return
        }
        activity = resolved.context
      }
      const context = await buildAuditChecklistContext(audit, parsed.data.maxQuestions ?? 12, activity)
      const result = await aiService.generateAuditChecklist(context)
      response.json(result)
    } catch (error) {
      if (error instanceof AIServiceError) {
        if (error.code === 'NOT_CONFIGURED') {
          response.status(503).json({ error: 'Checky is not configured' })
          return
        }
        if (error.code === 'CONTEXT_TOO_LARGE') {
          response.status(413).json({ error: 'The audit documentation is too large to analyze at once' })
          return
        }
        if (error.code === 'PROVIDER_QUOTA') {
          response.status(503).json({ error: 'Checky no tiene créditos disponibles para generar propuestas' })
          return
        }
        if (error.code === 'INVALID_RESPONSE') {
          response.status(502).json({ error: 'Checky returned invalid checklist proposals' })
          return
        }
        response.status(502).json({ error: 'Checky is temporarily unavailable' })
        return
      }
      throw error
    }
  }))

  // ---- Checky: propuestas aisladas para un hallazgo ----
  const checkySuggestionAuditAndFinding = async (request: Request, auditId: string, findingId: string) => {
    const audit = await findCompanyAudit(request, auditId)
    if (!audit) return null
    const finding = await db.auditFinding.findFirst({ where: { id: findingId, auditId: audit.id }, select: { id: true, title: true, description: true, type: true, severity: true, status: true } })
    return finding ? { audit, finding } : null
  }

  app.post('/api/audits/:auditId/findings/:findingId/checky/suggestions', authMiddleware, userWriteGuard, aiAnalysisLimiter, asyncHandler(async (request, response) => {
    const parsedIds = z.object({ auditId: idReference, findingId: idReference }).safeParse({ auditId: String(request.params.auditId), findingId: String(request.params.findingId) })
    if (!parsedIds.success) { response.status(400).json({ error: 'Invalid finding id' }); return }
    const parsed = auditCheckySuggestionRequestSchema.safeParse(request.body ?? {})
    if (!parsed.success) { response.status(400).json({ error: 'Invalid Checky suggestion request', details: parsed.error.issues }); return }
    const target = await checkySuggestionAuditAndFinding(request, parsedIds.data.auditId, parsedIds.data.findingId)
    if (!target) { response.status(404).json({ error: 'Finding not found' }); return }
    if (isTerminalAuditStatus(target.audit.status) || target.finding.status === AuditFindingStatus.VERIFIED) {
      response.status(409).json({ error: 'A verified or closed finding cannot receive Checky suggestions' }); return
    }
    const [evidence, analyses, actions] = await Promise.all([
      db.auditEvidence.findMany({ where: { auditId: target.audit.id, findingId: target.finding.id }, select: { id: true, name: true, description: true }, orderBy: { createdAt: 'asc' } }),
      db.auditRootCauseAnalysis.findMany({ where: { findingId: target.finding.id }, include: { causes: { select: { id: true, status: true, description: true, supportingEvidence: true }, orderBy: { position: 'asc' } } }, orderBy: { createdAt: 'asc' } }),
      db.auditCorrectiveAction.findMany({ where: { findingId: target.finding.id }, select: { title: true, description: true, objective: true, implementationPlan: true, status: true }, orderBy: { createdAt: 'asc' } }),
    ])
    const draftAnalyses = analyses.filter((analysis) => analysis.status === AuditRootCauseAnalysisStatus.DRAFT)
    if (parsed.data.analysisId && !draftAnalyses.some((analysis) => analysis.id === parsed.data.analysisId)) {
      response.status(400).json({ error: 'The selected root cause analysis must belong to this finding and remain in DRAFT' }); return
    }
    const context: AuditCheckySuggestionContext = {
      audit: { title: target.audit.title, scope: target.audit.scope, objectives: target.audit.objectives, criteria: target.audit.criteria },
      finding: target.finding,
      evidence,
      analyses: analyses.map((analysis) => ({ id: analysis.id, methodology: analysis.methodology, status: analysis.status, problemDescription: analysis.problemDescription, causes: analysis.causes.map((cause) => ({ id: cause.id, status: cause.status, description: cause.description, supportingEvidence: cause.supportingEvidence })) })),
      actions,
      kinds: parsed.data.kinds,
    }
    let result
    try {
      result = await aiService.suggestAuditFindingFollowUp(context)
    } catch (error) {
      if (error instanceof AIServiceError) {
        if (error.code === 'NOT_CONFIGURED') { response.status(503).json({ error: 'Checky is not configured' }); return }
        if (error.code === 'CONTEXT_TOO_LARGE') { response.status(413).json({ error: 'The finding context is too large to analyze at once' }); return }
        if (error.code === 'PROVIDER_QUOTA') { response.status(503).json({ error: 'Checky no tiene créditos disponibles para generar propuestas' }); return }
        response.status(502).json({ error: 'Checky returned invalid finding proposals' }); return
      }
      throw error
    }
    const evidenceIds = new Set(evidence.map((item) => item.id))
    const analysisIds = new Set(draftAnalyses.map((analysis) => analysis.id))
    const prepared: Array<{ payload: z.infer<typeof auditCheckySuggestionPayloadSchema>; evidenceIds: string[]; dedupeKey: string }> = []
    for (const proposal of result.suggestions) {
      const payload = auditCheckySuggestionPayloadSchema.safeParse(proposal.payload)
      if (!payload.success || payload.data.kind !== proposal.kind) { response.status(502).json({ error: 'Checky returned invalid finding proposals' }); return }
      if (payload.data.kind === 'ROOT_CAUSE' && (!analysisIds.has(payload.data.analysisId) || (parsed.data.analysisId && payload.data.analysisId !== parsed.data.analysisId))) { response.status(502).json({ error: 'Checky returned a root cause for an invalid analysis' }); return }
      if (proposal.evidenceIds.some((id) => !evidenceIds.has(id))) { response.status(502).json({ error: 'Checky returned evidence outside this finding' }); return }
      prepared.push({ payload: payload.data, evidenceIds: [...new Set(proposal.evidenceIds)], dedupeKey: auditCheckySuggestionDedupeKey(target.audit.id, target.finding.id, payload.data, proposal.evidenceIds) })
    }
    const persisted = await db.$transaction(async (tx) => {
      const records = []
      for (const item of prepared) {
        const existing = await tx.auditCheckySuggestion.findUnique({ where: { auditId_dedupeKey: { auditId: target.audit.id, dedupeKey: item.dedupeKey } }, include: auditCheckySuggestionInclude })
        if (existing) { records.push(existing); continue }
        const created = await tx.auditCheckySuggestion.create({
          data: { auditId: target.audit.id, findingId: target.finding.id, requestedById: request.user!.id, kind: item.payload.kind, originalPayload: item.payload, editablePayload: item.payload, evidenceIds: item.evidenceIds, dedupeKey: item.dedupeKey },
          include: auditCheckySuggestionInclude,
        })
        await auditEventWrite(tx, { auditId: target.audit.id, eventType: AuditEventType.CHECKY_SUGGESTION_CREATED, summary: `Propuesta de Checky creada para «${target.finding.title}»`, actor: auditActorOf(request), metadata: { findingId: target.finding.id, suggestionId: created.id, kind: created.kind, evidenceIds: created.evidenceIds } })
        records.push(created)
      }
      return records
    })
    response.status(201).json({ suggestions: persisted.map(auditCheckySuggestionView), missingInformation: result.missingInformation })
  }))

  app.get('/api/audits/:auditId/findings/:findingId/checky/suggestions', authMiddleware, asyncHandler(async (request, response) => {
    const parsedIds = z.object({ auditId: idReference, findingId: idReference }).safeParse({ auditId: String(request.params.auditId), findingId: String(request.params.findingId) })
    if (!parsedIds.success) { response.status(400).json({ error: 'Invalid finding id' }); return }
    const target = await checkySuggestionAuditAndFinding(request, parsedIds.data.auditId, parsedIds.data.findingId)
    if (!target) { response.status(404).json({ error: 'Finding not found' }); return }
    const suggestions = await db.auditCheckySuggestion.findMany({ where: { auditId: target.audit.id, findingId: target.finding.id }, include: auditCheckySuggestionInclude, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] })
    response.json({ suggestions: suggestions.map(auditCheckySuggestionView) })
  }))

  app.patch('/api/audit-checky-suggestions/:suggestionId', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const parsed = auditCheckySuggestionUpdateSchema.safeParse(request.body)
    if (!parsed.success) { response.status(400).json({ error: 'Invalid Checky suggestion data', details: parsed.error.issues }); return }
    const existing = await db.auditCheckySuggestion.findUnique({ where: { id: String(request.params.suggestionId) }, include: { ...auditCheckySuggestionInclude, audit: { include: { process: { select: { companyId: true } } } }, finding: { select: { id: true, title: true, status: true } } } })
    if (!existing || !canAccessCompany(request, { id: existing.audit.process.companyId })) { response.status(404).json({ error: 'Checky suggestion not found' }); return }
    if (existing.status !== CheckySuggestionStatus.PENDING) { response.status(409).json({ error: 'This Checky suggestion was already decided' }); return }
    if (parsed.data.editablePayload.kind !== existing.kind) { response.status(400).json({ error: 'The editable payload kind cannot change' }); return }
    if (parsed.data.editablePayload.kind === 'ROOT_CAUSE') {
      const analysis = await db.auditRootCauseAnalysis.findFirst({ where: { id: parsed.data.editablePayload.analysisId, findingId: existing.findingId, status: AuditRootCauseAnalysisStatus.DRAFT }, select: { id: true } })
      if (!analysis) { response.status(400).json({ error: 'The selected root cause analysis must remain a DRAFT for this finding' }); return }
    }
    const updated = await db.$transaction(async (tx) => {
      const changed = await tx.auditCheckySuggestion.updateMany({ where: { id: existing.id, status: CheckySuggestionStatus.PENDING }, data: { editablePayload: parsed.data.editablePayload as Prisma.InputJsonValue } })
      if (changed.count !== 1) return null
      await auditEventWrite(tx, { auditId: existing.auditId, eventType: AuditEventType.CHECKY_SUGGESTION_UPDATED, summary: `Propuesta de Checky actualizada para «${existing.finding.title}»`, actor: auditActorOf(request), metadata: { findingId: existing.findingId, suggestionId: existing.id, kind: existing.kind } })
      return tx.auditCheckySuggestion.findUnique({ where: { id: existing.id }, include: auditCheckySuggestionInclude })
    })
    if (!updated) { response.status(409).json({ error: 'This Checky suggestion was already decided' }); return }
    response.json({ suggestion: auditCheckySuggestionView(updated) })
  }))

  app.post('/api/audit-checky-suggestions/:suggestionId/reject', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const parsed = auditCheckySuggestionRejectionSchema.safeParse(request.body ?? {})
    if (!parsed.success) { response.status(400).json({ error: 'Invalid Checky suggestion rejection', details: parsed.error.issues }); return }
    const existing = await db.auditCheckySuggestion.findUnique({ where: { id: String(request.params.suggestionId) }, include: { ...auditCheckySuggestionInclude, audit: { include: { process: { select: { companyId: true } } } }, finding: { select: { id: true, title: true } } } })
    if (!existing || !canAccessCompany(request, { id: existing.audit.process.companyId })) { response.status(404).json({ error: 'Checky suggestion not found' }); return }
    if (existing.status !== CheckySuggestionStatus.PENDING) { response.status(409).json({ error: 'This Checky suggestion was already decided' }); return }
    const rejected = await db.$transaction(async (tx) => {
      const changed = await tx.auditCheckySuggestion.updateMany({ where: { id: existing.id, status: CheckySuggestionStatus.PENDING }, data: { status: CheckySuggestionStatus.REJECTED, decisionNote: parsed.data.decisionNote ?? null, decidedAt: new Date() } })
      if (changed.count !== 1) return null
      await auditEventWrite(tx, { auditId: existing.auditId, eventType: AuditEventType.CHECKY_SUGGESTION_REJECTED, summary: `Propuesta de Checky rechazada para «${existing.finding.title}»`, actor: auditActorOf(request), metadata: { findingId: existing.findingId, suggestionId: existing.id, kind: existing.kind } })
      return tx.auditCheckySuggestion.findUnique({ where: { id: existing.id }, include: auditCheckySuggestionInclude })
    })
    if (!rejected) { response.status(409).json({ error: 'This Checky suggestion was already decided' }); return }
    response.json({ suggestion: auditCheckySuggestionView(rejected) })
  }))

  app.post('/api/audit-checky-suggestions/:suggestionId/accept', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const parsed = auditCheckySuggestionAcceptanceSchema.safeParse(request.body ?? {})
    if (!parsed.success) { response.status(400).json({ error: 'Invalid Checky suggestion acceptance', details: parsed.error.issues }); return }
    try {
      const accepted = await db.$transaction(async (tx) => {
        const suggestion = await tx.auditCheckySuggestion.findUnique({ where: { id: String(request.params.suggestionId) }, include: { ...auditCheckySuggestionInclude, audit: { include: { process: { select: { companyId: true } } } }, finding: { select: { id: true, title: true, status: true } } } })
        if (!suggestion || !canAccessCompany(request, { id: suggestion.audit.process.companyId })) throw new AuditCheckySuggestionAcceptanceError(404, 'Checky suggestion not found')
        if (suggestion.status !== CheckySuggestionStatus.PENDING) throw new AuditCheckySuggestionAcceptanceError(409, 'This Checky suggestion was already decided')
        const lockedAudit = await lockAuditForWrite(tx, suggestion.auditId)
        const lockedFinding = await tx.auditFinding.findUnique({ where: { id: suggestion.findingId }, select: { id: true, auditId: true, title: true, status: true } })
        if (!lockedAudit || !lockedFinding || lockedFinding.auditId !== suggestion.auditId) throw new AuditCheckySuggestionAcceptanceError(409, 'This audit is closed; no further changes are allowed')
        if (lockedFinding.status === AuditFindingStatus.VERIFIED || isTerminalAuditStatus(lockedAudit.status)) throw new AuditCheckySuggestionAcceptanceError(409, 'A verified or closed finding cannot receive Checky changes')
        const payload = auditCheckySuggestionPayloadSchema.safeParse(suggestion.editablePayload)
        if (!payload.success) throw new AuditCheckySuggestionAcceptanceError(400, 'The editable proposal is invalid', { details: payload.error.issues })
        let rootCause: unknown = null
        let analysis: unknown = null
        let action: unknown = null
        if (payload.data.kind === 'ROOT_CAUSE_ANALYSIS') {
          analysis = await tx.auditRootCauseAnalysis.create({ data: { findingId: lockedFinding.id, methodology: payload.data.methodology, status: AuditRootCauseAnalysisStatus.DRAFT, origin: 'CHECKY', problemDescription: payload.data.problemDescription, responsibleId: payload.data.responsibleId, createdById: request.user!.id }, include: auditRootCauseAnalysisInclude })
        } else if (payload.data.kind === 'ROOT_CAUSE') {
          const parent = await tx.auditRootCauseAnalysis.findUnique({ where: { id: payload.data.analysisId }, select: { id: true, findingId: true, status: true, methodology: true } })
          if (!parent || parent.findingId !== lockedFinding.id || parent.status !== AuditRootCauseAnalysisStatus.DRAFT) throw new AuditCheckySuggestionAcceptanceError(409, 'The target root cause analysis is no longer a draft for this finding')
          if (parent.methodology === 'ISHIKAWA' && !payload.data.ishikawaCategory?.trim()) throw new AuditCheckySuggestionAcceptanceError(400, 'Ishikawa causes require a category')
          rootCause = await tx.auditRootCause.create({ data: { analysisId: parent.id, findingId: lockedFinding.id, description: payload.data.description, justification: payload.data.justification, supportingEvidence: payload.data.supportingEvidence, ishikawaCategory: payload.data.ishikawaCategory, position: payload.data.position, createdById: request.user!.id }, include: auditRootCauseInclude })
        } else {
          if (payload.data.responsibleId) await assertActiveAssignmentUser(tx, payload.data.responsibleId, suggestion.audit.process.companyId, 'Action responsible')
          const causes = payload.data.causeIds.length === 0 ? [] : await tx.auditRootCause.findMany({
            where: { id: { in: payload.data.causeIds }, findingId: lockedFinding.id, status: AuditRootCauseStatus.CONFIRMED, analysis: { status: AuditRootCauseAnalysisStatus.CONFIRMED } },
            select: { id: true, analysisId: true },
          })
          if (causes.length !== payload.data.causeIds.length) throw new AuditCheckySuggestionAcceptanceError(409, 'All proposed causes must be confirmed and belong to a confirmed analysis of this finding')
          const createdAction = await tx.auditCorrectiveAction.create({ data: { findingId: lockedFinding.id, title: payload.data.title, description: payload.data.description, objective: payload.data.objective, implementationPlan: payload.data.implementationPlan, resources: payload.data.resources, observations: payload.data.observations, responsibleId: payload.data.responsibleId, priority: payload.data.priority, required: payload.data.required, evidenceRequired: payload.data.evidenceRequired, workflowVersion: 1, dueDate: payload.data.dueDate ? calendarDateToUtc(payload.data.dueDate) : null, status: AuditCorrectiveActionStatus.OPEN }, include: auditActionInclude })
          await auditEventWrite(tx, { auditId: suggestion.auditId, eventType: AuditEventType.ACTION_CREATED, summary: `Acción correctiva «${createdAction.title}» creada desde Checky`, actor: auditActorOf(request), changes: [{ field: 'workflowVersion', label: 'Flujo integral', previousValue: null, newValue: String(createdAction.workflowVersion) }], metadata: { findingId: lockedFinding.id, actionId: createdAction.id, suggestionId: suggestion.id } })
          for (const criterion of payload.data.acceptanceCriteria) {
            const createdCriterion = await tx.auditActionAcceptanceCriterion.create({ data: { actionId: createdAction.id, type: criterion.type, description: criterion.description, expectedResult: criterion.expectedResult, required: criterion.required, isMet: false, observations: null, completedAt: null, completedById: null, createdById: request.user!.id }, include: { createdBy: { select: { id: true, name: true, isActive: true } }, completedBy: { select: { id: true, name: true, isActive: true } } } })
            await auditEventWrite(tx, { auditId: suggestion.auditId, eventType: AuditEventType.ACTION_UPDATED, summary: `Criterio de aceptación añadido a «${createdAction.title}» desde Checky`, actor: auditActorOf(request), changes: [{ field: 'acceptanceCriterion', label: 'Criterio de aceptación', previousValue: null, newValue: createdCriterion.description }], metadata: { findingId: lockedFinding.id, actionId: createdAction.id, criterionId: createdCriterion.id, criterionType: createdCriterion.type, suggestionId: suggestion.id } })
          }
          const now = new Date()
          for (const cause of causes) {
            const association = await tx.auditCorrectiveActionCause.create({ data: { findingId: lockedFinding.id, actionId: createdAction.id, causeId: cause.id, isActive: true, linkedAt: now, linkedById: request.user!.id }, include: auditCorrectiveActionCauseInclude })
            await auditEventWrite(tx, { auditId: suggestion.auditId, eventType: AuditEventType.CORRECTIVE_ACTION_CAUSE_LINKED, summary: `Causa raíz vinculada a «${createdAction.title}» desde Checky`, actor: auditActorOf(request), metadata: { findingId: lockedFinding.id, actionId: createdAction.id, causeId: cause.id, analysisId: cause.analysisId, associationId: association.id, suggestionId: suggestion.id } })
          }
           await syncCorrectiveActionTicket(tx, createdAction, auditActorOf(request)!, suggestion.audit.process.companyId)
           action = await tx.auditCorrectiveAction.findUnique({ where: { id: createdAction.id }, include: auditActionInclude })
        }
        const acceptedId = rootCause && typeof rootCause === 'object' && 'id' in rootCause ? String(rootCause.id) : analysis && typeof analysis === 'object' && 'id' in analysis ? String(analysis.id) : action && typeof action === 'object' && 'id' in action ? String(action.id) : null
        if (!acceptedId) throw new Error('Accepted Checky record could not be created')
        const decided = await tx.auditCheckySuggestion.updateMany({ where: { id: suggestion.id, status: CheckySuggestionStatus.PENDING }, data: { status: CheckySuggestionStatus.ACCEPTED, decidedAt: new Date(), ...(payload.data.kind === 'ROOT_CAUSE' ? { acceptedRootCauseId: acceptedId } : payload.data.kind === 'ROOT_CAUSE_ANALYSIS' ? { acceptedAnalysisId: acceptedId } : { acceptedActionId: acceptedId }) } })
        if (decided.count !== 1) throw new AuditCheckySuggestionAcceptanceError(409, 'This Checky suggestion was already decided')
        await auditEventWrite(tx, { auditId: suggestion.auditId, eventType: AuditEventType.CHECKY_SUGGESTION_ACCEPTED, summary: `Propuesta de Checky aceptada para «${lockedFinding.title}»`, actor: auditActorOf(request), metadata: { findingId: lockedFinding.id, suggestionId: suggestion.id, kind: suggestion.kind, acceptedId, evidenceIds: suggestion.evidenceIds } })
        const persistedSuggestion = await tx.auditCheckySuggestion.findUnique({ where: { id: suggestion.id }, include: auditCheckySuggestionInclude })
        if (!persistedSuggestion) throw new Error('Accepted Checky suggestion could not be reloaded')
        return { suggestion: persistedSuggestion, rootCause, analysis, action }
      })
      response.status(201).json({ suggestion: auditCheckySuggestionView(accepted.suggestion), ...(accepted.rootCause ? { cause: auditRootCauseView(accepted.rootCause as AuditRootCauseAnalysisWithInclude['causes'][number]) } : {}), ...(accepted.analysis ? { analysis: auditRootCauseAnalysisView(accepted.analysis as AuditRootCauseAnalysisWithInclude) } : {}), ...(accepted.action ? { action: auditActionView(accepted.action as AuditActionWithInclude) } : {}) })
    } catch (error) {
      if (error instanceof AuditCheckySuggestionAcceptanceError) { response.status(error.status).json({ error: error.message, ...(error.details ?? {}) }); return }
      throw error
    }
  }))

  const listAuditChecklistsHandler = asyncHandler(async (request, response) => {
    const audit = await findAccessibleAudit(request, String(request.params.processId), String(request.params.auditId))
    if (!audit) {
      response.status(404).json({ error: 'Audit not found' })
      return
    }
    const checklists = await db.auditChecklist.findMany({
      where: { auditId: audit.id },
      include: checklistInclude,
      orderBy: [{ createdAt: 'asc' }],
    })
    response.json({
      checklists: checklists.map((checklist) => ({
        ...checklistView(checklist),
        progress: checklistProgress(checklist),
      })),
    })
  })
  app.get('/api/audits/:auditId/checklists', authMiddleware, withAuditProcessParam(listAuditChecklistsHandler))
  app.get('/api/processes/:processId/audits/:auditId/checklists', authMiddleware, listAuditChecklistsHandler)

  const createAuditChecklistHandler = asyncHandler(async (request, response) => {
    const parsedIds = z.object({ processId: idReference, auditId: idReference }).safeParse({
      processId: String(request.params.processId),
      auditId: String(request.params.auditId),
    })
    if (!parsedIds.success) {
      response.status(400).json({ error: 'Invalid audit id' })
      return
    }
    const parsed = auditChecklistCreateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid checklist data', details: parsed.error.issues })
      return
    }
    const audit = await findAccessibleAudit(request, parsedIds.data.processId, parsedIds.data.auditId)
    if (!audit) {
      response.status(404).json({ error: 'Audit not found' })
      return
    }
    if (isTerminalAuditStatus(audit.status)) {
      response.status(409).json({ error: 'This audit is closed; no further changes are allowed' })
      return
    }
    const actor = auditActorOf(request)
    const checklist = await db.$transaction(async (tx) => {
      const locked = await lockAuditForWrite(tx, audit.id)
      if (!locked) return null
      const created = await tx.auditChecklist.create({
        data: { auditId: audit.id, name: parsed.data.name },
        include: checklistInclude,
      })
      await auditEventWrite(tx, {
        auditId: audit.id,
        eventType: 'CHECKLIST_CREATED',
        summary: `Lista de verificación «${created.name}» creada`,
        actor,
        changes: [{ field: 'name', label: 'Nombre', previousValue: null, newValue: created.name }],
        metadata: { checklistId: created.id },
      })
      return created
    })
    if (!checklist) {
      response.status(409).json({ error: 'This audit is closed; no further changes are allowed' })
      return
    }
    response.status(201).json({ checklist: { ...checklistView(checklist), progress: checklistProgress(checklist) } })
  })
  app.post('/api/audits/:auditId/checklists', authMiddleware, userWriteGuard, withAuditProcessParam(createAuditChecklistHandler))
  app.post('/api/processes/:processId/audits/:auditId/checklists', authMiddleware, userWriteGuard, createAuditChecklistHandler)

  const updateAuditChecklistHandler = asyncHandler(async (request, response) => {
    const parsedIds = z.object({ processId: idReference, auditId: idReference, checklistId: idReference }).safeParse({
      processId: String(request.params.processId),
      auditId: String(request.params.auditId),
      checklistId: String(request.params.checklistId),
    })
    if (!parsedIds.success) {
      response.status(400).json({ error: 'Invalid checklist id' })
      return
    }
    const parsed = auditChecklistUpdateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid checklist data', details: parsed.error.issues })
      return
    }
    const audit = await findAccessibleAudit(request, parsedIds.data.processId, parsedIds.data.auditId)
    if (!audit) {
      response.status(404).json({ error: 'Audit not found' })
      return
    }
    const existing = await db.auditChecklist.findFirst({
      where: { id: parsedIds.data.checklistId, auditId: audit.id },
      include: checklistInclude,
    })
    if (!existing) {
      response.status(404).json({ error: 'Checklist not found' })
      return
    }
    if (isTerminalAuditStatus(audit.status)) {
      response.status(409).json({ error: 'This audit is closed; no further changes are allowed' })
      return
    }
    const changes: RiskAuditChange[] = []
    const data: Prisma.AuditChecklistUncheckedUpdateInput = {}
    if (parsed.data.name !== undefined && parsed.data.name !== existing.name) {
      data.name = parsed.data.name
      changes.push({ field: 'name', label: 'Nombre', previousValue: existing.name, newValue: parsed.data.name })
    }
    if (changes.length === 0) {
      response.json({ checklist: { ...checklistView(existing), progress: checklistProgress(existing) } })
      return
    }
    const actor = auditActorOf(request)
    const checklist = await db.$transaction(async (tx) => {
      const locked = await lockAuditForWrite(tx, audit.id)
      if (!locked) return null
      const updated = await tx.auditChecklist.update({ where: { id: existing.id }, data, include: checklistInclude })
      await auditEventWrite(tx, {
        auditId: audit.id,
        eventType: 'CHECKLIST_UPDATED',
        summary: `Lista de verificación «${updated.name}» actualizada`,
        actor,
        changes,
        metadata: { checklistId: updated.id },
      })
      return updated
    })
    if (!checklist) {
      response.status(409).json({ error: 'This audit is closed; no further changes are allowed' })
      return
    }
    response.json({ checklist: { ...checklistView(checklist), progress: checklistProgress(checklist) } })
  })
  app.patch('/api/audits/:auditId/checklists/:checklistId', authMiddleware, userWriteGuard, withAuditProcessParam(updateAuditChecklistHandler))
  app.patch('/api/processes/:processId/audits/:auditId/checklists/:checklistId', authMiddleware, userWriteGuard, updateAuditChecklistHandler)

  const deleteAuditChecklistHandler = asyncHandler(async (request, response) => {
    const parsedIds = z.object({ processId: idReference, auditId: idReference, checklistId: idReference }).safeParse({
      processId: String(request.params.processId),
      auditId: String(request.params.auditId),
      checklistId: String(request.params.checklistId),
    })
    if (!parsedIds.success) {
      response.status(400).json({ error: 'Invalid checklist id' })
      return
    }
    const audit = await findAccessibleAudit(request, parsedIds.data.processId, parsedIds.data.auditId)
    if (!audit) {
      response.status(404).json({ error: 'Audit not found' })
      return
    }
    const existing = await db.auditChecklist.findFirst({
      where: { id: parsedIds.data.checklistId, auditId: audit.id },
      select: { id: true, name: true },
    })
    if (!existing) {
      response.status(404).json({ error: 'Checklist not found' })
      return
    }
    if (isTerminalAuditStatus(audit.status)) {
      response.status(409).json({ error: 'This audit is closed; no further changes are allowed' })
      return
    }
    const actor = auditActorOf(request)
    const deleted = await db.$transaction(async (tx) => {
      const locked = await lockAuditForWrite(tx, audit.id)
      if (!locked) return false
      await tx.auditChecklist.delete({ where: { id: existing.id } })
      await auditEventWrite(tx, {
        auditId: audit.id,
        eventType: 'CHECKLIST_DELETED',
        summary: `Lista de verificación «${existing.name}» eliminada`,
        actor,
        changes: [{ field: 'name', label: 'Nombre', previousValue: existing.name, newValue: null }],
        metadata: { checklistId: existing.id },
      })
      return true
    })
    if (!deleted) {
      response.status(409).json({ error: 'This audit is closed; no further changes are allowed' })
      return
    }
    response.status(204).send()
  })
  app.delete('/api/audits/:auditId/checklists/:checklistId', authMiddleware, userWriteGuard, withAuditProcessParam(deleteAuditChecklistHandler))
  app.delete('/api/processes/:processId/audits/:auditId/checklists/:checklistId', authMiddleware, userWriteGuard, deleteAuditChecklistHandler)

  const createAuditChecklistItemHandler = asyncHandler(async (request, response) => {
    const parsedIds = z.object({ processId: idReference, auditId: idReference, checklistId: idReference }).safeParse({
      processId: String(request.params.processId),
      auditId: String(request.params.auditId),
      checklistId: String(request.params.checklistId),
    })
    if (!parsedIds.success) {
      response.status(400).json({ error: 'Invalid checklist id' })
      return
    }
    const parsed = auditChecklistItemCreateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid checklist item data', details: parsed.error.issues })
      return
    }
    const audit = await findAccessibleAudit(request, parsedIds.data.processId, parsedIds.data.auditId)
    if (!audit) {
      response.status(404).json({ error: 'Audit not found' })
      return
    }
    const checklist = await db.auditChecklist.findFirst({
      where: { id: parsedIds.data.checklistId, auditId: audit.id },
      select: { id: true, name: true },
    })
    if (!checklist) {
      response.status(404).json({ error: 'Checklist not found' })
      return
    }
    if (isTerminalAuditStatus(audit.status)) {
      response.status(409).json({ error: 'This audit is closed; no further changes are allowed' })
      return
    }
    // Sin posición explícita el ítem va al final: evita huecos y reordenes accidentales.
    const position = parsed.data.position ?? await db.auditChecklistItem.count({ where: { checklistId: checklist.id } })
    const actor = auditActorOf(request)
    const item = await db.$transaction(async (tx) => {
      const locked = await lockAuditForWrite(tx, audit.id)
      if (!locked) return null
      const created = await tx.auditChecklistItem.create({
        data: {
          checklistId: checklist.id,
          description: parsed.data.description,
          criteria: parsed.data.criteria,
          required: parsed.data.required ?? true,
          position,
        },
      })
      await auditEventWrite(tx, {
        auditId: audit.id,
        eventType: 'CHECKLIST_ITEM_CREATED',
        summary: `Ítem «${created.description.slice(0, 80)}» añadido a la lista`,
        actor,
        changes: [
          { field: 'description', label: 'Descripción', previousValue: null, newValue: created.description },
          { field: 'required', label: 'Obligatorio', previousValue: null, newValue: String(created.required) },
        ],
        metadata: { checklistId: checklist.id, itemId: created.id },
      })
      return created
    })
    if (!item) {
      response.status(409).json({ error: 'This audit is closed; no further changes are allowed' })
      return
    }
    response.status(201).json({ item: checklistItemView(item) })
  })
  app.post('/api/audits/:auditId/checklists/:checklistId/items', authMiddleware, userWriteGuard, withAuditProcessParam(createAuditChecklistItemHandler))
  app.post('/api/processes/:processId/audits/:auditId/checklists/:checklistId/items', authMiddleware, userWriteGuard, createAuditChecklistItemHandler)

  const updateAuditChecklistItemHandler = asyncHandler(async (request, response) => {
    const parsedIds = z.object({ processId: idReference, auditId: idReference, checklistId: idReference, itemId: idReference }).safeParse({
      processId: String(request.params.processId),
      auditId: String(request.params.auditId),
      checklistId: String(request.params.checklistId),
      itemId: String(request.params.itemId),
    })
    if (!parsedIds.success) {
      response.status(400).json({ error: 'Invalid checklist item id' })
      return
    }
    const parsed = auditChecklistItemUpdateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid checklist item data', details: parsed.error.issues })
      return
    }
    const audit = await findAccessibleAudit(request, parsedIds.data.processId, parsedIds.data.auditId)
    if (!audit) {
      response.status(404).json({ error: 'Audit not found' })
      return
    }
    const existing = await db.auditChecklistItem.findFirst({
      where: { id: parsedIds.data.itemId, checklistId: parsedIds.data.checklistId, checklist: { auditId: audit.id } },
    })
    if (!existing) {
      response.status(404).json({ error: 'Checklist item not found' })
      return
    }
    if (isTerminalAuditStatus(audit.status)) {
      response.status(409).json({ error: 'This audit is closed; no further changes are allowed' })
      return
    }
    const responseChangeRequested = parsed.data.result !== undefined || parsed.data.observations !== undefined
    if (responseChangeRequested && audit.status !== AuditStatus.IN_PROGRESS) {
      response.status(409).json({ error: 'Checklist responses can only be recorded while the audit is in progress', reason: 'AUDIT_NOT_IN_PROGRESS' })
      return
    }
    const actor = auditActorOf(request)
    type ChecklistItemUpdateResult =
      | null
      | { conflict: true }
       | { blocked: 'NON_CONFORMITY_FINDING_REQUIRED' | 'FINDING_REVIEW_REQUIRED' }
      | { item: AuditChecklistItemRow }
    const result = await db.$transaction(async (tx): Promise<ChecklistItemUpdateResult> => {
      const locked = await lockAuditForWrite(tx, audit.id)
      if (!locked) return null
      const lockedItem = await tx.auditChecklistItem.findFirst({
        where: { id: existing.id, checklistId: parsedIds.data.checklistId, checklist: { auditId: audit.id } },
      })
      if (!lockedItem) return { conflict: true }
      const nextResult = parsed.data.result ?? lockedItem.result
      const resultChanged = parsed.data.result !== undefined && parsed.data.result !== lockedItem.result
       if (lockedItem.result === AuditChecklistResult.NON_CONFORM && nextResult !== AuditChecklistResult.NON_CONFORM) {
         const linkedFindings = await tx.auditFinding.findMany({
           where: { auditId: audit.id, itemId: lockedItem.id },
           select: { status: true },
         })
         if (linkedFindings.some((finding) => finding.status !== AuditFindingStatus.RESOLVED && finding.status !== AuditFindingStatus.VERIFIED)) {
           return { blocked: 'FINDING_REVIEW_REQUIRED' }
         }
         if (linkedFindings.length > 0 && parsed.data.findingReviewConfirmed !== true) return { blocked: 'FINDING_REVIEW_REQUIRED' }
      }
      const data: Prisma.AuditChecklistItemUncheckedUpdateInput = {}
      const changes: RiskAuditChange[] = []
      if (parsed.data.description !== undefined && parsed.data.description !== lockedItem.description) {
        data.description = parsed.data.description
        changes.push({ field: 'description', label: 'Descripción', previousValue: lockedItem.description, newValue: parsed.data.description })
      }
      if (parsed.data.criteria !== undefined && parsed.data.criteria !== lockedItem.criteria) {
        data.criteria = parsed.data.criteria
        changes.push({ field: 'criteria', label: 'Criterio', previousValue: lockedItem.criteria, newValue: parsed.data.criteria })
      }
      if (parsed.data.result !== undefined && parsed.data.result !== lockedItem.result) {
        data.result = parsed.data.result
        changes.push({ field: 'result', label: 'Resultado', previousValue: lockedItem.result, newValue: parsed.data.result })
         if (lockedItem.result === AuditChecklistResult.NON_CONFORM && parsed.data.result !== AuditChecklistResult.NON_CONFORM) {
          changes.push({ field: 'findingReview', label: 'Revisión del hallazgo asociado', previousValue: 'Pendiente', newValue: 'Confirmada' })
        }
      }
      if (parsed.data.observations !== undefined && parsed.data.observations !== lockedItem.observations) {
        data.observations = parsed.data.observations || null
        changes.push({ field: 'observations', label: 'Observaciones', previousValue: lockedItem.observations, newValue: data.observations as string | null })
      }
      if (parsed.data.required !== undefined && parsed.data.required !== lockedItem.required) {
        data.required = parsed.data.required
        changes.push({ field: 'required', label: 'Obligatorio', previousValue: String(lockedItem.required), newValue: String(parsed.data.required) })
      }
      if (parsed.data.position !== undefined && parsed.data.position !== lockedItem.position) {
        data.position = parsed.data.position
        changes.push({ field: 'position', label: 'Posición', previousValue: String(lockedItem.position), newValue: String(parsed.data.position) })
      }
      if (changes.length === 0) return { item: checklistItemView(lockedItem) }
      const updated = await tx.auditChecklistItem.update({ where: { id: lockedItem.id }, data })
      await auditEventWrite(tx, {
        auditId: audit.id,
        eventType: 'CHECKLIST_ITEM_UPDATED',
        summary: `Ítem «${updated.description.slice(0, 80)}» actualizado`,
        actor,
        changes,
        metadata: { checklistId: lockedItem.checklistId, itemId: updated.id, ...(resultChanged && lockedItem.result === AuditChecklistResult.NON_CONFORM ? { findingReviewConfirmed: true } : {}) },
      })
      return { item: updated }
    })
    if (!result) {
      response.status(409).json({ error: 'This audit is closed; no further changes are allowed' })
      return
    }
    if ('conflict' in result) {
      response.status(409).json({ error: 'The checklist item changed before this response was applied; reload and try again' })
      return
    }
    if ('blocked' in result) {
      const blockedMessages = {
        NON_CONFORMITY_FINDING_REQUIRED: 'A valid nonconformity finding linked to this checklist item is required',
        FINDING_REVIEW_REQUIRED: 'Review the linked finding and confirm the review before changing this item result',
      } as const
      response.status(409).json({ error: blockedMessages[result.blocked], reason: result.blocked })
      return
    }
    response.json({ item: result.item })
  })
  app.patch('/api/audits/:auditId/checklists/:checklistId/items/:itemId', authMiddleware, userWriteGuard, withAuditProcessParam(updateAuditChecklistItemHandler))
  app.patch('/api/processes/:processId/audits/:auditId/checklists/:checklistId/items/:itemId', authMiddleware, userWriteGuard, updateAuditChecklistItemHandler)

  const deleteAuditChecklistItemHandler = asyncHandler(async (request, response) => {
    const parsedIds = z.object({ processId: idReference, auditId: idReference, checklistId: idReference, itemId: idReference }).safeParse({
      processId: String(request.params.processId),
      auditId: String(request.params.auditId),
      checklistId: String(request.params.checklistId),
      itemId: String(request.params.itemId),
    })
    if (!parsedIds.success) {
      response.status(400).json({ error: 'Invalid checklist item id' })
      return
    }
    const audit = await findAccessibleAudit(request, parsedIds.data.processId, parsedIds.data.auditId)
    if (!audit) {
      response.status(404).json({ error: 'Audit not found' })
      return
    }
    const existing = await db.auditChecklistItem.findFirst({
      where: { id: parsedIds.data.itemId, checklistId: parsedIds.data.checklistId, checklist: { auditId: audit.id } },
      select: { id: true, description: true, checklistId: true },
    })
    if (!existing) {
      response.status(404).json({ error: 'Checklist item not found' })
      return
    }
    if (isTerminalAuditStatus(audit.status)) {
      response.status(409).json({ error: 'This audit is closed; no further changes are allowed' })
      return
    }
    const actor = auditActorOf(request)
    const deleted = await db.$transaction(async (tx) => {
      const locked = await lockAuditForWrite(tx, audit.id)
      if (!locked) return false
      // Los hallazgos anclados al ítem sobreviven con itemId en null (SET NULL); los archivos de
      // evidencia del ítem también se desanclan para no perder el PDF.
      await tx.auditFinding.updateMany({ where: { itemId: existing.id }, data: { itemId: null } })
      await tx.auditEvidenceFile.updateMany({ where: { itemId: existing.id }, data: { itemId: null } })
      await tx.auditChecklistItem.delete({ where: { id: existing.id } })
      await auditEventWrite(tx, {
        auditId: audit.id,
        eventType: 'CHECKLIST_ITEM_DELETED',
        summary: `Ítem «${existing.description.slice(0, 80)}» eliminado`,
        actor,
        changes: [{ field: 'description', label: 'Descripción', previousValue: existing.description, newValue: null }],
        metadata: { checklistId: existing.checklistId, itemId: existing.id },
      })
      return true
    })
    if (!deleted) {
      response.status(409).json({ error: 'This audit is closed; no further changes are allowed' })
      return
    }
    response.status(204).send()
  })
  app.delete('/api/audits/:auditId/checklists/:checklistId/items/:itemId', authMiddleware, userWriteGuard, withAuditProcessParam(deleteAuditChecklistItemHandler))
  app.delete('/api/processes/:processId/audits/:auditId/checklists/:checklistId/items/:itemId', authMiddleware, userWriteGuard, deleteAuditChecklistItemHandler)

  // ---- Evidencias en PDF (archivos privados) ----
  // Mismo contrato que la evidencia de tickets: multipart, solo PDF, validación de firma antes de
  // tocar disco, descarga autenticada y nombre en disco nunca expuesto al cliente.
  const resolveAuditEvidenceAnchor = async (audit: { id: string }, data: { findingId?: string | null; actionId?: string | null; itemId?: string | null }) => {
    const anchors = { findingId: null as string | null, actionId: null as string | null, itemId: null as string | null }
    const provided = [data.findingId, data.actionId, data.itemId].filter(Boolean)
    if (provided.length > 1) {
      return { ok: false as const, status: 400 as const, error: 'A file can be attached to at most one of finding, action or checklist item' }
    }
    if (data.findingId) {
      const finding = await db.auditFinding.findFirst({ where: { id: data.findingId, auditId: audit.id }, select: { id: true } })
      if (!finding) return { ok: false as const, status: 404 as const, error: 'Finding not found' }
      anchors.findingId = finding.id
    }
    if (data.actionId) {
      const action = await db.auditCorrectiveAction.findFirst({
        where: { id: data.actionId, finding: { auditId: audit.id } },
        select: { id: true, status: true },
      })
      if (!action) return { ok: false as const, status: 404 as const, error: 'Corrective action not found' }
      if (action.status === AuditCorrectiveActionStatus.COMPLETED || action.status === AuditCorrectiveActionStatus.CANCELLED) {
        return { ok: false as const, status: 409 as const, error: 'A terminal corrective action cannot receive evidence' }
      }
      anchors.actionId = action.id
    }
    if (data.itemId) {
      const item = await db.auditChecklistItem.findFirst({
        where: { id: data.itemId, checklist: { auditId: audit.id } },
        select: { id: true },
      })
      if (!item) return { ok: false as const, status: 404 as const, error: 'Checklist item not found' }
      anchors.itemId = item.id
    }
    return { ok: true as const, ...anchors }
  }

  app.post('/api/audits/:auditId/evidence-files', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const audit = await findCompanyAudit(request, String(request.params.auditId))
    if (!audit) {
      response.status(404).json({ error: 'Audit not found' })
      return
    }
    const contentTypeHeader = String(request.headers['content-type'] ?? '')
    if (!/^multipart\/form-data\b/i.test(contentTypeHeader.trim())) {
      throw new MultipartError(415, 'La evidencia debe subirse como multipart/form-data con el campo "file"')
    }
    const raw = await readRequestBuffer(request, MAX_UPLOAD_REQUEST_BYTES)
    const parts = parseMultipartFormData(raw, contentTypeHeader)
    const file = findMultipartFile(parts, 'file')
    if (!file) {
      throw new MultipartError(400, 'Falta el archivo PDF en el campo "file"')
    }
    const anchorPayload: { findingId?: string | null; actionId?: string | null; itemId?: string | null } = {}
    // El campo de anclaje viaja como campo de texto del multipart (misma part que file).
    for (const part of parts) {
      if (part.filename) continue
      if (part.fieldName === 'findingId' || part.fieldName === 'actionId' || part.fieldName === 'itemId') {
        const value = part.data.toString('utf8').trim()
        if (value) anchorPayload[part.fieldName] = value
      }
    }
    const anchors = await resolveAuditEvidenceAnchor(audit, anchorPayload)
    if (!anchors.ok) {
      response.status(anchors.status).json({ error: anchors.error })
      return
    }
    const anchoredFindingId = anchors.findingId ?? (anchors.actionId ? await db.auditCorrectiveAction.findUnique({ where: { id: anchors.actionId }, select: { findingId: true } }).then((action) => action?.findingId ?? null) : null)
    if (isTerminalAuditStatus(audit.status) && (!anchoredFindingId || !(await auditHasActiveFollowUp(db, audit.id, anchoredFindingId)))) {
      response.status(409).json({ error: 'Post-close evidence is allowed only for an active CAPA follow-up finding' })
      return
    }
    const upload = validateEvidenceUpload({ filename: sanitizeUploadFilename(file.filename ?? ''), contentType: file.contentType, data: file.data })
    const objectKeyContext = evidenceStorage.kind === 'R2'
      ? { companyId: audit.process.companyId, module: 'audits' as const, resourceId: audit.id }
      : undefined
    const stored = await evidenceStorage.upload({
      filename: upload.filename,
      mimeType: upload.mimeType,
      data: file.data,
      objectKey: objectKeyContext ? nextEvidenceObjectKey(objectKeyContext) : undefined,
    })
    try {
      const actor = auditActorOf(request)
      const created = await db.$transaction(async (tx) => {
        const locked = isTerminalAuditStatus(audit.status)
          ? await lockAuditForFollowUpWrite(tx, audit.id, anchoredFindingId!)
          : await lockAuditForWrite(tx, audit.id)
        if (!locked) return null
        if (anchors.actionId) {
          const linkedAction = await tx.auditCorrectiveAction.findFirst({
            where: { id: anchors.actionId, finding: { auditId: audit.id } },
            select: { status: true },
          })
          if (!linkedAction || linkedAction.status === AuditCorrectiveActionStatus.COMPLETED || linkedAction.status === AuditCorrectiveActionStatus.CANCELLED) return null
        }
        const saved = await tx.auditEvidenceFile.create({
          data: {
            auditId: audit.id,
            findingId: anchors.findingId,
            actionId: anchors.actionId,
            itemId: anchors.itemId,
            filename: upload.filename,
            storedName: stored.storedName,
            mimeType: upload.mimeType,
            size: upload.size,
            uploadedById: request.user!.id,
            storageProvider: evidenceStorage.kind,
            storageState: 'READY',
            driveFileId: stored.driveFileId,
            driveUrl: stored.driveUrl,
          },
          include: auditEvidenceFileInclude,
        })
        await auditEventWrite(tx, {
          auditId: audit.id,
          eventType: 'EVIDENCE_FILE_CREATED',
          summary: `Evidencia «${saved.filename}» adjuntada`,
          actor,
          metadata: {
            evidenceFileId: saved.id,
            ...(saved.findingId ? { findingId: saved.findingId } : {}),
            ...(saved.actionId ? { actionId: saved.actionId } : {}),
            ...(saved.itemId ? { itemId: saved.itemId } : {}),
          },
        })
        return saved
      })
      if (!created) {
        try {
          await evidenceStorage.remove({ storedName: stored.storedName, objectKeyContext })
        } catch (cleanupError) {
          console.error('[evidence] no se pudo retirar el recurso tras rechazar la subida por estado', { auditId: audit.id, stored, cleanupError })
        }
        response.status(409).json({ error: 'This audit is closed; no further changes are allowed' })
        return
      }
      response.status(201).json({ file: auditEvidenceFileView(created) })
    } catch (error) {
      try {
        await evidenceStorage.remove({ storedName: stored.storedName, objectKeyContext })
      } catch (cleanupError) {
        console.error('[evidence] no se pudo retirar el recurso tras fallar la subida', { auditId: audit.id, stored, cleanupError })
      }
      throw error
    }
  }))

  app.get('/api/audits/:auditId/evidence-files', authMiddleware, asyncHandler(async (request, response) => {
    const audit = await findCompanyAudit(request, String(request.params.auditId))
    if (!audit) {
      response.status(404).json({ error: 'Audit not found' })
      return
    }
    const files = await db.auditEvidenceFile.findMany({
      where: { auditId: audit.id },
      include: auditEvidenceFileInclude,
      orderBy: [{ createdAt: 'desc' }],
    })
    response.json({ files: files.map(auditEvidenceFileView) })
  }))

  app.get('/api/audits/:auditId/evidence-operations/:operationId', authMiddleware, asyncHandler(async (request, response) => {
    const audit = await findCompanyAudit(request, String(request.params.auditId))
    if (!audit) {
      response.status(404).json({ error: 'Audit not found' })
      return
    }
    const operation = await db.evidenceStorageOperation.findFirst({
      where: { id: String(request.params.operationId), auditId: audit.id },
      select: { id: true, auditId: true, evidenceFileId: true, operationType: true, status: true, attemptCount: true, nextAttemptAt: true, lastAttemptAt: true, lastErrorCode: true, createdAt: true, updatedAt: true },
    })
    if (!operation) {
      response.status(404).json({ error: 'Storage operation not found' })
      return
    }
    response.json({ operation })
  }))

  app.get('/api/audits/:auditId/evidence-files/:fileId', authMiddleware, asyncHandler(async (request, response) => {
    const audit = await findCompanyAudit(request, String(request.params.auditId))
    if (!audit) {
      response.status(404).json({ error: 'Audit not found' })
      return
    }
    const record = await db.auditEvidenceFile.findFirst({ where: { id: String(request.params.fileId), auditId: audit.id }, include: auditEvidenceFileInclude })
    if (!record) {
      response.status(404).json({ error: 'Evidence not found' })
      return
    }
    if (record.storageProvider === 'GOOGLE_DRIVE' || (record.storageProvider === 'R2' && evidenceStorage.kind !== 'R2')) {
      response.status(503).json({ error: 'El proveedor de almacenamiento de esta evidencia no está configurado en el servidor' })
      return
    }
    const objectKeyContext = record.storageProvider === 'R2'
      ? { companyId: audit.process.companyId, module: 'audits' as const, resourceId: audit.id }
      : undefined
    if (record.storageProvider === 'R2' && !isEvidenceObjectKeyFor(record.storedName, objectKeyContext!)) {
      response.status(422).json({ error: 'La clave R2 de evidencia no pertenece a la auditoría autorizada' })
      return
    }
    let data: Buffer
    try {
      const provider = record.storageProvider === 'LOCAL' ? localEvidenceStorage : evidenceStorage
      data = await provider.read({ storedName: record.storedName, objectKeyContext })
    } catch (error) {
      const remoteStatus = typeof error === 'object' && error !== null && 'response' in error
        ? (error as { response?: { status?: number } }).response?.status
        : undefined
      if ((error instanceof Error && 'code' in error && (error as NodeJS.ErrnoException).code === 'ENOENT') || remoteStatus === 404) {
        response.status(404).json({ error: 'El archivo de evidencia ya no está disponible' })
        return
      }
      throw error
    }
    response.setHeader('Content-Type', record.mimeType)
    response.setHeader('Content-Length', String(data.length))
    response.setHeader('Content-Disposition', `attachment; filename="${sanitizeUploadFilename(record.filename)}"`)
    response.setHeader('X-Content-Type-Options', 'nosniff')
    response.setHeader('Cache-Control', 'private, no-store')
    response.send(data)
  }))

  app.delete('/api/audits/:auditId/evidence-files/:fileId', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const audit = await findCompanyAudit(request, String(request.params.auditId))
    if (!audit) {
      response.status(404).json({ error: 'Audit not found' })
      return
    }
    const existing = await db.auditEvidenceFile.findFirst({ where: { id: String(request.params.fileId), auditId: audit.id }, include: auditEvidenceFileInclude })
    if (!existing) {
      response.status(404).json({ error: 'Evidence not found' })
      return
    }
    const reportVersion = await db.auditReportVersion.findUnique({ where: { pdfEvidenceFileId: existing.id }, select: { id: true, version: true } })
    if (reportVersion) {
      response.status(409).json({ error: 'An approved audit report PDF is immutable and cannot be deleted', reason: 'REPORT_VERSION_IMMUTABLE' })
      return
    }
    if (isTerminalAuditStatus(audit.status)) {
      response.status(409).json({ error: 'This audit is closed; no further changes are allowed' })
      return
    }
    if (existing.storageProvider === 'GOOGLE_DRIVE' || (existing.storageProvider === 'R2' && evidenceStorage.kind !== 'R2')) {
      response.status(503).json({ error: 'El proveedor de almacenamiento de esta evidencia no está configurado en el servidor' })
      return
    }
    const objectKeyContext = existing.storageProvider === 'R2'
      ? { companyId: audit.process.companyId, module: 'audits' as const, resourceId: audit.id }
      : undefined
    if (existing.storageProvider === 'R2' && !isEvidenceObjectKeyFor(existing.storedName, objectKeyContext!)) {
      response.status(422).json({ error: 'La clave R2 de evidencia no pertenece a la auditoría autorizada' })
      return
    }
    const actor = auditActorOf(request)
    const reference = { storedName: existing.storedName, objectKeyContext }
    type DeleteAuditEvidenceFileResult = false | true | { blocked: 'EVIDENCE_FILE_LINKED_TO_ACTIVITY' | 'EVIDENCE_FILE_LINKED_TO_EFFICACY_EVALUATION' | 'REPORT_VERSION_IMMUTABLE' }
    const deleted = await db.$transaction(async (tx): Promise<DeleteAuditEvidenceFileResult> => {
      const locked = await lockAuditForWrite(tx, audit.id)
      if (!locked) return false
      const lockedReportVersion = await tx.auditReportVersion.findUnique({ where: { pdfEvidenceFileId: existing.id }, select: { id: true } })
      if (lockedReportVersion) return { blocked: 'REPORT_VERSION_IMMUTABLE' }
      const activityLink = await tx.auditPlanActivityEvidenceFile.findFirst({
        where: { evidenceFileId: existing.id },
        select: { id: true },
      })
      if (activityLink) return { blocked: 'EVIDENCE_FILE_LINKED_TO_ACTIVITY' }
      const efficacyLink = await tx.auditEfficacyEvaluationEvidenceFile?.findFirst({ where: { evidenceFileId: existing.id }, select: { id: true } })
      if (efficacyLink) return { blocked: 'EVIDENCE_FILE_LINKED_TO_EFFICACY_EVALUATION' }
      await tx.auditEvidenceFile.delete({ where: { id: existing.id } })
      await auditEventWrite(tx, {
        auditId: audit.id,
        eventType: 'EVIDENCE_FILE_DELETED',
        summary: `Evidencia «${existing.filename}» eliminada`,
        actor,
        metadata: {
          evidenceFileId: existing.id,
          ...(existing.findingId ? { findingId: existing.findingId } : {}),
          ...(existing.actionId ? { actionId: existing.actionId } : {}),
          ...(existing.itemId ? { itemId: existing.itemId } : {}),
        },
      })
      return true
    })
    if (!deleted) {
      response.status(409).json({ error: 'This audit is closed; no further changes are allowed' })
      return
    }
    if (typeof deleted === 'object' && deleted.blocked === 'EVIDENCE_FILE_LINKED_TO_ACTIVITY') {
      response.status(409).json({ error: 'Evidence file linked to an audit activity cannot be deleted', reason: deleted.blocked })
      return
    }
    if (typeof deleted === 'object' && deleted.blocked === 'EVIDENCE_FILE_LINKED_TO_EFFICACY_EVALUATION') {
      response.status(409).json({ error: 'Evidence file linked to an efficacy evaluation cannot be deleted', reason: deleted.blocked })
      return
    }
    if (typeof deleted === 'object' && deleted.blocked === 'REPORT_VERSION_IMMUTABLE') {
      response.status(409).json({ error: 'An approved audit report PDF is immutable and cannot be deleted', reason: deleted.blocked })
      return
    }
    try {
      const provider = existing.storageProvider === 'R2' ? evidenceStorage : localEvidenceStorage
      await provider.remove(reference)
    } catch (error) {
      console.error('[evidence] archivo no borrado tras eliminar la evidencia de auditoría', { auditId: audit.id, reference, error })
    }
    response.status(204).send()
  }))

  // ---- Correcciones inmediatas ----
  const findAccessibleImmediateCorrection = async (auditId: string, findingId: string, correctionId: string) => {
    const parsed = idReference.safeParse(correctionId)
    if (!parsed.success) return null
    return db.auditImmediateCorrection.findFirst({
      where: { id: parsed.data, findingId, finding: { auditId } },
      include: auditImmediateCorrectionInclude,
    })
  }

  const findAuditFindingForCorrection = async (auditId: string, findingId: string) => db.auditFinding.findFirst({
    where: { id: findingId, auditId },
    select: { id: true, title: true, status: true },
  })

  const immediateCorrectionFindingGuard = (finding: { status: AuditFindingStatus } | null) => {
    if (!finding) return { status: 404 as const, error: 'Finding not found' }
    if (finding.status === AuditFindingStatus.VERIFIED) return { status: 409 as const, error: 'A verified finding cannot receive immediate corrections' }
    return null
  }

  const listImmediateCorrectionsHandler = asyncHandler(async (request, response) => {
    const audit = await findAccessibleAudit(request, String(request.params.processId), String(request.params.auditId))
    if (!audit) {
      response.status(404).json({ error: 'Audit not found' })
      return
    }
    const finding = await findAuditFindingForCorrection(audit.id, String(request.params.findingId))
    const findingError = immediateCorrectionFindingGuard(finding)
    if (findingError && findingError.status === 404) {
      response.status(findingError.status).json({ error: findingError.error })
      return
    }
    const corrections = await db.auditImmediateCorrection.findMany({
      where: { findingId: finding!.id },
      include: auditImmediateCorrectionInclude,
      orderBy: [{ createdAt: 'asc' }],
    })
    response.json({ corrections: corrections.map(auditImmediateCorrectionView) })
  })
  app.get('/api/audits/:auditId/findings/:findingId/corrections', authMiddleware, withAuditProcessParam(listImmediateCorrectionsHandler))
  app.get('/api/processes/:processId/audits/:auditId/findings/:findingId/corrections', authMiddleware, listImmediateCorrectionsHandler)

  const getImmediateCorrectionHandler = asyncHandler(async (request, response) => {
    const audit = await findAccessibleAudit(request, String(request.params.processId), String(request.params.auditId))
    if (!audit) {
      response.status(404).json({ error: 'Audit not found' })
      return
    }
    const correction = await findAccessibleImmediateCorrection(audit.id, String(request.params.findingId), String(request.params.correctionId))
    if (!correction) {
      response.status(404).json({ error: 'Immediate correction not found' })
      return
    }
    response.json({ correction: auditImmediateCorrectionView(correction) })
  })
  app.get('/api/audits/:auditId/findings/:findingId/corrections/:correctionId', authMiddleware, withAuditProcessParam(getImmediateCorrectionHandler))
  app.get('/api/processes/:processId/audits/:auditId/findings/:findingId/corrections/:correctionId', authMiddleware, getImmediateCorrectionHandler)

  const createImmediateCorrectionHandler = asyncHandler(async (request, response) => {
    const parsedIds = z.object({ processId: idReference, auditId: idReference, findingId: idReference }).safeParse({
      processId: String(request.params.processId),
      auditId: String(request.params.auditId),
      findingId: String(request.params.findingId),
    })
    if (!parsedIds.success) {
      response.status(400).json({ error: 'Invalid finding id' })
      return
    }
    const parsed = auditImmediateCorrectionCreateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid immediate correction data', details: parsed.error.issues })
      return
    }
    const audit = await findAccessibleAudit(request, parsedIds.data.processId, parsedIds.data.auditId)
    if (!audit) {
      response.status(404).json({ error: 'Audit not found' })
      return
    }
    const finding = await findAuditFindingForCorrection(audit.id, parsedIds.data.findingId)
    const findingError = immediateCorrectionFindingGuard(finding)
    if (findingError) {
      response.status(findingError.status).json({ error: findingError.error })
      return
    }
    const responsible = await resolveUserInCompany(parsed.data.responsibleId, audit.process.companyId, 'immediate correction responsible')
    if (!responsible.ok) {
      response.status(responsible.status).json({ error: responsible.error })
      return
    }
    const actor = auditActorOf(request)
    type CreateImmediateCorrectionResult = null | { blocked: 'FINDING_VERIFIED' } | { correction: AuditImmediateCorrectionWithInclude }
    const result = await db.$transaction(async (tx): Promise<CreateImmediateCorrectionResult> => {
      const locked = await lockAuditForWrite(tx, audit.id)
      if (!locked) return null
      const lockedFinding = await tx.auditFinding.findUnique({ where: { id: finding!.id }, select: { id: true, title: true, status: true, auditId: true } })
      if (!lockedFinding || lockedFinding.auditId !== audit.id) return { blocked: 'FINDING_VERIFIED' }
      if (lockedFinding.status === AuditFindingStatus.VERIFIED) return { blocked: 'FINDING_VERIFIED' }
      if (typeof responsible.userId === 'string') await assertActiveAssignmentUser(tx, responsible.userId, audit.process.companyId, 'Immediate correction responsible')
      const created = await tx.auditImmediateCorrection.create({
        data: {
          findingId: lockedFinding.id,
          description: parsed.data.description,
          containmentMeasures: parsed.data.containmentMeasures ?? null,
          consequencesIdentified: parsed.data.consequencesIdentified ?? null,
          consequencesTreatment: parsed.data.consequencesTreatment ?? null,
          responsibleId: responsible.userId,
          plannedDate: parsed.data.plannedDate ?? null,
          observations: parsed.data.observations ?? null,
          createdById: request.user!.id,
        },
        include: auditImmediateCorrectionInclude,
      })
      await auditEventWrite(tx, {
        auditId: audit.id,
        eventType: 'IMMEDIATE_CORRECTION_CREATED',
        summary: `Corrección inmediata «${created.description}» creada`,
        actor,
        changes: [
          { field: 'description', label: 'Descripción', previousValue: null, newValue: created.description },
          { field: 'status', label: 'Estado', previousValue: null, newValue: created.status },
        ],
        metadata: { findingId: lockedFinding.id, correctionId: created.id },
      })
      return { correction: created }
    })
    if (!result) {
      response.status(409).json({ error: 'This audit is closed; no further changes are allowed' })
      return
    }
    if ('blocked' in result) {
      response.status(409).json({ error: 'A verified finding cannot receive immediate corrections', reason: result.blocked })
      return
    }
    response.status(201).json({ correction: auditImmediateCorrectionView(result.correction) })
  })
  app.post('/api/audits/:auditId/findings/:findingId/corrections', authMiddleware, userWriteGuard, withAuditProcessParam(createImmediateCorrectionHandler))
  app.post('/api/processes/:processId/audits/:auditId/findings/:findingId/corrections', authMiddleware, userWriteGuard, createImmediateCorrectionHandler)

  const updateImmediateCorrectionHandler = asyncHandler(async (request, response) => {
    const parsedIds = z.object({ processId: idReference, auditId: idReference, findingId: idReference, correctionId: idReference }).safeParse({
      processId: String(request.params.processId),
      auditId: String(request.params.auditId),
      findingId: String(request.params.findingId),
      correctionId: String(request.params.correctionId),
    })
    if (!parsedIds.success) {
      response.status(400).json({ error: 'Invalid immediate correction id' })
      return
    }
    const parsed = auditImmediateCorrectionUpdateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid immediate correction data', details: parsed.error.issues })
      return
    }
    const audit = await findAccessibleAudit(request, parsedIds.data.processId, parsedIds.data.auditId)
    if (!audit) {
      response.status(404).json({ error: 'Audit not found' })
      return
    }
    const existing = await findAccessibleImmediateCorrection(audit.id, parsedIds.data.findingId, parsedIds.data.correctionId)
    if (!existing) {
      response.status(404).json({ error: 'Immediate correction not found' })
      return
    }
    const finding = await findAuditFindingForCorrection(audit.id, existing.findingId)
    const findingError = immediateCorrectionFindingGuard(finding)
    if (findingError) {
      response.status(findingError.status).json({ error: findingError.error })
      return
    }
    if (existing.status === 'COMPLETED' || existing.status === 'CANCELLED') {
      response.status(409).json({ error: 'A completed or cancelled immediate correction cannot be edited' })
      return
    }
    const responsible = parsed.data.responsibleId !== undefined
      ? await resolveUserInCompany(parsed.data.responsibleId, audit.process.companyId, 'immediate correction responsible')
      : { ok: true as const, userId: undefined }
    if (!responsible.ok) {
      response.status(responsible.status).json({ error: responsible.error })
      return
    }
    const data: Prisma.AuditImmediateCorrectionUncheckedUpdateInput = {}
    const changes: RiskAuditChange[] = []
    const pushIfChanged = (field: string, label: string, previous: unknown, next: unknown) => {
      if (next === undefined || auditValue(previous) === auditValue(next)) return
      changes.push({ field, label, previousValue: auditValue(previous), newValue: auditValue(next) })
    }
    if (parsed.data.description !== undefined) {
      data.description = parsed.data.description
      pushIfChanged('description', 'Descripción', existing.description, parsed.data.description)
    }
    if (parsed.data.containmentMeasures !== undefined) {
      data.containmentMeasures = parsed.data.containmentMeasures ?? null
      pushIfChanged('containmentMeasures', 'Medidas de contención', existing.containmentMeasures, parsed.data.containmentMeasures)
    }
    if (parsed.data.consequencesIdentified !== undefined) {
      data.consequencesIdentified = parsed.data.consequencesIdentified ?? null
      pushIfChanged('consequencesIdentified', 'Consecuencias identificadas', existing.consequencesIdentified, parsed.data.consequencesIdentified)
    }
    if (parsed.data.consequencesTreatment !== undefined) {
      data.consequencesTreatment = parsed.data.consequencesTreatment ?? null
      pushIfChanged('consequencesTreatment', 'Tratamiento de consecuencias', existing.consequencesTreatment, parsed.data.consequencesTreatment)
    }
    if (parsed.data.responsibleId !== undefined) {
      data.responsibleId = responsible.userId ?? null
      pushIfChanged('responsibleId', 'Responsable', existing.responsible?.name ?? null, responsible.userId ? await db.user.findUnique({ where: { id: responsible.userId }, select: { name: true } }).then((user) => user?.name ?? null) : null)
    }
    if (parsed.data.plannedDate !== undefined) {
      data.plannedDate = parsed.data.plannedDate ?? null
      pushIfChanged('plannedDate', 'Fecha prevista', existing.plannedDate, parsed.data.plannedDate)
    }
    if (parsed.data.observations !== undefined) {
      data.observations = parsed.data.observations ?? null
      pushIfChanged('observations', 'Observaciones', existing.observations, parsed.data.observations)
    }
    if (changes.length === 0) {
      response.json({ correction: auditImmediateCorrectionView(existing) })
      return
    }
    const actor = auditActorOf(request)
    type UpdateImmediateCorrectionResult = null | { conflict: true } | { blocked: 'FINDING_VERIFIED' } | { correction: AuditImmediateCorrectionWithInclude }
    const result = await db.$transaction(async (tx): Promise<UpdateImmediateCorrectionResult> => {
      const locked = await lockAuditForWrite(tx, audit.id)
      if (!locked) return null
      const lockedCorrection = await tx.auditImmediateCorrection.findUnique({ where: { id: existing.id }, include: auditImmediateCorrectionInclude })
      const lockedFinding = await tx.auditFinding.findUnique({ where: { id: existing.findingId }, select: { id: true, auditId: true, status: true } })
      if (!lockedCorrection || lockedCorrection.findingId !== existing.findingId || !lockedFinding || lockedFinding.auditId !== audit.id) return { conflict: true }
      if (lockedCorrection.status === 'COMPLETED' || lockedCorrection.status === 'CANCELLED') return { conflict: true }
      if (lockedFinding.status === AuditFindingStatus.VERIFIED) return { blocked: 'FINDING_VERIFIED' }
      if (typeof data.responsibleId === 'string') await assertActiveAssignmentUser(tx, data.responsibleId, audit.process.companyId, 'Immediate correction responsible')
      const updated = await tx.auditImmediateCorrection.update({ where: { id: existing.id }, data, include: auditImmediateCorrectionInclude })
      await auditEventWrite(tx, {
        auditId: audit.id,
        eventType: 'IMMEDIATE_CORRECTION_UPDATED',
        summary: `Corrección inmediata «${updated.description}» actualizada`,
        actor,
        changes,
        metadata: { findingId: updated.findingId, correctionId: updated.id },
      })
      return { correction: updated }
    })
    if (!result) {
      response.status(409).json({ error: 'This audit is closed; no further changes are allowed' })
      return
    }
    if ('conflict' in result) {
      response.status(409).json({ error: 'The immediate correction changed before this update was applied; reload and try again' })
      return
    }
    if ('blocked' in result) {
      response.status(409).json({ error: 'A verified finding cannot receive immediate correction changes', reason: result.blocked })
      return
    }
    response.json({ correction: auditImmediateCorrectionView(result.correction) })
  })
  app.patch('/api/audits/:auditId/findings/:findingId/corrections/:correctionId', authMiddleware, userWriteGuard, withAuditProcessParam(updateImmediateCorrectionHandler))
  app.patch('/api/processes/:processId/audits/:auditId/findings/:findingId/corrections/:correctionId', authMiddleware, userWriteGuard, updateImmediateCorrectionHandler)

  const changeImmediateCorrectionStatusHandler = (target: AuditImmediateCorrectionStatus): RequestHandler => asyncHandler(async (request, response) => {
    const parsedIds = z.object({ processId: idReference, auditId: idReference, findingId: idReference, correctionId: idReference }).safeParse({
      processId: String(request.params.processId),
      auditId: String(request.params.auditId),
      findingId: String(request.params.findingId),
      correctionId: String(request.params.correctionId),
    })
    if (!parsedIds.success) {
      response.status(400).json({ error: 'Invalid immediate correction id' })
      return
    }
    const parsed = target === 'IN_PROGRESS'
      ? auditImmediateCorrectionStartSchema.safeParse(request.body)
      : target === 'COMPLETED'
        ? auditImmediateCorrectionCompleteSchema.safeParse(request.body)
        : auditImmediateCorrectionCancelSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: target === 'CANCELLED' ? 'Invalid cancellation data' : target === 'COMPLETED' ? 'Invalid completion data' : 'Invalid start data', details: parsed.error.issues })
      return
    }
    const audit = await findAccessibleAudit(request, parsedIds.data.processId, parsedIds.data.auditId)
    if (!audit) {
      response.status(404).json({ error: 'Audit not found' })
      return
    }
    const existing = await findAccessibleImmediateCorrection(audit.id, parsedIds.data.findingId, parsedIds.data.correctionId)
    if (!existing) {
      response.status(404).json({ error: 'Immediate correction not found' })
      return
    }
    const finding = await findAuditFindingForCorrection(audit.id, existing.findingId)
    const findingError = immediateCorrectionFindingGuard(finding)
    if (findingError) {
      response.status(findingError.status).json({ error: findingError.error })
      return
    }
    if (!canTransitionAuditImmediateCorrection(existing.status, target)) {
      response.status(409).json({ error: 'Invalid immediate correction status transition' })
      return
    }
    if (target === 'COMPLETED' && (!existing.description.trim() || !existing.responsibleId)) {
      response.status(400).json({ error: 'Completing an immediate correction requires a valid description and responsible user' })
      return
    }
    const actor = auditActorOf(request)
    type StatusResult = null | { conflict: true } | { blocked: 'FINDING_VERIFIED' } | { correction: AuditImmediateCorrectionWithInclude }
    const result = await db.$transaction(async (tx): Promise<StatusResult> => {
      const locked = await lockAuditForWrite(tx, audit.id)
      if (!locked) return null
      const lockedCorrection = await tx.auditImmediateCorrection.findUnique({ where: { id: existing.id }, include: auditImmediateCorrectionInclude })
      const lockedFinding = await tx.auditFinding.findUnique({ where: { id: existing.findingId }, select: { id: true, auditId: true, status: true } })
      if (!lockedCorrection || lockedCorrection.findingId !== existing.findingId || !lockedFinding || lockedFinding.auditId !== audit.id) return { conflict: true }
      if (!canTransitionAuditImmediateCorrection(lockedCorrection.status, target)) return { conflict: true }
      if (lockedFinding.status === AuditFindingStatus.VERIFIED) return { blocked: 'FINDING_VERIFIED' }
      if (target === 'COMPLETED') {
        if (!lockedCorrection.description.trim() || !lockedCorrection.responsibleId) return { conflict: true }
        await assertActiveAssignmentUser(tx, lockedCorrection.responsibleId, audit.process.companyId, 'Immediate correction responsible')
      }
      const data: Prisma.AuditImmediateCorrectionUncheckedUpdateInput = { status: target }
      const changes: RiskAuditChange[] = [
        { field: 'status', label: 'Estado', previousValue: lockedCorrection.status, newValue: target },
      ]
      if (target === 'COMPLETED') {
        const observations = (parsed.data as { observations: string }).observations
        data.observations = observations
        data.executedAt = new Date()
        changes.push(
          { field: 'observations', label: 'Observaciones de ejecución', previousValue: auditValue(lockedCorrection.observations), newValue: observations },
          { field: 'executedAt', label: 'Fecha real de ejecución', previousValue: auditValue(lockedCorrection.executedAt), newValue: auditValue(data.executedAt) },
        )
      }
      if (target === 'CANCELLED') {
        const justification = (parsed.data as { justification: string }).justification
        const observations = lockedCorrection.observations ? `${lockedCorrection.observations}\nJustificación de cancelación: ${justification}` : `Justificación de cancelación: ${justification}`
        data.observations = observations
        changes.push({ field: 'observations', label: 'Justificación de cancelación', previousValue: auditValue(lockedCorrection.observations), newValue: observations })
      }
      const updated = await tx.auditImmediateCorrection.update({ where: { id: existing.id }, data, include: auditImmediateCorrectionInclude })
      await auditEventWrite(tx, {
        auditId: audit.id,
        eventType: 'IMMEDIATE_CORRECTION_STATUS_CHANGED',
        summary: `Corrección inmediata «${updated.description}» ${auditImmediateCorrectionStatusNames[target].toLowerCase()}`,
        actor,
        changes,
        metadata: {
          findingId: updated.findingId,
          correctionId: updated.id,
          previousStatus: lockedCorrection.status,
          newStatus: target,
          ...(target === 'CANCELLED' ? { justification: (parsed.data as { justification: string }).justification } : {}),
        },
      })
      return { correction: updated }
    })
    if (!result) {
      response.status(409).json({ error: 'This audit is closed; no further changes are allowed' })
      return
    }
    if ('conflict' in result) {
      response.status(409).json({ error: 'The immediate correction changed before this transition was applied; reload and try again' })
      return
    }
    if ('blocked' in result) {
      response.status(409).json({ error: 'A verified finding cannot receive immediate correction changes', reason: result.blocked })
      return
    }
    response.json({ correction: auditImmediateCorrectionView(result.correction) })
  })
  app.post('/api/audits/:auditId/findings/:findingId/corrections/:correctionId/start', authMiddleware, userWriteGuard, withAuditProcessParam(changeImmediateCorrectionStatusHandler('IN_PROGRESS')))
  app.post('/api/processes/:processId/audits/:auditId/findings/:findingId/corrections/:correctionId/start', authMiddleware, userWriteGuard, changeImmediateCorrectionStatusHandler('IN_PROGRESS'))
  app.post('/api/audits/:auditId/findings/:findingId/corrections/:correctionId/complete', authMiddleware, userWriteGuard, withAuditProcessParam(changeImmediateCorrectionStatusHandler('COMPLETED')))
  app.post('/api/processes/:processId/audits/:auditId/findings/:findingId/corrections/:correctionId/complete', authMiddleware, userWriteGuard, changeImmediateCorrectionStatusHandler('COMPLETED'))
  app.post('/api/audits/:auditId/findings/:findingId/corrections/:correctionId/cancel', authMiddleware, userWriteGuard, withAuditProcessParam(changeImmediateCorrectionStatusHandler('CANCELLED')))
  app.post('/api/processes/:processId/audits/:auditId/findings/:findingId/corrections/:correctionId/cancel', authMiddleware, userWriteGuard, changeImmediateCorrectionStatusHandler('CANCELLED'))

  // ---- Analisis de causa raiz ----
  const rootCauseAnalysisIdsSchema = z.object({
    processId: idReference,
    auditId: idReference,
    findingId: idReference,
  })
  const rootCauseAnalysisResourceIdsSchema = rootCauseAnalysisIdsSchema.extend({ analysisId: idReference })

  const findAccessibleRootCauseAnalysis = async (findingId: string, analysisId: string) => {
    const parsed = idReference.safeParse(analysisId)
    if (!parsed.success) return null
    return db.auditRootCauseAnalysis.findFirst({
      where: { id: parsed.data, findingId },
      include: auditRootCauseAnalysisInclude,
    })
  }

  const findRootCauseFinding = async (auditId: string, findingId: string) => db.auditFinding.findFirst({
    where: { id: findingId, auditId },
    select: { id: true, title: true, status: true },
  })

  const verifiedRootCauseFindingError = (finding: { status: AuditFindingStatus } | null) => (
    finding?.status === AuditFindingStatus.VERIFIED
      ? { status: 409 as const, error: 'A verified finding cannot receive root cause changes', reason: 'FINDING_VERIFIED' as const }
      : null
  )

  const lockRootCauseFinding = async (tx: Prisma.TransactionClient, auditId: string, findingId: string) =>
    tx.auditFinding.findUnique({ where: { id: findingId }, select: { id: true, title: true, status: true, auditId: true } }).then((finding) => finding && finding.auditId === auditId ? finding : null)

  const listRootCauseAnalysesHandler = asyncHandler(async (request, response) => {
    const parsedIds = rootCauseAnalysisIdsSchema.safeParse({
      processId: String(request.params.processId),
      auditId: String(request.params.auditId),
      findingId: String(request.params.findingId),
    })
    if (!parsedIds.success) {
      response.status(400).json({ error: 'Invalid finding id' })
      return
    }
    const audit = await findAccessibleAudit(request, parsedIds.data.processId, parsedIds.data.auditId)
    if (!audit) {
      response.status(404).json({ error: 'Audit not found' })
      return
    }
    const finding = await findRootCauseFinding(audit.id, parsedIds.data.findingId)
    if (!finding) {
      response.status(404).json({ error: 'Finding not found' })
      return
    }
    const analyses = await db.auditRootCauseAnalysis.findMany({
      where: { findingId: finding.id },
      include: auditRootCauseAnalysisInclude,
      orderBy: [{ createdAt: 'asc' }],
    })
    response.json({ analyses: analyses.map(auditRootCauseAnalysisView) })
  })

  const getRootCauseAnalysisHandler = asyncHandler(async (request, response) => {
    const parsedIds = rootCauseAnalysisResourceIdsSchema.safeParse({
      processId: String(request.params.processId),
      auditId: String(request.params.auditId),
      findingId: String(request.params.findingId),
      analysisId: String(request.params.analysisId),
    })
    if (!parsedIds.success) {
      response.status(400).json({ error: 'Invalid root cause analysis id' })
      return
    }
    const audit = await findAccessibleAudit(request, parsedIds.data.processId, parsedIds.data.auditId)
    if (!audit) {
      response.status(404).json({ error: 'Audit not found' })
      return
    }
    const finding = await findRootCauseFinding(audit.id, parsedIds.data.findingId)
    if (!finding) {
      response.status(404).json({ error: 'Finding not found' })
      return
    }
    const analysis = await findAccessibleRootCauseAnalysis(finding.id, parsedIds.data.analysisId)
    if (!analysis) {
      response.status(404).json({ error: 'Root cause analysis not found' })
      return
    }
    response.json({ analysis: auditRootCauseAnalysisView(analysis) })
  })

  const createRootCauseAnalysisHandler = asyncHandler(async (request, response) => {
    const parsedIds = rootCauseAnalysisIdsSchema.safeParse({
      processId: String(request.params.processId),
      auditId: String(request.params.auditId),
      findingId: String(request.params.findingId),
    })
    if (!parsedIds.success) {
      response.status(400).json({ error: 'Invalid finding id' })
      return
    }
    const parsed = auditRootCauseAnalysisCreateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid root cause analysis data', details: parsed.error.issues })
      return
    }
    const audit = await findAccessibleAudit(request, parsedIds.data.processId, parsedIds.data.auditId)
    if (!audit) {
      response.status(404).json({ error: 'Audit not found' })
      return
    }
    const finding = await findRootCauseFinding(audit.id, parsedIds.data.findingId)
    if (!finding) {
      response.status(404).json({ error: 'Finding not found' })
      return
    }
    const findingError = verifiedRootCauseFindingError(finding)
    if (findingError) {
      response.status(findingError.status).json({ error: findingError.error, reason: findingError.reason })
      return
    }
    if (isTerminalAuditStatus(audit.status)) {
      response.status(409).json({ error: 'This audit is closed; no further changes are allowed' })
      return
    }
    const responsible = await resolveUserInCompany(parsed.data.responsibleId, audit.process.companyId, 'root cause responsible')
    if (!responsible.ok) {
      response.status(responsible.status).json({ error: responsible.error })
      return
    }
    const actor = auditActorOf(request)
    type CreateRootCauseAnalysisResult = null | { blocked: 'FINDING_VERIFIED' } | { analysis: AuditRootCauseAnalysisWithInclude }
    const result = await db.$transaction(async (tx): Promise<CreateRootCauseAnalysisResult> => {
      const locked = await lockAuditForWrite(tx, audit.id)
      if (!locked) return null
      const lockedFinding = await lockRootCauseFinding(tx, audit.id, finding.id)
      if (!lockedFinding) return null
      if (lockedFinding.status === AuditFindingStatus.VERIFIED) return { blocked: 'FINDING_VERIFIED' }
      if (typeof responsible.userId === 'string') await assertActiveAssignmentUser(tx, responsible.userId, audit.process.companyId, 'Root cause responsible')
      const created = await tx.auditRootCauseAnalysis.create({
        data: {
          findingId: lockedFinding.id,
          methodology: parsed.data.methodology,
          origin: 'MANUAL',
          problemDescription: parsed.data.problemDescription,
          responsibleId: responsible.userId,
          createdById: request.user!.id,
        },
        include: auditRootCauseAnalysisInclude,
      })
      await auditEventWrite(tx, {
        auditId: audit.id,
        eventType: 'ROOT_CAUSE_ANALYSIS_CREATED',
        summary: `Root cause analysis for finding "${lockedFinding.title}" created`,
        actor,
        changes: [
          { field: 'methodology', label: 'Methodology', previousValue: null, newValue: created.methodology },
          { field: 'problemDescription', label: 'Problem description', previousValue: null, newValue: created.problemDescription },
        ],
        metadata: { findingId: lockedFinding.id, analysisId: created.id },
      })
      return { analysis: created }
    })
    if (!result) {
      response.status(409).json({ error: 'This audit is closed; no further changes are allowed' })
      return
    }
    if ('blocked' in result) {
      response.status(409).json({ error: 'A verified finding cannot receive root cause changes', reason: result.blocked })
      return
    }
    response.status(201).json({ analysis: auditRootCauseAnalysisView(result.analysis) })
  })

  const updateRootCauseAnalysisHandler = asyncHandler(async (request, response) => {
    const parsedIds = rootCauseAnalysisResourceIdsSchema.safeParse({
      processId: String(request.params.processId),
      auditId: String(request.params.auditId),
      findingId: String(request.params.findingId),
      analysisId: String(request.params.analysisId),
    })
    if (!parsedIds.success) {
      response.status(400).json({ error: 'Invalid root cause analysis id' })
      return
    }
    const parsed = auditRootCauseAnalysisUpdateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid root cause analysis data', details: parsed.error.issues })
      return
    }
    const audit = await findAccessibleAudit(request, parsedIds.data.processId, parsedIds.data.auditId)
    if (!audit) {
      response.status(404).json({ error: 'Audit not found' })
      return
    }
    const existing = await findAccessibleRootCauseAnalysis(parsedIds.data.findingId, parsedIds.data.analysisId)
    if (!existing) {
      response.status(404).json({ error: 'Root cause analysis not found' })
      return
    }
    const finding = await findRootCauseFinding(audit.id, existing.findingId)
    if (!finding) {
      response.status(404).json({ error: 'Finding not found' })
      return
    }
    const findingError = verifiedRootCauseFindingError(finding)
    if (findingError) {
      response.status(findingError.status).json({ error: findingError.error, reason: findingError.reason })
      return
    }
    if (existing.status !== AuditRootCauseAnalysisStatus.DRAFT) {
      response.status(409).json({ error: 'A confirmed root cause analysis cannot be edited' })
      return
    }
    const responsible = parsed.data.responsibleId === undefined
      ? null
      : await resolveUserInCompany(parsed.data.responsibleId, audit.process.companyId, 'root cause responsible')
    if (responsible && !responsible.ok) {
      response.status(responsible.status).json({ error: responsible.error })
      return
    }
    const data: Prisma.AuditRootCauseAnalysisUncheckedUpdateInput = {}
    const changes: RiskAuditChange[] = []
    if (parsed.data.methodology !== undefined && parsed.data.methodology !== existing.methodology) {
      data.methodology = parsed.data.methodology
      changes.push({ field: 'methodology', label: 'Methodology', previousValue: existing.methodology, newValue: parsed.data.methodology })
    }
    if (parsed.data.problemDescription !== undefined && parsed.data.problemDescription !== existing.problemDescription) {
      data.problemDescription = parsed.data.problemDescription
      changes.push({ field: 'problemDescription', label: 'Problem description', previousValue: existing.problemDescription, newValue: parsed.data.problemDescription })
    }
    if (responsible && responsible.ok && responsible.userId !== existing.responsibleId) {
      data.responsibleId = responsible.userId
      changes.push({ field: 'responsibleId', label: 'Responsible', previousValue: existing.responsible?.name ?? null, newValue: responsible.userId })
    }
    if (changes.length === 0) {
      response.json({ analysis: auditRootCauseAnalysisView(existing) })
      return
    }
    const actor = auditActorOf(request)
    type UpdateResult = null | { blocked: 'FINDING_VERIFIED' } | { conflict: string } | { analysis: AuditRootCauseAnalysisWithInclude }
    const result = await db.$transaction(async (tx): Promise<UpdateResult> => {
      const lockedAudit = await lockAuditForWrite(tx, audit.id)
      if (!lockedAudit) return null
      const lockedFinding = await lockRootCauseFinding(tx, audit.id, existing.findingId)
      if (!lockedFinding) return null
      if (lockedFinding.status === AuditFindingStatus.VERIFIED) return { blocked: 'FINDING_VERIFIED' }
      const locked = await tx.auditRootCauseAnalysis.findUnique({ where: { id: existing.id }, include: auditRootCauseAnalysisInclude })
      if (!locked || locked.findingId !== parsedIds.data.findingId || locked.status !== AuditRootCauseAnalysisStatus.DRAFT) return { conflict: 'The root cause analysis changed before this update was applied; reload and try again' }
      if (data.methodology && data.methodology !== locked.methodology && locked.fiveWhySteps.length > 0) return { conflict: 'Remove the Five Whys steps before changing methodology' }
      if (typeof data.responsibleId === 'string') await assertActiveAssignmentUser(tx, data.responsibleId, audit.process.companyId, 'Root cause responsible')
      const updated = await tx.auditRootCauseAnalysis.update({ where: { id: existing.id }, data, include: auditRootCauseAnalysisInclude })
      await auditEventWrite(tx, {
        auditId: audit.id,
        eventType: 'ROOT_CAUSE_ANALYSIS_UPDATED',
        summary: `Root cause analysis ${updated.id} updated`,
        actor,
        changes,
        metadata: { findingId: lockedFinding.id, analysisId: updated.id },
      })
      return { analysis: updated }
    })
    if (!result) {
      response.status(409).json({ error: 'This audit is closed; no further changes are allowed' })
      return
    }
    if ('blocked' in result) {
      response.status(409).json({ error: 'A verified finding cannot receive root cause changes', reason: result.blocked })
      return
    }
    if ('conflict' in result) {
      response.status(409).json({ error: result.conflict })
      return
    }
    response.json({ analysis: auditRootCauseAnalysisView(result.analysis) })
  })

  const changeRootCauseAnalysisStatusHandler = asyncHandler(async (request, response) => {
    const parsedIds = rootCauseAnalysisResourceIdsSchema.safeParse({
      processId: String(request.params.processId),
      auditId: String(request.params.auditId),
      findingId: String(request.params.findingId),
      analysisId: String(request.params.analysisId),
    })
    if (!parsedIds.success) {
      response.status(400).json({ error: 'Invalid root cause analysis id' })
      return
    }
    const parsed = auditRootCauseAnalysisStatusChangeSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid root cause analysis status', details: parsed.error.issues })
      return
    }
    const audit = await findAccessibleAudit(request, parsedIds.data.processId, parsedIds.data.auditId)
    if (!audit) {
      response.status(404).json({ error: 'Audit not found' })
      return
    }
    const existing = await findAccessibleRootCauseAnalysis(parsedIds.data.findingId, parsedIds.data.analysisId)
    if (!existing) {
      response.status(404).json({ error: 'Root cause analysis not found' })
      return
    }
    const finding = await findRootCauseFinding(audit.id, existing.findingId)
    if (!finding) {
      response.status(404).json({ error: 'Finding not found' })
      return
    }
    const findingError = verifiedRootCauseFindingError(finding)
    if (findingError) {
      response.status(findingError.status).json({ error: findingError.error, reason: findingError.reason })
      return
    }
    if (!canTransitionAuditRootCauseAnalysis(existing.status, parsed.data.status)) {
      response.status(409).json({ error: 'Invalid root cause analysis status transition' })
      return
    }
    const actor = auditActorOf(request)
    type StatusResult = null | { blocked: 'FINDING_VERIFIED' } | { conflict: string } | { analysis: AuditRootCauseAnalysisWithInclude }
    const result = await db.$transaction(async (tx): Promise<StatusResult> => {
      const lockedAudit = await lockAuditForWrite(tx, audit.id)
      if (!lockedAudit) return null
      const lockedFinding = await lockRootCauseFinding(tx, audit.id, existing.findingId)
      if (!lockedFinding) return null
      if (lockedFinding.status === AuditFindingStatus.VERIFIED) return { blocked: 'FINDING_VERIFIED' }
      const locked = await tx.auditRootCauseAnalysis.findUnique({ where: { id: existing.id }, include: auditRootCauseAnalysisInclude })
      if (!locked || locked.findingId !== parsedIds.data.findingId || !canTransitionAuditRootCauseAnalysis(locked.status, parsed.data.status)) return { conflict: 'The root cause analysis changed before this transition was applied; reload and try again' }
      if (!locked.causes.some((cause) => cause.status === AuditRootCauseStatus.CONFIRMED)) return { conflict: 'At least one confirmed root cause is required' }
      if (locked.methodology === 'FIVE_WHYS') {
        const sequences = locked.fiveWhySteps.map((step) => step.sequence)
        if (sequences.length === 0 || sequences.some((sequence, index) => sequence !== index + 1)) return { conflict: 'Five Whys steps must be consecutive before confirmation' }
      }
      if (locked.methodology === 'ISHIKAWA' && !locked.causes.some((cause) => cause.status === AuditRootCauseStatus.CONFIRMED && Boolean(cause.ishikawaCategory?.trim()))) return { conflict: 'A confirmed Ishikawa cause must have a category' }
      const updated = await tx.auditRootCauseAnalysis.update({
        where: { id: existing.id },
        data: { status: AuditRootCauseAnalysisStatus.CONFIRMED, confirmedById: request.user!.id, confirmedAt: new Date() },
        include: auditRootCauseAnalysisInclude,
      })
      await auditEventWrite(tx, {
        auditId: audit.id,
        eventType: 'ROOT_CAUSE_ANALYSIS_STATUS_CHANGED',
        summary: 'Root cause analysis confirmed',
        actor,
        changes: [{ field: 'status', label: 'Status', previousValue: locked.status, newValue: updated.status }],
        metadata: { findingId: lockedFinding.id, analysisId: updated.id, previousStatus: locked.status, newStatus: updated.status },
      })
      return { analysis: updated }
    })
    if (!result) {
      response.status(409).json({ error: 'This audit is closed; no further changes are allowed' })
      return
    }
    if ('blocked' in result) {
      response.status(409).json({ error: 'A verified finding cannot receive root cause changes', reason: result.blocked })
      return
    }
    if ('conflict' in result) {
      response.status(409).json({ error: result.conflict })
      return
    }
    response.json({ analysis: auditRootCauseAnalysisView(result.analysis) })
  })

  app.get('/api/audits/:auditId/findings/:findingId/root-cause-analyses', authMiddleware, withAuditProcessParam(listRootCauseAnalysesHandler))
  app.get('/api/processes/:processId/audits/:auditId/findings/:findingId/root-cause-analyses', authMiddleware, listRootCauseAnalysesHandler)
  app.get('/api/audits/:auditId/findings/:findingId/root-cause-analyses/:analysisId', authMiddleware, withAuditProcessParam(getRootCauseAnalysisHandler))
  app.get('/api/processes/:processId/audits/:auditId/findings/:findingId/root-cause-analyses/:analysisId', authMiddleware, getRootCauseAnalysisHandler)
  app.post('/api/audits/:auditId/findings/:findingId/root-cause-analyses', authMiddleware, userWriteGuard, withAuditProcessParam(createRootCauseAnalysisHandler))
  app.post('/api/processes/:processId/audits/:auditId/findings/:findingId/root-cause-analyses', authMiddleware, userWriteGuard, createRootCauseAnalysisHandler)
  app.patch('/api/audits/:auditId/findings/:findingId/root-cause-analyses/:analysisId', authMiddleware, userWriteGuard, withAuditProcessParam(updateRootCauseAnalysisHandler))
  app.patch('/api/processes/:processId/audits/:auditId/findings/:findingId/root-cause-analyses/:analysisId', authMiddleware, userWriteGuard, updateRootCauseAnalysisHandler)
  app.post('/api/audits/:auditId/findings/:findingId/root-cause-analyses/:analysisId/status', authMiddleware, userWriteGuard, withAuditProcessParam(changeRootCauseAnalysisStatusHandler))
  app.post('/api/processes/:processId/audits/:auditId/findings/:findingId/root-cause-analyses/:analysisId/status', authMiddleware, userWriteGuard, changeRootCauseAnalysisStatusHandler)

  const createRootCauseHandler = asyncHandler(async (request, response) => {
    const parsedIds = rootCauseAnalysisResourceIdsSchema.safeParse({
      processId: String(request.params.processId),
      auditId: String(request.params.auditId),
      findingId: String(request.params.findingId),
      analysisId: String(request.params.analysisId),
    })
    if (!parsedIds.success) {
      response.status(400).json({ error: 'Invalid root cause analysis id' })
      return
    }
    const parsed = auditRootCauseCreateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid root cause data', details: parsed.error.issues })
      return
    }
    const audit = await findAccessibleAudit(request, parsedIds.data.processId, parsedIds.data.auditId)
    if (!audit) {
      response.status(404).json({ error: 'Audit not found' })
      return
    }
    const analysis = await findAccessibleRootCauseAnalysis(parsedIds.data.findingId, parsedIds.data.analysisId)
    if (!analysis) {
      response.status(404).json({ error: 'Root cause analysis not found' })
      return
    }
    const finding = await findRootCauseFinding(audit.id, analysis.findingId)
    if (!finding) {
      response.status(404).json({ error: 'Finding not found' })
      return
    }
    const findingError = verifiedRootCauseFindingError(finding)
    if (findingError) {
      response.status(findingError.status).json({ error: findingError.error, reason: findingError.reason })
      return
    }
    if (analysis.status !== AuditRootCauseAnalysisStatus.DRAFT) {
      response.status(409).json({ error: 'A confirmed root cause analysis cannot be edited' })
      return
    }
    if (analysis.methodology === 'ISHIKAWA' && !parsed.data.ishikawaCategory?.trim()) {
      response.status(400).json({ error: 'Ishikawa causes require a category' })
      return
    }
    const actor = auditActorOf(request)
    type CreateRootCauseResult = null | { blocked: 'FINDING_VERIFIED' } | { cause: AuditRootCauseAnalysisWithInclude['causes'][number] }
    const result = await db.$transaction(async (tx): Promise<CreateRootCauseResult> => {
      const lockedAudit = await lockAuditForWrite(tx, audit.id)
      if (!lockedAudit) return null
      const lockedFinding = await lockRootCauseFinding(tx, audit.id, analysis.findingId)
      if (!lockedFinding) return null
      if (lockedFinding.status === AuditFindingStatus.VERIFIED) return { blocked: 'FINDING_VERIFIED' }
      const locked = await tx.auditRootCauseAnalysis.findUnique({ where: { id: analysis.id }, include: auditRootCauseAnalysisInclude })
      if (!locked || locked.findingId !== parsedIds.data.findingId || locked.status !== AuditRootCauseAnalysisStatus.DRAFT) return null
      const created = await tx.auditRootCause.create({
        data: {
          analysisId: locked.id,
           findingId: lockedFinding.id,
          description: parsed.data.description,
          justification: parsed.data.justification ?? null,
          supportingEvidence: parsed.data.supportingEvidence ?? null,
          ishikawaCategory: parsed.data.ishikawaCategory ?? null,
          position: parsed.data.position ?? 0,
          createdById: request.user!.id,
        },
        include: auditRootCauseInclude,
      })
      await auditEventWrite(tx, {
        auditId: audit.id,
        eventType: 'ROOT_CAUSE_CREATED',
        summary: 'Root cause created',
        actor,
        changes: [{ field: 'description', label: 'Description', previousValue: null, newValue: created.description }],
        metadata: { findingId: lockedFinding.id, analysisId: locked.id, causeId: created.id },
      })
      return { cause: created }
    })
    if (!result) {
      response.status(409).json({ error: 'This audit or root cause analysis no longer accepts changes' })
      return
    }
    if ('blocked' in result) {
      response.status(409).json({ error: 'A verified finding cannot receive root cause changes', reason: result.blocked })
      return
    }
    response.status(201).json({ cause: auditRootCauseView(result.cause) })
  })

  const updateRootCauseHandler = asyncHandler(async (request, response) => {
    const parsedIds = rootCauseAnalysisResourceIdsSchema.extend({ causeId: idReference }).safeParse({
      processId: String(request.params.processId),
      auditId: String(request.params.auditId),
      findingId: String(request.params.findingId),
      analysisId: String(request.params.analysisId),
      causeId: String(request.params.causeId),
    })
    if (!parsedIds.success) {
      response.status(400).json({ error: 'Invalid root cause id' })
      return
    }
    const parsed = auditRootCauseUpdateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid root cause data', details: parsed.error.issues })
      return
    }
    const audit = await findAccessibleAudit(request, parsedIds.data.processId, parsedIds.data.auditId)
    if (!audit) {
      response.status(404).json({ error: 'Audit not found' })
      return
    }
    const analysis = await findAccessibleRootCauseAnalysis(parsedIds.data.findingId, parsedIds.data.analysisId)
    const existing = analysis?.causes.find((cause) => cause.id === parsedIds.data.causeId)
    if (!analysis || !existing) {
      response.status(404).json({ error: 'Root cause not found' })
      return
    }
    const finding = await findRootCauseFinding(audit.id, analysis.findingId)
    if (!finding) {
      response.status(404).json({ error: 'Finding not found' })
      return
    }
    const findingError = verifiedRootCauseFindingError(finding)
    if (findingError) {
      response.status(findingError.status).json({ error: findingError.error, reason: findingError.reason })
      return
    }
    if (analysis.status !== AuditRootCauseAnalysisStatus.DRAFT || existing.status !== AuditRootCauseStatus.POTENTIAL) {
      response.status(409).json({ error: 'Only potential causes in a draft analysis can be edited' })
      return
    }
    const nextCategory = parsed.data.ishikawaCategory !== undefined ? parsed.data.ishikawaCategory : existing.ishikawaCategory
    if (analysis.methodology === 'ISHIKAWA' && !nextCategory?.trim()) {
      response.status(400).json({ error: 'Ishikawa causes require a category' })
      return
    }
    const data: Prisma.AuditRootCauseUncheckedUpdateInput = {}
    const changes: RiskAuditChange[] = []
    if (parsed.data.description !== undefined && parsed.data.description !== existing.description) {
      data.description = parsed.data.description
      changes.push({ field: 'description', label: 'Description', previousValue: existing.description, newValue: parsed.data.description })
    }
    if (parsed.data.justification !== undefined && parsed.data.justification !== existing.justification) data.justification = parsed.data.justification
    if (parsed.data.supportingEvidence !== undefined && parsed.data.supportingEvidence !== existing.supportingEvidence) data.supportingEvidence = parsed.data.supportingEvidence
    if (parsed.data.ishikawaCategory !== undefined && parsed.data.ishikawaCategory !== existing.ishikawaCategory) data.ishikawaCategory = parsed.data.ishikawaCategory
    if (parsed.data.position !== undefined && parsed.data.position !== existing.position) data.position = parsed.data.position
    if (changes.length === 0 && Object.keys(data).length === 0) {
      response.json({ cause: auditRootCauseView(existing) })
      return
    }
    const actor = auditActorOf(request)
    type UpdateCauseResult = null | { blocked: 'FINDING_VERIFIED' } | { conflict: string } | { cause: AuditRootCauseAnalysisWithInclude['causes'][number] }
    const result = await db.$transaction(async (tx): Promise<UpdateCauseResult> => {
      const lockedAudit = await lockAuditForWrite(tx, audit.id)
      if (!lockedAudit) return null
      const lockedFinding = await lockRootCauseFinding(tx, audit.id, analysis.findingId)
      if (!lockedFinding) return null
      if (lockedFinding.status === AuditFindingStatus.VERIFIED) return { blocked: 'FINDING_VERIFIED' }
      const locked = await tx.auditRootCauseAnalysis.findUnique({ where: { id: analysis.id }, include: auditRootCauseAnalysisInclude })
      const lockedCause = locked?.causes.find((cause) => cause.id === existing.id)
      if (!locked || !lockedCause || locked.findingId !== parsedIds.data.findingId || locked.status !== AuditRootCauseAnalysisStatus.DRAFT || lockedCause.status !== AuditRootCauseStatus.POTENTIAL) return { conflict: 'The root cause changed before this update was applied; reload and try again' }
      const updated = await tx.auditRootCause.update({ where: { id: existing.id }, data, include: auditRootCauseInclude })
      await auditEventWrite(tx, {
        auditId: audit.id,
        eventType: 'ROOT_CAUSE_UPDATED',
        summary: 'Root cause updated',
        actor,
        changes,
        metadata: { findingId: lockedFinding.id, analysisId: locked.id, causeId: updated.id },
      })
      return { cause: updated }
    })
    if (!result) {
      response.status(409).json({ error: 'This audit is closed; no further changes are allowed' })
      return
    }
    if ('blocked' in result) {
      response.status(409).json({ error: 'A verified finding cannot receive root cause changes', reason: result.blocked })
      return
    }
    if ('conflict' in result) {
      response.status(409).json({ error: result.conflict })
      return
    }
    response.json({ cause: auditRootCauseView(result.cause) })
  })

  const changeRootCauseStatusHandler = asyncHandler(async (request, response) => {
    const parsedIds = rootCauseAnalysisResourceIdsSchema.extend({ causeId: idReference }).safeParse({
      processId: String(request.params.processId),
      auditId: String(request.params.auditId),
      findingId: String(request.params.findingId),
      analysisId: String(request.params.analysisId),
      causeId: String(request.params.causeId),
    })
    if (!parsedIds.success) {
      response.status(400).json({ error: 'Invalid root cause id' })
      return
    }
    const parsed = auditRootCauseStatusChangeSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid root cause status', details: parsed.error.issues })
      return
    }
    const audit = await findAccessibleAudit(request, parsedIds.data.processId, parsedIds.data.auditId)
    if (!audit) {
      response.status(404).json({ error: 'Audit not found' })
      return
    }
    const analysis = await findAccessibleRootCauseAnalysis(parsedIds.data.findingId, parsedIds.data.analysisId)
    const existing = analysis?.causes.find((cause) => cause.id === parsedIds.data.causeId)
    if (!analysis || !existing) {
      response.status(404).json({ error: 'Root cause not found' })
      return
    }
    const finding = await findRootCauseFinding(audit.id, analysis.findingId)
    if (!finding) {
      response.status(404).json({ error: 'Finding not found' })
      return
    }
    const findingError = verifiedRootCauseFindingError(finding)
    if (findingError) {
      response.status(findingError.status).json({ error: findingError.error, reason: findingError.reason })
      return
    }
    if (analysis.status !== AuditRootCauseAnalysisStatus.DRAFT) {
      response.status(409).json({ error: 'A confirmed root cause analysis cannot be edited' })
      return
    }
    if (!canTransitionAuditRootCause(existing.status, parsed.data.status)) {
      response.status(409).json({ error: 'Invalid root cause status transition' })
      return
    }
    const actor = auditActorOf(request)
    type CauseStatusResult = null | { blocked: 'FINDING_VERIFIED' } | { conflict: string } | { cause: AuditRootCauseAnalysisWithInclude['causes'][number] }
    const result = await db.$transaction(async (tx): Promise<CauseStatusResult> => {
      const lockedAudit = await lockAuditForWrite(tx, audit.id)
      if (!lockedAudit) return null
      const lockedFinding = await lockRootCauseFinding(tx, audit.id, analysis.findingId)
      if (!lockedFinding) return null
      if (lockedFinding.status === AuditFindingStatus.VERIFIED) return { blocked: 'FINDING_VERIFIED' }
      const locked = await tx.auditRootCauseAnalysis.findUnique({ where: { id: analysis.id }, include: auditRootCauseAnalysisInclude })
      const lockedCause = locked?.causes.find((cause) => cause.id === existing.id)
      if (!locked || !lockedCause || locked.findingId !== parsedIds.data.findingId || locked.status !== AuditRootCauseAnalysisStatus.DRAFT || !canTransitionAuditRootCause(lockedCause.status, parsed.data.status)) return { conflict: 'The root cause changed before this transition was applied; reload and try again' }
      const updated = await tx.auditRootCause.update({
        where: { id: existing.id },
        data: {
          status: parsed.data.status,
          ...(parsed.data.status === AuditRootCauseStatus.CONFIRMED ? { confirmedById: request.user!.id, confirmedAt: new Date() } : { confirmedById: null, confirmedAt: null }),
        },
        include: auditRootCauseInclude,
      })
      await auditEventWrite(tx, {
        auditId: audit.id,
        eventType: 'ROOT_CAUSE_STATUS_CHANGED',
        summary: `Root cause ${parsed.data.status.toLowerCase()}`,
        actor,
        changes: [{ field: 'status', label: 'Status', previousValue: lockedCause.status, newValue: updated.status }],
        metadata: { findingId: lockedFinding.id, analysisId: locked.id, causeId: updated.id, previousStatus: lockedCause.status, newStatus: updated.status },
      })
      return { cause: updated }
    })
    if (!result) {
      response.status(409).json({ error: 'This audit is closed; no further changes are allowed' })
      return
    }
    if ('blocked' in result) {
      response.status(409).json({ error: 'A verified finding cannot receive root cause changes', reason: result.blocked })
      return
    }
    if ('conflict' in result) {
      response.status(409).json({ error: result.conflict })
      return
    }
    response.json({ cause: auditRootCauseView(result.cause) })
  })

  app.post('/api/audits/:auditId/findings/:findingId/root-cause-analyses/:analysisId/causes', authMiddleware, userWriteGuard, withAuditProcessParam(createRootCauseHandler))
  app.post('/api/processes/:processId/audits/:auditId/findings/:findingId/root-cause-analyses/:analysisId/causes', authMiddleware, userWriteGuard, createRootCauseHandler)
  app.patch('/api/audits/:auditId/findings/:findingId/root-cause-analyses/:analysisId/causes/:causeId', authMiddleware, userWriteGuard, withAuditProcessParam(updateRootCauseHandler))
  app.patch('/api/processes/:processId/audits/:auditId/findings/:findingId/root-cause-analyses/:analysisId/causes/:causeId', authMiddleware, userWriteGuard, updateRootCauseHandler)
  app.post('/api/audits/:auditId/findings/:findingId/root-cause-analyses/:analysisId/causes/:causeId/status', authMiddleware, userWriteGuard, withAuditProcessParam(changeRootCauseStatusHandler))
  app.post('/api/processes/:processId/audits/:auditId/findings/:findingId/root-cause-analyses/:analysisId/causes/:causeId/status', authMiddleware, userWriteGuard, changeRootCauseStatusHandler)

  const createFiveWhyStepHandler = asyncHandler(async (request, response) => {
    const parsedIds = rootCauseAnalysisResourceIdsSchema.safeParse({
      processId: String(request.params.processId),
      auditId: String(request.params.auditId),
      findingId: String(request.params.findingId),
      analysisId: String(request.params.analysisId),
    })
    if (!parsedIds.success) {
      response.status(400).json({ error: 'Invalid root cause analysis id' })
      return
    }
    const parsed = auditRootCauseFiveWhyStepCreateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid Five Whys step data', details: parsed.error.issues })
      return
    }
    const audit = await findAccessibleAudit(request, parsedIds.data.processId, parsedIds.data.auditId)
    if (!audit) {
      response.status(404).json({ error: 'Audit not found' })
      return
    }
    const analysis = await findAccessibleRootCauseAnalysis(parsedIds.data.findingId, parsedIds.data.analysisId)
    if (!analysis) {
      response.status(404).json({ error: 'Root cause analysis not found' })
      return
    }
    const finding = await findRootCauseFinding(audit.id, analysis.findingId)
    if (!finding) {
      response.status(404).json({ error: 'Finding not found' })
      return
    }
    const findingError = verifiedRootCauseFindingError(finding)
    if (findingError) {
      response.status(findingError.status).json({ error: findingError.error, reason: findingError.reason })
      return
    }
    if (analysis.status !== AuditRootCauseAnalysisStatus.DRAFT || analysis.methodology !== 'FIVE_WHYS') {
      response.status(409).json({ error: 'Five Whys steps require a draft FIVE_WHYS analysis' })
      return
    }
    if (analysis.fiveWhySteps.some((step) => step.sequence === parsed.data.sequence)) {
      response.status(409).json({ error: 'The Five Whys sequence already exists' })
      return
    }
    const actor = auditActorOf(request)
    type CreateFiveWhyStepResult = null | { blocked: 'FINDING_VERIFIED' } | { step: AuditRootCauseAnalysisWithInclude['fiveWhySteps'][number] }
    const result = await db.$transaction(async (tx): Promise<CreateFiveWhyStepResult> => {
      const lockedAudit = await lockAuditForWrite(tx, audit.id)
      if (!lockedAudit) return null
      const lockedFinding = await lockRootCauseFinding(tx, audit.id, analysis.findingId)
      if (!lockedFinding) return null
      if (lockedFinding.status === AuditFindingStatus.VERIFIED) return { blocked: 'FINDING_VERIFIED' }
      const locked = await tx.auditRootCauseAnalysis.findUnique({ where: { id: analysis.id }, include: auditRootCauseAnalysisInclude })
      if (!locked || locked.findingId !== parsedIds.data.findingId || locked.status !== AuditRootCauseAnalysisStatus.DRAFT || locked.methodology !== 'FIVE_WHYS') return null
      if (locked.fiveWhySteps.some((item) => item.sequence === parsed.data.sequence)) return null
      const created = await tx.auditRootCauseFiveWhyStep.create({
        data: {
          analysisId: locked.id,
          sequence: parsed.data.sequence,
          question: parsed.data.question,
          answer: parsed.data.answer,
        },
      })
      await auditEventWrite(tx, {
        auditId: audit.id,
        eventType: 'ROOT_CAUSE_FIVE_WHY_STEP_CREATED',
        summary: `Five Whys step ${created.sequence} created`,
        actor,
        metadata: { findingId: lockedFinding.id, analysisId: locked.id, stepId: created.id, sequence: created.sequence },
      })
      return { step: created }
    })
    if (!result) {
      response.status(409).json({ error: 'The Five Whys step changed before it was created; reload and try again' })
      return
    }
    if ('blocked' in result) {
      response.status(409).json({ error: 'A verified finding cannot receive root cause changes', reason: result.blocked })
      return
    }
    response.status(201).json({ step: auditRootCauseFiveWhyStepView(result.step) })
  })

  const updateFiveWhyStepHandler = asyncHandler(async (request, response) => {
    const parsedIds = rootCauseAnalysisResourceIdsSchema.extend({ stepId: idReference }).safeParse({
      processId: String(request.params.processId),
      auditId: String(request.params.auditId),
      findingId: String(request.params.findingId),
      analysisId: String(request.params.analysisId),
      stepId: String(request.params.stepId),
    })
    if (!parsedIds.success) {
      response.status(400).json({ error: 'Invalid Five Whys step id' })
      return
    }
    const parsed = auditRootCauseFiveWhyStepUpdateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid Five Whys step data', details: parsed.error.issues })
      return
    }
    const audit = await findAccessibleAudit(request, parsedIds.data.processId, parsedIds.data.auditId)
    if (!audit) {
      response.status(404).json({ error: 'Audit not found' })
      return
    }
    const analysis = await findAccessibleRootCauseAnalysis(parsedIds.data.findingId, parsedIds.data.analysisId)
    const existing = analysis?.fiveWhySteps.find((step) => step.id === parsedIds.data.stepId)
    if (!analysis || !existing) {
      response.status(404).json({ error: 'Five Whys step not found' })
      return
    }
    const finding = await findRootCauseFinding(audit.id, analysis.findingId)
    if (!finding) {
      response.status(404).json({ error: 'Finding not found' })
      return
    }
    const findingError = verifiedRootCauseFindingError(finding)
    if (findingError) {
      response.status(findingError.status).json({ error: findingError.error, reason: findingError.reason })
      return
    }
    if (analysis.status !== AuditRootCauseAnalysisStatus.DRAFT || analysis.methodology !== 'FIVE_WHYS') {
      response.status(409).json({ error: 'Only steps in a draft FIVE_WHYS analysis can be edited' })
      return
    }
    if (parsed.data.sequence !== undefined && parsed.data.sequence !== existing.sequence && analysis.fiveWhySteps.some((step) => step.id !== existing.id && step.sequence === parsed.data.sequence)) {
      response.status(409).json({ error: 'The Five Whys sequence already exists' })
      return
    }
    const data: Prisma.AuditRootCauseFiveWhyStepUncheckedUpdateInput = {}
    const changes: RiskAuditChange[] = []
    if (parsed.data.sequence !== undefined && parsed.data.sequence !== existing.sequence) {
      data.sequence = parsed.data.sequence
      changes.push({ field: 'sequence', label: 'Sequence', previousValue: existing.sequence, newValue: parsed.data.sequence })
    }
    if (parsed.data.question !== undefined && parsed.data.question !== existing.question) {
      data.question = parsed.data.question
      changes.push({ field: 'question', label: 'Question', previousValue: existing.question, newValue: parsed.data.question })
    }
    if (parsed.data.answer !== undefined && parsed.data.answer !== existing.answer) {
      data.answer = parsed.data.answer
      changes.push({ field: 'answer', label: 'Answer', previousValue: existing.answer, newValue: parsed.data.answer })
    }
    if (changes.length === 0) {
      response.json({ step: auditRootCauseFiveWhyStepView(existing) })
      return
    }
    const actor = auditActorOf(request)
    type UpdateStepResult = null | { blocked: 'FINDING_VERIFIED' } | { conflict: string } | { step: AuditRootCauseAnalysisWithInclude['fiveWhySteps'][number] }
    const result = await db.$transaction(async (tx): Promise<UpdateStepResult> => {
      const lockedAudit = await lockAuditForWrite(tx, audit.id)
      if (!lockedAudit) return null
      const lockedFinding = await lockRootCauseFinding(tx, audit.id, analysis.findingId)
      if (!lockedFinding) return null
      if (lockedFinding.status === AuditFindingStatus.VERIFIED) return { blocked: 'FINDING_VERIFIED' }
      const locked = await tx.auditRootCauseAnalysis.findUnique({ where: { id: analysis.id }, include: auditRootCauseAnalysisInclude })
      const lockedStep = locked?.fiveWhySteps.find((step) => step.id === existing.id)
      if (!locked || !lockedStep || locked.findingId !== parsedIds.data.findingId || locked.status !== AuditRootCauseAnalysisStatus.DRAFT || locked.methodology !== 'FIVE_WHYS') return { conflict: 'The Five Whys step changed before this update was applied; reload and try again' }
      if (typeof data.sequence === 'number' && locked.fiveWhySteps.some((step) => step.id !== existing.id && step.sequence === data.sequence)) return { conflict: 'The Five Whys sequence already exists' }
      const updated = await tx.auditRootCauseFiveWhyStep.update({ where: { id: existing.id }, data })
      await auditEventWrite(tx, {
        auditId: audit.id,
        eventType: 'ROOT_CAUSE_FIVE_WHY_STEP_UPDATED',
        summary: `Five Whys step ${updated.sequence} updated`,
        actor,
        changes,
        metadata: { findingId: lockedFinding.id, analysisId: locked.id, stepId: updated.id },
      })
      return { step: updated }
    })
    if (!result) {
      response.status(409).json({ error: 'This audit is closed; no further changes are allowed' })
      return
    }
    if ('blocked' in result) {
      response.status(409).json({ error: 'A verified finding cannot receive root cause changes', reason: result.blocked })
      return
    }
    if ('conflict' in result) {
      response.status(409).json({ error: result.conflict })
      return
    }
    response.json({ step: auditRootCauseFiveWhyStepView(result.step) })
  })

  const deleteFiveWhyStepHandler = asyncHandler(async (request, response) => {
    const parsedIds = rootCauseAnalysisResourceIdsSchema.extend({ stepId: idReference }).safeParse({
      processId: String(request.params.processId),
      auditId: String(request.params.auditId),
      findingId: String(request.params.findingId),
      analysisId: String(request.params.analysisId),
      stepId: String(request.params.stepId),
    })
    if (!parsedIds.success) {
      response.status(400).json({ error: 'Invalid Five Whys step id' })
      return
    }
    const audit = await findAccessibleAudit(request, parsedIds.data.processId, parsedIds.data.auditId)
    if (!audit) {
      response.status(404).json({ error: 'Audit not found' })
      return
    }
    const analysis = await findAccessibleRootCauseAnalysis(parsedIds.data.findingId, parsedIds.data.analysisId)
    const stepExists = analysis?.fiveWhySteps.some((step) => step.id === parsedIds.data.stepId)
    if (!analysis || !stepExists) {
      response.status(404).json({ error: 'Five Whys step not found' })
      return
    }
    const finding = await findRootCauseFinding(audit.id, analysis.findingId)
    if (!finding) {
      response.status(404).json({ error: 'Finding not found' })
      return
    }
    const findingError = verifiedRootCauseFindingError(finding)
    if (findingError) {
      response.status(findingError.status).json({ error: findingError.error, reason: findingError.reason })
      return
    }
    if (analysis.status !== AuditRootCauseAnalysisStatus.DRAFT || analysis.methodology !== 'FIVE_WHYS') {
      response.status(409).json({ error: 'Only steps in a draft FIVE_WHYS analysis can be deleted' })
      return
    }
    const actor = auditActorOf(request)
    type DeleteFiveWhyStepResult = null | { blocked: 'FINDING_VERIFIED' } | { step: AuditRootCauseAnalysisWithInclude['fiveWhySteps'][number] }
    const result = await db.$transaction(async (tx): Promise<DeleteFiveWhyStepResult> => {
      const lockedAudit = await lockAuditForWrite(tx, audit.id)
      if (!lockedAudit) return null
      const lockedFinding = await lockRootCauseFinding(tx, audit.id, analysis.findingId)
      if (!lockedFinding) return null
      if (lockedFinding.status === AuditFindingStatus.VERIFIED) return { blocked: 'FINDING_VERIFIED' }
      const locked = await tx.auditRootCauseAnalysis.findUnique({ where: { id: analysis.id }, include: auditRootCauseAnalysisInclude })
      const step = locked?.fiveWhySteps.find((item) => item.id === parsedIds.data.stepId)
      if (!locked || !step || locked.findingId !== parsedIds.data.findingId || locked.status !== AuditRootCauseAnalysisStatus.DRAFT || locked.methodology !== 'FIVE_WHYS') return null
      await tx.auditRootCauseFiveWhyStep.delete({ where: { id: step.id } })
      await auditEventWrite(tx, {
        auditId: audit.id,
        eventType: 'ROOT_CAUSE_FIVE_WHY_STEP_DELETED',
        summary: `Five Whys step ${step.sequence} deleted`,
        actor,
        metadata: { findingId: lockedFinding.id, analysisId: locked.id, stepId: step.id, sequence: step.sequence },
      })
      return { step }
    })
    if (!result) {
      response.status(409).json({ error: 'The Five Whys step changed before it was deleted; reload and try again' })
      return
    }
    if ('blocked' in result) {
      response.status(409).json({ error: 'A verified finding cannot receive root cause changes', reason: result.blocked })
      return
    }
    response.status(204).send()
  })

  app.post('/api/audits/:auditId/findings/:findingId/root-cause-analyses/:analysisId/five-why-steps', authMiddleware, userWriteGuard, withAuditProcessParam(createFiveWhyStepHandler))
  app.post('/api/processes/:processId/audits/:auditId/findings/:findingId/root-cause-analyses/:analysisId/five-why-steps', authMiddleware, userWriteGuard, createFiveWhyStepHandler)
  app.patch('/api/audits/:auditId/findings/:findingId/root-cause-analyses/:analysisId/five-why-steps/:stepId', authMiddleware, userWriteGuard, withAuditProcessParam(updateFiveWhyStepHandler))
  app.patch('/api/processes/:processId/audits/:auditId/findings/:findingId/root-cause-analyses/:analysisId/five-why-steps/:stepId', authMiddleware, userWriteGuard, updateFiveWhyStepHandler)
  app.delete('/api/audits/:auditId/findings/:findingId/root-cause-analyses/:analysisId/five-why-steps/:stepId', authMiddleware, userWriteGuard, withAuditProcessParam(deleteFiveWhyStepHandler))
  app.delete('/api/processes/:processId/audits/:auditId/findings/:findingId/root-cause-analyses/:analysisId/five-why-steps/:stepId', authMiddleware, userWriteGuard, deleteFiveWhyStepHandler)

  // ---- Acciones correctivas ----

  // ---- Acciones correctivas ----
  const findAccessibleAction = async (auditId: string, actionId: string) => {
    const parsed = idReference.safeParse(actionId)
    if (!parsed.success) return null
    return db.auditCorrectiveAction.findFirst({
      where: { id: parsed.data, finding: { auditId } },
      include: auditActionInclude,
    })
  }

  const actionCauseIdsSchema = z.object({
    processId: idReference,
    auditId: idReference,
    findingId: idReference,
    actionId: idReference,
  })
  const actionCauseResourceIdsSchema = actionCauseIdsSchema.extend({ causeId: idReference })
  const rootCauseActionsIdsSchema = rootCauseAnalysisResourceIdsSchema.extend({ causeId: idReference })

  const findActionForFinding = async (auditId: string, findingId: string, actionId: string) => {
    const action = await findAccessibleAction(auditId, actionId)
    return action && action.findingId === findingId ? action : null
  }

  const parseCauseLinkQuery = (request: Request) => auditCorrectiveActionCauseQuerySchema.safeParse({ history: request.query.history })

  const listActionCauseLinksHandler = asyncHandler(async (request, response) => {
    const parsedIds = actionCauseIdsSchema.safeParse({
      processId: String(request.params.processId),
      auditId: String(request.params.auditId),
      findingId: String(request.params.findingId),
      actionId: String(request.params.actionId),
    })
    if (!parsedIds.success) {
      response.status(400).json({ error: 'Invalid corrective action id' })
      return
    }
    const parsedQuery = parseCauseLinkQuery(request)
    if (!parsedQuery.success) {
      response.status(400).json({ error: 'Invalid cause link query', details: parsedQuery.error.issues })
      return
    }
    const audit = await findAccessibleAudit(request, parsedIds.data.processId, parsedIds.data.auditId)
    if (!audit) {
      response.status(404).json({ error: 'Audit not found' })
      return
    }
    const finding = await findRootCauseFinding(audit.id, parsedIds.data.findingId)
    const action = await findActionForFinding(audit.id, parsedIds.data.findingId, parsedIds.data.actionId)
    if (!finding || !action) {
      response.status(404).json({ error: 'Corrective action not found' })
      return
    }
    const associations = await db.auditCorrectiveActionCause.findMany({
      where: { findingId: finding.id, actionId: action.id, ...(parsedQuery.data.history ? {} : { isActive: true }) },
      include: auditCorrectiveActionCauseInclude,
      orderBy: [{ linkedAt: 'asc' }],
    })
    response.json({ associations: associations.map(auditCorrectiveActionCauseView) })
  })

  const listEligibleRootCausesHandler = asyncHandler(async (request, response) => {
    const parsedIds = z.object({ processId: idReference, auditId: idReference, findingId: idReference }).safeParse({
      processId: String(request.params.processId),
      auditId: String(request.params.auditId),
      findingId: String(request.params.findingId),
    })
    if (!parsedIds.success) {
      response.status(400).json({ error: 'Invalid finding id' })
      return
    }
    const audit = await findAccessibleAudit(request, parsedIds.data.processId, parsedIds.data.auditId)
    if (!audit) {
      response.status(404).json({ error: 'Audit not found' })
      return
    }
    const finding = await findRootCauseFinding(audit.id, parsedIds.data.findingId)
    if (!finding) {
      response.status(404).json({ error: 'Finding not found' })
      return
    }
    const causes = await db.auditRootCause.findMany({
      where: { findingId: finding.id, status: 'CONFIRMED', analysis: { status: 'CONFIRMED' } },
      include: auditRootCauseEligibilityInclude,
      orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
    })
    response.json({ causes: causes.map(auditRootCauseEligibleView) })
  })

  const linkRootCausesHandler = asyncHandler(async (request, response) => {
    const parsedIds = actionCauseIdsSchema.safeParse({
      processId: String(request.params.processId),
      auditId: String(request.params.auditId),
      findingId: String(request.params.findingId),
      actionId: String(request.params.actionId),
    })
    if (!parsedIds.success) {
      response.status(400).json({ error: 'Invalid corrective action id' })
      return
    }
    const parsed = auditCorrectiveActionCauseLinkSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid cause link data', details: parsed.error.issues })
      return
    }
    const audit = await findAccessibleAudit(request, parsedIds.data.processId, parsedIds.data.auditId)
    if (!audit) {
      response.status(404).json({ error: 'Audit not found' })
      return
    }
    const finding = await findRootCauseFinding(audit.id, parsedIds.data.findingId)
    const action = await findActionForFinding(audit.id, parsedIds.data.findingId, parsedIds.data.actionId)
    if (!finding || !action) {
      response.status(404).json({ error: 'Corrective action not found' })
      return
    }
    if (isTerminalAuditStatus(audit.status) || finding.status === AuditFindingStatus.VERIFIED || action.status === AuditCorrectiveActionStatus.COMPLETED || action.status === AuditCorrectiveActionStatus.CANCELLED) {
      response.status(409).json({ error: 'This audit, finding or corrective action does not accept cause links' })
      return
    }
    const actor = auditActorOf(request)
    type LinkResult = null | { conflict: string } | { associations: AuditCorrectiveActionCauseWithInclude[] }
    const result = await db.$transaction(async (tx): Promise<LinkResult> => {
      const lockedAudit = await lockAuditForWrite(tx, audit.id)
      if (!lockedAudit) return null
      const lockedFinding = await tx.auditFinding.findUnique({ where: { id: finding.id }, select: { id: true, auditId: true, status: true } })
      const lockedAction = await tx.auditCorrectiveAction.findUnique({ where: { id: action.id }, include: auditActionInclude })
      if (!lockedFinding || lockedFinding.auditId !== audit.id || lockedFinding.status === AuditFindingStatus.VERIFIED || !lockedAction || lockedAction.findingId !== finding.id || lockedAction.status === AuditCorrectiveActionStatus.COMPLETED || lockedAction.status === AuditCorrectiveActionStatus.CANCELLED) return { conflict: 'The finding or corrective action changed before linking was applied' }
      const causes = await tx.auditRootCause.findMany({
        where: { id: { in: parsed.data.causeIds }, findingId: finding.id, status: 'CONFIRMED', analysis: { status: 'CONFIRMED' } },
        include: auditRootCauseEligibilityInclude,
      })
      if (causes.length !== parsed.data.causeIds.length) return { conflict: 'All causes must be confirmed and belong to a confirmed analysis of this finding' }
      const existingLinks = await tx.auditCorrectiveActionCause.findMany({
        where: { findingId: finding.id, actionId: action.id, causeId: { in: parsed.data.causeIds } },
        include: auditCorrectiveActionCauseInclude,
      })
      if (existingLinks.some((link) => link.isActive)) return { conflict: 'One or more causes are already linked to this corrective action' }
      const now = new Date()
      const associations: AuditCorrectiveActionCauseWithInclude[] = []
      for (const cause of causes) {
        const previous = existingLinks.find((link) => link.causeId === cause.id)
        const association = previous
          ? await tx.auditCorrectiveActionCause.update({
              where: { id: previous.id },
              data: { isActive: true, linkedAt: now, linkedById: request.user!.id, removedAt: null, removedById: null },
              include: auditCorrectiveActionCauseInclude,
            })
          : await tx.auditCorrectiveActionCause.create({
              data: { findingId: finding.id, actionId: action.id, causeId: cause.id, isActive: true, linkedAt: now, linkedById: request.user!.id },
              include: auditCorrectiveActionCauseInclude,
            })
        associations.push(association)
        await auditEventWrite(tx, {
          auditId: audit.id,
          eventType: 'CORRECTIVE_ACTION_CAUSE_LINKED',
          summary: `Root cause linked to corrective action "${action.title}"`,
          actor,
          changes: [
            { field: 'isActive', label: 'Active', previousValue: previous?.isActive ?? null, newValue: true },
            { field: 'linkedAt', label: 'Linked at', previousValue: auditValue(previous?.linkedAt ?? null), newValue: auditValue(now) },
          ],
          metadata: {
            findingId: finding.id,
            analysisId: cause.analysis.id,
            causeId: cause.id,
            actionId: action.id,
            associationId: association.id,
            relinked: Boolean(previous),
            previousRemovedAt: auditValue(previous?.removedAt ?? null),
          },
        })
      }
      return { associations }
    })
    if (!result) {
      response.status(409).json({ error: 'This audit is closed; no further changes are allowed' })
      return
    }
    if ('conflict' in result) {
      response.status(409).json({ error: result.conflict })
      return
    }
    response.status(201).json({ associations: result.associations.map(auditCorrectiveActionCauseView) })
  })

  const unlinkRootCauseHandler = asyncHandler(async (request, response) => {
    const parsedIds = actionCauseResourceIdsSchema.safeParse({
      processId: String(request.params.processId),
      auditId: String(request.params.auditId),
      findingId: String(request.params.findingId),
      actionId: String(request.params.actionId),
      causeId: String(request.params.causeId),
    })
    if (!parsedIds.success) {
      response.status(400).json({ error: 'Invalid cause link id' })
      return
    }
    const audit = await findAccessibleAudit(request, parsedIds.data.processId, parsedIds.data.auditId)
    if (!audit) {
      response.status(404).json({ error: 'Audit not found' })
      return
    }
    const finding = await findRootCauseFinding(audit.id, parsedIds.data.findingId)
    const action = await findActionForFinding(audit.id, parsedIds.data.findingId, parsedIds.data.actionId)
    if (!finding || !action) {
      response.status(404).json({ error: 'Corrective action not found' })
      return
    }
    if (isTerminalAuditStatus(audit.status) || finding.status === AuditFindingStatus.VERIFIED || action.status === AuditCorrectiveActionStatus.COMPLETED || action.status === AuditCorrectiveActionStatus.CANCELLED) {
      response.status(409).json({ error: 'This audit, finding or corrective action does not accept cause link changes' })
      return
    }
    const existing = await db.auditCorrectiveActionCause.findFirst({
      where: { findingId: finding.id, actionId: action.id, causeId: parsedIds.data.causeId, isActive: true },
      include: auditCorrectiveActionCauseInclude,
    })
    if (!existing) {
      response.status(404).json({ error: 'Active cause link not found' })
      return
    }
    const actor = auditActorOf(request)
    type UnlinkResult = null | { conflict: string } | { association: AuditCorrectiveActionCauseWithInclude }
    const result = await db.$transaction(async (tx): Promise<UnlinkResult> => {
      const lockedAudit = await lockAuditForWrite(tx, audit.id)
      if (!lockedAudit) return null
      const lockedFinding = await tx.auditFinding.findUnique({ where: { id: finding.id }, select: { id: true, auditId: true, status: true } })
      const lockedAction = await tx.auditCorrectiveAction.findUnique({ where: { id: action.id }, include: auditActionInclude })
      const lockedLink = await tx.auditCorrectiveActionCause.findUnique({ where: { id: existing.id }, include: auditCorrectiveActionCauseInclude })
      if (!lockedFinding || lockedFinding.auditId !== audit.id || lockedFinding.status === AuditFindingStatus.VERIFIED || !lockedAction || lockedAction.findingId !== finding.id || lockedAction.status === AuditCorrectiveActionStatus.COMPLETED || lockedAction.status === AuditCorrectiveActionStatus.CANCELLED || !lockedLink || !lockedLink.isActive) return { conflict: 'The cause link changed before it could be removed' }
      const now = new Date()
      const association = await tx.auditCorrectiveActionCause.update({
        where: { id: lockedLink.id },
        data: { isActive: false, removedAt: now, removedById: request.user!.id },
        include: auditCorrectiveActionCauseInclude,
      })
      await auditEventWrite(tx, {
        auditId: audit.id,
        eventType: 'CORRECTIVE_ACTION_CAUSE_UNLINKED',
        summary: `Root cause unlinked from corrective action "${action.title}"`,
        actor,
        changes: [
          { field: 'isActive', label: 'Active', previousValue: true, newValue: false },
          { field: 'removedAt', label: 'Removed at', previousValue: null, newValue: auditValue(now) },
        ],
        metadata: {
          findingId: finding.id,
          analysisId: lockedLink.cause.analysis.id,
          causeId: lockedLink.causeId,
          actionId: action.id,
          associationId: association.id,
          previousLinkedAt: auditValue(lockedLink.linkedAt),
        },
      })
      return { association }
    })
    if (!result) {
      response.status(409).json({ error: 'This audit is closed; no further changes are allowed' })
      return
    }
    if ('conflict' in result) {
      response.status(409).json({ error: result.conflict })
      return
    }
    response.json({ association: auditCorrectiveActionCauseView(result.association) })
  })

  const listCauseActionLinksHandler = asyncHandler(async (request, response) => {
    const parsedIds = rootCauseActionsIdsSchema.safeParse({
      processId: String(request.params.processId),
      auditId: String(request.params.auditId),
      findingId: String(request.params.findingId),
      analysisId: String(request.params.analysisId),
      causeId: String(request.params.causeId),
    })
    if (!parsedIds.success) {
      response.status(400).json({ error: 'Invalid root cause id' })
      return
    }
    const parsedQuery = parseCauseLinkQuery(request)
    if (!parsedQuery.success) {
      response.status(400).json({ error: 'Invalid cause link query', details: parsedQuery.error.issues })
      return
    }
    const audit = await findAccessibleAudit(request, parsedIds.data.processId, parsedIds.data.auditId)
    if (!audit) {
      response.status(404).json({ error: 'Audit not found' })
      return
    }
    const analysis = await findAccessibleRootCauseAnalysis(parsedIds.data.findingId, parsedIds.data.analysisId)
    const cause = analysis?.causes.find((item) => item.id === parsedIds.data.causeId)
    if (!analysis || !cause) {
      response.status(404).json({ error: 'Root cause not found' })
      return
    }
    const associations = await db.auditCorrectiveActionCause.findMany({
      where: { findingId: parsedIds.data.findingId, causeId: cause.id, ...(parsedQuery.data.history ? {} : { isActive: true }) },
      include: auditCorrectiveActionCauseInclude,
      orderBy: [{ linkedAt: 'asc' }],
    })
    response.json({ associations: associations.map(auditCorrectiveActionCauseView) })
  })

  app.get('/api/audits/:auditId/findings/:findingId/actions/:actionId/causes', authMiddleware, withAuditProcessParam(listActionCauseLinksHandler))
  app.get('/api/processes/:processId/audits/:auditId/findings/:findingId/actions/:actionId/causes', authMiddleware, listActionCauseLinksHandler)
  app.post('/api/audits/:auditId/findings/:findingId/actions/:actionId/causes', authMiddleware, userWriteGuard, withAuditProcessParam(linkRootCausesHandler))
  app.post('/api/processes/:processId/audits/:auditId/findings/:findingId/actions/:actionId/causes', authMiddleware, userWriteGuard, linkRootCausesHandler)
  app.delete('/api/audits/:auditId/findings/:findingId/actions/:actionId/causes/:causeId', authMiddleware, userWriteGuard, withAuditProcessParam(unlinkRootCauseHandler))
  app.delete('/api/processes/:processId/audits/:auditId/findings/:findingId/actions/:actionId/causes/:causeId', authMiddleware, userWriteGuard, unlinkRootCauseHandler)
  app.get('/api/audits/:auditId/findings/:findingId/eligible-root-causes', authMiddleware, withAuditProcessParam(listEligibleRootCausesHandler))
  app.get('/api/processes/:processId/audits/:auditId/findings/:findingId/eligible-root-causes', authMiddleware, listEligibleRootCausesHandler)
  app.get('/api/audits/:auditId/findings/:findingId/root-cause-analyses/:analysisId/causes/:causeId/actions', authMiddleware, withAuditProcessParam(listCauseActionLinksHandler))
  app.get('/api/processes/:processId/audits/:auditId/findings/:findingId/root-cause-analyses/:analysisId/causes/:causeId/actions', authMiddleware, listCauseActionLinksHandler)

  const listAuditActionsHandler = asyncHandler(async (request, response) => {
    const audit = await findAccessibleAudit(request, String(request.params.processId), String(request.params.auditId))
    if (!audit) {
      response.status(404).json({ error: 'Audit not found' })
      return
    }
    const actions = await db.auditCorrectiveAction.findMany({
      where: { finding: { auditId: audit.id } },
      include: auditActionInclude,
      orderBy: [{ createdAt: 'asc' }],
    })
    response.json({ actions: actions.map(auditActionView) })
  })
  app.get('/api/audits/:auditId/actions', authMiddleware, withAuditProcessParam(listAuditActionsHandler))
  app.get('/api/processes/:processId/audits/:auditId/actions', authMiddleware, listAuditActionsHandler)

  const generateHistoricalActionTicketHandler = asyncHandler(async (request, response) => {
    const parsedIds = z.object({ processId: idReference, auditId: idReference, actionId: idReference }).safeParse({
      processId: String(request.params.processId),
      auditId: String(request.params.auditId),
      actionId: String(request.params.actionId),
    })
    if (!parsedIds.success) {
      response.status(400).json({ error: 'Invalid action id' })
      return
    }
    const audit = await findAccessibleAudit(request, parsedIds.data.processId, parsedIds.data.auditId)
    if (!audit) {
      response.status(404).json({ error: 'Audit not found' })
      return
    }
    const existing = await findAccessibleAction(audit.id, parsedIds.data.actionId)
    if (!existing) {
      response.status(404).json({ error: 'Corrective action not found' })
      return
    }
    if (existing.workflowVersion !== 0) {
      response.status(409).json({ error: 'Tickets can only be generated manually for historical corrective actions' })
      return
    }
    if (isTerminalAuditStatus(audit.status)) {
      response.status(409).json({ error: 'This audit is closed; no further changes are allowed' })
      return
    }
    const actor = auditActorOf(request)
    type GenerateTicketResult = null | { conflict: string } | { action: AuditActionWithInclude; created: boolean }
    const result = await db.$transaction(async (tx): Promise<GenerateTicketResult> => {
      const lockedAudit = await lockAuditForWrite(tx, audit.id)
      if (!lockedAudit) return null
      if (typeof tx.$queryRaw === 'function') {
        await tx.$queryRaw`SELECT "id" FROM "AuditCorrectiveAction" WHERE "id" = ${existing.id} FOR UPDATE`
      }
      const lockedAction = await tx.auditCorrectiveAction.findUnique({ where: { id: existing.id }, include: auditActionInclude })
      if (!lockedAction) return { conflict: 'The corrective action changed before the ticket was generated' }
      if (lockedAction.workflowVersion !== 0) return { conflict: 'Tickets can only be generated manually for historical corrective actions' }
      if (lockedAction.ticket) return { action: lockedAction, created: false }
      const ticket = await syncCorrectiveActionTicket(tx, lockedAction, actor!, lockedAudit.process.companyId, { allowHistoricalCreation: true })
      if (!ticket) return { conflict: 'Ticket creation is unavailable' }
      const action = await tx.auditCorrectiveAction.findUnique({ where: { id: lockedAction.id }, include: auditActionInclude })
      return action ? { action, created: true } : { conflict: 'The corrective action disappeared after ticket creation' }
    })
    if (!result) {
      response.status(409).json({ error: 'This audit is closed; no further changes are allowed' })
      return
    }
    if ('conflict' in result) {
      response.status(409).json({ error: result.conflict })
      return
    }
    response.status(result.created ? 201 : 200).json({ action: auditActionView(result.action) })
  })
  app.post('/api/audits/:auditId/actions/:actionId/ticket', authMiddleware, userWriteGuard, withAuditProcessParam(generateHistoricalActionTicketHandler))
  app.post('/api/processes/:processId/audits/:auditId/actions/:actionId/ticket', authMiddleware, userWriteGuard, generateHistoricalActionTicketHandler)

  const createAuditActionHandler = asyncHandler(async (request, response) => {
    const parsedIds = z.object({ processId: idReference, auditId: idReference, findingId: idReference }).safeParse({
      processId: String(request.params.processId),
      auditId: String(request.params.auditId),
      findingId: String(request.params.findingId),
    })
    if (!parsedIds.success) {
      response.status(400).json({ error: 'Invalid finding id' })
      return
    }
    const parsed = auditCorrectiveActionCreateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid corrective action data', details: parsed.error.issues })
      return
    }
    const audit = await findAccessibleAudit(request, parsedIds.data.processId, parsedIds.data.auditId)
    if (!audit) {
      response.status(404).json({ error: 'Audit not found' })
      return
    }
    const finding = await db.auditFinding.findFirst({
      where: { id: parsedIds.data.findingId, auditId: audit.id },
      select: { id: true, title: true, status: true },
    })
    if (!finding) {
      response.status(404).json({ error: 'Finding not found' })
      return
    }
    if (finding.status === AuditFindingStatus.VERIFIED || (isTerminalAuditStatus(audit.status) && !(await auditHasActiveFollowUp(db, audit.id, finding.id)))) {
      response.status(409).json({ error: 'This audit is closed; no further changes are allowed' })
      return
    }
    if (isTerminalAuditStatus(audit.status) && (!parsed.data.followUpId || !parsed.data.followUpReason || !parsed.data.followUpJustification?.trim())) {
      response.status(400).json({ error: 'Post-close corrective actions require an active follow-up, a reason and a justification', reason: 'FOLLOW_UP_JUSTIFICATION_REQUIRED' })
      return
    }
    let efficacyEvaluationId: string | null = null
    if (parsed.data.efficacyEvaluationId) {
      const evaluation = await db.auditEfficacyEvaluation.findFirst({
        where: {
          id: parsed.data.efficacyEvaluationId,
           auditId: audit.id,
           findingId: finding.id,
           status: { in: [AuditEfficacyEvaluationStatus.IN_PROGRESS, AuditEfficacyEvaluationStatus.COMPLETED] },
         },
         select: { id: true, status: true, outcome: true },
      })
       if (!evaluation || (evaluation.status === AuditEfficacyEvaluationStatus.COMPLETED && evaluation.outcome !== AuditEfficacyOutcome.PARTIALLY_EFFECTIVE && evaluation.outcome !== AuditEfficacyOutcome.INEFFECTIVE)) {
         response.status(409).json({ error: 'A follow-up corrective action must be linked to an in-progress or non-satisfactory efficacy evaluation', reason: 'EFFICACY_TREATMENT_REQUIRED' })
        return
      }
      efficacyEvaluationId = evaluation.id
    }
    const responsible = await resolveUserInCompany(parsed.data.responsibleId, audit.process.companyId, 'action responsible')
    if (!responsible.ok) {
      response.status(responsible.status).json({ error: responsible.error })
      return
    }
    const actor = auditActorOf(request)
    const action = await db.$transaction(async (tx) => {
      const locked = isTerminalAuditStatus(audit.status)
        ? await lockAuditForFollowUpWrite(tx, audit.id, finding.id)
        : await lockAuditForWrite(tx, audit.id)
      if (!locked) return null
      const followUp = isTerminalAuditStatus(audit.status)
        ? await tx.auditFollowUp.findFirst({ where: { id: parsed.data.followUpId!, auditId: audit.id, status: { in: ['ENABLED', 'IN_PROGRESS'] } }, select: { id: true } })
        : null
      if (isTerminalAuditStatus(audit.status) && !followUp) return null
      if (typeof responsible.userId === 'string') await assertActiveAssignmentUser(tx, responsible.userId, audit.process.companyId, 'Action responsible')
      const created = await tx.auditCorrectiveAction.create({
        data: {
          findingId: finding.id,
          title: parsed.data.title,
          description: parsed.data.description,
          objective: parsed.data.objective ?? null,
          implementationPlan: parsed.data.implementationPlan ?? null,
          resources: parsed.data.resources ?? null,
          observations: parsed.data.observations ?? null,
          responsibleId: responsible.userId,
          priority: parsed.data.priority ?? 'MEDIUM',
          required: parsed.data.required ?? true,
          evidenceRequired: parsed.data.evidenceRequired ?? false,
          workflowVersion: 1,
          efficacyEvaluationId,
          followUpId: followUp?.id ?? null,
          followUpReason: followUp ? parsed.data.followUpReason : null,
          followUpJustification: followUp ? parsed.data.followUpJustification?.trim() : null,
          dueDate: parsed.data.dueDate || null,
        },
        include: auditActionInclude,
      })
      await auditEventWrite(tx, {
        auditId: audit.id,
        eventType: 'ACTION_CREATED',
        summary: `Acción correctiva «${created.title}» creada`,
        actor,
        changes: [
          { field: 'title', label: 'Título', previousValue: null, newValue: created.title },
          { field: 'required', label: 'Obligatoria', previousValue: null, newValue: String(created.required) },
          { field: 'workflowVersion', label: 'Flujo integral', previousValue: null, newValue: String(created.workflowVersion) },
        ],
         metadata: { findingId: finding.id, actionId: created.id, ...(created.efficacyEvaluationId ? { efficacyEvaluationId: created.efficacyEvaluationId } : {}) },
       })
       await syncCorrectiveActionTicket(tx, created, actor!, audit.process.companyId)
       return await tx.auditCorrectiveAction.findUnique({ where: { id: created.id }, include: auditActionInclude }) ?? created
    })
    if (!action) {
      response.status(409).json({ error: 'This audit is closed; no further changes are allowed' })
      return
    }
    response.status(201).json({ action: auditActionView(action) })
  })
  app.post('/api/audits/:auditId/findings/:findingId/actions', authMiddleware, userWriteGuard, withAuditProcessParam(createAuditActionHandler))
  app.post('/api/processes/:processId/audits/:auditId/findings/:findingId/actions', authMiddleware, userWriteGuard, createAuditActionHandler)

  const updateAuditActionHandler = asyncHandler(async (request, response) => {
    const parsedIds = z.object({ processId: idReference, auditId: idReference, actionId: idReference }).safeParse({
      processId: String(request.params.processId),
      auditId: String(request.params.auditId),
      actionId: String(request.params.actionId),
    })
    if (!parsedIds.success) {
      response.status(400).json({ error: 'Invalid action id' })
      return
    }
    const parsed = auditCorrectiveActionUpdateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid corrective action data', details: parsed.error.issues })
      return
    }
    const audit = await findAccessibleAudit(request, parsedIds.data.processId, parsedIds.data.auditId)
    if (!audit) {
      response.status(404).json({ error: 'Audit not found' })
      return
    }
    const existing = await findAccessibleAction(audit.id, parsedIds.data.actionId)
    if (!existing) {
      response.status(404).json({ error: 'Corrective action not found' })
      return
    }
    const postCloseActionWrite = isTerminalAuditStatus(audit.status)
    if (postCloseActionWrite && !(await auditHasActiveFollowUp(db, audit.id, existing.findingId))) {
      response.status(409).json({ error: 'Post-close corrective action changes require an active CAPA follow-up' })
      return
    }
    // Un estado final no se edita: el cambio de estado es la vía única de cerrar o cancelar.
    if (existing.status === AuditCorrectiveActionStatus.COMPLETED || existing.status === AuditCorrectiveActionStatus.CANCELLED) {
      response.status(409).json({ error: 'A completed or cancelled corrective action cannot be edited' })
      return
    }
    const data: Prisma.AuditCorrectiveActionUncheckedUpdateInput = {}
    const changes: RiskAuditChange[] = []
    if (parsed.data.title !== undefined && parsed.data.title !== existing.title) {
      data.title = parsed.data.title
      changes.push({ field: 'title', label: 'Título', previousValue: existing.title, newValue: parsed.data.title })
    }
    if (parsed.data.description !== undefined && parsed.data.description !== existing.description) {
      data.description = parsed.data.description
      changes.push({ field: 'description', label: 'Descripción', previousValue: existing.description, newValue: parsed.data.description })
    }
    for (const field of ['objective', 'implementationPlan', 'resources', 'observations'] as const) {
      if (parsed.data[field] !== undefined && parsed.data[field] !== existing[field]) {
        data[field] = parsed.data[field] ?? null
        changes.push({ field, label: field === 'objective' ? 'Objetivo' : field === 'implementationPlan' ? 'Plan de implementación' : field === 'resources' ? 'Recursos' : 'Observaciones', previousValue: existing[field], newValue: parsed.data[field] ?? null })
      }
    }
    if (parsed.data.priority !== undefined && parsed.data.priority !== existing.priority) {
      data.priority = parsed.data.priority
      changes.push({ field: 'priority', label: 'Prioridad', previousValue: existing.priority, newValue: parsed.data.priority })
    }
    if (parsed.data.required !== undefined && parsed.data.required !== existing.required) {
      data.required = parsed.data.required
      changes.push({ field: 'required', label: 'Obligatoria', previousValue: String(existing.required), newValue: String(parsed.data.required) })
    }
    if (parsed.data.evidenceRequired !== undefined && parsed.data.evidenceRequired !== existing.evidenceRequired) {
      data.evidenceRequired = parsed.data.evidenceRequired
      changes.push({ field: 'evidenceRequired', label: 'Evidencia requerida', previousValue: String(existing.evidenceRequired), newValue: String(parsed.data.evidenceRequired) })
    }
    if (parsed.data.dueDate !== undefined) {
      const nextDate = parsed.data.dueDate || null
      if (nextDate?.getTime() !== existing.dueDate?.getTime()) {
        data.dueDate = nextDate
        changes.push({ field: 'dueDate', label: 'Fecha límite', previousValue: auditValue(existing.dueDate), newValue: auditValue(nextDate) })
      }
    }
    if (parsed.data.responsibleId !== undefined) {
      const responsible = await resolveUserInCompany(parsed.data.responsibleId, audit.process.companyId, 'action responsible')
      if (!responsible.ok) {
        response.status(responsible.status).json({ error: responsible.error })
        return
      }
      if (responsible.userId !== existing.responsibleId) {
        data.responsibleId = responsible.userId
        const nextName = responsible.userId
          ? await db.user.findUnique({ where: { id: responsible.userId }, select: { name: true } }).then((user) => user?.name ?? null)
          : null
        changes.push({ field: 'responsibleId', label: 'Responsable', previousValue: existing.responsible?.name ?? null, newValue: nextName })
      }
    }
    if (changes.length === 0) {
      response.json({ action: auditActionView(existing) })
      return
    }
    const actor = auditActorOf(request)
    const action = await db.$transaction(async (tx) => {
      const locked = postCloseActionWrite
        ? await lockAuditForFollowUpWrite(tx, audit.id, existing.findingId)
        : await lockAuditForWrite(tx, audit.id)
      if (!locked) return null
      if (typeof data.responsibleId === 'string') await assertActiveAssignmentUser(tx, data.responsibleId, audit.process.companyId, 'Action responsible')
      const updated = await tx.auditCorrectiveAction.update({ where: { id: existing.id }, data, include: auditActionInclude })
      await auditEventWrite(tx, {
        auditId: audit.id,
        eventType: 'ACTION_UPDATED',
        summary: `Acción correctiva «${updated.title}» actualizada`,
        actor,
        changes,
         metadata: { findingId: existing.findingId, actionId: updated.id },
       })
        await syncCorrectiveActionTicket(tx, updated, actor!, audit.process.companyId)
        await evaluateAuditPlanCompletion(tx, audit.id, actor)
        return await tx.auditCorrectiveAction.findUnique({ where: { id: updated.id }, include: auditActionInclude }) ?? updated
    })
    if (!action) {
      response.status(409).json({ error: 'This audit is closed; no further changes are allowed' })
      return
    }
    response.json({ action: auditActionView(action) })
  })
  app.patch('/api/audits/:auditId/actions/:actionId', authMiddleware, userWriteGuard, withAuditProcessParam(updateAuditActionHandler))
  app.patch('/api/processes/:processId/audits/:auditId/actions/:actionId', authMiddleware, userWriteGuard, updateAuditActionHandler)

  const changeAuditActionStatusHandler = asyncHandler(async (request, response) => {
    const parsedIds = z.object({ processId: idReference, auditId: idReference, actionId: idReference }).safeParse({
      processId: String(request.params.processId),
      auditId: String(request.params.auditId),
      actionId: String(request.params.actionId),
    })
    if (!parsedIds.success) {
      response.status(400).json({ error: 'Invalid action id' })
      return
    }
    const parsed = auditCorrectiveActionStatusChangeSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid status change', details: parsed.error.issues })
      return
    }
    const audit = await findAccessibleAudit(request, parsedIds.data.processId, parsedIds.data.auditId)
    if (!audit) {
      response.status(404).json({ error: 'Audit not found' })
      return
    }
    const existing = await findAccessibleAction(audit.id, parsedIds.data.actionId)
    if (!existing) {
      response.status(404).json({ error: 'Corrective action not found' })
      return
    }
    if (isTerminalAuditStatus(audit.status) && !(await auditHasActiveFollowUp(db, audit.id, existing.findingId))) {
      response.status(409).json({ error: 'This audit is closed; no further changes are allowed' })
      return
    }
    if (!canTransitionAuditAction(existing.status, parsed.data.status, existing.workflowVersion)) {
      response.status(409).json({ error: 'Invalid corrective action status transition' })
      return
    }
    const data: Prisma.AuditCorrectiveActionUncheckedUpdateInput = { status: parsed.data.status }
    if (parsed.data.status === AuditCorrectiveActionStatus.COMPLETED && parsed.data.observations !== undefined) data.observations = parsed.data.observations || null
    if (parsed.data.status === AuditCorrectiveActionStatus.COMPLETED) data.completedAt = new Date()
    if (parsed.data.status === AuditCorrectiveActionStatus.CANCELLED || parsed.data.status === AuditCorrectiveActionStatus.OPEN) data.completedAt = null
    const actor = auditActorOf(request)
    type ActionStatusChangeResult = null | { conflict: true } | { invalid: string } | { action: AuditActionWithInclude; completion: AuditPlanCompletionSummary | null }
    const action = await db.$transaction(async (tx): Promise<ActionStatusChangeResult> => {
      const locked = isTerminalAuditStatus(audit.status)
        ? await lockAuditForFollowUpWrite(tx, audit.id, existing.findingId)
        : await lockAuditForWrite(tx, audit.id)
      if (!locked) return null
      const lockedAction = await tx.auditCorrectiveAction.findUnique({ where: { id: existing.id }, include: auditActionInclude })
      if (!lockedAction || lockedAction.findingId !== existing.findingId || !canTransitionAuditAction(lockedAction.status, parsed.data.status, lockedAction.workflowVersion)) {
        return { conflict: true }
      }
      if (parsed.data.status === AuditCorrectiveActionStatus.COMPLETED && lockedAction.workflowVersion === 1) {
        if (!lockedAction.responsibleId) return { invalid: 'Las acciones integrales requieren un responsable activo para completarse' }
        await assertActiveAssignmentUser(tx, lockedAction.responsibleId, audit.process.companyId, 'Action responsible')
        if (lockedAction.progressPercent !== 100) return { invalid: 'La acción debe tener un avance del 100% para completarse' }
        if (!parsed.data.observations?.trim()) return { invalid: 'Registra las observaciones finales antes de completar la acción' }
        const pendingImplementation = lockedAction.acceptanceCriteria?.some((criterion) => criterion.type === 'IMPLEMENTATION' && criterion.required && !criterion.isMet) ?? false
        if (pendingImplementation) return { invalid: 'Completa todos los criterios de implementación obligatorios antes de finalizar la acción' }
        if (lockedAction.evidenceRequired) {
          const hasEvidence = (lockedAction.evidences?.length ?? 0) > 0 || lockedAction.evidenceFiles?.some((file) => file.storageState === 'READY') === true
          if (!hasEvidence) return { invalid: 'Registra al menos una evidencia oficial antes de completar la acción' }
        }
      }
      const changes: RiskAuditChange[] = [
        { field: 'status', label: 'Estado de la acción', previousValue: lockedAction.status, newValue: parsed.data.status },
      ]
      if (parsed.data.status === AuditCorrectiveActionStatus.COMPLETED && parsed.data.observations !== undefined && parsed.data.observations !== lockedAction.observations) {
        changes.push({ field: 'observations', label: 'Observaciones finales', previousValue: lockedAction.observations, newValue: parsed.data.observations || null })
      }
      const updated = await tx.auditCorrectiveAction.update({ where: { id: existing.id }, data, include: auditActionInclude })
      await auditEventWrite(tx, {
        auditId: audit.id,
        eventType: 'ACTION_STATUS_CHANGED',
        summary: `Acción correctiva «${updated.title}» ${auditActionStatusNames[parsed.data.status].toLowerCase()}`,
        actor,
        changes,
        metadata: { findingId: lockedAction.findingId, actionId: updated.id, previousStatus: lockedAction.status, newStatus: parsed.data.status },
      })
      await syncCorrectiveActionTicket(tx, updated, actor!, audit.process.companyId)
      const completion = await evaluateAuditPlanCompletion(tx, audit.id, actor as AuditPlanCompletionActor)
      return { action: await tx.auditCorrectiveAction.findUnique({ where: { id: updated.id }, include: auditActionInclude }) ?? updated, completion: completion?.summary ?? null }
    })
    if (!action) {
      response.status(409).json({ error: 'This audit is closed; no further changes are allowed' })
      return
    }
    if ('conflict' in action) {
      response.status(409).json({ error: 'The corrective action changed before this transition was applied; reload and try again' })
      return
    }
    if ('invalid' in action) {
      response.status(409).json({ error: action.invalid, reason: 'ACTION_COMPLETION_REQUIREMENTS' })
      return
    }
    response.json({ action: auditActionView(action.action), completion: action.completion })
  })
  app.post('/api/audits/:auditId/actions/:actionId/status', authMiddleware, userWriteGuard, withAuditProcessParam(changeAuditActionStatusHandler))
  app.post('/api/processes/:processId/audits/:auditId/actions/:actionId/status', authMiddleware, userWriteGuard, changeAuditActionStatusHandler)

  const addAuditActionProgressHandler = asyncHandler(async (request, response) => {
    const parsedIds = z.object({ processId: idReference, auditId: idReference, actionId: idReference }).safeParse({
      processId: String(request.params.processId),
      auditId: String(request.params.auditId),
      actionId: String(request.params.actionId),
    })
    if (!parsedIds.success) {
      response.status(400).json({ error: 'Invalid action id' })
      return
    }
    const parsed = auditActionProgressCreateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid progress data', details: parsed.error.issues })
      return
    }
    const audit = await findAccessibleAudit(request, parsedIds.data.processId, parsedIds.data.auditId)
    if (!audit) {
      response.status(404).json({ error: 'Audit not found' })
      return
    }
    const existing = await findAccessibleAction(audit.id, parsedIds.data.actionId)
    if (!existing) {
      response.status(404).json({ error: 'Corrective action not found' })
      return
    }
    if (isTerminalAuditStatus(audit.status) && !(await auditHasActiveFollowUp(db, audit.id, existing.findingId))) {
      response.status(409).json({ error: 'This audit is closed; no further changes are allowed' })
      return
    }
    if (existing.status === AuditCorrectiveActionStatus.COMPLETED || existing.status === AuditCorrectiveActionStatus.CANCELLED) {
      response.status(409).json({ error: 'A completed or cancelled corrective action cannot receive progress' })
      return
    }
    const progressNote = [
      parsed.data.note?.trim(),
      parsed.data.activities?.trim() ? `Actividades realizadas: ${parsed.data.activities.trim()}` : null,
      parsed.data.results?.trim() ? `Resultados obtenidos: ${parsed.data.results.trim()}` : null,
      parsed.data.difficulties?.trim() ? `Dificultades: ${parsed.data.difficulties.trim()}` : null,
      parsed.data.pendingActivities?.trim() ? `Actividades pendientes: ${parsed.data.pendingActivities.trim()}` : null,
      parsed.data.observations?.trim() ? `Observaciones: ${parsed.data.observations.trim()}` : null,
    ].filter((value): value is string => Boolean(value)).join('\n')
    const actor = auditActorOf(request)
    const entry = await db.$transaction(async (tx) => {
      const locked = isTerminalAuditStatus(audit.status)
        ? await lockAuditForFollowUpWrite(tx, audit.id, existing.findingId)
        : await lockAuditForWrite(tx, audit.id)
      if (!locked) return null
      const lockedAction = await tx.auditCorrectiveAction.findUnique({ where: { id: existing.id }, include: auditActionInclude })
      const lockedFinding = await tx.auditFinding.findUnique({ where: { id: existing.findingId }, select: { id: true, auditId: true, status: true } })
      if (!lockedAction || lockedAction.findingId !== existing.findingId || lockedAction.status === AuditCorrectiveActionStatus.COMPLETED || lockedAction.status === AuditCorrectiveActionStatus.CANCELLED || !lockedFinding || lockedFinding.auditId !== audit.id || lockedFinding.status === AuditFindingStatus.VERIFIED) return null
      const nextPercent = parsed.data.percent ?? lockedAction.progressPercent
      const created = await tx.auditActionProgress.create({
        data: {
          actionId: existing.id,
          note: progressNote,
          percent: parsed.data.percent ?? null,
          createdById: request.user?.id ?? null,
        },
        include: { createdBy: { select: { id: true, name: true } } },
      })
      const updated = parsed.data.percent === undefined || parsed.data.percent === null
        ? lockedAction
        : await tx.auditCorrectiveAction.update({ where: { id: lockedAction.id }, data: { progressPercent: nextPercent }, include: auditActionInclude })
      await auditEventWrite(tx, {
        auditId: audit.id,
        eventType: 'ACTION_PROGRESS_ADDED',
        summary: `Avance registrado en «${existing.title}»`,
        actor,
        changes: [
          { field: 'note', label: 'Avance', previousValue: null, newValue: created.note },
          ...(parsed.data.percent !== undefined && parsed.data.percent !== null ? [{ field: 'progressPercent', label: 'Porcentaje de avance', previousValue: lockedAction.progressPercent, newValue: nextPercent }] : []),
        ],
        metadata: { findingId: existing.findingId, actionId: existing.id, progressId: created.id, progressPercent: nextPercent },
      })
      return { created, progressPercent: updated.progressPercent }
    })
    if (!entry) {
      response.status(409).json({ error: 'This audit is closed; no further changes are allowed' })
      return
    }
    response.status(201).json({ progress: auditActionProgressView(entry.created as never), progressPercent: entry.progressPercent })
  })
  app.post('/api/audits/:auditId/actions/:actionId/progress', authMiddleware, userWriteGuard, withAuditProcessParam(addAuditActionProgressHandler))
  app.post('/api/processes/:processId/audits/:auditId/actions/:actionId/progress', authMiddleware, userWriteGuard, addAuditActionProgressHandler)

  const listActionAcceptanceCriteriaHandler = asyncHandler(async (request, response) => {
    const parsedIds = z.object({ processId: idReference, auditId: idReference, actionId: idReference }).safeParse({
      processId: String(request.params.processId), auditId: String(request.params.auditId), actionId: String(request.params.actionId),
    })
    if (!parsedIds.success) { response.status(400).json({ error: 'Invalid action id' }); return }
    const audit = await findAccessibleAudit(request, parsedIds.data.processId, parsedIds.data.auditId)
    const action = audit ? await findAccessibleAction(audit.id, parsedIds.data.actionId) : null
    if (!audit || !action) { response.status(404).json({ error: 'Corrective action not found' }); return }
    response.json({ criteria: action.acceptanceCriteria.map(auditActionAcceptanceCriterionView) })
  })

  const createActionAcceptanceCriterionHandler = asyncHandler(async (request, response) => {
    const parsedIds = z.object({ processId: idReference, auditId: idReference, actionId: idReference }).safeParse({
      processId: String(request.params.processId), auditId: String(request.params.auditId), actionId: String(request.params.actionId),
    })
    if (!parsedIds.success) { response.status(400).json({ error: 'Invalid action id' }); return }
    const parsed = auditActionAcceptanceCriterionCreateSchema.safeParse(request.body)
    if (!parsed.success) { response.status(400).json({ error: 'Invalid acceptance criterion data', details: parsed.error.issues }); return }
    if (parsed.data.type === 'EFFECTIVENESS' && parsed.data.isMet) { response.status(409).json({ error: 'Effectiveness criteria are reserved for formal evaluation in a later block' }); return }
    const audit = await findAccessibleAudit(request, parsedIds.data.processId, parsedIds.data.auditId)
    const action = audit ? await findAccessibleAction(audit.id, parsedIds.data.actionId) : null
    if (!audit || !action) { response.status(404).json({ error: 'Corrective action not found' }); return }
    if ((isTerminalAuditStatus(audit.status) && !(await auditHasActiveFollowUp(db, audit.id, action.findingId))) || action.status === AuditCorrectiveActionStatus.COMPLETED || action.status === AuditCorrectiveActionStatus.CANCELLED) { response.status(409).json({ error: 'This audit or corrective action does not accept criterion changes' }); return }
    const finding = await db.auditFinding.findFirst({ where: { id: action.findingId, auditId: audit.id }, select: { status: true } })
    if (!finding) { response.status(404).json({ error: 'Finding not found' }); return }
    if (finding.status === AuditFindingStatus.VERIFIED) { response.status(409).json({ error: 'A verified finding cannot receive acceptance criteria', reason: 'FINDING_VERIFIED' }); return }
    const actor = auditActorOf(request)
    const criterion = await db.$transaction(async (tx) => {
      const lockedAudit = isTerminalAuditStatus(audit.status)
        ? await lockAuditForFollowUpWrite(tx, audit.id, action.findingId)
        : await lockAuditForWrite(tx, audit.id)
      if (!lockedAudit) return null
      const lockedAction = await tx.auditCorrectiveAction.findUnique({ where: { id: action.id }, include: auditActionInclude })
      const lockedFinding = await tx.auditFinding.findUnique({ where: { id: action.findingId }, select: { id: true, auditId: true, status: true } })
      if (!lockedAction || lockedAction.findingId !== action.findingId || lockedAction.status === AuditCorrectiveActionStatus.COMPLETED || lockedAction.status === AuditCorrectiveActionStatus.CANCELLED || !lockedFinding || lockedFinding.auditId !== audit.id || lockedFinding.status === AuditFindingStatus.VERIFIED) return null
      const created = await tx.auditActionAcceptanceCriterion.create({
        data: {
          actionId: lockedAction.id,
          type: parsed.data.type ?? 'IMPLEMENTATION',
          description: parsed.data.description,
          expectedResult: parsed.data.expectedResult,
          required: parsed.data.required ?? true,
          isMet: parsed.data.isMet ?? false,
          observations: parsed.data.observations ?? null,
          completedAt: parsed.data.isMet ? new Date() : null,
          completedById: parsed.data.isMet ? request.user!.id : null,
          createdById: request.user!.id,
        },
        include: { createdBy: { select: { id: true, name: true, isActive: true } }, completedBy: { select: { id: true, name: true, isActive: true } } },
      })
      await auditEventWrite(tx, { auditId: audit.id, eventType: 'ACTION_UPDATED', summary: `Criterio de aceptación añadido a «${lockedAction.title}»`, actor, changes: [{ field: 'acceptanceCriterion', label: 'Criterio de aceptación', previousValue: null, newValue: created.description }], metadata: { findingId: lockedAction.findingId, actionId: lockedAction.id, criterionId: created.id, criterionType: created.type } })
      return created
    })
    if (!criterion) { response.status(409).json({ error: 'The action or finding changed before the criterion was added' }); return }
    response.status(201).json({ criterion: auditActionAcceptanceCriterionView(criterion as never) })
  })

  const updateActionAcceptanceCriterionHandler = asyncHandler(async (request, response) => {
    const parsedIds = z.object({ processId: idReference, auditId: idReference, actionId: idReference, criterionId: idReference }).safeParse({
      processId: String(request.params.processId), auditId: String(request.params.auditId), actionId: String(request.params.actionId), criterionId: String(request.params.criterionId),
    })
    if (!parsedIds.success) { response.status(400).json({ error: 'Invalid acceptance criterion id' }); return }
    const parsed = auditActionAcceptanceCriterionUpdateSchema.safeParse(request.body)
    if (!parsed.success) { response.status(400).json({ error: 'Invalid acceptance criterion data', details: parsed.error.issues }); return }
    const audit = await findAccessibleAudit(request, parsedIds.data.processId, parsedIds.data.auditId)
    const action = audit ? await findAccessibleAction(audit.id, parsedIds.data.actionId) : null
    const existing = action ? await db.auditActionAcceptanceCriterion.findFirst({ where: { id: parsedIds.data.criterionId, actionId: action.id } }) : null
    if (!audit || !action || !existing) { response.status(404).json({ error: 'Acceptance criterion not found' }); return }
    if ((isTerminalAuditStatus(audit.status) && !(await auditHasActiveFollowUp(db, audit.id, action.findingId))) || action.status === AuditCorrectiveActionStatus.COMPLETED || action.status === AuditCorrectiveActionStatus.CANCELLED) { response.status(409).json({ error: 'This audit or corrective action does not accept criterion changes' }); return }
    const nextType = parsed.data.type ?? existing.type
    const nextIsMet = parsed.data.isMet ?? existing.isMet
    if (nextType === 'EFFECTIVENESS' && nextIsMet) { response.status(409).json({ error: 'Effectiveness criteria are reserved for formal evaluation in a later block' }); return }
    const finding = await db.auditFinding.findFirst({ where: { id: action.findingId, auditId: audit.id }, select: { status: true } })
    if (!finding) { response.status(404).json({ error: 'Finding not found' }); return }
    if (finding.status === AuditFindingStatus.VERIFIED) { response.status(409).json({ error: 'A verified finding cannot receive acceptance criterion changes', reason: 'FINDING_VERIFIED' }); return }
    const actor = auditActorOf(request)
    const criterion = await db.$transaction(async (tx) => {
      const lockedAudit = isTerminalAuditStatus(audit.status)
        ? await lockAuditForFollowUpWrite(tx, audit.id, action.findingId)
        : await lockAuditForWrite(tx, audit.id)
      if (!lockedAudit) return null
      const lockedAction = await tx.auditCorrectiveAction.findUnique({ where: { id: action.id }, include: auditActionInclude })
      const lockedFinding = await tx.auditFinding.findUnique({ where: { id: action.findingId }, select: { id: true, auditId: true, status: true } })
      const lockedCriterion = await tx.auditActionAcceptanceCriterion.findUnique({ where: { id: existing.id } })
      if (!lockedAction || lockedAction.status === AuditCorrectiveActionStatus.COMPLETED || lockedAction.status === AuditCorrectiveActionStatus.CANCELLED || !lockedFinding || lockedFinding.auditId !== audit.id || lockedFinding.status === AuditFindingStatus.VERIFIED || !lockedCriterion || lockedCriterion.actionId !== lockedAction.id) return null
      const data: Prisma.AuditActionAcceptanceCriterionUncheckedUpdateInput = {}
      for (const field of ['type', 'description', 'expectedResult', 'required', 'observations'] as const) if (parsed.data[field] !== undefined) data[field] = parsed.data[field] as never
      if (parsed.data.isMet !== undefined) {
        data.isMet = parsed.data.isMet
        data.completedAt = parsed.data.isMet ? new Date() : null
        data.completedById = parsed.data.isMet ? request.user!.id : null
      }
      const updated = await tx.auditActionAcceptanceCriterion.update({ where: { id: lockedCriterion.id }, data, include: { createdBy: { select: { id: true, name: true, isActive: true } }, completedBy: { select: { id: true, name: true, isActive: true } } } })
      await auditEventWrite(tx, { auditId: audit.id, eventType: 'ACTION_UPDATED', summary: `Criterio de aceptación actualizado en «${lockedAction.title}»`, actor, changes: [{ field: 'acceptanceCriterion', label: 'Criterio de aceptación', previousValue: lockedCriterion.description, newValue: updated.description }], metadata: { findingId: lockedAction.findingId, actionId: lockedAction.id, criterionId: updated.id, criterionType: updated.type } })
      return updated
    })
    if (!criterion) { response.status(409).json({ error: 'The action or criterion changed before the update was applied' }); return }
    response.json({ criterion: auditActionAcceptanceCriterionView(criterion as never) })
  })

  app.get('/api/audits/:auditId/actions/:actionId/acceptance-criteria', authMiddleware, withAuditProcessParam(listActionAcceptanceCriteriaHandler))
  app.get('/api/processes/:processId/audits/:auditId/actions/:actionId/acceptance-criteria', authMiddleware, listActionAcceptanceCriteriaHandler)
  app.post('/api/audits/:auditId/actions/:actionId/acceptance-criteria', authMiddleware, userWriteGuard, withAuditProcessParam(createActionAcceptanceCriterionHandler))
  app.post('/api/processes/:processId/audits/:auditId/actions/:actionId/acceptance-criteria', authMiddleware, userWriteGuard, createActionAcceptanceCriterionHandler)
  app.patch('/api/audits/:auditId/actions/:actionId/acceptance-criteria/:criterionId', authMiddleware, userWriteGuard, withAuditProcessParam(updateActionAcceptanceCriterionHandler))
  app.patch('/api/processes/:processId/audits/:auditId/actions/:actionId/acceptance-criteria/:criterionId', authMiddleware, userWriteGuard, updateActionAcceptanceCriterionHandler)

  const efficacyEvaluationIdsSchema = z.object({ processId: idReference, auditId: idReference, evaluationId: idReference })
  const efficacyFindingIdsSchema = z.object({ processId: idReference, auditId: idReference, findingId: idReference })
  const efficacyEvaluationCriterionIdsSchema = efficacyEvaluationIdsSchema.extend({ criterionResultId: idReference })

  const findAccessibleEfficacyEvaluation = async (auditId: string, evaluationId: string) => db.auditEfficacyEvaluation.findFirst({
    where: { id: evaluationId, auditId },
    include: auditEfficacyEvaluationInclude,
  })

  const efficacyEvaluationTransitionAllowed = (from: AuditEfficacyEvaluationStatus, to: AuditEfficacyEvaluationStatus) => (
    (from === AuditEfficacyEvaluationStatus.PLANNED && (to === AuditEfficacyEvaluationStatus.IN_PROGRESS || to === AuditEfficacyEvaluationStatus.CANCELLED))
    || (from === AuditEfficacyEvaluationStatus.IN_PROGRESS && (to === AuditEfficacyEvaluationStatus.COMPLETED || to === AuditEfficacyEvaluationStatus.CANCELLED))
  )

  const evaluationCompletionError = async (
    client: Prisma.TransactionClient | PrismaClient,
    evaluation: AuditEfficacyEvaluationWithInclude,
    outcome: AuditEfficacyOutcome,
    conclusion: string | null,
    recurrenceDetected: boolean,
    recurrenceDescription: string | null,
  ): Promise<string | null> => {
    if (evaluation.action.status !== AuditCorrectiveActionStatus.COMPLETED) return 'The corrective action must be completed before its efficacy can be evaluated'
    await assertActiveAssignmentUser(client, evaluation.responsible.id, (await client.audit.findUnique({ where: { id: evaluation.auditId }, select: { process: { select: { companyId: true } } } }))?.process.companyId ?? '', 'Efficacy evaluation responsible')
    const missingResults = evaluation.criteria.filter((criterion) => criterion.required && (criterion.isMet === null || (!criterion.resultObtained?.trim() && !criterion.measuredValue?.trim())))
    if (missingResults.length > 0) return 'Complete every required efficacy criterion result before finalizing the evaluation'
    if (!conclusion?.trim()) return 'A technical conclusion is required before finalizing the efficacy evaluation'
    if (outcome === AuditEfficacyOutcome.PENDING) return 'Select a definitive efficacy outcome before finalizing the evaluation'
    if (outcome === AuditEfficacyOutcome.EFFECTIVE && evaluation.criteria.some((criterion) => criterion.required && criterion.isMet !== true)) return 'An effective evaluation requires every required efficacy criterion to be met'
    if (outcome === AuditEfficacyOutcome.EFFECTIVE && recurrenceDetected) return 'A recurring issue cannot receive an effective efficacy outcome'
    if (recurrenceDetected && !recurrenceDescription?.trim()) return 'Describe the recurrence before finalizing the evaluation'
    if (evaluation.observationEndDate && evaluation.observationEndDate.getTime() > Date.now()) return 'The observation period has not ended yet'
    const evidenceReady = evaluation.evidenceLinks.length > 0 || evaluation.evidenceFileLinks.some((link) => link.evidenceFile.storageState === 'READY')
    if (!evidenceReady) return 'Attach at least one objective URL or READY PDF evidence before finalizing the evaluation'
    if (outcome === AuditEfficacyOutcome.PARTIALLY_EFFECTIVE || outcome === AuditEfficacyOutcome.INEFFECTIVE) {
      const treatmentCount = await client.auditCorrectiveAction.count({ where: { efficacyEvaluationId: evaluation.id, status: { notIn: [AuditCorrectiveActionStatus.CANCELLED] } } })
      if (treatmentCount === 0) return 'Create a follow-up corrective action before finalizing a partially effective or ineffective evaluation'
    }
    return null
  }

  const listEfficacyEvaluationsHandler = asyncHandler(async (request, response) => {
    const parsedIds = efficacyFindingIdsSchema.safeParse({ processId: String(request.params.processId), auditId: String(request.params.auditId), findingId: String(request.params.findingId) })
    if (!parsedIds.success) { response.status(400).json({ error: 'Invalid finding id' }); return }
    const audit = await findAccessibleAudit(request, parsedIds.data.processId, parsedIds.data.auditId)
    const finding = audit ? await db.auditFinding.findFirst({ where: { id: parsedIds.data.findingId, auditId: audit.id }, select: { id: true } }) : null
    if (!audit || !finding) { response.status(404).json({ error: 'Finding not found' }); return }
    const evaluations = await db.auditEfficacyEvaluation.findMany({ where: { auditId: audit.id, findingId: finding.id }, include: auditEfficacyEvaluationInclude, orderBy: [{ createdAt: 'desc' }] })
    response.json({ evaluations: evaluations.map(auditEfficacyEvaluationView) })
  })

  const createEfficacyEvaluationHandler = asyncHandler(async (request, response) => {
    const parsedIds = efficacyFindingIdsSchema.safeParse({ processId: String(request.params.processId), auditId: String(request.params.auditId), findingId: String(request.params.findingId) })
    if (!parsedIds.success) { response.status(400).json({ error: 'Invalid finding id' }); return }
    const parsed = auditEfficacyEvaluationCreateSchema.safeParse(request.body)
    if (!parsed.success) { response.status(400).json({ error: 'Invalid efficacy evaluation plan', details: parsed.error.issues }); return }
    const audit = await findAccessibleAudit(request, parsedIds.data.processId, parsedIds.data.auditId)
    if (!audit) { response.status(404).json({ error: 'Audit not found' }); return }
    const finding = await db.auditFinding.findFirst({ where: { id: parsedIds.data.findingId, auditId: audit.id }, select: { id: true, status: true } })
    const action = finding ? await db.auditCorrectiveAction.findFirst({ where: { id: parsed.data.actionId, findingId: finding.id }, include: { acceptanceCriteria: { where: { type: 'EFFECTIVENESS' }, orderBy: { createdAt: 'asc' } } } }) : null
    if (!finding || !action) { response.status(404).json({ error: 'Corrective action not found for this finding' }); return }
    if ((isTerminalAuditStatus(audit.status) && !(await auditHasActiveFollowUp(db, audit.id, finding.id))) || finding.status === AuditFindingStatus.VERIFIED) { response.status(409).json({ error: 'This audit or finding does not accept efficacy evaluations' }); return }
    if (action.status !== AuditCorrectiveActionStatus.COMPLETED) { response.status(409).json({ error: 'Only completed corrective actions can be evaluated for efficacy', reason: 'ACTION_NOT_COMPLETED' }); return }
    const responsible = await resolveUserInCompany(parsed.data.responsibleId, audit.process.companyId, 'action responsible')
    if (!responsible.ok) { response.status(responsible.status).json({ error: responsible.error }); return }
    if (!responsible.userId) { response.status(400).json({ error: 'An efficacy evaluation responsible is required' }); return }
    const actor = auditActorOf(request)
    const evaluation = await db.$transaction(async (tx) => {
      const lockedAudit = isTerminalAuditStatus(audit.status)
        ? await lockAuditForFollowUpWrite(tx, audit.id, finding.id)
        : await lockAuditForWrite(tx, audit.id)
      if (!lockedAudit) return null
      const followUp = isTerminalAuditStatus(audit.status)
        ? await tx.auditFollowUp.findFirst({ where: { auditId: audit.id, status: { in: ['ENABLED', 'IN_PROGRESS'] } }, select: { id: true } })
        : null
      if (isTerminalAuditStatus(audit.status) && !followUp) return null
      const lockedFinding = await tx.auditFinding.findUnique({ where: { id: finding.id }, select: { id: true, auditId: true, status: true } })
      const lockedAction = await tx.auditCorrectiveAction.findUnique({ where: { id: action.id }, include: { acceptanceCriteria: { where: { type: 'EFFECTIVENESS' }, orderBy: { createdAt: 'asc' } } } })
      if (!lockedFinding || lockedFinding.auditId !== audit.id || lockedFinding.status === AuditFindingStatus.VERIFIED || !lockedAction || lockedAction.findingId !== lockedFinding.id || lockedAction.status !== AuditCorrectiveActionStatus.COMPLETED) return null
      await assertActiveAssignmentUser(tx, responsible.userId!, audit.process.companyId, 'Action responsible')
      const created = await tx.auditEfficacyEvaluation.create({
        data: {
          auditId: audit.id,
          findingId: lockedFinding.id,
          actionId: lockedAction.id,
          responsibleId: responsible.userId!,
          scheduledDate: parsed.data.scheduledDate ?? null,
          methodology: parsed.data.methodology,
          methodologyOther: parsed.data.methodologyOther ?? null,
          observationPeriod: parsed.data.observationPeriod ?? null,
          observationStartDate: parsed.data.observationStartDate ?? null,
          observationEndDate: parsed.data.observationEndDate ?? null,
          scope: parsed.data.scope,
          observations: parsed.data.observations ?? null,
          createdById: request.user!.id,
          followUpId: followUp?.id ?? null,
        },
      })
      for (const criterion of lockedAction.acceptanceCriteria) {
        await tx.auditEfficacyCriterionResult.create({ data: { evaluationId: created.id, criterionId: criterion.id, description: criterion.description, expectedResult: criterion.expectedResult, required: criterion.required } })
      }
      await auditEventWrite(tx, { auditId: audit.id, eventType: AuditEventType.EFFICACY_EVALUATION_CREATED, summary: `Evaluación de eficacia planificada para «${lockedAction.title}»`, actor, metadata: { findingId: lockedFinding.id, actionId: lockedAction.id, evaluationId: created.id, criterionCount: lockedAction.acceptanceCriteria.length } })
      return tx.auditEfficacyEvaluation.findUnique({ where: { id: created.id }, include: auditEfficacyEvaluationInclude })
    })
    if (!evaluation) { response.status(409).json({ error: 'The action or finding changed before the efficacy plan was created' }); return }
    response.status(201).json({ evaluation: auditEfficacyEvaluationView(evaluation) })
  })

  const getEfficacyEvaluationHandler = asyncHandler(async (request, response) => {
    const parsedIds = efficacyEvaluationIdsSchema.safeParse({ processId: String(request.params.processId), auditId: String(request.params.auditId), evaluationId: String(request.params.evaluationId) })
    if (!parsedIds.success) { response.status(400).json({ error: 'Invalid efficacy evaluation id' }); return }
    const audit = await findAccessibleAudit(request, parsedIds.data.processId, parsedIds.data.auditId)
    const evaluation = audit ? await findAccessibleEfficacyEvaluation(audit.id, parsedIds.data.evaluationId) : null
    if (!audit || !evaluation) { response.status(404).json({ error: 'Efficacy evaluation not found' }); return }
    response.json({ evaluation: auditEfficacyEvaluationView(evaluation) })
  })

  const updateEfficacyEvaluationHandler = asyncHandler(async (request, response) => {
    const parsedIds = efficacyEvaluationIdsSchema.safeParse({ processId: String(request.params.processId), auditId: String(request.params.auditId), evaluationId: String(request.params.evaluationId) })
    if (!parsedIds.success) { response.status(400).json({ error: 'Invalid efficacy evaluation id' }); return }
    const parsed = auditEfficacyEvaluationUpdateSchema.safeParse(request.body)
    if (!parsed.success) { response.status(400).json({ error: 'Invalid efficacy evaluation plan', details: parsed.error.issues }); return }
    const audit = await findAccessibleAudit(request, parsedIds.data.processId, parsedIds.data.auditId)
    const existing = audit ? await findAccessibleEfficacyEvaluation(audit.id, parsedIds.data.evaluationId) : null
    if (!audit || !existing) { response.status(404).json({ error: 'Efficacy evaluation not found' }); return }
    if ((isTerminalAuditStatus(audit.status) && !(await auditHasActiveFollowUp(db, audit.id, existing.findingId))) || existing.status === AuditEfficacyEvaluationStatus.COMPLETED || existing.status === AuditEfficacyEvaluationStatus.CANCELLED) { response.status(409).json({ error: 'A completed or cancelled efficacy evaluation cannot be edited' }); return }
    if (existing.action.status !== AuditCorrectiveActionStatus.COMPLETED || existing.finding.status === AuditFindingStatus.VERIFIED) { response.status(409).json({ error: 'The action must remain completed and the finding must remain unverified' }); return }
    if (parsed.data.responsibleId) {
      const responsible = await resolveUserInCompany(parsed.data.responsibleId, audit.process.companyId, 'action responsible')
      if (!responsible.ok) { response.status(responsible.status).json({ error: responsible.error }); return }
    }
    const changes: RiskAuditChange[] = Object.keys(parsed.data).map((field) => ({ field, label: `Evaluación: ${field}`, previousValue: auditValue((existing as unknown as Record<string, unknown>)[field]), newValue: auditValue((parsed.data as unknown as Record<string, unknown>)[field]) }))
    const actor = auditActorOf(request)
    const updated = await db.$transaction(async (tx) => {
      const lockedAudit = isTerminalAuditStatus(audit.status)
        ? await lockAuditForFollowUpWrite(tx, audit.id, existing.findingId)
        : await lockAuditForWrite(tx, audit.id)
      if (!lockedAudit) return null
      const locked = await tx.auditEfficacyEvaluation.findUnique({ where: { id: existing.id }, include: auditEfficacyEvaluationInclude })
      if (!locked || locked.status === AuditEfficacyEvaluationStatus.COMPLETED || locked.status === AuditEfficacyEvaluationStatus.CANCELLED || locked.finding.status === AuditFindingStatus.VERIFIED || locked.action.status !== AuditCorrectiveActionStatus.COMPLETED) return null
      if (parsed.data.responsibleId) await assertActiveAssignmentUser(tx, parsed.data.responsibleId, audit.process.companyId, 'Efficacy evaluation responsible')
      const result = await tx.auditEfficacyEvaluation.update({ where: { id: locked.id }, data: parsed.data, include: auditEfficacyEvaluationInclude })
      await auditEventWrite(tx, { auditId: audit.id, eventType: AuditEventType.EFFICACY_EVALUATION_UPDATED, summary: `Evaluación de eficacia actualizada`, actor, changes, metadata: { findingId: result.findingId, actionId: result.actionId, evaluationId: result.id } })
      return result
    })
    if (!updated) { response.status(409).json({ error: 'The efficacy evaluation changed before the update was applied' }); return }
    response.json({ evaluation: auditEfficacyEvaluationView(updated) })
  })

  const addEfficacyEvaluationProgressHandler = asyncHandler(async (request, response) => {
    const parsedIds = efficacyEvaluationIdsSchema.safeParse({ processId: String(request.params.processId), auditId: String(request.params.auditId), evaluationId: String(request.params.evaluationId) })
    if (!parsedIds.success) { response.status(400).json({ error: 'Invalid efficacy evaluation id' }); return }
    const parsed = auditEfficacyEvaluationProgressCreateSchema.safeParse(request.body)
    if (!parsed.success) { response.status(400).json({ error: 'Invalid efficacy evaluation progress', details: parsed.error.issues }); return }
    const audit = await findAccessibleAudit(request, parsedIds.data.processId, parsedIds.data.auditId)
    const existing = audit ? await findAccessibleEfficacyEvaluation(audit.id, parsedIds.data.evaluationId) : null
    if (!audit || !existing) { response.status(404).json({ error: 'Efficacy evaluation not found' }); return }
    if ((isTerminalAuditStatus(audit.status) && !(await auditHasActiveFollowUp(db, audit.id, existing.findingId))) || existing.status !== AuditEfficacyEvaluationStatus.IN_PROGRESS || existing.finding.status === AuditFindingStatus.VERIFIED) { response.status(409).json({ error: 'Progress can only be recorded on an in-progress efficacy evaluation' }); return }
    const actor = auditActorOf(request)
    const progress = await db.$transaction(async (tx) => {
      const lockedAudit = isTerminalAuditStatus(audit.status)
        ? await lockAuditForFollowUpWrite(tx, audit.id, existing.findingId)
        : await lockAuditForWrite(tx, audit.id)
      if (!lockedAudit) return null
      const locked = await tx.auditEfficacyEvaluation.findUnique({ where: { id: existing.id }, select: { id: true, status: true, findingId: true, actionId: true } })
      if (!locked || locked.status !== AuditEfficacyEvaluationStatus.IN_PROGRESS) return null
      const created = await tx.auditEfficacyEvaluationProgress.create({ data: { evaluationId: locked.id, note: parsed.data.note, results: parsed.data.results ?? null, difficulties: parsed.data.difficulties ?? null, pendingActivities: parsed.data.pendingActivities ?? null, percent: parsed.data.percent ?? null, createdById: request.user!.id }, include: { createdBy: { select: { id: true, name: true, isActive: true } } } })
      await auditEventWrite(tx, { auditId: audit.id, eventType: AuditEventType.EFFICACY_EVALUATION_PROGRESS_ADDED, summary: `Avance registrado en la evaluación de eficacia`, actor, metadata: { findingId: locked.findingId, actionId: locked.actionId, evaluationId: locked.id, progressId: created.id, percent: created.percent } })
      return created
    })
    if (!progress) { response.status(409).json({ error: 'The efficacy evaluation changed before progress was recorded' }); return }
    response.status(201).json({ progress })
  })

  const updateEfficacyCriterionResultHandler = asyncHandler(async (request, response) => {
    const parsedIds = efficacyEvaluationCriterionIdsSchema.safeParse({ processId: String(request.params.processId), auditId: String(request.params.auditId), evaluationId: String(request.params.evaluationId), criterionResultId: String(request.params.criterionResultId) })
    if (!parsedIds.success) { response.status(400).json({ error: 'Invalid efficacy criterion result id' }); return }
    const parsed = auditEfficacyCriterionResultUpdateSchema.safeParse(request.body)
    if (!parsed.success) { response.status(400).json({ error: 'Invalid efficacy criterion result', details: parsed.error.issues }); return }
    const audit = await findAccessibleAudit(request, parsedIds.data.processId, parsedIds.data.auditId)
    const existing = audit ? await findAccessibleEfficacyEvaluation(audit.id, parsedIds.data.evaluationId) : null
    if (!audit || !existing) { response.status(404).json({ error: 'Efficacy evaluation not found' }); return }
    if ((isTerminalAuditStatus(audit.status) && !(await auditHasActiveFollowUp(db, audit.id, existing.findingId))) || existing.status === AuditEfficacyEvaluationStatus.COMPLETED || existing.status === AuditEfficacyEvaluationStatus.CANCELLED || existing.finding.status === AuditFindingStatus.VERIFIED) { response.status(409).json({ error: 'A final efficacy evaluation cannot be edited' }); return }
    const result = await db.$transaction(async (tx) => {
      const lockedAudit = isTerminalAuditStatus(audit.status)
        ? await lockAuditForFollowUpWrite(tx, audit.id, existing.findingId)
        : await lockAuditForWrite(tx, audit.id)
      if (!lockedAudit) return null
      const criterion = await tx.auditEfficacyCriterionResult.findFirst({ where: { id: parsedIds.data.criterionResultId, evaluationId: existing.id } })
      if (!criterion) return null
      const updated = await tx.auditEfficacyCriterionResult.update({ where: { id: criterion.id }, data: { ...parsed.data, ...(parsed.data.isMet !== undefined ? { evaluatedById: request.user!.id, evaluatedAt: new Date() } : {}) }, include: { criterion: { select: { id: true, type: true, description: true, expectedResult: true, required: true } }, evaluatedBy: { select: { id: true, name: true, isActive: true } } } })
      await auditEventWrite(tx, { auditId: audit.id, eventType: AuditEventType.EFFICACY_EVALUATION_UPDATED, summary: `Resultado de criterio de eficacia actualizado`, actor: auditActorOf(request), changes: [{ field: 'criterionResult', label: 'Resultado de criterio', previousValue: criterion.resultObtained ?? criterion.measuredValue, newValue: updated.resultObtained ?? updated.measuredValue }], metadata: { findingId: existing.findingId, actionId: existing.actionId, evaluationId: existing.id, criterionResultId: updated.id, criterionId: updated.criterionId } })
      return updated
    })
    if (!result) { response.status(409).json({ error: 'The efficacy criterion result changed before the update was applied' }); return }
    response.json({ criterion: result })
  })

  const changeEfficacyEvaluationStatusHandler = asyncHandler(async (request, response) => {
    const parsedIds = efficacyEvaluationIdsSchema.safeParse({ processId: String(request.params.processId), auditId: String(request.params.auditId), evaluationId: String(request.params.evaluationId) })
    if (!parsedIds.success) { response.status(400).json({ error: 'Invalid efficacy evaluation id' }); return }
    const parsed = auditEfficacyEvaluationStatusChangeSchema.safeParse(request.body)
    if (!parsed.success) { response.status(400).json({ error: 'Invalid efficacy evaluation status change', details: parsed.error.issues }); return }
    const audit = await findAccessibleAudit(request, parsedIds.data.processId, parsedIds.data.auditId)
    const existing = audit ? await findAccessibleEfficacyEvaluation(audit.id, parsedIds.data.evaluationId) : null
    if (!audit || !existing) { response.status(404).json({ error: 'Efficacy evaluation not found' }); return }
    if ((isTerminalAuditStatus(audit.status) && !(await auditHasActiveFollowUp(db, audit.id, existing.findingId))) || existing.finding.status === AuditFindingStatus.VERIFIED) { response.status(409).json({ error: 'This audit or finding does not accept efficacy evaluation changes' }); return }
    if (!efficacyEvaluationTransitionAllowed(existing.status, parsed.data.status)) { response.status(409).json({ error: 'Invalid efficacy evaluation status transition' }); return }
    const actor = auditActorOf(request)
    const result = await db.$transaction(async (tx) => {
      const lockedAudit = isTerminalAuditStatus(audit.status)
        ? await lockAuditForFollowUpWrite(tx, audit.id, existing.findingId)
        : await lockAuditForWrite(tx, audit.id)
      if (!lockedAudit) return null
      const locked = await tx.auditEfficacyEvaluation.findUnique({ where: { id: existing.id }, include: auditEfficacyEvaluationInclude })
      if (!locked || !efficacyEvaluationTransitionAllowed(locked.status, parsed.data.status) || locked.finding.status === AuditFindingStatus.VERIFIED || locked.action.status !== AuditCorrectiveActionStatus.COMPLETED) return { conflict: true as const }
      const nextOutcome = parsed.data.status === AuditEfficacyEvaluationStatus.COMPLETED ? (parsed.data.outcome ?? AuditEfficacyOutcome.PENDING) : locked.outcome
      const recurrenceDetected = parsed.data.recurrenceDetected ?? locked.recurrenceDetected
      const recurrenceDescription = parsed.data.recurrenceDescription !== undefined ? parsed.data.recurrenceDescription : locked.recurrenceDescription
      const conclusion = parsed.data.conclusion !== undefined ? parsed.data.conclusion : locked.conclusion
      if (parsed.data.status === AuditEfficacyEvaluationStatus.COMPLETED) {
        const invalid = await evaluationCompletionError(tx, locked, nextOutcome, conclusion, recurrenceDetected, recurrenceDescription)
        if (invalid) return { invalid } as const
      }
       const now = new Date()
       const cancellationObservation = parsed.data.status === AuditEfficacyEvaluationStatus.CANCELLED
         ? `Cancelación de la evaluación: ${parsed.data.justification!.trim()}`
         : null
       const updated = await tx.auditEfficacyEvaluation.update({
        where: { id: locked.id },
        data: {
          status: parsed.data.status,
          ...(parsed.data.status === AuditEfficacyEvaluationStatus.COMPLETED ? { outcome: nextOutcome, conclusion, recurrenceDetected, recurrenceDescription, recurrenceIdentifiedAt: recurrenceDetected ? (locked.recurrenceIdentifiedAt ?? now) : null, completedAt: now, completedById: request.user!.id } : {}),
           ...(parsed.data.status === AuditEfficacyEvaluationStatus.IN_PROGRESS ? { startedAt: locked.startedAt ?? now } : {}),
           ...(cancellationObservation ? { observations: [locked.observations, cancellationObservation].filter(Boolean).join('\n') } : {}),
        },
        include: auditEfficacyEvaluationInclude,
      })
      if (parsed.data.status === AuditEfficacyEvaluationStatus.COMPLETED) {
        const legacyText = `Dictamen de eficacia: ${nextOutcome === AuditEfficacyOutcome.EFFECTIVE ? 'Eficaz' : nextOutcome === AuditEfficacyOutcome.PARTIALLY_EFFECTIVE ? 'Parcialmente eficaz' : 'No eficaz'}. ${conclusion}`
        await tx.auditFinding.update({ where: { id: locked.findingId }, data: { efficacyVerification: legacyText } })
      }
       await auditEventWrite(tx, { auditId: audit.id, eventType: parsed.data.status === AuditEfficacyEvaluationStatus.COMPLETED ? AuditEventType.EFFICACY_EVALUATION_COMPLETED : parsed.data.status === AuditEfficacyEvaluationStatus.CANCELLED ? AuditEventType.EFFICACY_EVALUATION_CANCELLED : AuditEventType.EFFICACY_EVALUATION_STARTED, summary: parsed.data.status === AuditEfficacyEvaluationStatus.COMPLETED ? `Evaluación de eficacia finalizada` : parsed.data.status === AuditEfficacyEvaluationStatus.CANCELLED ? `Evaluación de eficacia cancelada` : `Evaluación de eficacia iniciada`, actor, changes: [{ field: 'status', label: 'Estado de evaluación', previousValue: locked.status, newValue: updated.status }, ...(parsed.data.status === AuditEfficacyEvaluationStatus.COMPLETED ? [{ field: 'outcome', label: 'Dictamen de eficacia', previousValue: locked.outcome, newValue: updated.outcome }, { field: 'conclusion', label: 'Conclusión técnica', previousValue: locked.conclusion, newValue: updated.conclusion }] : []), ...(cancellationObservation ? [{ field: 'justification', label: 'Justificación de cancelación', previousValue: null, newValue: parsed.data.justification!.trim() }] : [])], metadata: { findingId: locked.findingId, actionId: locked.actionId, evaluationId: locked.id, outcome: updated.outcome, recurrenceDetected: updated.recurrenceDetected, ...(cancellationObservation ? { cancellationJustification: parsed.data.justification!.trim() } : {}) } })
      const completion = await evaluateAuditPlanCompletion(tx, audit.id, actor as AuditPlanCompletionActor)
      return { evaluation: updated, completion: completion?.summary ?? null } as const
    })
    if (!result) { response.status(409).json({ error: 'The audit was closed before the efficacy transition was applied' }); return }
    if ('conflict' in result) { response.status(409).json({ error: 'The efficacy evaluation changed before this transition was applied; reload and try again' }); return }
    if ('invalid' in result) { response.status(409).json({ error: result.invalid, reason: 'EFFICACY_COMPLETION_REQUIREMENTS' }); return }
    response.json({ evaluation: auditEfficacyEvaluationView(result.evaluation), completion: result.completion })
  })

  const linkEfficacyEvidenceHandler = asyncHandler(async (request, response) => {
    const parsedIds = efficacyEvaluationIdsSchema.safeParse({ processId: String(request.params.processId), auditId: String(request.params.auditId), evaluationId: String(request.params.evaluationId) })
    if (!parsedIds.success) { response.status(400).json({ error: 'Invalid efficacy evaluation id' }); return }
    const parsed = auditEfficacyEvidenceLinkSchema.safeParse(request.body)
    if (!parsed.success) { response.status(400).json({ error: 'Invalid efficacy URL evidence link', details: parsed.error.issues }); return }
    const audit = await findAccessibleAudit(request, parsedIds.data.processId, parsedIds.data.auditId)
    const evaluation = audit ? await findAccessibleEfficacyEvaluation(audit.id, parsedIds.data.evaluationId) : null
    const evidence = audit ? await db.auditEvidence.findFirst({ where: { id: parsed.data.evidenceId, auditId: audit.id } }) : null
    if (!audit || !evaluation || !evidence) { response.status(404).json({ error: 'Efficacy evaluation or evidence not found' }); return }
    if (!isTreatmentEvidenceCoherent({ evaluationAuditId: evaluation.auditId, evaluationFindingId: evaluation.findingId, evaluationActionId: evaluation.actionId, evidenceAuditId: evidence.auditId, evidenceFindingId: evidence.findingId, evidenceActionId: evidence.actionId })) { response.status(409).json({ error: 'Evidence does not belong to the evaluation audit, finding or action', reason: 'EVIDENCE_SCOPE_MISMATCH' }); return }
    if ((isTerminalAuditStatus(audit.status) && !(await auditHasActiveFollowUp(db, audit.id, evaluation.findingId))) || evaluation.status === AuditEfficacyEvaluationStatus.COMPLETED || evaluation.status === AuditEfficacyEvaluationStatus.CANCELLED) { response.status(409).json({ error: 'A final efficacy evaluation cannot change its evidence' }); return }
    const linked = await db.$transaction(async (tx) => {
      const lockedAudit = isTerminalAuditStatus(audit.status)
        ? await lockAuditForFollowUpWrite(tx, audit.id, evaluation.findingId)
        : await lockAuditForWrite(tx, audit.id)
      if (!lockedAudit) return null
      const current = await tx.auditEfficacyEvaluation.findUnique({ where: { id: evaluation.id }, select: { id: true, findingId: true, actionId: true, status: true } })
      if (!current || current.status === AuditEfficacyEvaluationStatus.COMPLETED || current.status === AuditEfficacyEvaluationStatus.CANCELLED) return null
      const existing = await tx.auditEfficacyEvaluationEvidence.findUnique({ where: { evaluationId_evidenceId: { evaluationId: current.id, evidenceId: evidence.id } } })
      if (existing) return existing
      const created = await tx.auditEfficacyEvaluationEvidence.create({ data: { evaluationId: current.id, evidenceId: evidence.id, linkedById: request.user!.id } })
      await auditEventWrite(tx, { auditId: audit.id, eventType: AuditEventType.EFFICACY_EVALUATION_EVIDENCE_LINKED, summary: `Evidencia URL vinculada a la evaluación de eficacia`, actor: auditActorOf(request), metadata: { findingId: current.findingId, actionId: current.actionId, evaluationId: current.id, evidenceId: evidence.id } })
      return created
    })
    if (!linked) { response.status(409).json({ error: 'The efficacy evaluation changed before evidence was linked' }); return }
    response.status(201).json({ link: linked })
  })

  const linkEfficacyEvidenceFileHandler = asyncHandler(async (request, response) => {
    const parsedIds = efficacyEvaluationIdsSchema.safeParse({ processId: String(request.params.processId), auditId: String(request.params.auditId), evaluationId: String(request.params.evaluationId) })
    if (!parsedIds.success) { response.status(400).json({ error: 'Invalid efficacy evaluation id' }); return }
    const parsed = auditEfficacyEvidenceFileLinkSchema.safeParse(request.body)
    if (!parsed.success) { response.status(400).json({ error: 'Invalid efficacy PDF evidence link', details: parsed.error.issues }); return }
    const audit = await findAccessibleAudit(request, parsedIds.data.processId, parsedIds.data.auditId)
    const evaluation = audit ? await findAccessibleEfficacyEvaluation(audit.id, parsedIds.data.evaluationId) : null
    const evidenceFile = audit ? await db.auditEvidenceFile.findFirst({
      where: { id: parsed.data.evidenceFileId, auditId: audit.id },
      select: { id: true, auditId: true, findingId: true, actionId: true, reportVersion: { select: { id: true } }, storageState: true },
    }) : null
    if (!audit || !evaluation || !evidenceFile) { response.status(404).json({ error: 'Efficacy evaluation or evidence file not found' }); return }
    if (evidenceFile.reportVersion) { response.status(409).json({ error: 'The official audit report PDF cannot be used as treatment evidence', reason: 'REPORT_VERSION_IMMUTABLE' }); return }
    if (!isTreatmentEvidenceCoherent({ evaluationAuditId: evaluation.auditId, evaluationFindingId: evaluation.findingId, evaluationActionId: evaluation.actionId, evidenceAuditId: evidenceFile.auditId, evidenceFindingId: evidenceFile.findingId, evidenceActionId: evidenceFile.actionId, isOfficialReportPdf: Boolean(evidenceFile.reportVersion) })) { response.status(409).json({ error: 'Evidence file does not belong to the evaluation audit, finding or action', reason: evidenceFile.reportVersion ? 'REPORT_VERSION_IMMUTABLE' : 'EVIDENCE_SCOPE_MISMATCH' }); return }
    if (evidenceFile.storageState !== 'READY') { response.status(409).json({ error: 'Only READY PDF evidence can be linked to an efficacy evaluation', reason: 'EVIDENCE_NOT_READY' }); return }
    if ((isTerminalAuditStatus(audit.status) && !(await auditHasActiveFollowUp(db, audit.id, evaluation.findingId))) || evaluation.status === AuditEfficacyEvaluationStatus.COMPLETED || evaluation.status === AuditEfficacyEvaluationStatus.CANCELLED) { response.status(409).json({ error: 'A final efficacy evaluation cannot change its evidence' }); return }
    const linked = await db.$transaction(async (tx) => {
      const lockedAudit = isTerminalAuditStatus(audit.status)
        ? await lockAuditForFollowUpWrite(tx, audit.id, evaluation.findingId)
        : await lockAuditForWrite(tx, audit.id)
      if (!lockedAudit) return null
      const current = await tx.auditEfficacyEvaluation.findUnique({ where: { id: evaluation.id }, select: { id: true, findingId: true, actionId: true, status: true } })
      if (!current || current.status === AuditEfficacyEvaluationStatus.COMPLETED || current.status === AuditEfficacyEvaluationStatus.CANCELLED) return null
      const existing = await tx.auditEfficacyEvaluationEvidenceFile.findUnique({ where: { evaluationId_evidenceFileId: { evaluationId: current.id, evidenceFileId: evidenceFile.id } } })
      if (existing) return existing
      const created = await tx.auditEfficacyEvaluationEvidenceFile.create({ data: { evaluationId: current.id, evidenceFileId: evidenceFile.id, linkedById: request.user!.id } })
      await auditEventWrite(tx, { auditId: audit.id, eventType: AuditEventType.EFFICACY_EVALUATION_EVIDENCE_LINKED, summary: `Evidencia PDF vinculada a la evaluación de eficacia`, actor: auditActorOf(request), metadata: { findingId: current.findingId, actionId: current.actionId, evaluationId: current.id, evidenceFileId: evidenceFile.id } })
      return created
    })
    if (!linked) { response.status(409).json({ error: 'The efficacy evaluation changed before PDF evidence was linked' }); return }
    response.status(201).json({ link: linked })
  })

  const unlinkEfficacyEvidenceHandler = asyncHandler(async (request, response) => {
    const parsedIds = efficacyEvaluationIdsSchema.extend({ evidenceId: idReference }).safeParse({ processId: String(request.params.processId), auditId: String(request.params.auditId), evaluationId: String(request.params.evaluationId), evidenceId: String(request.params.evidenceId) })
    if (!parsedIds.success) { response.status(400).json({ error: 'Invalid efficacy evidence link id' }); return }
    const audit = await findAccessibleAudit(request, parsedIds.data.processId, parsedIds.data.auditId)
    const evaluation = audit ? await findAccessibleEfficacyEvaluation(audit.id, parsedIds.data.evaluationId) : null
    if (!audit || !evaluation) { response.status(404).json({ error: 'Efficacy evaluation not found' }); return }
    if ((isTerminalAuditStatus(audit.status) && !(await auditHasActiveFollowUp(db, audit.id, evaluation.findingId))) || evaluation.status === AuditEfficacyEvaluationStatus.COMPLETED || evaluation.status === AuditEfficacyEvaluationStatus.CANCELLED) { response.status(409).json({ error: 'A final efficacy evaluation cannot change its evidence' }); return }
    const deleted = await db.$transaction(async (tx) => {
      const lockedAudit = isTerminalAuditStatus(audit.status)
        ? await lockAuditForFollowUpWrite(tx, audit.id, evaluation.findingId)
        : await lockAuditForWrite(tx, audit.id)
      if (!lockedAudit) return false
      const link = await tx.auditEfficacyEvaluationEvidence.findFirst({ where: { evaluationId: evaluation.id, evidenceId: parsedIds.data.evidenceId } })
      if (!link) return false
      await tx.auditEfficacyEvaluationEvidence.delete({ where: { id: link.id } })
      await auditEventWrite(tx, { auditId: audit.id, eventType: AuditEventType.EFFICACY_EVALUATION_EVIDENCE_UNLINKED, summary: `Evidencia URL desvinculada de la evaluación de eficacia`, actor: auditActorOf(request), metadata: { findingId: evaluation.findingId, actionId: evaluation.actionId, evaluationId: evaluation.id, evidenceId: link.evidenceId } })
      return true
    })
    if (!deleted) { response.status(409).json({ error: 'The efficacy evidence link changed before it could be removed' }); return }
    response.status(204).send()
  })

  const unlinkEfficacyEvidenceFileHandler = asyncHandler(async (request, response) => {
    const parsedIds = efficacyEvaluationIdsSchema.extend({ evidenceFileId: idReference }).safeParse({ processId: String(request.params.processId), auditId: String(request.params.auditId), evaluationId: String(request.params.evaluationId), evidenceFileId: String(request.params.evidenceFileId) })
    if (!parsedIds.success) { response.status(400).json({ error: 'Invalid efficacy PDF evidence link id' }); return }
    const audit = await findAccessibleAudit(request, parsedIds.data.processId, parsedIds.data.auditId)
    const evaluation = audit ? await findAccessibleEfficacyEvaluation(audit.id, parsedIds.data.evaluationId) : null
    if (!audit || !evaluation) { response.status(404).json({ error: 'Efficacy evaluation not found' }); return }
    if ((isTerminalAuditStatus(audit.status) && !(await auditHasActiveFollowUp(db, audit.id, evaluation.findingId))) || evaluation.status === AuditEfficacyEvaluationStatus.COMPLETED || evaluation.status === AuditEfficacyEvaluationStatus.CANCELLED) { response.status(409).json({ error: 'A final efficacy evaluation cannot change its evidence' }); return }
    const deleted = await db.$transaction(async (tx) => {
      const lockedAudit = isTerminalAuditStatus(audit.status)
        ? await lockAuditForFollowUpWrite(tx, audit.id, evaluation.findingId)
        : await lockAuditForWrite(tx, audit.id)
      if (!lockedAudit) return false
      const link = await tx.auditEfficacyEvaluationEvidenceFile.findFirst({ where: { evaluationId: evaluation.id, evidenceFileId: parsedIds.data.evidenceFileId } })
      if (!link) return false
      await tx.auditEfficacyEvaluationEvidenceFile.delete({ where: { id: link.id } })
      await auditEventWrite(tx, { auditId: audit.id, eventType: AuditEventType.EFFICACY_EVALUATION_EVIDENCE_UNLINKED, summary: `Evidencia PDF desvinculada de la evaluación de eficacia`, actor: auditActorOf(request), metadata: { findingId: evaluation.findingId, actionId: evaluation.actionId, evaluationId: evaluation.id, evidenceFileId: link.evidenceFileId } })
      return true
    })
    if (!deleted) { response.status(409).json({ error: 'The efficacy PDF evidence link changed before it could be removed' }); return }
    response.status(204).send()
  })

  app.get('/api/audits/:auditId/findings/:findingId/efficacy-evaluations', authMiddleware, withAuditProcessParam(listEfficacyEvaluationsHandler))
  app.get('/api/processes/:processId/audits/:auditId/findings/:findingId/efficacy-evaluations', authMiddleware, listEfficacyEvaluationsHandler)
  app.post('/api/audits/:auditId/findings/:findingId/efficacy-evaluations', authMiddleware, userWriteGuard, withAuditProcessParam(createEfficacyEvaluationHandler))
  app.post('/api/processes/:processId/audits/:auditId/findings/:findingId/efficacy-evaluations', authMiddleware, userWriteGuard, createEfficacyEvaluationHandler)
  app.get('/api/audits/:auditId/efficacy-evaluations/:evaluationId', authMiddleware, withAuditProcessParam(getEfficacyEvaluationHandler))
  app.get('/api/processes/:processId/audits/:auditId/efficacy-evaluations/:evaluationId', authMiddleware, getEfficacyEvaluationHandler)
  app.patch('/api/audits/:auditId/efficacy-evaluations/:evaluationId', authMiddleware, userWriteGuard, withAuditProcessParam(updateEfficacyEvaluationHandler))
  app.patch('/api/processes/:processId/audits/:auditId/efficacy-evaluations/:evaluationId', authMiddleware, userWriteGuard, updateEfficacyEvaluationHandler)
  app.post('/api/audits/:auditId/efficacy-evaluations/:evaluationId/status', authMiddleware, userWriteGuard, withAuditProcessParam(changeEfficacyEvaluationStatusHandler))
  app.post('/api/processes/:processId/audits/:auditId/efficacy-evaluations/:evaluationId/status', authMiddleware, userWriteGuard, changeEfficacyEvaluationStatusHandler)
  app.post('/api/audits/:auditId/efficacy-evaluations/:evaluationId/progress', authMiddleware, userWriteGuard, withAuditProcessParam(addEfficacyEvaluationProgressHandler))
  app.post('/api/processes/:processId/audits/:auditId/efficacy-evaluations/:evaluationId/progress', authMiddleware, userWriteGuard, addEfficacyEvaluationProgressHandler)
  app.patch('/api/audits/:auditId/efficacy-evaluations/:evaluationId/criteria/:criterionResultId', authMiddleware, userWriteGuard, withAuditProcessParam(updateEfficacyCriterionResultHandler))
  app.patch('/api/processes/:processId/audits/:auditId/efficacy-evaluations/:evaluationId/criteria/:criterionResultId', authMiddleware, userWriteGuard, updateEfficacyCriterionResultHandler)
  app.post('/api/audits/:auditId/efficacy-evaluations/:evaluationId/evidences', authMiddleware, userWriteGuard, withAuditProcessParam(linkEfficacyEvidenceHandler))
  app.post('/api/processes/:processId/audits/:auditId/efficacy-evaluations/:evaluationId/evidences', authMiddleware, userWriteGuard, linkEfficacyEvidenceHandler)
  app.delete('/api/audits/:auditId/efficacy-evaluations/:evaluationId/evidences/:evidenceId', authMiddleware, userWriteGuard, withAuditProcessParam(unlinkEfficacyEvidenceHandler))
  app.delete('/api/processes/:processId/audits/:auditId/efficacy-evaluations/:evaluationId/evidences/:evidenceId', authMiddleware, userWriteGuard, unlinkEfficacyEvidenceHandler)
  app.post('/api/audits/:auditId/efficacy-evaluations/:evaluationId/evidence-files', authMiddleware, userWriteGuard, withAuditProcessParam(linkEfficacyEvidenceFileHandler))
  app.post('/api/processes/:processId/audits/:auditId/efficacy-evaluations/:evaluationId/evidence-files', authMiddleware, userWriteGuard, linkEfficacyEvidenceFileHandler)
  app.delete('/api/audits/:auditId/efficacy-evaluations/:evaluationId/evidence-files/:evidenceFileId', authMiddleware, userWriteGuard, withAuditProcessParam(unlinkEfficacyEvidenceFileHandler))
  app.delete('/api/processes/:processId/audits/:auditId/efficacy-evaluations/:evaluationId/evidence-files/:evidenceFileId', authMiddleware, userWriteGuard, unlinkEfficacyEvidenceFileHandler)

  const deleteAuditActionHandler = asyncHandler(async (request, response) => {
    const parsedIds = z.object({ processId: idReference, auditId: idReference, actionId: idReference }).safeParse({
      processId: String(request.params.processId),
      auditId: String(request.params.auditId),
      actionId: String(request.params.actionId),
    })
    if (!parsedIds.success) {
      response.status(400).json({ error: 'Invalid action id' })
      return
    }
    const audit = await findAccessibleAudit(request, parsedIds.data.processId, parsedIds.data.auditId)
    if (!audit) {
      response.status(404).json({ error: 'Audit not found' })
      return
    }
    const existing = await findAccessibleAction(audit.id, parsedIds.data.actionId)
    if (!existing) {
      response.status(404).json({ error: 'Corrective action not found' })
      return
    }
    if (isTerminalAuditStatus(audit.status)) {
      response.status(409).json({ error: 'This audit is closed; no further changes are allowed' })
      return
    }
    // Una acción con progreso no se borra: el historial de avances es la prueba del seguimiento.
    if (existing.progress.length > 0) {
      response.status(409).json({ error: 'The corrective action has progress entries; cancel it instead' })
      return
    }
    if (existing.ticket) {
      response.status(409).json({ error: 'The corrective action has a linked ticket; cancel it instead' })
      return
    }
    if ((existing.acceptanceCriteria?.length ?? 0) > 0) {
      response.status(409).json({ error: 'The corrective action has acceptance criteria; cancel it instead' })
      return
    }
    const existingCauseLink = await db.auditCorrectiveActionCause.findFirst({ where: { actionId: existing.id }, select: { id: true } })
    if (existingCauseLink) {
      response.status(409).json({ error: 'The corrective action has cause links; unlink them instead' })
      return
    }
    const actor = auditActorOf(request)
    const deleted = await db.$transaction(async (tx) => {
      const locked = await lockAuditForWrite(tx, audit.id)
      if (!locked) return false
      const lockedCauseLink = await tx.auditCorrectiveActionCause.findFirst({ where: { actionId: existing.id }, select: { id: true } })
      if (lockedCauseLink) return false
      await tx.auditEvidenceFile.updateMany({ where: { actionId: existing.id }, data: { actionId: null } })
      await tx.auditCorrectiveAction.delete({ where: { id: existing.id } })
      await auditEventWrite(tx, {
        auditId: audit.id,
        eventType: 'ACTION_UPDATED',
        summary: `Acción correctiva «${existing.title}» eliminada`,
        actor,
        changes: [{ field: 'title', label: 'Título', previousValue: existing.title, newValue: null }],
        metadata: { findingId: existing.findingId, actionId: existing.id },
      })
      await evaluateAuditPlanCompletion(tx, audit.id, actor)
      return true
    })
    if (!deleted) {
      response.status(409).json({ error: 'This audit is closed; no further changes are allowed' })
      return
    }
    response.status(204).send()
  })
  app.delete('/api/audits/:auditId/actions/:actionId', authMiddleware, userWriteGuard, withAuditProcessParam(deleteAuditActionHandler))
  app.delete('/api/processes/:processId/audits/:auditId/actions/:actionId', authMiddleware, userWriteGuard, deleteAuditActionHandler)

  app.post('/api/diagnostics/:id/swot/items', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const parsed = swotItemCreateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid SWOT item data', details: parsed.error.issues })
      return
    }
    const diagnostic = await db.qualityDiagnostic.findUnique({ where: { id: String(request.params.id) }, include: { company: { select: { id: true } }, swotAnalysis: { select: { id: true } } } })
    if (!diagnostic || !canAccessCompany(request, diagnostic.company)) {
      response.status(404).json({ error: 'Diagnostic not found' })
      return
    }
    if (!diagnostic.swotAnalysis) {
      response.status(409).json({ error: 'Diagnostic SWOT analysis is unavailable' })
      return
    }
    const item = await db.sWOTItem.create({ data: { type: parsed.data.type, description: parsed.data.description, swotId: diagnostic.swotAnalysis.id }, include: swotItemAccessInclude })
    response.status(201).json({ item: swotItemView(item) })
  }))

  app.patch('/api/swot/items/:id', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const parsed = swotItemUpdateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid SWOT item data', details: parsed.error.issues })
      return
    }
    const existing = await db.sWOTItem.findUnique({ where: { id: String(request.params.id) }, include: swotItemAccessInclude })
    if (!existing || !canAccessCompany(request, existing.swot.diagnostic.company)) {
      response.status(404).json({ error: 'SWOT item not found' })
      return
    }
    const item = await db.sWOTItem.update({ where: { id: existing.id }, data: parsed.data, include: swotItemAccessInclude })
    response.json({ item: swotItemView(item) })
  }))

  app.delete('/api/swot/items/:id', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const existing = await db.sWOTItem.findUnique({ where: { id: String(request.params.id) }, include: swotItemAccessInclude })
    if (!existing || !canAccessCompany(request, existing.swot.diagnostic.company)) {
      response.status(404).json({ error: 'SWOT item not found' })
      return
    }
    await db.sWOTItem.delete({ where: { id: existing.id } })
    response.status(204).send()
  }))

  app.get('/api/diagnostics/:id/crosses', authMiddleware, asyncHandler(async (request, response) => {
    const diagnostic = await db.qualityDiagnostic.findUnique({ where: { id: String(request.params.id) }, include: { company: { select: { id: true } } } })
    if (!diagnostic || !canAccessCompany(request, diagnostic.company)) {
      response.status(404).json({ error: 'Diagnostic not found' })
      return
    }
    const crosses = await db.strategicCross.findMany({ where: { diagnosticId: diagnostic.id }, include: crossInclude, orderBy: { updatedAt: 'desc' } })
    response.json({ crosses: crosses.map(crossView) })
  }))

  app.post('/api/diagnostics/:id/crosses', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const parsed = crossCreateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid cross data', details: parsed.error.issues })
      return
    }
    const diagnostic = await db.qualityDiagnostic.findUnique({
      where: { id: String(request.params.id) },
      include: { company: { select: { id: true } }, swotAnalysis: { include: { items: { select: { id: true, type: true, description: true } } } } },
    })
    if (!diagnostic || !canAccessCompany(request, diagnostic.company)) {
      response.status(404).json({ error: 'Diagnostic not found' })
      return
    }
    if (!diagnostic.swotAnalysis) {
      response.status(409).json({ error: 'Diagnostic SWOT analysis is unavailable' })
      return
    }
    const items = diagnostic.swotAnalysis.items
    const factor1 = items.find((item) => item.id === parsed.data.factor1Id)
    const factor2 = items.find((item) => item.id === parsed.data.factor2Id)
    if (!factor1 || !factor2) {
      response.status(400).json({ error: 'Both factors must belong to this diagnostic' })
      return
    }
    if (factor1.id === factor2.id) {
      response.status(400).json({ error: 'Factors must be different' })
      return
    }
    const crossType = crossTypeFor(factor1.type, factor2.type)
    if (!crossType) {
      response.status(400).json({ error: 'These factors do not form a valid strategic cross (FO, DO, FA or DA)' })
      return
    }
    const internal = factor1.type === 'STRENGTH' || factor1.type === 'WEAKNESS' ? factor1 : factor2
    const external = internal.id === factor1.id ? factor2 : factor1
    const existing = await db.strategicCross.findUnique({ where: { factor1Id_factor2Id: { factor1Id: internal.id, factor2Id: external.id } } })
    if (existing) {
      response.status(409).json({ error: 'A strategic cross between these factors already exists' })
      return
    }
    const cross = await db.strategicCross.create({
      data: { diagnosticId: diagnostic.id, crossType: crossType as CrossType, origin: 'USER', factor1Id: internal.id, factor2Id: external.id, strategy: parsed.data.strategy ? sanitizeTextWithSwotItems(parsed.data.strategy, items) : null, createdById: request.user!.id },
      include: crossInclude,
    })
    response.status(201).json({ cross: crossView(cross) })
  }))

  // Acceso a un cruce por id con el mismo aislamiento multiempresa del resto de la API: si el cruce
  // no existe o pertenece a otra empresa la respuesta es 404 y no revela nada más.
  const crossForRequest = async (request: Request, crossId: string) => {
    const cross = await db.strategicCross.findUnique({ where: { id: crossId }, include: { diagnostic: { include: { company: { select: { id: true } } } } } })
    if (!cross || !canAccessCompany(request, cross.diagnostic.company)) return null
    return cross
  }

  app.patch('/api/crosses/:id', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const parsed = crossUpdateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid cross data', details: parsed.error.issues })
      return
    }
    const existing = await crossForRequest(request, String(request.params.id))
    if (!existing) {
      response.status(404).json({ error: 'Cross not found' })
      return
    }
    const factors = await db.sWOTItem.findMany({ where: { id: { in: [existing.factor1Id, existing.factor2Id] }, swot: { diagnosticId: existing.diagnosticId } }, select: { id: true, description: true } })
    // Decidir la estrategia de un cruce que no tiene ninguna no tiene lectura: no hay texto que
    // aceptar ni que Ponderación pueda recoger después.
    if (parsed.data.strategyStatus !== undefined && !(parsed.data.strategy ?? existing.strategy)?.trim()) {
      response.status(400).json({ error: 'This strategic cross has no strategy to decide on' })
      return
    }
    const data = parsed.data.strategy === undefined
      ? parsed.data
      : { ...parsed.data, strategy: sanitizeTextWithSwotItems(parsed.data.strategy, factors) }
    const cross = await db.strategicCross.update({ where: { id: existing.id }, data, include: crossInclude })
    response.json({ cross: crossView(cross) })
  }))

  app.delete('/api/crosses/:id', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const existing = await crossForRequest(request, String(request.params.id))
    if (!existing) {
      response.status(404).json({ error: 'Cross not found' })
      return
    }
    await db.strategicCross.delete({ where: { id: existing.id } })
    response.status(204).send()
  }))

  app.put('/api/crosses/:id/weighting', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const parsed = crossWeightingSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid weighting data', details: parsed.error.issues })
      return
    }
    const cross = await crossForRequest(request, String(request.params.id))
    if (!cross) {
      response.status(404).json({ error: 'Cross not found' })
      return
    }
    if (!cross.strategy) {
      response.status(400).json({ error: 'This strategic cross has no strategy to evaluate' })
      return
    }
    // El ponderado se calcula aquí y no se lee del cuerpo: el cliente solo elige niveles.
    const weightedScore = calculateWeightedScore(parsed.data)
    const weighting = await db.strategicCrossWeighting.upsert({
      where: { crossId: cross.id },
      create: { crossId: cross.id, ...parsed.data, weightedScore, createdById: request.user!.id },
      update: { ...parsed.data, weightedScore },
    })
    response.json({ weighting: weightingView(weighting) })
  }))

  app.get('/api/crosses/:id/weighting', authMiddleware, asyncHandler(async (request, response) => {
    const cross = await crossForRequest(request, String(request.params.id))
    if (!cross) {
      response.status(404).json({ error: 'Cross not found' })
      return
    }
    const weighting = await db.strategicCrossWeighting.findUnique({ where: { crossId: cross.id } })
    if (!weighting) {
      response.status(404).json({ error: 'This strategic cross has no weighting yet' })
      return
    }
    response.json({ weighting: weightingView(weighting) })
  }))

  app.get('/api/diagnostics/:id/weightings', authMiddleware, asyncHandler(async (request, response) => {
    const diagnostic = await db.qualityDiagnostic.findUnique({ where: { id: String(request.params.id) }, include: { company: { select: { id: true } } } })
    if (!diagnostic || !canAccessCompany(request, diagnostic.company)) {
      response.status(404).json({ error: 'Diagnostic not found' })
      return
    }
    const weightings = await db.strategicCrossWeighting.findMany({
      where: { cross: { diagnosticId: diagnostic.id } },
      orderBy: [{ weightedScore: 'desc' }, { createdAt: 'asc' }],
    })
    response.json({ weightings: weightings.map(weightingView) })
  }))

  /**
   * Estrategias consolidadas para la priorización. Ponderación envía acceptedOnly=true para recibir
   * únicamente las estrategias aceptadas en Checky; la lectura por defecto conserva las tres fuentes.
   */
  app.get('/api/diagnostics/:id/strategies', authMiddleware, asyncHandler(async (request, response) => {
    const diagnostic = await db.qualityDiagnostic.findUnique({ where: { id: String(request.params.id) }, include: { company: { select: { id: true } } } })
    if (!diagnostic || !canAccessCompany(request, diagnostic.company)) {
      response.status(404).json({ error: 'Diagnostic not found' })
      return
    }
    const strategies = await loadDiagnosticStrategies(db, diagnostic.id, request.query.acceptedOnly === 'true')
    const items = await db.sWOTItem.findMany({ where: { swot: { diagnosticId: diagnostic.id } }, select: { id: true, description: true } })
    response.json({
      strategies: strategies.map((strategy) => sanitizedStrategyView(strategy, items)),
      weightingLevels: WEIGHTING_LEVEL_SCORE,
    })
  }))

  /**
   * Pondera una estrategia consolidada que no es un cruce, sin convertirla en uno. Los cruces
   * siguen pesándose en PUT /api/crosses/:id/weighting contra StrategicCrossWeighting; esta ruta solo
   * cubre AI_ANALYSIS y CHECKY, y no toca ninguna de las dos tablas existentes.
   *
   * El ancla no se confía: se revalida aquí contra la consolidación real de este diagnóstico. El
   * sourceRef que llega es el hash del texto, y el servidor vuelve a consolidar para comprobar que ese
   * texto existe y que su fuente es la que el cliente dice. Un sourceRef inventado, o de otro
   * diagnóstico o de otra empresa, no encuentra estrategia y se responde 404 en vez de guardarse.
   * El ponderado se calcula en el servidor: el cuerpo solo trae los cinco niveles.
   */
  app.put('/api/diagnostics/:id/strategies/weighting', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const diagnostic = await db.qualityDiagnostic.findUnique({ where: { id: String(request.params.id) }, include: { company: { select: { id: true } } } })
    if (!diagnostic || !canAccessCompany(request, diagnostic.company)) {
      response.status(404).json({ error: 'Diagnostic not found' })
      return
    }
    const parsed = strategyWeightingSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid weighting data', details: parsed.error.issues })
      return
    }
    const { source, sourceRef, ...criteria } = parsed.data

    // Una estrategia CHECKY aceptada puede compartir texto con un cruce DOFA creado desde
    // MISSING_CROSSES. Para validar el origen que el cliente pondera hay que usar la proyección de
    // aceptaciones Checky; las estrategias IA y los cruces conservan la consolidación normal.
    const strategies = await loadDiagnosticStrategies(db, diagnostic.id, source === 'CHECKY')
    const matches = strategies.filter((strategy) => strategySourceRef(strategy.description) === sourceRef)
    if (matches.length === 0) {
      response.status(404).json({ error: 'Strategy not found' })
      return
    }
    // El mismo texto puede haber llegado desde más de una fuente, pero en la lista consolidada solo
    // gana una: la que la deduplicación dejó. Pesar con otra fuente significaría atribuir a una
    // estrategia un valor que el usuario no vio en su fuente.
    const strategy = matches.find((candidate) => candidate.source === source)
    if (!strategy) {
      response.status(400).json({ error: `This strategy belongs to ${matches[0].source}, not to ${source}` })
      return
    }

    // La estrategia de un cruce se valora en su propia tabla, la misma que usa la Matriz DOFA:
    // StrategicCrossWeighting es la única ponderación que tiene el cruce, así que esta pantalla y la
    // matriz leen y escriben el mismo valor sin duplicar filas ni estados.
    if (source === 'STRATEGIC_CROSS') {
      if (!strategy.crossId) {
        response.status(404).json({ error: 'Strategy not found' })
        return
      }
      const weightedScore = calculateWeightedScore(criteria)
      const weighting = await db.strategicCrossWeighting.upsert({
        where: { crossId: strategy.crossId },
        create: { crossId: strategy.crossId, ...criteria, weightedScore, createdById: request.user!.id },
        update: { ...criteria, weightedScore },
      })
      response.json({ weighting: { source, sourceRef, ...strategyWeightingView(weighting) } })
      return
    }

    const weighting = await db.strategyWeighting.upsert({
      where: { diagnosticId_source_sourceRef: { diagnosticId: diagnostic.id, source, sourceRef } },
      create: { diagnosticId: diagnostic.id, source, sourceRef, ...strategyWeightingUpsertData(criteria, request.user!.id) },
      update: strategyWeightingUpsertData(criteria, request.user!.id),
    })
    response.json({ weighting: { source: weighting.source, sourceRef: weighting.sourceRef, ...strategyWeightingView(weighting) } })
  }))

  const strategicObjectiveForRequest = async (request: Request, objectiveId: string) => {
    const objective = await db.strategicObjective.findUnique({
      where: { id: objectiveId },
      include: {
        ...strategicObjectiveInclude,
        diagnostic: { select: { id: true, company: { select: { id: true } } } },
      },
    })
    if (!objective || !canAccessCompany(request, objective.diagnostic.company)) return null
    return objective
  }

  const strategicObjectiveSuggestionForRequest = async (request: Request, suggestionId: string) => {
    const suggestion = await db.strategicObjectiveSuggestion.findUnique({
      where: { id: suggestionId },
      include: strategicObjectiveSuggestionInclude,
    })
    if (!suggestion) return null
    const diagnostic = await db.qualityDiagnostic.findUnique({
      where: { id: suggestion.diagnosticId },
      include: { company: { select: { id: true } } },
    })
    if (!diagnostic || !canAccessCompany(request, diagnostic.company)) return null
    return { suggestion, diagnostic }
  }

  app.post('/api/diagnostics/:id/strategic-objectives/suggest', authMiddleware, userWriteGuard, checkyLimiter, asyncHandler(async (request, response) => {
    const parsed = strategicObjectiveSuggestionRequestSchema.safeParse(request.body ?? {})
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid strategic objective suggestion request', details: parsed.error.issues })
      return
    }
    const diagnostic = await db.qualityDiagnostic.findUnique({
      where: { id: String(request.params.id) },
      include: { company: { select: { id: true } } },
    })
    if (!diagnostic || !canAccessCompany(request, diagnostic.company)) {
      response.status(404).json({ error: 'Diagnostic not found' })
      return
    }
    const items = await db.sWOTItem.findMany({ where: { swot: { diagnosticId: diagnostic.id } }, select: { id: true, type: true, description: true } })
    const eligible = (await loadDiagnosticStrategies(db, diagnostic.id, true))
      .filter((strategy) => strategy.weighting !== null && strategy.weightingBand !== null)
      .map((strategy) => sanitizedStrategyView(strategy, items))
    const selectedRefs = parsed.data.strategyRefs
    const selected = selectedRefs === undefined ? eligible : eligible.filter((strategy) => selectedRefs.includes(strategy.id))
    if (selectedRefs && selected.length !== new Set(selectedRefs).size) {
      response.status(400).json({ error: 'Every selected strategy must be accepted, weighted and classified for this diagnostic' })
      return
    }
    if (selected.length === 0) {
      response.status(409).json({ error: 'There are no accepted, weighted and classified strategies available yet' })
      return
    }
    const context: StrategicObjectiveSuggestionContext = {
      diagnostic: { title: diagnostic.title, description: diagnostic.description, status: diagnostic.status },
      strategies: selected.map((strategy) => ({
        strategyRef: strategy.id,
        source: strategy.source,
        title: strategy.title,
        description: strategy.description,
        weightedScore: strategy.weightedScore as number,
        weightingBand: strategy.weightingBand as string,
        factors: [strategy.factor1, strategy.factor2]
          .filter((factor): factor is NonNullable<typeof factor> => factor !== null)
          .map((factor) => ({ type: factor.type, description: factor.description })),
      })),
    }
    let result
    try {
      result = await aiService.suggestStrategicObjectives(context)
    } catch (error) {
      if (error instanceof AIServiceError) {
        if (error.code === 'NOT_CONFIGURED') {
          response.status(503).json({ error: 'Checky is not configured' })
          return
        }
        if (error.code === 'CONTEXT_TOO_LARGE') {
          response.status(413).json({ error: 'The strategic context is too large to analyze' })
          return
        }
        response.status(502).json({ error: 'Checky returned invalid strategic objective suggestions' })
        return
      }
      throw error
    }
    const selectedById = new Map(selected.map((strategy) => [strategy.id, strategy]))
    const pendingFields = (proposal: typeof result.suggestions[number]) => [
      ['specificCriteria', proposal.specificCriteria],
      ['measurableCriteria', proposal.measurableCriteria],
      ['achievableCriteria', proposal.achievableCriteria],
      ['relevantCriteria', proposal.relevantCriteria],
      ['timeBoundCriteria', proposal.timeBoundCriteria],
      ['indicator', (proposal.indicators?.length || (proposal.indicator ? 1 : 0)) > 0 ? true : null],
    ].flatMap(([field, value]) => value === null || (typeof value === 'string' && !value.trim()) ? [field] : [])
    const prepared: Array<{
      proposal: typeof result.suggestions[number]
      strategyRefs: string[]
      payload: z.infer<typeof strategicObjectiveSuggestionPayloadSchema>
      dedupeKey: string
    }> = []
    for (const proposal of result.suggestions) {
      const strategyRefs = strategicObjectiveSuggestionStrategyRefsSchema.safeParse(proposal.strategyRefs)
      const indicators = proposal.indicators ?? (proposal.indicator ? [proposal.indicator] : [])
      const payload = strategicObjectiveSuggestionPayloadSchema.safeParse({
        title: proposal.title,
        statement: proposal.statement,
        specificCriteria: proposal.specificCriteria,
        measurableCriteria: proposal.measurableCriteria,
        achievableCriteria: proposal.achievableCriteria,
        relevantCriteria: proposal.relevantCriteria,
        timeBoundCriteria: proposal.timeBoundCriteria,
        indicators,
        indicator: indicators[0] ?? null,
      })
      if (!strategyRefs.success || !payload.success || strategyRefs.data.some((ref) => !selectedById.has(ref))) {
        response.status(502).json({ error: 'Checky returned invalid strategic objective suggestions' })
        return
      }
      prepared.push({ proposal, strategyRefs: strategyRefs.data, payload: payload.data, dedupeKey: strategicObjectiveSuggestionDedupeKey(diagnostic.id, payload.data, strategyRefs.data) })
    }
    const persisted = await runInTransaction(db, async (tx) => {
      const records = []
      const seen = new Set<string>()
      for (const item of prepared) {
        if (seen.has(item.dedupeKey)) continue
        seen.add(item.dedupeKey)
        records.push(await tx.strategicObjectiveSuggestion.upsert({
          where: { diagnosticId_dedupeKey: { diagnosticId: diagnostic.id, dedupeKey: item.dedupeKey } },
          create: {
            diagnosticId: diagnostic.id,
            requestedById: request.user!.id,
            originalPayload: item.payload,
            editablePayload: item.payload,
            strategyRefs: item.strategyRefs,
            dedupeKey: item.dedupeKey,
            status: CheckySuggestionStatus.PENDING,
          },
          update: {},
          include: strategicObjectiveSuggestionInclude,
        }))
      }
      return records
    })
    const persistedByKey = new Map(persisted.map((suggestion) => [suggestion.dedupeKey, suggestion]))
    response.json({
      suggestions: prepared.map(({ proposal, dedupeKey }) => {
        const suggestion = persistedByKey.get(dedupeKey)!
        return {
           ...proposal,
           indicators: suggestionIndicatorsOf(proposal).map((indicator) => ({
             name: indicator.name,
             description: indicator.description,
             frequency: indicator.frequency,
             formula: indicator.formula,
             dataSource: indicator.dataSource,
             unit: indicator.unit,
             reportResponsibleId: indicator.reportResponsibleId,
             monitorResponsibleId: indicator.monitorResponsibleId,
             greenThreshold: indicator.greenThreshold,
             yellowThreshold: indicator.yellowThreshold,
             redThreshold: indicator.redThreshold,
             baselineValue: indicator.baselineValue,
             targetValue: indicator.targetValue,
             measurementMethod: indicator.measurementMethod,
             deadline: indicator.deadline,
           })),
           indicator: suggestionIndicatorsOf(proposal)[0] ?? null,
          id: suggestion.id,
          status: suggestion.status,
          decisionNote: suggestion.decisionNote,
          origin: StrategicObjectiveOrigin.CHECKY,
          missingInformation: result.missingInformation,
          pendingFields: pendingFields(proposal),
          strategies: proposal.strategyRefs.map((ref) => {
            const strategy = selectedById.get(ref)
            return strategy ? {
              id: strategy.id,
              source: strategy.source,
              sourceRef: strategySourceRef(strategy.description),
              title: strategy.title,
              description: strategy.description,
              weightedScore: strategy.weightedScore,
              weightingBand: strategy.weightingBand,
            } : null
          }).filter((strategy): strategy is NonNullable<typeof strategy> => strategy !== null),
        }
      }),
      missingInformation: result.missingInformation,
    })
  }))

  app.get('/api/diagnostics/:id/strategic-objective-suggestions', authMiddleware, asyncHandler(async (request, response) => {
    const diagnostic = await db.qualityDiagnostic.findUnique({ where: { id: String(request.params.id) }, include: { company: { select: { id: true } } } })
    if (!diagnostic || !canAccessCompany(request, diagnostic.company)) {
      response.status(404).json({ error: 'Diagnostic not found' })
      return
    }
    const suggestions = await db.strategicObjectiveSuggestion.findMany({ where: { diagnosticId: diagnostic.id }, include: strategicObjectiveSuggestionInclude, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] })
    response.json({ suggestions: suggestions.map(strategicObjectiveSuggestionView) })
  }))

  app.patch('/api/strategic-objective-suggestions/:id', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const parsed = strategicObjectiveSuggestionUpdateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid strategic objective suggestion data', details: parsed.error.issues })
      return
    }
    const owned = await strategicObjectiveSuggestionForRequest(request, String(request.params.id))
    if (!owned) {
      response.status(404).json({ error: 'Strategic objective suggestion not found' })
      return
    }
    if (owned.suggestion.status !== CheckySuggestionStatus.PENDING) {
      response.status(409).json({ error: 'This strategic objective suggestion was already decided' })
      return
    }
    const updated = await db.strategicObjectiveSuggestion.updateMany({
      where: { id: owned.suggestion.id, diagnosticId: owned.diagnostic.id, status: CheckySuggestionStatus.PENDING },
      data: { editablePayload: parsed.data.editablePayload as Prisma.InputJsonValue },
    })
    if (updated.count === 0) {
      response.status(409).json({ error: 'This strategic objective suggestion was already decided' })
      return
    }
    const suggestion = await db.strategicObjectiveSuggestion.findUnique({ where: { id: owned.suggestion.id }, include: strategicObjectiveSuggestionInclude })
    response.json({ suggestion: strategicObjectiveSuggestionView(suggestion!) })
  }))

  app.post('/api/strategic-objective-suggestions/:id/reject', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const parsed = strategicObjectiveSuggestionRejectionSchema.safeParse(request.body ?? {})
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid strategic objective suggestion rejection', details: parsed.error.issues })
      return
    }
    const owned = await strategicObjectiveSuggestionForRequest(request, String(request.params.id))
    if (!owned) {
      response.status(404).json({ error: 'Strategic objective suggestion not found' })
      return
    }
    if (owned.suggestion.status !== CheckySuggestionStatus.PENDING) {
      response.status(409).json({ error: 'This strategic objective suggestion was already decided' })
      return
    }
    const updated = await db.strategicObjectiveSuggestion.updateMany({
      where: { id: owned.suggestion.id, diagnosticId: owned.diagnostic.id, status: CheckySuggestionStatus.PENDING },
      data: { status: CheckySuggestionStatus.REJECTED, decisionNote: parsed.data.decisionNote ?? null, decidedAt: new Date() },
    })
    if (updated.count === 0) {
      response.status(409).json({ error: 'This strategic objective suggestion was already decided' })
      return
    }
    const suggestion = await db.strategicObjectiveSuggestion.findUnique({ where: { id: owned.suggestion.id }, include: strategicObjectiveSuggestionInclude })
    response.json({ suggestion: strategicObjectiveSuggestionView(suggestion!) })
  }))

  app.post('/api/strategic-objective-suggestions/:id/accept', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const parsed = strategicObjectiveSuggestionAcceptanceSchema.safeParse(request.body ?? {})
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid strategic objective suggestion acceptance', details: parsed.error.issues })
      return
    }
    try {
      const accepted = await runInTransaction(db, async (tx) => {
        const suggestionId = String(request.params.id)
        if (typeof tx.$queryRaw === 'function') {
          await tx.$queryRaw`SELECT "id" FROM "StrategicObjectiveSuggestion" WHERE "id" = ${suggestionId} FOR UPDATE`
        }
        const suggestion = await tx.strategicObjectiveSuggestion.findUnique({
          where: { id: suggestionId },
          include: {
            ...strategicObjectiveSuggestionInclude,
            diagnostic: { select: { id: true, company: { select: { id: true } } } },
          },
        })
        if (!suggestion || !canAccessCompany(request, suggestion.diagnostic.company)) {
          throw new StrategicObjectiveSuggestionAcceptanceError(404, 'Strategic objective suggestion not found')
        }
        if (suggestion.status !== CheckySuggestionStatus.PENDING || suggestion.acceptedObjectiveId) {
          throw new StrategicObjectiveSuggestionAcceptanceError(409, 'This strategic objective suggestion was already decided')
        }

        const payload = strategicObjectiveSuggestionPayloadSchema.safeParse(suggestion.editablePayload)
        if (!payload.success) {
          throw new StrategicObjectiveSuggestionAcceptanceError(400, 'The editable proposal is invalid', { details: payload.error.issues })
        }
        const indicators = suggestionIndicatorsOf(payload.data)
        const candidate: StrategicObjectiveCandidate = {
          title: payload.data.title,
          statement: payload.data.statement,
          specificCriteria: payload.data.specificCriteria,
          measurableCriteria: payload.data.measurableCriteria,
          achievableCriteria: payload.data.achievableCriteria,
          relevantCriteria: payload.data.relevantCriteria,
          timeBoundCriteria: payload.data.timeBoundCriteria,
          indicators,
        }
        const missingFields = strategicObjectiveMissingFields(candidate)
        if (missingFields.length > 0) {
          throw new StrategicObjectiveSuggestionAcceptanceError(400, 'The strategic objective suggestion is incomplete', { missingFields })
        }
        if (indicators.length === 0) {
          throw new StrategicObjectiveSuggestionAcceptanceError(400, 'The strategic objective suggestion is incomplete', { missingFields: ['indicator'] })
        }

        try {
          await validateStrategicObjectiveIndicatorResponsibilities(tx, indicators, suggestion.diagnostic.company.id)
        } catch (error) {
          if (error instanceof UserAssignmentError) throw new StrategicObjectiveSuggestionAcceptanceError(error.status, error.message)
          throw error
        }

        const strategyRefs = strategicObjectiveSuggestionStrategyRefsSchema.safeParse(suggestion.strategyRefs)
        if (!strategyRefs.success || strategyRefs.data.length === 0) {
          throw new StrategicObjectiveSuggestionAcceptanceError(409, 'The proposal no longer has valid strategic references')
        }
        const strategies = await loadDiagnosticStrategies(tx, suggestion.diagnosticId, true)
        const selectedStrategies = strategyRefs.data.map((ref) => strategies.find((strategy) => strategy.id === ref))
        if (selectedStrategies.some((strategy) => !strategy || !strategy.weighting || !strategy.weightingBand || strategy.weightedScore === null)) {
          throw new StrategicObjectiveSuggestionAcceptanceError(409, 'One or more linked strategies are no longer accepted, weighted and classified for this diagnostic')
        }

        const objective = await tx.strategicObjective.create({
          data: {
            diagnosticId: suggestion.diagnosticId,
            title: payload.data.title,
            statement: payload.data.statement,
            specificCriteria: payload.data.specificCriteria,
            measurableCriteria: payload.data.measurableCriteria,
            achievableCriteria: payload.data.achievableCriteria,
            relevantCriteria: payload.data.relevantCriteria,
            timeBoundCriteria: payload.data.timeBoundCriteria,
            status: StrategicObjectiveStatus.DRAFT,
            origin: StrategicObjectiveOrigin.CHECKY,
            createdById: request.user!.id,
             indicators: { create: indicators },
          },
          include: strategicObjectiveInclude,
        })
        await strategicObjectiveHistoryWrite(tx, {
          objectiveId: objective.id,
          eventType: StrategicObjectiveHistoryEventType.CREATED,
          summary: 'Objetivo estratégico creado desde una propuesta de Checky',
          actor: request.user!,
          changes: [
            { field: 'title', label: 'Título', previousValue: null, newValue: objective.title },
            { field: 'statement', label: 'Declaración', previousValue: null, newValue: objective.statement },
            { field: 'status', label: 'Estado', previousValue: null, newValue: objective.status },
          ],
          metadata: { origin: objective.origin, suggestionId },
        })

        for (const strategy of selectedStrategies) {
          if (!strategy) continue
          const sourceRef = strategySourceRef(strategy.description)
          await tx.strategicObjectiveStrategy.create({
            data: {
              objectiveId: objective.id,
              source: strategy.source as StrategicObjectiveStrategySource,
              sourceRef,
              strategyTitle: strategy.title,
              strategyDescription: strategy.description,
              weightedScore: strategy.weightedScore!,
              weightingBand: strategy.weightingBand!,
              linkedById: request.user!.id,
            },
          })
          await strategicObjectiveHistoryWrite(tx, {
            objectiveId: objective.id,
            eventType: StrategicObjectiveHistoryEventType.STRATEGY_LINKED,
            summary: 'Estrategia vinculada al objetivo estratégico desde Checky',
            actor: request.user!,
            metadata: { source: strategy.source, sourceRef, strategyTitle: strategy.title, suggestionId },
          })
        }

        const decided = await tx.strategicObjectiveSuggestion.updateMany({
          where: { id: suggestion.id, diagnosticId: suggestion.diagnosticId, status: CheckySuggestionStatus.PENDING, acceptedObjectiveId: null },
          data: { status: CheckySuggestionStatus.ACCEPTED, acceptedObjectiveId: objective.id, decidedAt: new Date() },
        })
        if (decided.count !== 1) {
          throw new StrategicObjectiveSuggestionAcceptanceError(409, 'This strategic objective suggestion was already decided')
        }
        const persistedObjective = await tx.strategicObjective.findUnique({ where: { id: objective.id }, include: strategicObjectiveInclude })
        const persistedSuggestion = await tx.strategicObjectiveSuggestion.findUnique({ where: { id: suggestion.id }, include: strategicObjectiveSuggestionInclude })
        if (!persistedObjective || !persistedSuggestion) throw new Error('Accepted strategic objective could not be reloaded')
        return { objective: persistedObjective, suggestion: persistedSuggestion }
      })
      response.status(201).json({ objective: strategicObjectiveView(accepted.objective), suggestion: strategicObjectiveSuggestionView(accepted.suggestion) })
    } catch (error) {
      if (error instanceof StrategicObjectiveSuggestionAcceptanceError) {
        response.status(error.status).json({ error: error.message, ...(error.details ?? {}) })
        return
      }
      throw error
    }
  }))

  app.get('/api/diagnostics/:id/strategic-objectives', authMiddleware, asyncHandler(async (request, response) => {
    const diagnostic = await db.qualityDiagnostic.findUnique({ where: { id: String(request.params.id) }, include: { company: { select: { id: true } } } })
    if (!diagnostic || !canAccessCompany(request, diagnostic.company)) {
      response.status(404).json({ error: 'Diagnostic not found' })
      return
    }
    const objectives = await db.strategicObjective.findMany({ where: { diagnosticId: diagnostic.id }, include: strategicObjectiveInclude, orderBy: [{ status: 'asc' }, { updatedAt: 'desc' }] })
    response.json({ objectives: objectives.map(strategicObjectiveView) })
  }))

  app.get('/api/diagnostics/:id/process-kpis', authMiddleware, asyncHandler(async (request, response) => {
    const diagnostic = await db.qualityDiagnostic.findUnique({ where: { id: String(request.params.id) }, include: { company: { select: { id: true } } } })
    if (!diagnostic || !canAccessCompany(request, diagnostic.company)) {
      response.status(404).json({ error: 'Diagnostic not found' })
      return
    }
    const [processes, kpis] = await Promise.all([
      db.process.findMany({ where: { companyId: diagnostic.company.id }, include: processInclude, orderBy: [{ type: 'asc' }, { name: 'asc' }] }),
      db.kpi.findMany({ where: { process: { companyId: diagnostic.company.id } }, include: kpiInclude, orderBy: { name: 'asc' } }),
    ])
    response.json({ processes: processes.map(processView), kpis: kpis.map(kpiView) })
  }))

  app.post('/api/diagnostics/:id/strategic-objectives', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const parsed = strategicObjectiveCreateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid strategic objective data', details: parsed.error.issues })
      return
    }
    const diagnostic = await db.qualityDiagnostic.findUnique({ where: { id: String(request.params.id) }, include: { company: { select: { id: true } } } })
    if (!diagnostic || !canAccessCompany(request, diagnostic.company)) {
      response.status(404).json({ error: 'Diagnostic not found' })
      return
    }
    const indicators = strategicObjectiveIndicatorValues(parsed.data.indicators, parsed.data.indicator)
    try {
      const objective = await runInTransaction(db, async (tx) => {
        await validateStrategicObjectiveIndicatorResponsibilities(tx, indicators, diagnostic.company.id)
        const created = await tx.strategicObjective.create({
          data: {
            diagnosticId: diagnostic.id,
            title: parsed.data.title,
            statement: parsed.data.statement,
            specificCriteria: parsed.data.specificCriteria ?? null,
            measurableCriteria: parsed.data.measurableCriteria ?? null,
            achievableCriteria: parsed.data.achievableCriteria ?? null,
            relevantCriteria: parsed.data.relevantCriteria ?? null,
            timeBoundCriteria: parsed.data.timeBoundCriteria ?? null,
            origin: (parsed.data.origin ?? StrategicObjectiveOrigin.MANUAL) as StrategicObjectiveOrigin,
            createdById: request.user!.id,
            ...(indicators.length > 0 ? { indicators: { create: indicators } } : {}),
          },
          include: strategicObjectiveInclude,
        })
        await strategicObjectiveHistoryWrite(tx, {
          objectiveId: created.id,
          eventType: StrategicObjectiveHistoryEventType.CREATED,
          summary: 'Objetivo estratégico creado',
          actor: request.user!,
          changes: [
            { field: 'title', label: 'Título', previousValue: null, newValue: created.title },
            { field: 'statement', label: 'Declaración', previousValue: null, newValue: created.statement },
            { field: 'status', label: 'Estado', previousValue: null, newValue: created.status },
          ],
          metadata: { origin: created.origin },
        })
        return created
      })
      response.status(201).json({ objective: strategicObjectiveView(objective) })
    } catch (error) {
      if (error instanceof UserAssignmentError) {
        response.status(error.status).json({ error: error.message })
        return
      }
      throw error
    }
  }))

  app.get('/api/strategic-objectives/:id', authMiddleware, asyncHandler(async (request, response) => {
    const objective = await strategicObjectiveForRequest(request, String(request.params.id))
    if (!objective) {
      response.status(404).json({ error: 'Strategic objective not found' })
      return
    }
    response.json({ objective: strategicObjectiveView(objective) })
  }))

  app.put('/api/strategic-objectives/:id/indicator', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const parsed = strategicObjectiveIndicatorSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid strategic objective indicator data', details: parsed.error.issues })
      return
    }
    const existing = await strategicObjectiveForRequest(request, String(request.params.id))
    if (!existing) {
      response.status(404).json({ error: 'Strategic objective not found' })
      return
    }
    const indicator = strategicObjectiveIndicatorValue(parsed.data)
    if (!indicator) {
      response.status(400).json({ error: 'Invalid strategic objective indicator data' })
      return
    }
    const candidate: StrategicObjectiveCandidate = {
      title: existing.title,
      statement: existing.statement,
      specificCriteria: existing.specificCriteria,
      measurableCriteria: existing.measurableCriteria,
      achievableCriteria: existing.achievableCriteria,
      relevantCriteria: existing.relevantCriteria,
      timeBoundCriteria: existing.timeBoundCriteria,
      indicators: [indicator],
    }
    const missingFields = strategicObjectiveMissingFields(candidate, { requireIndicatorConfiguration: existing.origin === StrategicObjectiveOrigin.MANUAL || existing.status === StrategicObjectiveStatus.APPROVED })
    if (existing.status === StrategicObjectiveStatus.APPROVED && missingFields.length > 0) {
      response.status(400).json({ error: 'An approved strategic objective must remain SMART-complete', missingFields })
      return
    }
    try {
      const objective = await runInTransaction(db, async (tx) => {
        await validateStrategicObjectiveIndicatorResponsibilities(tx, [indicator], existing.diagnostic.company.id)
        if (existing.indicators[0]) {
          await tx.strategicObjectiveIndicator.update({ where: { id: existing.indicators[0].id }, data: parsed.data })
        } else {
          await tx.strategicObjectiveIndicator.create({ data: { objectiveId: existing.id, ...parsed.data } })
        }
        await strategicObjectiveHistoryWrite(tx, {
          objectiveId: existing.id,
          eventType: StrategicObjectiveHistoryEventType.UPDATED,
          summary: 'Indicador del objetivo estratégico actualizado',
          actor: request.user!,
          changes: Object.entries(parsed.data).map(([field, value]) => ({ field: `indicator.${existing.indicators[0]?.id ?? 'new'}.${field}`, label: `Indicador: ${field}`, previousValue: processChangeValue(existing.indicators[0]?.[field as keyof typeof existing.indicators[number]]), newValue: processChangeValue(value) })),
        })
        return (await tx.strategicObjective.findUnique({ where: { id: existing.id }, include: strategicObjectiveInclude }))!
      })
      response.json({ objective: strategicObjectiveView(objective) })
    } catch (error) {
      if (error instanceof UserAssignmentError) {
        response.status(error.status).json({ error: error.message })
        return
      }
      throw error
    }
  }))

  app.post('/api/strategic-objectives/:id/indicators', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const parsed = strategicObjectiveIndicatorSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid strategic objective indicator data', details: parsed.error.issues })
      return
    }
    const existing = await strategicObjectiveForRequest(request, String(request.params.id))
    if (!existing) {
      response.status(404).json({ error: 'Strategic objective not found' })
      return
    }
    const indicator = strategicObjectiveIndicatorValue(parsed.data)
    if (!indicator) {
      response.status(400).json({ error: 'Invalid strategic objective indicator data' })
      return
    }
    try {
      const objective = await runInTransaction(db, async (tx) => {
        await validateStrategicObjectiveIndicatorResponsibilities(tx, [indicator], existing.diagnostic.company.id)
        await tx.strategicObjectiveIndicator.create({ data: { objectiveId: existing.id, ...parsed.data } })
        await strategicObjectiveHistoryWrite(tx, {
          objectiveId: existing.id,
          eventType: StrategicObjectiveHistoryEventType.UPDATED,
          summary: 'Indicador del objetivo estratégico agregado',
          actor: request.user!,
          changes: Object.entries(parsed.data).map(([field, value]) => ({ field: `indicators.new.${field}`, label: `Indicador: ${field}`, previousValue: null, newValue: processChangeValue(value) })),
        })
        return (await tx.strategicObjective.findUnique({ where: { id: existing.id }, include: strategicObjectiveInclude }))!
      })
      response.status(201).json({ objective: strategicObjectiveView(objective) })
    } catch (error) {
      if (error instanceof UserAssignmentError) {
        response.status(error.status).json({ error: error.message })
        return
      }
      throw error
    }
  }))

  app.put('/api/strategic-objectives/:id/indicators/:indicatorId', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const parsed = strategicObjectiveIndicatorSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid strategic objective indicator data', details: parsed.error.issues })
      return
    }
    const existing = await strategicObjectiveForRequest(request, String(request.params.id))
    const current = existing?.indicators.find((indicator) => indicator.id === String(request.params.indicatorId))
    if (!existing || !current) {
      response.status(404).json({ error: 'Strategic objective indicator not found' })
      return
    }
    const indicator = strategicObjectiveIndicatorValue(parsed.data)
    if (!indicator) {
      response.status(400).json({ error: 'Invalid strategic objective indicator data' })
      return
    }
    const candidate: StrategicObjectiveCandidate = {
      title: existing.title,
      statement: existing.statement,
      specificCriteria: existing.specificCriteria,
      measurableCriteria: existing.measurableCriteria,
      achievableCriteria: existing.achievableCriteria,
      relevantCriteria: existing.relevantCriteria,
      timeBoundCriteria: existing.timeBoundCriteria,
      indicators: existing.indicators.map((item) => item.id === current.id ? indicator : strategicObjectiveIndicatorValue(item)!).filter((item): item is StrategicObjectiveIndicatorCandidate => item !== null),
    }
    const missingFields = strategicObjectiveMissingFields(candidate, { requireIndicatorConfiguration: existing.origin === StrategicObjectiveOrigin.MANUAL || existing.status === StrategicObjectiveStatus.APPROVED })
    if (existing.status === StrategicObjectiveStatus.APPROVED && missingFields.length > 0) {
      response.status(400).json({ error: 'An approved strategic objective must remain SMART-complete', missingFields })
      return
    }
    try {
      const objective = await runInTransaction(db, async (tx) => {
        await validateStrategicObjectiveIndicatorResponsibilities(tx, [indicator], existing.diagnostic.company.id)
        await tx.strategicObjectiveIndicator.update({ where: { id: current.id }, data: parsed.data })
        await strategicObjectiveHistoryWrite(tx, {
          objectiveId: existing.id,
          eventType: StrategicObjectiveHistoryEventType.UPDATED,
          summary: 'Indicador del objetivo estratégico actualizado',
          actor: request.user!,
          changes: Object.entries(parsed.data).map(([field, value]) => ({ field: `indicators.${current.id}.${field}`, label: `Indicador: ${field}`, previousValue: processChangeValue(current[field as keyof typeof current]), newValue: processChangeValue(value) })),
        })
        return (await tx.strategicObjective.findUnique({ where: { id: existing.id }, include: strategicObjectiveInclude }))!
      })
      response.json({ objective: strategicObjectiveView(objective) })
    } catch (error) {
      if (error instanceof UserAssignmentError) {
        response.status(error.status).json({ error: error.message })
        return
      }
      throw error
    }
  }))

  app.delete('/api/strategic-objectives/:id/indicators/:indicatorId', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const existing = await strategicObjectiveForRequest(request, String(request.params.id))
    const current = existing?.indicators.find((indicator) => indicator.id === String(request.params.indicatorId))
    if (!existing || !current) {
      response.status(404).json({ error: 'Strategic objective indicator not found' })
      return
    }
    const remaining = existing.indicators.filter((indicator) => indicator.id !== current.id).map((indicator) => strategicObjectiveIndicatorValue(indicator)!).filter((indicator): indicator is StrategicObjectiveIndicatorCandidate => indicator !== null)
    if (existing.status === StrategicObjectiveStatus.APPROVED) {
      const missingFields = strategicObjectiveMissingFields({ title: existing.title, statement: existing.statement, specificCriteria: existing.specificCriteria, measurableCriteria: existing.measurableCriteria, achievableCriteria: existing.achievableCriteria, relevantCriteria: existing.relevantCriteria, timeBoundCriteria: existing.timeBoundCriteria, indicators: remaining }, { requireIndicatorConfiguration: true })
      if (missingFields.length > 0) {
        response.status(400).json({ error: 'An approved strategic objective must remain SMART-complete', missingFields })
        return
      }
    }
    const objective = await runInTransaction(db, async (tx) => {
      await tx.strategicObjectiveIndicator.delete({ where: { id: current.id } })
      await strategicObjectiveHistoryWrite(tx, {
        objectiveId: existing.id,
        eventType: StrategicObjectiveHistoryEventType.UPDATED,
        summary: 'Indicador del objetivo estratégico eliminado',
        actor: request.user!,
        changes: Object.entries(current).map(([field, value]) => ({ field: `indicators.${current.id}.${field}`, label: `Indicador: ${field}`, previousValue: processChangeValue(value), newValue: null })),
      })
      return (await tx.strategicObjective.findUnique({ where: { id: existing.id }, include: strategicObjectiveInclude }))!
    })
    response.json({ objective: strategicObjectiveView(objective) })
  }))

  app.patch('/api/strategic-objectives/:id', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const parsed = strategicObjectiveUpdateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid strategic objective data', details: parsed.error.issues })
      return
    }
    const existing = await strategicObjectiveForRequest(request, String(request.params.id))
    if (!existing) {
      response.status(404).json({ error: 'Strategic objective not found' })
      return
    }
    const hasIncomingIndicators = Object.prototype.hasOwnProperty.call(parsed.data, 'indicators')
    const hasLegacyIndicator = Object.prototype.hasOwnProperty.call(parsed.data, 'indicator')
    if (hasIncomingIndicators) {
      response.status(400).json({ error: 'Use the individual indicator endpoints to manage multiple indicators' })
      return
    }
    const incomingIndicator = hasLegacyIndicator ? parsed.data.indicator : undefined
    if (hasLegacyIndicator && existing.indicators.length > 1) {
      response.status(409).json({ error: 'This objective has multiple indicators; update one by id' })
      return
    }
    const currentIndicator = existing.indicators[0]
    const candidateIndicator = incomingIndicator === undefined
      ? currentIndicator ? strategicObjectiveIndicatorValue(currentIndicator) : null
      : incomingIndicator === null
        ? null
        : strategicObjectiveIndicatorValue({
            name: incomingIndicator.name !== undefined ? incomingIndicator.name : currentIndicator?.name,
            description: incomingIndicator.description !== undefined ? incomingIndicator.description : currentIndicator?.description,
            frequency: incomingIndicator.frequency !== undefined ? incomingIndicator.frequency : currentIndicator?.frequency,
            formula: incomingIndicator.formula !== undefined ? incomingIndicator.formula : currentIndicator?.formula,
            dataSource: incomingIndicator.dataSource !== undefined ? incomingIndicator.dataSource : currentIndicator?.dataSource,
            unit: incomingIndicator.unit !== undefined ? incomingIndicator.unit : currentIndicator?.unit,
            reportResponsibleId: incomingIndicator.reportResponsibleId !== undefined ? incomingIndicator.reportResponsibleId : currentIndicator?.reportResponsibleId,
            monitorResponsibleId: incomingIndicator.monitorResponsibleId !== undefined ? incomingIndicator.monitorResponsibleId : currentIndicator?.monitorResponsibleId,
            greenThreshold: incomingIndicator.greenThreshold !== undefined ? incomingIndicator.greenThreshold : currentIndicator?.greenThreshold,
            yellowThreshold: incomingIndicator.yellowThreshold !== undefined ? incomingIndicator.yellowThreshold : currentIndicator?.yellowThreshold,
            redThreshold: incomingIndicator.redThreshold !== undefined ? incomingIndicator.redThreshold : currentIndicator?.redThreshold,
            baselineValue: incomingIndicator.baselineValue !== undefined ? incomingIndicator.baselineValue : currentIndicator?.baselineValue,
            targetValue: incomingIndicator.targetValue !== undefined ? incomingIndicator.targetValue : currentIndicator?.targetValue,
            measurementMethod: incomingIndicator.measurementMethod !== undefined ? incomingIndicator.measurementMethod : currentIndicator?.measurementMethod,
            deadline: incomingIndicator.deadline !== undefined ? incomingIndicator.deadline : currentIndicator?.deadline,
          })
    const candidate: StrategicObjectiveCandidate = {
      title: parsed.data.title ?? existing.title,
      statement: parsed.data.statement ?? existing.statement,
      specificCriteria: parsed.data.specificCriteria !== undefined ? parsed.data.specificCriteria : existing.specificCriteria,
      measurableCriteria: parsed.data.measurableCriteria !== undefined ? parsed.data.measurableCriteria : existing.measurableCriteria,
      achievableCriteria: parsed.data.achievableCriteria !== undefined ? parsed.data.achievableCriteria : existing.achievableCriteria,
      relevantCriteria: parsed.data.relevantCriteria !== undefined ? parsed.data.relevantCriteria : existing.relevantCriteria,
      timeBoundCriteria: parsed.data.timeBoundCriteria !== undefined ? parsed.data.timeBoundCriteria : existing.timeBoundCriteria,
      indicators: incomingIndicator === undefined
        ? existing.indicators.map((indicator) => strategicObjectiveIndicatorValue(indicator)!).filter((indicator): indicator is StrategicObjectiveIndicatorCandidate => indicator !== null)
        : candidateIndicator ? [candidateIndicator] : [],
    }
    const missingFields = strategicObjectiveMissingFields(candidate, { requireIndicatorConfiguration: existing.origin === StrategicObjectiveOrigin.MANUAL || existing.status === StrategicObjectiveStatus.APPROVED })
    if (existing.status === StrategicObjectiveStatus.APPROVED && missingFields.length > 0) {
      response.status(400).json({ error: 'An approved strategic objective must remain SMART-complete', missingFields })
      return
    }
    try {
      const objective = await runInTransaction(db, async (tx) => {
        if (candidateIndicator) await validateStrategicObjectiveIndicatorResponsibilities(tx, [candidateIndicator], existing.diagnostic.company.id)
        const data: Prisma.StrategicObjectiveUncheckedUpdateInput = {}
        if (parsed.data.title !== undefined) data.title = parsed.data.title
        if (parsed.data.statement !== undefined) data.statement = parsed.data.statement
        if (parsed.data.specificCriteria !== undefined) data.specificCriteria = parsed.data.specificCriteria
        if (parsed.data.measurableCriteria !== undefined) data.measurableCriteria = parsed.data.measurableCriteria
        if (parsed.data.achievableCriteria !== undefined) data.achievableCriteria = parsed.data.achievableCriteria
        if (parsed.data.relevantCriteria !== undefined) data.relevantCriteria = parsed.data.relevantCriteria
        if (parsed.data.timeBoundCriteria !== undefined) data.timeBoundCriteria = parsed.data.timeBoundCriteria
        const updated = await tx.strategicObjective.update({ where: { id: existing.id }, data, include: strategicObjectiveInclude })
        if (incomingIndicator === null) {
          if (currentIndicator) await tx.strategicObjectiveIndicator.delete({ where: { id: currentIndicator.id } })
        } else if (incomingIndicator) {
          if (currentIndicator) {
            await tx.strategicObjectiveIndicator.update({ where: { id: currentIndicator.id }, data: incomingIndicator })
          } else {
            await tx.strategicObjectiveIndicator.create({ data: { objectiveId: existing.id, ...incomingIndicator } })
          }
        }
        await strategicObjectiveHistoryWrite(tx, {
          objectiveId: existing.id,
          eventType: StrategicObjectiveHistoryEventType.UPDATED,
          summary: 'Objetivo estratégico actualizado',
          actor: request.user!,
          changes: strategicObjectiveUpdateChanges(existing, parsed.data),
        })
        return (await tx.strategicObjective.findUnique({ where: { id: updated.id }, include: strategicObjectiveInclude })) ?? updated
      })
      response.json({ objective: strategicObjectiveView(objective) })
    } catch (error) {
      if (error instanceof UserAssignmentError) {
        response.status(error.status).json({ error: error.message })
        return
      }
      throw error
    }
  }))

  app.post('/api/strategic-objectives/:id/approve', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const parsed = strategicObjectiveApprovalSchema.safeParse(request.body ?? {})
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid strategic objective approval', details: parsed.error.issues })
      return
    }
    const existing = await strategicObjectiveForRequest(request, String(request.params.id))
    if (!existing) {
      response.status(404).json({ error: 'Strategic objective not found' })
      return
    }
    if (existing.status === StrategicObjectiveStatus.APPROVED) {
      response.status(409).json({ error: 'Strategic objective is already approved' })
      return
    }
    const missingFields = strategicObjectiveMissingFields(existing, { requireIndicatorConfiguration: true })
    if (missingFields.length > 0) {
      response.status(400).json({ error: 'Strategic objective is incomplete', missingFields })
      return
    }
    const objective = await runInTransaction(db, async (tx) => {
      const updated = await tx.strategicObjective.update({ where: { id: existing.id }, data: { status: StrategicObjectiveStatus.APPROVED }, include: strategicObjectiveInclude })
      await strategicObjectiveHistoryWrite(tx, {
        objectiveId: existing.id,
        eventType: StrategicObjectiveHistoryEventType.STATUS_CHANGED,
        summary: 'Objetivo estratégico aprobado',
        actor: request.user!,
        changes: [{ field: 'status', label: 'Estado', previousValue: existing.status, newValue: updated.status }],
      })
      return updated
    })
    response.json({ objective: strategicObjectiveView(objective) })
  }))

  app.delete('/api/strategic-objectives/:id', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const existing = await strategicObjectiveForRequest(request, String(request.params.id))
    if (!existing) {
      response.status(404).json({ error: 'Strategic objective not found' })
      return
    }
    await db.strategicObjective.delete({ where: { id: existing.id } })
    response.status(204).send()
  }))

  app.post('/api/strategic-objectives/:id/strategies', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const parsed = strategicObjectiveStrategyLinkSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid strategic objective strategy link', details: parsed.error.issues })
      return
    }
    const existing = await strategicObjectiveForRequest(request, String(request.params.id))
    if (!existing) {
      response.status(404).json({ error: 'Strategic objective not found' })
      return
    }
    const strategies = await loadDiagnosticStrategies(db, existing.diagnosticId, true)
    const strategy = strategies.find((candidate) => candidate.source === parsed.data.source && strategySourceRef(candidate.description) === parsed.data.sourceRef)
    const weighting = strategy?.weighting
    const weightingBand = strategy?.weightingBand
    if (!strategy || !weighting || !weightingBand) {
      response.status(404).json({ error: 'Accepted and weighted strategy not found' })
      return
    }
    try {
      const objective = await runInTransaction(db, async (tx) => {
        await tx.strategicObjectiveStrategy.create({
          data: {
            objectiveId: existing.id,
            source: parsed.data.source as StrategicObjectiveStrategySource,
            sourceRef: parsed.data.sourceRef,
            strategyTitle: strategy.title,
            strategyDescription: strategy.description,
            weightedScore: weighting.weightedScore,
            weightingBand,
            linkedById: request.user!.id,
          },
        })
        await strategicObjectiveHistoryWrite(tx, {
          objectiveId: existing.id,
          eventType: StrategicObjectiveHistoryEventType.STRATEGY_LINKED,
          summary: 'Estrategia vinculada al objetivo estratégico',
          actor: request.user!,
          metadata: { source: parsed.data.source, sourceRef: parsed.data.sourceRef, strategyTitle: strategy.title },
        })
        return (await tx.strategicObjective.findUnique({ where: { id: existing.id }, include: strategicObjectiveInclude }))!
      })
      response.status(201).json({ objective: strategicObjectiveView(objective) })
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        response.status(409).json({ error: 'This strategy is already linked to the objective' })
        return
      }
      throw error
    }
  }))

  app.delete('/api/strategic-objectives/:id/strategies/:source/:sourceRef', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const linkParsed = strategicObjectiveStrategyLinkSchema.safeParse({ source: request.params.source, sourceRef: request.params.sourceRef })
    if (!linkParsed.success) {
      response.status(400).json({ error: 'Invalid strategic objective strategy link', details: linkParsed.error.issues })
      return
    }
    const existing = await strategicObjectiveForRequest(request, String(request.params.id))
    if (!existing) {
      response.status(404).json({ error: 'Strategic objective not found' })
      return
    }
    const link = existing.strategyLinks.find((item) => item.source === linkParsed.data.source && item.sourceRef === linkParsed.data.sourceRef)
    if (!link) {
      response.status(404).json({ error: 'Strategic objective strategy link not found' })
      return
    }
    const objective = await runInTransaction(db, async (tx) => {
      await tx.strategicObjectiveStrategy.delete({ where: { id: link.id } })
      await strategicObjectiveHistoryWrite(tx, {
        objectiveId: existing.id,
        eventType: StrategicObjectiveHistoryEventType.STRATEGY_UNLINKED,
        summary: 'Estrategia desvinculada del objetivo estratégico',
        actor: request.user!,
        metadata: { source: link.source, sourceRef: link.sourceRef, strategyTitle: link.strategyTitle },
      })
      return (await tx.strategicObjective.findUnique({ where: { id: existing.id }, include: strategicObjectiveInclude }))!
    })
    response.json({ objective: strategicObjectiveView(objective) })
  }))

  app.get('/api/diagnostics/:diagnosticId/strategic-objectives/:objectiveId/history', authMiddleware, asyncHandler(async (request, response) => {
    const parsed = strategicObjectiveHistoryQuerySchema.safeParse(request.query)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid strategic objective history filters', details: parsed.error.issues })
      return
    }
    const diagnostic = await db.qualityDiagnostic.findUnique({ where: { id: String(request.params.diagnosticId) }, include: { company: { select: { id: true } } } })
    if (!diagnostic || !canAccessCompany(request, diagnostic.company)) {
      response.status(404).json({ error: 'Diagnostic not found' })
      return
    }
    const objective = await db.strategicObjective.findUnique({ where: { id: String(request.params.objectiveId) }, select: { id: true, diagnosticId: true } })
    if (!objective || objective.diagnosticId !== diagnostic.id) {
      response.status(404).json({ error: 'Strategic objective not found' })
      return
    }
    const where: Prisma.StrategicObjectiveHistoryWhereInput = { objectiveId: objective.id, ...(parsed.data.eventType ? { eventType: parsed.data.eventType } : {}) }
    const skip = (parsed.data.page - 1) * parsed.data.pageSize
    const [total, events] = await Promise.all([
      db.strategicObjectiveHistory.count({ where }),
      db.strategicObjectiveHistory.findMany({ where, include: strategicObjectiveHistoryInclude, orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }], skip, take: parsed.data.pageSize }),
    ])
    response.json({ events: events.map(strategicObjectiveHistoryView), page: parsed.data.page, pageSize: parsed.data.pageSize, total })
  }))

  app.post('/api/diagnostics/:id/crosses/generate', authMiddleware, userWriteGuard, aiAnalysisLimiter, asyncHandler(async (request, response) => {
    const diagnostic = await db.qualityDiagnostic.findUnique({ where: { id: String(request.params.id) }, include: diagnosticInclude })
    if (!diagnostic || !canAccessCompany(request, diagnostic.company)) {
      response.status(404).json({ error: 'Diagnostic not found' })
      return
    }
    const items = diagnostic.swotAnalysis?.items ?? []
    if (items.length === 0) {
      response.status(400).json({ error: 'Add at least one SWOT factor before generating crosses' })
      return
    }
    let generated: GeneratedCrossForAI[]
    try {
      generated = await aiService.generateCrosses(items.map((item) => ({ id: item.id, type: item.type, description: item.description })))
    } catch (error) {
      if (error instanceof AIServiceError) {
        response.status(error.code === 'NOT_CONFIGURED' ? 503 : 502).json({ error: error.code === 'NOT_CONFIGURED' ? 'AI analysis is not configured' : 'AI returned an invalid analysis' })
        return
      }
      throw error
    }
    const existingCrosses = await db.strategicCross.findMany({ where: { diagnosticId: diagnostic.id }, select: { id: true, factor1Id: true, factor2Id: true, origin: true, strategy: true } })
    const existingByPair = new Map(existingCrosses.map((existing) => [`${existing.factor1Id}:${existing.factor2Id}`, existing]))
    const typeById = new Map(items.map((item) => [item.id, item.type]))
    const seenPairs = new Set<string>()
    for (const cross of generated) {
      const type1 = typeById.get(cross.factor1Id)
      const ordered = type1 === 'STRENGTH' || type1 === 'WEAKNESS' ? { factor1Id: cross.factor1Id, factor2Id: cross.factor2Id } : { factor1Id: cross.factor2Id, factor2Id: cross.factor1Id }
      const pairKey = `${ordered.factor1Id}:${ordered.factor2Id}`
      if (seenPairs.has(pairKey)) continue
      seenPairs.add(pairKey)
      const existing = existingByPair.get(pairKey)
      if (existing) {
        if (existing.origin !== 'BOTH' || !existing.strategy) {
          await db.strategicCross.update({ where: { id: existing.id }, data: { origin: 'BOTH', strategy: existing.strategy ?? sanitizeTextWithSwotItems(cross.strategy, items) } })
        }
        continue
      }
      await db.strategicCross.create({ data: { diagnosticId: diagnostic.id, crossType: cross.type, origin: 'AI', factor1Id: ordered.factor1Id, factor2Id: ordered.factor2Id, strategy: sanitizeTextWithSwotItems(cross.strategy, items), createdById: request.user!.id } })
    }
    const crosses = await db.strategicCross.findMany({ where: { diagnosticId: diagnostic.id }, include: crossInclude, orderBy: { updatedAt: 'desc' } })
    response.json({ crosses: crosses.map(crossView) })
  }))

  app.post('/api/diagnostics/:id/crosses/analyze', authMiddleware, userWriteGuard, aiAnalysisLimiter, asyncHandler(async (request, response) => {
    const parsed = crossAnalyzeSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid cross analysis request', details: parsed.error.issues })
      return
    }
    const diagnostic = await db.qualityDiagnostic.findUnique({ where: { id: String(request.params.id) }, include: { company: { select: { id: true } } } })
    if (!diagnostic || !canAccessCompany(request, diagnostic.company)) {
      response.status(404).json({ error: 'Diagnostic not found' })
      return
    }
    const where: Prisma.StrategicCrossWhereInput = { diagnosticId: diagnostic.id }
    if (parsed.data?.crosses) where.id = { in: parsed.data.crosses }
    if (parsed.data?.origin) where.origin = parsed.data.origin as CrossOrigin
    const crosses = await db.strategicCross.findMany({ where, include: crossInclude, orderBy: { updatedAt: 'desc' } })
    if (crosses.length === 0) {
      response.status(400).json({ error: 'There are no crosses to analyze yet' })
      return
    }
    let analyses: Array<{ crossId: string; analysis: CrossAnalysisResult }>
    try {
      analyses = await aiService.analyzeCrosses(crosses.map((cross) => ({ id: cross.id, type: cross.crossType, origin: cross.origin, strategy: cross.strategy, factor1: { type: cross.factor1.type, description: cross.factor1.description }, factor2: { type: cross.factor2.type, description: cross.factor2.description } })))
    } catch (error) {
      if (error instanceof AIServiceError) {
        response.status(error.code === 'NOT_CONFIGURED' ? 503 : 502).json({ error: error.code === 'NOT_CONFIGURED' ? 'AI analysis is not configured' : 'AI returned an invalid analysis' })
        return
      }
      throw error
    }
    await Promise.all(analyses.map(async (entry) => {
      const cross = crosses.find((item) => item.id === entry.crossId)
      if (!cross) return
      const analysis = sanitizeCrossAnalysis(entry.analysis, [cross.factor1, cross.factor2])
      await db.strategicCross.update({ where: { id: cross.id }, data: { aiAnalysis: analysis, priority: analysis.priority } })
    }))
    const updated = await db.strategicCross.findMany({ where: { diagnosticId: diagnostic.id }, include: crossInclude, orderBy: { updatedAt: 'desc' } })
    response.json({ crosses: updated.map(crossView) })
  }))

  /**
   * Lectura estratégica de un diagnóstico, generada y guardada en AIAnalysis.
   *
   * No es un servicio nuevo: es la misma operación que expone POST /diagnostics/:id/ai-analysis,
   * movida aquí para que la consulta de Checky pueda reutilizarla al orquestar su propio análisis en
   * lugar de dejarle al usuario un segundo paso que ejecutar. Recibe el diagnóstico ya cargado y ya
   * autorizado por la ruta que la llama, así que no repite ni la consulta ni la comprobación de
   * empresa: cada ruta sigue decidiendo qué diagnóstico puede tocar.
   *
   * El error del proveedor sube tal cual: cada ruta lo traduce a su propio mensaje, porque "el
   * análisis no está configurado" y "Checky no está configurado" son el mismo fallo visto desde dos
   * pantallas.
   */
  const generateDiagnosticAnalysis = async (diagnostic: { id: string; title: string; description: string; status: string; swotAnalysis?: { items: Array<{ id: string; type: string; description: string }> } | null }) => {
    const items = diagnostic.swotAnalysis?.items ?? []
    // Al modelo solo va lo que le sirve para analizar: el id, para poder citarlo, el tipo y la
    // descripción. Las columnas de la fila (`swotId`, `createdAt`) no se cuelan en el prompt.
    const swotItems = items.map((item) => ({ id: item.id, type: item.type, description: item.description }))
    const result = sanitizeAIAnalysisResult(await aiService.analyze({
      title: diagnostic.title,
      description: diagnostic.description,
      status: diagnostic.status,
      swotItems,
    }), swotItems)
    // La huella se guarda junto a la lectura, no se deduce de fechas: es lo que permite que la
    // próxima consulta a Checky sepa si lo que ya está guardado describe la matriz de hoy o una
    // anterior. Sin ella, editar un factor dejaría en pantalla una lectura vieja como si fuera actual.
    return db.aIAnalysis.upsert({
      where: { diagnosticId: diagnostic.id },
      create: { diagnosticId: diagnostic.id, ...result, swotFingerprint: swotFingerprint(items) },
      update: { ...result, swotFingerprint: swotFingerprint(items) },
    })
  }

  app.post('/api/diagnostics/:id/ai-analysis', authMiddleware, userWriteGuard, aiAnalysisLimiter, asyncHandler(async (request, response) => {
    const diagnostic = await db.qualityDiagnostic.findUnique({ where: { id: String(request.params.id) }, include: diagnosticInclude })
    if (!diagnostic || !canAccessCompany(request, diagnostic.company)) {
      response.status(404).json({ error: 'Diagnostic not found' })
      return
    }
    let analysis
    try {
      analysis = await generateDiagnosticAnalysis(diagnostic)
    } catch (error) {
      if (error instanceof AIServiceError) {
        if (error.code === 'NOT_CONFIGURED') {
          response.status(503).json({ error: 'AI analysis is not configured' })
          return
        }
        if (error.code === 'INVALID_RESPONSE') {
          response.status(502).json({ error: 'AI returned an invalid analysis' })
          return
        }
        response.status(502).json({ error: 'AI analysis is temporarily unavailable' })
        return
      }
      throw error
    }
    const items = diagnostic.swotAnalysis?.items ?? []
    response.json({ analysis: aiAnalysisView(analysis, items, swotFingerprint(items)) })
  }))

  app.get('/api/diagnostics/:id/ai-analysis', authMiddleware, asyncHandler(async (request, response) => {
    // Los factores entran en la consulta porque la vista tiene que resolver la evidencia de cada
    // inferencia contra la matriz actual y, con ella, decir si la lectura guardada quedó atrás. Sin
    // ellos solo se podría devolver el análisis tal cual, y no se podría saber si sigue vigente.
    const diagnostic = await db.qualityDiagnostic.findUnique({ where: { id: String(request.params.id) }, include: { company: { select: { id: true } }, swotAnalysis: { include: { items: { orderBy: { createdAt: 'asc' } } } } } })
    if (!diagnostic || !canAccessCompany(request, diagnostic.company)) {
      response.status(404).json({ error: 'Diagnostic not found' })
      return
    }
    const analysis = await db.aIAnalysis.findUnique({ where: { diagnosticId: diagnostic.id } })
    const items = diagnostic.swotAnalysis?.items ?? []
    // Un diagnóstico al que el usuario acaba de llenar la matriz todavía no tiene lectura estratégica,
    // y eso no es un error: es el estado normal en el que Checky espera a que le pulsen "Analizar con
    // Checky". Por eso la respuesta es 200 con `analysis` en null en vez de un 404.
    //
    // La diferencia importa porque antes las dos cosas devolvían el mismo 404 y el cliente no tenía
    // forma de saber cuál había recibido: para no ensuciar la pantalla con un error en el caso
    // normal tenía que tragarse también el 404 de verdad, que es el de un diagnóstico inexistente o
    // de otra empresa. Ahora el 404 queda para lo que sí es un problema, y la ausencia de análisis se
    // dice con lo que es: un null.
    response.json({ analysis: analysis ? aiAnalysisView(analysis, items, swotFingerprint(items)) : null })
  }))

  app.get('/api/diagnostics/:id/recommendations', authMiddleware, asyncHandler(async (request, response) => {
    const diagnostic = await db.qualityDiagnostic.findUnique({ where: { id: String(request.params.id) }, include: { company: { select: { id: true } } } })
    if (!diagnostic || !canAccessCompany(request, diagnostic.company)) {
      response.status(404).json({ error: 'Diagnostic not found' })
      return
    }
    const recommendations = await db.recommendation.findMany({ where: { diagnosticId: diagnostic.id }, orderBy: { createdAt: 'desc' } })
    const items = await db.sWOTItem.findMany({ where: { swot: { diagnosticId: diagnostic.id } }, select: { id: true, description: true } })
    response.json({ recommendations: recommendations.map((recommendation) => sanitizedRecommendationView(recommendation, items)) })
  }))

  app.post('/api/diagnostics/:id/recommendations/import', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const diagnostic = await db.qualityDiagnostic.findUnique({ where: { id: String(request.params.id) }, include: { company: { select: { id: true } } } })
    if (!diagnostic || !canAccessCompany(request, diagnostic.company)) {
      response.status(404).json({ error: 'Diagnostic not found' })
      return
    }
    const analysis = await db.aIAnalysis.findUnique({ where: { diagnosticId: diagnostic.id } })
    if (!analysis) {
      response.status(404).json({ error: 'AI analysis not found' })
      return
    }
    const items = await db.sWOTItem.findMany({ where: { swot: { diagnosticId: diagnostic.id } }, select: { id: true, description: true } })
    const parsedAnalysis = aiAnalysisSchema.parse({ executiveSummary: analysis.executiveSummary, diagnosis: analysis.diagnosis, keyFindings: analysis.keyFindings, foStrategies: analysis.foStrategies, doStrategies: analysis.doStrategies, faStrategies: analysis.faStrategies, daStrategies: analysis.daStrategies, priorityRisks: analysis.priorityRisks, priorityOpportunities: analysis.priorityOpportunities, recommendations: analysis.recommendations })
    const aiRecommendations = sanitizeAIAnalysisResult(parsedAnalysis, items).recommendations
    const existing = await db.recommendation.findMany({ where: { diagnosticId: diagnostic.id }, select: { title: true } })
    const existingTitles = new Set(existing.map((item) => item.title))
    const toImport = aiRecommendations.filter((recommendation) => !existingTitles.has(recommendation.title))
    const imported = await Promise.all(toImport.map((recommendation) => db.recommendation.create({ data: { diagnosticId: diagnostic.id, ...recommendation } })))
    response.json({ imported: imported.map(recommendationView), skipped: aiRecommendations.length - imported.length })
  }))

  app.patch('/api/recommendations/:id', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const parsed = recommendationUpdateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid recommendation data', details: parsed.error.issues })
      return
    }
    const existing = await db.recommendation.findUnique({ where: { id: String(request.params.id) }, include: { diagnostic: { include: { company: { select: { id: true } } } } } })
    if (!existing || !canAccessCompany(request, existing.diagnostic.company)) {
      response.status(404).json({ error: 'Recommendation not found' })
      return
    }
    const recommendation = await db.recommendation.update({ where: { id: existing.id }, data: parsed.data })
    response.json({ recommendation: recommendationView(recommendation) })
  }))

  class CheckyCrossConflictError extends Error {}

const checkySessionForRequest = async (request: Request, sessionId: string) => {
    const session = await db.checkySession.findUnique({ where: { id: sessionId }, include: { diagnostic: { include: { company: { select: { id: true } } } } } })
    if (!session || !canAccessCompany(request, session.diagnostic.company)) return null
    return session
  }

  app.post('/api/diagnostics/:id/checky/sessions', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const parsed = checkySessionCreateSchema.safeParse(request.body ?? {})
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid Checky session data', details: parsed.error.issues })
      return
    }
    const diagnostic = await db.qualityDiagnostic.findUnique({ where: { id: String(request.params.id) }, include: { company: { select: { id: true } } } })
    if (!diagnostic || !canAccessCompany(request, diagnostic.company)) {
      response.status(404).json({ error: 'Diagnostic not found' })
      return
    }
    const session = await db.checkySession.create({ data: { diagnosticId: diagnostic.id, title: parsed.data.title ?? null, createdById: request.user!.id } })
    response.status(201).json({ session: checkySessionView(session) })
  }))

  app.get('/api/diagnostics/:id/checky/sessions', authMiddleware, asyncHandler(async (request, response) => {
    const diagnostic = await db.qualityDiagnostic.findUnique({ where: { id: String(request.params.id) }, include: { company: { select: { id: true } } } })
    if (!diagnostic || !canAccessCompany(request, diagnostic.company)) {
      response.status(404).json({ error: 'Diagnostic not found' })
      return
    }
    const sessions = await db.checkySession.findMany({ where: { diagnosticId: diagnostic.id }, orderBy: { createdAt: 'desc' } })
    response.json({ sessions: sessions.map(checkySessionView) })
  }))

  app.get('/api/checky/sessions/:sessionId', authMiddleware, asyncHandler(async (request, response) => {
    const session = await checkySessionForRequest(request, String(request.params.sessionId))
    if (!session) {
      response.status(404).json({ error: 'Checky session not found' })
      return
    }
    const messages = await db.checkyMessage.findMany({ where: { sessionId: session.id }, include: checkyMessageWithLatestResolution, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] })
    const items = await db.sWOTItem.findMany({ where: { swot: { diagnosticId: session.diagnosticId } }, select: { id: true, type: true, description: true } })
    const crosses = await db.strategicCross.findMany({ where: { diagnosticId: session.diagnosticId }, select: { id: true, factor1Id: true, factor2Id: true } })
    // La lectura vuelve a aplicar la regla: una sugerencia que pretende ser estrategia sin pareja
    // DOFA válida no se muestra, aunque exista en la tabla por un registro anterior o de otro flujo.
    const visibleMessages = visibleCheckyMessages(messages, items, crosses)
    response.json({ session: checkySessionView(session), messages: visibleMessages.map((message) => checkyMessageView(message, items)) })
  }))

  app.post('/api/checky/sessions/:sessionId/messages', authMiddleware, userWriteGuard, checkyLimiter, asyncHandler(async (request, response) => {
    const parsed = checkyMessageCreateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid Checky message', details: parsed.error.issues })
      return
    }
    const session = await checkySessionForRequest(request, String(request.params.sessionId))
    if (!session) {
      response.status(404).json({ error: 'Checky session not found' })
      return
    }
    const userMessage = await db.checkyMessage.create({ data: { sessionId: session.id, role: 'USER', content: parsed.data.content, evidenceIds: [], missingInformation: [] } })
    // Checky orquesta su propio análisis: si el diagnóstico no tiene una lectura estratégica que
    // describa la matriz de hoy, la genera aquí antes de consultar, para que el usuario ejecute un
    // único análisis y no dos. Es la misma lectura que expone POST /diagnostics/:id/ai-analysis,
    // escrita en la misma tabla, así que la priorización y las recomendaciones siguen leyéndola desde
    // donde ya lo hacían.
    //
    // "Que describa la matriz de hoy" es la condición, no "que exista". Se compara la huella guardada
    // con la de los factores actuales: si el usuario editó, agregó o borró un factor después del
    // análisis, reutilizar el guardado sería mostrarle como vigente una lectura de otra versión de
    // su diagnóstico, y eso es justo lo que no debe pasar sin avisar. Cuando no hay huella
    // guardada —los análisis anteriores a esta columna— la comparación tampoco se puede hacer, así que
    // se regeneran: no se puede dar por bueno un análisis del que se desconoce la matriz que leyó.
    //
    // El diagnóstico se carga con la misma empresa que ya autorizó la sesión, de modo que el análisis
    // nunca puede generarse sobre un diagnóstico ajeno.
    const diagnostic = await db.qualityDiagnostic.findUnique({ where: { id: session.diagnosticId }, include: { ...diagnosticInclude, company: { select: { id: true } } } })
    if (!diagnostic || !canAccessCompany(request, diagnostic.company)) {
      response.status(404).json({ error: 'Diagnostic not found' })
      return
    }
    const items = diagnostic.swotAnalysis?.items ?? []
    const stored = await db.aIAnalysis.findUnique({ where: { diagnosticId: session.diagnosticId }, select: { swotFingerprint: true } })
    if (!stored || stored.swotFingerprint !== swotFingerprint(items)) {
      try {
        await generateDiagnosticAnalysis(diagnostic)
      } catch (error) {
        if (error instanceof AIServiceError) {
          response.status(error.code === 'NOT_CONFIGURED' ? 503 : 502).json({ error: error.code === 'NOT_CONFIGURED' ? 'Checky is not configured' : 'Checky returned an invalid analysis' })
          return
        }
        throw error
      }
    }
    const context = await buildCheckyContext(db, session.diagnostic, parsed.data.content)
    let result: CheckyConsultResult
    try {
      result = await aiService.consultChecky(context)
    } catch (error) {
      if (error instanceof AIServiceError) {
        response.status(error.code === 'NOT_CONFIGURED' ? 503 : 502).json({ error: error.code === 'NOT_CONFIGURED' ? 'Checky is not configured' : 'Checky returned an invalid analysis' })
        return
      }
      throw error
    }
    const safeResult = sanitizeCheckyResult(result, context)
    // Solo se persisten las sugerencias con una pareja DOFA válida: las demás no son estrategias
    // y no deben llegar ni a Checky ni a Ponderación.
    const usableFindings = await usableCheckyFindings(db, session.diagnosticId, safeResult.findings, context.crosses)
    const reply = await db.checkyMessage.create({ data: { sessionId: session.id, role: 'CHECKY', content: safeResult.reply, insufficientData: safeResult.insufficientData, missingInformation: safeResult.missingInformation, evidenceIds: [] } })
    const suggestions = []
    for (const finding of usableFindings) {
      suggestions.push(await db.checkyMessage.create({ data: { sessionId: session.id, role: 'CHECKY', content: `${finding.title}\n${finding.detail}`, category: finding.category as CheckyCategory, basis: finding.basis as CheckyFindingBasis, evidenceIds: finding.evidenceIds, suggestedStrategyTitle: finding.suggestedStrategy?.title ?? null, suggestedStrategyDescription: finding.suggestedStrategy?.description ?? null, status: 'PENDING' } }))
    }
    const messages = await db.checkyMessage.findMany({ where: { sessionId: session.id }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] })
    // El historial de la sesión se devuelve con la misma regla que el GET: lo que no tiene pareja
    // DOFA válida no vuelve a aparecer ni siquiera en la respuesta de esta consulta.
    const factors = await db.sWOTItem.findMany({ where: { swot: { diagnosticId: session.diagnosticId } }, select: { id: true, type: true, description: true } })
    const sessionCrosses = await db.strategicCross.findMany({ where: { diagnosticId: session.diagnosticId }, select: { id: true, factor1Id: true, factor2Id: true } })
    const visibleMessages = visibleCheckyMessages(messages, factors, sessionCrosses)
    response.status(201).json({ userMessage: checkyMessageView(userMessage), reply: checkyMessageView(reply, context.swotItems), suggestions: suggestions.map((message) => checkyMessageView(message, context.swotItems)), messages: visibleMessages.map((message) => checkyMessageView(message, context.swotItems)) })
  }))

  app.patch('/api/checky/sessions/:sessionId/messages/:messageId', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const parsed = checkySuggestionDecisionSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid Checky decision', details: parsed.error.issues })
      return
    }
    const session = await checkySessionForRequest(request, String(request.params.sessionId))
    if (!session) {
      response.status(404).json({ error: 'Checky session not found' })
      return
    }
    const existing = await db.checkyMessage.findUnique({ where: { id: String(request.params.messageId) } })
    if (!existing || existing.sessionId !== session.id) {
      response.status(404).json({ error: 'Checky message not found' })
      return
    }
    if (existing.role !== 'CHECKY' || !existing.category) {
      response.status(400).json({ error: 'Only Checky suggestions can be accepted or rejected' })
      return
    }
    if (existing.status && existing.status !== 'PENDING') {
      response.status(409).json({ error: 'This suggestion was already decided' })
      return
    }
    if (parsed.data.status === 'ACCEPTED' && existing.category === 'MISSING_CROSSES') {
      response.status(400).json({ error: 'Accept this missing cross through POST /api/checky/suggestions/:messageId/accept so the strategic cross is created' })
      return
    }
    // Aceptar es lo que habilita Ponderación, así que solo se acepta una sugerencia de estrategia
    // con una pareja DOFA válida detrás. Rechazar sigue estando permitido sin comprobar nada: no
    // crea estrategia. Los factores se leen acotados a este diagnóstico, igual que en la aceptación.
    if (parsed.data.status === 'ACCEPTED' && requiresCheckyCrossPair(existing)) {
      const crosses = await db.strategicCross.findMany({ where: { diagnosticId: session.diagnosticId }, select: { id: true, factor1Id: true, factor2Id: true } })
      const ids = [...new Set([...existing.evidenceIds, ...crosses.flatMap((cross) => [cross.factor1Id, cross.factor2Id])])]
      const factors = ids.length > 0
        ? await db.sWOTItem.findMany({ where: { id: { in: ids }, swot: { diagnosticId: session.diagnosticId } }, select: { id: true, type: true, description: true } })
        : []
      if (!resolveCheckyCrossPair(existing, factors, crosses)) {
        response.status(400).json({ error: 'This suggestion does not reference a valid DOFA cross (FO, FA, DO or DA)' })
        return
      }
    }
    const updated = await db.checkyMessage.update({ where: { id: existing.id }, data: { status: parsed.data.status, decisionNote: parsed.data.decisionNote ?? null } })
    const items = await db.sWOTItem.findMany({ where: { swot: { diagnosticId: session.diagnosticId } }, select: { id: true, description: true } })
    response.json({ message: checkyMessageView(updated, items) })
  }))

  app.post('/api/checky/suggestions/:messageId/accept', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const message = await db.checkyMessage.findUnique({ where: { id: String(request.params.messageId) } })
    if (!message) {
      response.status(404).json({ error: 'Checky message not found' })
      return
    }
    const session = await checkySessionForRequest(request, message.sessionId)
    if (!session) {
      response.status(404).json({ error: 'Checky message not found' })
      return
    }
    if (message.role !== 'CHECKY' || !message.category) {
      response.status(400).json({ error: 'Only Checky suggestions can be accepted' })
      return
    }
    if (message.category !== 'MISSING_CROSSES') {
      response.status(400).json({ error: 'Only a missing cross suggestion can create a strategic cross' })
      return
    }
    if (message.status && message.status !== 'PENDING') {
      response.status(409).json({ error: 'This suggestion was already decided' })
      return
    }
    // The evidence ids come from the model, so they are only ever used to look up factors that
    // belong to this diagnostic. The diagnostic filter lives in the query, so an id from another
    // diagnostic or company is never loaded and can never reach the StrategicCross. If the evidence
    // cites a cross instead of its two factors, those factors are added to the lookup: the pair can
    // be written either way, and the resolution follows the same A → E order as write and read.
    const crossRows = await db.strategicCross.findMany({ where: { diagnosticId: session.diagnosticId }, include: crossInclude })
    const crossRefs: CheckyCrossRef[] = crossRows.map((cross) => ({ id: cross.id, factor1Id: cross.factor1Id, factor2Id: cross.factor2Id }))
    const lookupIds = [
      ...new Set([
        ...message.evidenceIds,
        ...crossRefs.filter((cross) => message.evidenceIds.includes(cross.id)).flatMap((cross) => [cross.factor1Id, cross.factor2Id]),
      ]),
    ]
    const factors = lookupIds.length > 0
      ? await db.sWOTItem.findMany({
          where: { id: { in: lookupIds }, swot: { diagnosticId: session.diagnosticId } },
          select: { id: true, type: true, description: true },
          orderBy: { createdAt: 'asc' },
        })
      : []
    const pair = resolveCheckyCrossPair(message, factors, crossRefs)
    if (!pair) {
      const citedFactors = new Set(message.evidenceIds.filter((id) => factors.some((factor) => factor.id === id)))
      response.status(400).json({
        error: citedFactors.size === 2
          ? 'These factors do not form a valid strategic cross (FO, DO, FA or DA)'
          : 'A missing cross suggestion must cite exactly two factors of this diagnostic',
      })
      return
    }
    // La Matriz DOFA es la fuente de verdad: si la pareja ya es un StrategicCross, aceptar se apoya
    // en ese cruce y no crea otro. La interpretación de Checky queda registrada en la propia
    // sugerencia, de modo que las dos conviven y ambas siguen llegando a Ponderación.
    const reusedCross = pair.crossId ? crossRows.find((cross) => cross.id === pair.crossId) : undefined
    if (reusedCross) {
      const suggestion = await db.checkyMessage.update({
        where: { id: message.id },
        data: { status: 'ACCEPTED', evidenceIds: checkyEvidenceWithPair(message.evidenceIds, pair) },
      })
      response.status(201).json({ suggestion: checkyMessageView(suggestion, factors), cross: crossView(reusedCross) })
      return
    }
    const internal = pair.factor1
    const external = pair.factor2
    const crossType = pair.crossType
    // La estrategia llega estructurada desde la consulta de Checky, nunca se extrae del texto.
    const strategy = message.suggestedStrategyDescription === null
      ? null
      : sanitizeTextWithSwotItems(message.suggestedStrategyDescription, factors)
    let created: { cross: Prisma.StrategicCrossGetPayload<{ include: typeof crossInclude }>; suggestion: typeof message }
    try {
      created = await db.$transaction(async (tx) => {
        // Re-checked inside the transaction so a cross created concurrently cannot slip through.
        const duplicate = await tx.strategicCross.findUnique({ where: { factor1Id_factor2Id: { factor1Id: internal.id, factor2Id: external.id } } })
        if (duplicate) throw new CheckyCrossConflictError()
        const cross = await tx.strategicCross.create({
          data: { diagnosticId: session.diagnosticId, crossType: crossType as CrossType, origin: CrossOrigin.AI, factor1Id: internal.id, factor2Id: external.id, strategy, createdById: request.user!.id },
          include: crossInclude,
        })
        const suggestion = await tx.checkyMessage.update({ where: { id: message.id }, data: { status: 'ACCEPTED' } })
        return { cross, suggestion }
      })
    } catch (error) {
      if (error instanceof CheckyCrossConflictError) {
        response.status(409).json({ error: 'A strategic cross between these factors already exists' })
        return
      }
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        response.status(409).json({ error: 'A strategic cross between these factors already exists' })
        return
      }
      response.status(500).json({ error: 'The strategic cross could not be created' })
      return
    }
    response.status(201).json({ suggestion: checkyMessageView(created.suggestion, factors), cross: crossView(created.cross) })
  }))

  app.post('/api/checky/suggestions/:messageId/action', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const parsed = checkyActionCreateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid Checky action data', details: parsed.error.issues })
      return
    }
    const message = await db.checkyMessage.findUnique({ where: { id: String(request.params.messageId) } })
    if (!message) {
      response.status(404).json({ error: 'Checky message not found' })
      return
    }
    const session = await checkySessionForRequest(request, message.sessionId)
    if (!session) {
      response.status(404).json({ error: 'Checky message not found' })
      return
    }
    if (message.role !== 'CHECKY' || message.category !== 'REVIEW_ASPECTS') {
      response.status(400).json({ error: 'Only a REVIEW_ASPECTS suggestion can create an action' })
      return
    }
    if (message.status !== 'ACCEPTED') {
      response.status(409).json({ error: 'Accept this suggestion before creating an action' })
      return
    }
    if (parsed.data.responsibleId) {
      const responsible = await db.user.findUnique({ where: { id: parsed.data.responsibleId }, select: { id: true, companyId: true, isActive: true } })
      if (!responsible) {
        response.status(400).json({ error: 'Responsible user not found' })
        return
      }
      if (responsible.isActive === false) {
        response.status(409).json({ error: 'Responsible user is inactive' })
        return
      }
      if (request.user?.role !== Role.SUPERUSER && responsible.companyId !== request.user?.companyId) {
        response.status(403).json({ error: 'You can only assign responsibilities to users of your own company' })
        return
      }
    }

    const factors = message.evidenceIds.length > 0
      ? await db.sWOTItem.findMany({ where: { id: { in: message.evidenceIds }, swot: { diagnosticId: session.diagnosticId } }, select: { id: true, description: true } })
      : []
    const [rawTitle = '', ...rawDetail] = message.content.split('\n')
    const sourceTitle = sanitizeTextWithSwotItems(rawTitle, factors).trim() || 'Aspecto a revisar identificado por Checky'
    const sourceDescription = sanitizeTextWithSwotItems(rawDetail.join('\n').trim() || sourceTitle, factors)
    const planTitle = `Acción: ${sourceTitle}`.slice(0, 120)
    const planDescription = sourceDescription || sourceTitle
    const sourceKey = { diagnosticId: session.diagnosticId, strategySource: 'CHECKY', strategySourceRef: message.id }

    try {
      const result = await db.$transaction(async (tx) => {
        let plan = await tx.actionPlan.findUnique({ where: { diagnosticId_strategySource_strategySourceRef: sourceKey }, include: actionPlanInclude })
        if (plan?.items[0]) {
          const existingTicket = plan.items[0].ticket?.id
            ? await tx.ticket.findUnique({ where: { id: plan.items[0].ticket.id }, include: ticketInclude })
            : null
          return { plan, item: plan.items[0], ticket: existingTicket, assignmentApproval: null, created: false }
        }
        if (!plan) {
          plan = await tx.actionPlan.create({
            data: {
              ...sourceKey,
              title: planTitle,
              description: planDescription,
              status: 'ACTIVE',
              createdById: request.user!.id,
              strategyTitle: sourceTitle,
              strategyDescription: sourceDescription || null,
            },
            include: actionPlanInclude,
          })
        }
        const created = await tx.actionItem.create({
          data: {
            actionPlanId: plan.id,
            title: parsed.data.title,
            description: parsed.data.description,
            priority: parsed.data.priority,
            status: 'PENDING',
            responsibleId: null,
            dueDate: parsed.data.dueDate ?? null,
          },
          include: actionItemInclude,
        })
        const createdTicket = await tx.ticket.create({
          data: ticketDataFromActionItem({
            title: created.title,
            description: created.description,
            status: created.status,
            priority: created.priority,
            responsibleId: created.responsibleId,
            dueDate: created.dueDate,
            actionItemId: created.id,
            createdById: request.user!.id,
          }, null),
          include: ticketInclude,
        })
        await ticketAuditWrite(tx, {
          ticketId: createdTicket.id,
          eventType: TicketAuditEventType.TICKET_CREATED,
          summary: 'Ticket de actividad Checky creado',
          actor: request.user!,
          changes: ticketAuditCreatedChanges(ticketAuditSnapshot(createdTicket)),
          metadata: { actionItemId: created.id, checkyMessageId: message.id, origin: 'CHECKY' },
        })
        const assignmentApproval = parsed.data.responsibleId
          ? await createTicketAssignmentApproval(tx, {
            ticketId: createdTicket.id,
            requestedById: request.user!.id,
            proposedAssigneeId: parsed.data.responsibleId,
            source: TicketAssignmentApprovalSource.ACTION_ITEM,
            actor: request.user!,
          })
          : null
        const refreshedPlan = await tx.actionPlan.findUnique({ where: { id: plan.id }, include: actionPlanInclude })
        return { plan: refreshedPlan ?? plan, item: created, ticket: createdTicket, assignmentApproval, created: true }
      })
      response.status(result.created ? 201 : 200).json({ actionPlan: actionPlanView(result.plan), item: actionItemView(result.item), ticket: result.ticket ? ticketView(result.ticket) : null, ...(result.assignmentApproval ? { assignmentApproval: result.assignmentApproval } : {}) })
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        response.status(409).json({ error: 'An action for this Checky suggestion is already being created' })
        return
      }
      throw error
    }
  }))

  app.post('/api/checky/suggestions/:messageId/resolve', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const parsed = checkyResolutionCreateSchema.safeParse(request.body ?? {})
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid Checky resolution data', details: parsed.error.issues })
      return
    }
    const message = await db.checkyMessage.findUnique({ where: { id: String(request.params.messageId) } })
    if (!message) {
      response.status(404).json({ error: 'Checky message not found' })
      return
    }
    const session = await checkySessionForRequest(request, message.sessionId)
    if (!session) {
      response.status(404).json({ error: 'Checky message not found' })
      return
    }
    if (message.role !== 'CHECKY' || message.category !== 'REVIEW_ASPECTS') {
      response.status(400).json({ error: 'Only a REVIEW_ASPECTS suggestion can be resolved' })
      return
    }
    if (message.status !== 'ACCEPTED') {
      response.status(409).json({ error: 'Accept this suggestion before confirming its resolution' })
      return
    }

    const references = parsed.data.reviewedReferences
    const factorIds = [...new Set(references.factorIds)]
    const crossIds = [...new Set(references.crossIds)]
    const objectiveIds = [...new Set(references.objectiveIds)]
    const indicatorIds = [...new Set(references.indicatorIds)]
    const [factors, crosses, objectives, indicators] = await Promise.all([
      factorIds.length > 0
        ? db.sWOTItem.findMany({ where: { id: { in: factorIds }, swot: { diagnosticId: session.diagnosticId } }, select: { id: true, type: true, description: true, updatedAt: true } })
        : [],
      crossIds.length > 0
        ? db.strategicCross.findMany({ where: { id: { in: crossIds }, diagnosticId: session.diagnosticId }, select: { id: true, crossType: true, strategy: true, updatedAt: true, factor1: { select: { id: true, type: true, description: true } }, factor2: { select: { id: true, type: true, description: true } } } })
        : [],
      objectiveIds.length > 0
        ? db.strategicObjective.findMany({ where: { id: { in: objectiveIds }, diagnosticId: session.diagnosticId }, select: { id: true, title: true, status: true, updatedAt: true } })
        : [],
      indicatorIds.length > 0
        ? db.strategicObjectiveIndicator.findMany({ where: { id: { in: indicatorIds }, objective: { diagnosticId: session.diagnosticId } }, select: { id: true, objectiveId: true, name: true, targetValue: true, deadline: true, updatedAt: true } })
        : [],
    ])
    if (factors.length !== factorIds.length || crosses.length !== crossIds.length || objectives.length !== objectiveIds.length || indicators.length !== indicatorIds.length) {
      response.status(400).json({ error: 'One or more reviewed references do not belong to this diagnostic' })
      return
    }
    const reviewedReferences = {
      factors: factors.map((factor) => ({ id: factor.id, type: factor.type, description: factor.description, updatedAt: factor.updatedAt })),
      crosses: crosses.map((cross) => ({ id: cross.id, crossType: cross.crossType, strategy: cross.strategy, updatedAt: cross.updatedAt, factor1: cross.factor1, factor2: cross.factor2 })),
      objectives: objectives.map((objective) => ({ id: objective.id, title: objective.title, status: objective.status, updatedAt: objective.updatedAt })),
      indicators: indicators.map((indicator) => ({ id: indicator.id, objectiveId: indicator.objectiveId, name: indicator.name, targetValue: indicator.targetValue, deadline: indicator.deadline, updatedAt: indicator.updatedAt })),
    }
    const resolution = await db.checkyMessageResolution.create({
      data: {
        messageId: message.id,
        decision: CheckyResolutionDecision.CONFIRMED,
        note: parsed.data.note ?? null,
        reviewedReferences,
        actorId: request.user!.id,
        actorName: request.user!.name,
        actorEmail: request.user!.email,
      },
    })
    response.status(201).json({ resolution: checkyResolutionView(resolution) })
  }))

  app.get('/api/diagnostics/:id/action-plans', authMiddleware, asyncHandler(async (request, response) => {
    const diagnostic = await db.qualityDiagnostic.findUnique({ where: { id: String(request.params.id) }, include: { company: { select: { id: true } } } })
    if (!diagnostic || !canAccessCompany(request, diagnostic.company)) {
      response.status(404).json({ error: 'Diagnostic not found' })
      return
    }
    const actionPlans = await db.actionPlan.findMany({ where: { diagnosticId: diagnostic.id }, include: actionPlanInclude, orderBy: { updatedAt: 'desc' } })
    response.json({ actionPlans: actionPlans.map(actionPlanView) })
  }))

  /**
   * El vínculo plan↔riesgo se valida contra la base, nunca a ciegas: el cliente puede desvincular
   * con null, o escoger un riesgo que exista y que pertenezca a la misma empresa del diagnóstico
   * del plan. El riesgo de destino y los destinatarios del aviso quedan siempre en manos del
   * backend (el aviso se deriva del riesgo guardado, no de lo que pida quien completó la tarea).
   */
  const resolveMitigationPlanRisk = async (riskId: string | null, companyId: string): Promise<{ ok: true; riskId: string | null } | { ok: false; error: string }> => {
    if (riskId === null) return { ok: true, riskId: null }
    const risk = await db.risk.findUnique({ where: { id: riskId }, select: { id: true, process: { select: { companyId: true } } } })
    if (!risk || risk.process.companyId !== companyId) {
      return { ok: false, error: 'Risk not found' }
    }
    return { ok: true, riskId: risk.id }
  }

  app.post('/api/diagnostics/:id/action-plans', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const parsed = actionPlanCreateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid action plan data', details: parsed.error.issues })
      return
    }
    const diagnostic = await db.qualityDiagnostic.findUnique({ where: { id: String(request.params.id) }, include: { company: { select: { id: true } } } })
    if (!diagnostic || !canAccessCompany(request, diagnostic.company)) {
      response.status(404).json({ error: 'Diagnostic not found' })
      return
    }
    const planData: Prisma.ActionPlanUncheckedCreateInput = { diagnosticId: diagnostic.id, title: parsed.data.title, description: parsed.data.description, status: parsed.data.status, createdById: request.user!.id }
    if (parsed.data.riskId !== undefined) {
      const linked = await resolveMitigationPlanRisk(parsed.data.riskId, diagnostic.company.id)
      if (!linked.ok) {
        response.status(400).json({ error: linked.error })
        return
      }
      planData.riskId = linked.riskId
    }
    const actionPlan = await db.actionPlan.create({ data: planData, include: actionPlanInclude })
    response.status(201).json({ actionPlan: actionPlanView(actionPlan) })
  }))

  app.get('/api/action-plans/:id', authMiddleware, asyncHandler(async (request, response) => {
    const actionPlan = await db.actionPlan.findUnique({ where: { id: String(request.params.id) }, include: { ...actionPlanInclude, diagnostic: { include: { company: { select: { id: true } } } } } })
    if (!actionPlan || !canAccessCompany(request, actionPlan.diagnostic.company)) {
      response.status(404).json({ error: 'Action plan not found' })
      return
    }
    response.json({ actionPlan: actionPlanView(actionPlan) })
  }))

  app.patch('/api/action-plans/:id', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const parsed = actionPlanUpdateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid action plan data', details: parsed.error.issues })
      return
    }
    const existing = await db.actionPlan.findUnique({ where: { id: String(request.params.id) }, include: { diagnostic: { include: { company: { select: { id: true } } } } } })
    if (!existing || !canAccessCompany(request, existing.diagnostic.company)) {
      response.status(404).json({ error: 'Action plan not found' })
      return
    }
    const data: Prisma.ActionPlanUncheckedUpdateInput = { ...parsed.data }
    if (parsed.data.riskId !== undefined) {
      const linked = await resolveMitigationPlanRisk(parsed.data.riskId, existing.diagnostic.company.id)
      if (!linked.ok) {
        response.status(400).json({ error: linked.error })
        return
      }
      data.riskId = linked.riskId
    }
    const actionPlan = await db.actionPlan.update({ where: { id: existing.id }, data, include: actionPlanInclude })
    response.json({ actionPlan: actionPlanView(actionPlan) })
  }))

  app.delete('/api/action-plans/:id', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const existing = await db.actionPlan.findUnique({ where: { id: String(request.params.id) }, include: { diagnostic: { include: { company: { select: { id: true } } } } } })
    if (!existing || !canAccessCompany(request, existing.diagnostic.company)) {
      response.status(404).json({ error: 'Action plan not found' })
      return
    }
    await db.$transaction(async (tx) => {
      const linkedTickets = await tx.ticket.findMany({ where: { actionItem: { actionPlanId: existing.id } }, select: { id: true } })
      await cancelPendingTicketAssignmentApprovalsForTickets(tx, {
        ticketIds: linkedTickets.map((linkedTicket) => linkedTicket.id),
        actor: request.user!,
        comment: 'Solicitud cancelada porque se elimino el plan de accion.',
      })
      await tx.actionPlan.delete({ where: { id: existing.id } })
    })
    response.status(204).send()
  }))

  app.post('/api/diagnostics/:id/strategy-tasks', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const parsed = strategyTasksCreateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid strategy task data', details: parsed.error.issues })
      return
    }
    const diagnostic = await db.qualityDiagnostic.findUnique({ where: { id: String(request.params.id) }, include: { company: { select: { id: true } } } })
    if (!diagnostic || !canAccessCompany(request, diagnostic.company)) {
      response.status(404).json({ error: 'Diagnostic not found' })
      return
    }
    const strategies = await loadDiagnosticStrategies(db, diagnostic.id, true)
    const strategy = strategies.find((candidate) => candidate.id === parsed.data.strategyId)
    if (!strategy) {
      response.status(404).json({ error: 'Weighted strategy not found' })
      return
    }
    if (!strategy.weighting || !strategy.weightingBand) {
      response.status(400).json({ error: 'The strategy must be weighted and classified before creating tasks' })
      return
    }
    const strategyPriority = strategyBandToActionPriority[strategy.weightingBand]
    const responsibleIds = [...new Set(parsed.data.tasks.map((task) => task.responsibleId))]
    const responsibleUsers = await Promise.all(responsibleIds.map((id) => db.user.findUnique({ where: { id }, select: { id: true, companyId: true, isActive: true } })))
    for (const responsible of responsibleUsers) {
      if (!responsible) {
        response.status(400).json({ error: 'Responsible user not found' })
        return
      }
      if (responsible.isActive === false) {
        response.status(409).json({ error: 'Responsible user is inactive' })
        return
      }
      if (request.user?.role !== Role.SUPERUSER && responsible.companyId !== request.user?.companyId) {
        response.status(403).json({ error: 'You can only assign responsibilities to users of your own company' })
        return
      }
    }

    const sourceRef = strategySourceRef(strategy.description)
    const planKey = { diagnosticId: diagnostic.id, strategySource: strategy.source, strategySourceRef: sourceRef }
    try {
      const result = await db.$transaction(async (tx) => {
        let plan = await tx.actionPlan.findUnique({ where: { diagnosticId_strategySource_strategySourceRef: planKey }, include: actionPlanInclude })
        let createdPlan = false
        if (!plan) {
          plan = await tx.actionPlan.create({
            data: {
              diagnosticId: diagnostic.id,
              title: `Tareas para ${strategy.title}`,
              description: strategy.description,
              status: 'ACTIVE',
              createdById: request.user!.id,
              strategySource: strategy.source,
              strategySourceRef: sourceRef,
              strategyTitle: strategy.title,
              strategyDescription: strategy.description,
            },
            include: actionPlanInclude,
          })
          createdPlan = true
        }
        const existingTaskTitles = new Set(plan.items.map((item) => item.title.trim().replace(/\s+/g, ' ').toLowerCase()))
        const skippedTasks: string[] = []
        for (const task of parsed.data.tasks) {
          const taskKey = task.title.trim().replace(/\s+/g, ' ').toLowerCase()
          if (existingTaskTitles.has(taskKey)) {
            skippedTasks.push(task.title)
            continue
          }
           const created = await tx.actionItem.create({
             data: {
               actionPlanId: plan.id,
               title: task.title,
               description: task.title,
               priority: strategyPriority,
               status: 'PENDING',
               responsibleId: null,
               dueDate: task.dueDate,
             },
             include: actionItemInclude,
           })
           const createdTicket = await tx.ticket.create({
            data: ticketDataFromActionItem({
              title: created.title,
              description: created.description,
              status: created.status,
              priority: created.priority,
               responsibleId: created.responsibleId,
               dueDate: created.dueDate,
               actionItemId: created.id,
               createdById: request.user!.id,
             }),
             include: ticketInclude,
           })
             await ticketAuditWrite(tx, {
              ticketId: createdTicket.id,
              eventType: TicketAuditEventType.TICKET_CREATED,
             summary: 'Ticket de plan de accion creado',
             actor: request.user!,
             changes: ticketAuditCreatedChanges(ticketAuditSnapshot(createdTicket)),
              metadata: { actionItemId: created.id, origin: 'STRATEGY_TASKS' },
            })
            await createTicketAssignmentApproval(tx, {
              ticketId: createdTicket.id,
              requestedById: request.user!.id,
              proposedAssigneeId: task.responsibleId,
              source: TicketAssignmentApprovalSource.STRATEGY_TASK,
              actor: request.user!,
            })
          existingTaskTitles.add(taskKey)
        }
        const refreshedPlan = await tx.actionPlan.findUnique({ where: { id: plan.id }, include: actionPlanInclude })
        return { plan: refreshedPlan ?? plan, createdPlan, createdCount: parsed.data.tasks.length - skippedTasks.length, skippedTasks }
      })
      response.status(result.createdPlan ? 201 : 200).json({ actionPlan: actionPlanView(result.plan), createdCount: result.createdCount, skippedTasks: result.skippedTasks })
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        response.status(409).json({ error: 'Tasks for this strategy are already being created' })
        return
      }
      throw error
    }
  }))

  app.post('/api/action-plans/:id/items', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const parsed = actionItemCreateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid action item data', details: parsed.error.issues })
      return
    }
    const actionPlan = await db.actionPlan.findUnique({ where: { id: String(request.params.id) }, select: { id: true, diagnosticId: true, riskId: true, strategySource: true, diagnostic: { select: { company: { select: { id: true } } } } } })
    if (!actionPlan || !canAccessCompany(request, actionPlan.diagnostic.company)) {
      response.status(404).json({ error: 'Action plan not found' })
      return
    }
    // Gate de etapas: un plan de acción que ejecuta el plan de mitigación de un riesgo no admite
    // actividades nuevas mientras ese riesgo no esté aceptado. Los planes de diagnóstico (sin
    // riskId) siguen siendo libres, y la edición/baja de las actividades existentes pasa por la
    // ruta de action-items, que aplica el mismo gate solo al contenido.
    if (actionPlan.riskId) {
      const risk = await db.risk.findUnique({ where: { id: actionPlan.riskId }, select: riskStageSelect })
      if (!risk) {
        response.status(404).json({ error: 'Risk not found' })
        return
      }
      const stageLock = riskStageLockError(risk)
      if (stageLock) {
        response.status(409).json({ error: stageLock })
        return
      }
    }
    if (parsed.data.recommendationId) {
      const recommendation = await db.recommendation.findUnique({ where: { id: parsed.data.recommendationId }, select: { diagnosticId: true } })
      if (!recommendation || recommendation.diagnosticId !== actionPlan.diagnosticId) {
        response.status(400).json({ error: 'Recommendation not found for this diagnostic' })
        return
      }
    }
    if (parsed.data.responsibleId) {
      const responsible = await db.user.findUnique({ where: { id: parsed.data.responsibleId }, select: { id: true, companyId: true, isActive: true } })
      if (!responsible) {
        response.status(400).json({ error: 'Responsible user not found' })
        return
      }
      if (responsible.isActive === false) {
        response.status(409).json({ error: 'Responsible user is inactive' })
        return
      }
      if (request.user?.role !== Role.SUPERUSER && responsible.companyId !== request.user?.companyId) {
        response.status(403).json({ error: 'You can only assign responsibilities to users of your own company' })
        return
      }
    }
       const { item, ticket, assignmentApproval } = await db.$transaction(async (tx) => {
         const { responsibleId, ...actionItemData } = parsed.data
         const created = await tx.actionItem.create({ data: { actionPlanId: actionPlan.id, ...actionItemData, responsibleId: null }, include: actionItemInclude })
      // Alta de una actividad ya completada: también puede cerrar la mitigación del riesgo, así
      // que se corre la misma comprobación (si el plan no estaba completo, no hace nada).
      if (created.status === ActionItemStatus.COMPLETED) {
        await notifyMitigationPlanCompleted(tx, created.actionPlanId)
      }
       const existingTicket = await tx.ticket.findUnique({ where: { actionItemId: created.id }, include: ticketInclude })
          const linkedTicket = existingTicket ?? await tx.ticket.create({ data: ticketDataFromActionItem({ title: created.title, description: created.description, status: created.status, priority: created.priority, responsibleId: created.responsibleId, dueDate: created.dueDate, actionItemId: created.id, createdById: request.user!.id }, null), include: ticketInclude })
          await assertMitigationEvidence(tx, {
            ticketId: linkedTicket.id,
            actionItemId: created.id,
            willCompleteActivity: created.status === ActionItemStatus.COMPLETED,
            wasActivityCompleted: false,
          })
          if (!existingTicket) {
           await ticketAuditWrite(tx, {
            ticketId: linkedTicket.id,
           eventType: TicketAuditEventType.TICKET_CREATED,
           summary: 'Ticket de actividad creado',
           actor: request.user!,
           changes: ticketAuditCreatedChanges(ticketAuditSnapshot(linkedTicket)),
            metadata: { actionItemId: created.id, origin: 'ACTION_ITEM' },
          })
         }
       const assignmentApproval = responsibleId
         ? await createTicketAssignmentApproval(tx, {
           ticketId: linkedTicket.id,
           requestedById: request.user!.id,
           proposedAssigneeId: responsibleId,
           source: actionPlan.strategySource ? TicketAssignmentApprovalSource.STRATEGY_TASK : TicketAssignmentApprovalSource.ACTION_ITEM,
           actor: request.user!,
         })
         : null
       return { item: created, ticket: linkedTicket, assignmentApproval }
     })
     response.status(201).json({ item: actionItemView(item), ticket: ticketView(ticket), ...(assignmentApproval ? { assignmentApproval } : {}) })
  }))

  app.patch('/api/action-items/:id', authMiddleware, asyncHandler(async (request, response) => {
    const parsed = actionItemUpdateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid action item data', details: parsed.error.issues })
      return
    }
    const existing = await db.actionItem.findUnique({ where: { id: String(request.params.id) }, include: { actionPlan: { include: { diagnostic: { include: { company: { select: { id: true } } } } } } } })
    if (!existing || !canAccessCompany(request, existing.actionPlan.diagnostic.company)) {
      response.status(404).json({ error: 'Action item not found' })
      return
    }
    if (request.user?.role === Role.COMPANY_USER) {
      if (existing.responsibleId !== request.user.id) {
        response.status(403).json({ error: 'You can only update activities assigned to you' })
        return
      }
      const requestedFields = Object.keys(parsed.data)
      if (requestedFields.some((field) => field !== 'status')) {
        response.status(403).json({ error: 'Company users can only update activity status' })
        return
      }
    }
    if (parsed.data.recommendationId) {
      const recommendation = await db.recommendation.findUnique({ where: { id: parsed.data.recommendationId }, select: { diagnosticId: true } })
      if (!recommendation || recommendation.diagnosticId !== existing.actionPlan.diagnosticId) {
        response.status(400).json({ error: 'Recommendation not found for this diagnostic' })
        return
      }
    }
    if (parsed.data.responsibleId) {
      const responsible = await db.user.findUnique({ where: { id: parsed.data.responsibleId }, select: { id: true, companyId: true, isActive: true } })
      if (!responsible) {
        response.status(400).json({ error: 'Responsible user not found' })
        return
      }
      if (request.user?.role !== Role.SUPERUSER && responsible.companyId !== request.user?.companyId) {
        response.status(403).json({ error: 'You can only assign responsibilities to users of your own company' })
        return
      }
      if (responsible.isActive === false && parsed.data.responsibleId !== existing.responsibleId) {
        response.status(409).json({ error: 'Responsible user is inactive' })
        return
      }
    }
    // Gate de etapas del riesgo: el CONTENIDO de una actividad del plan de mitigación (título,
    // descripción, prioridad, responsable, vencimiento o recomendación) solo se edita con el
    // riesgo aceptado, aunque la actividad ya exista. El cierre queda FUERA del gate: completar o
    // cancelar es la finalización de trabajo ya asignado, con la compuerta de evidencia PDF de
    // siempre (mismo criterio que la baja de controles), y un plan de diagnóstico (sin riskId) no
    // se ve afectado.
    const contentChanged = ['title', 'description', 'priority', 'recommendationId', 'responsibleId', 'dueDate'].some((field) => parsed.data[field as keyof typeof parsed.data] !== undefined)
    if (contentChanged && existing.actionPlan.riskId) {
      const risk = await db.risk.findUnique({ where: { id: existing.actionPlan.riskId }, select: riskStageSelect })
      const stageLock = risk ? riskStageLockError(risk) : riskStageMessages['acceptance-pending']
      if (stageLock) {
        response.status(409).json({ error: stageLock })
        return
      }
    }
    // Transición de estado que cierra la mitigación: solo cuando la actividad pasa a COMPLETED
    // desde otro estado se reevalúa el plan de mitigación del riesgo. Editar un ítem ya
    // completado sin tocar su estado, o marcarlo CANCELLED, no dispara el aviso.
    const justCompleted = parsed.data.status === ActionItemStatus.COMPLETED && existing.status !== ActionItemStatus.COMPLETED
    const requestedResponsibleId = parsed.data.responsibleId
      const result = await db.$transaction(async (tx) => {
       const linkedBefore = await tx.ticket.findUnique({ where: { actionItemId: existing.id }, include: ticketInclude })
       if (linkedBefore) await lockTicketForUpdate(tx, linkedBefore.id)
       if (linkedBefore && requestedResponsibleId === null) {
         await cancelPendingTicketAssignmentApprovals(tx, {
           ticketId: linkedBefore.id,
           actor: request.user!,
           comment: 'Solicitud cancelada porque la actividad fue desasignada.',
         })
       }
      // Gate de evidencia: cerrar una actividad de un plan de mitigación de un riesgo exige tener
      // al menos un PDF en el ticket que la representa. Se comprueba ANTES de escribir y dentro de
      // la misma transacción (si falla, no cambia ni el estado ni el ticket). Solo corre sobre
      // transiciones nuevas a COMPLETED: CANCELLED no afirma que la mitigación se ejecutara, y una
      // actividad ya completada se puede reescribir sin volver a exigir evidencia.
      if (parsed.data.status !== undefined) {
        await assertMitigationEvidence(tx, {
          ticketId: linkedBefore?.id ?? null,
          actionItemId: existing.id,
          willCompleteActivity: parsed.data.status === ActionItemStatus.COMPLETED,
          wasActivityCompleted: existing.status === ActionItemStatus.COMPLETED,
        })
      }
       const pendingResponsibleId = requestedResponsibleId && requestedResponsibleId !== existing.responsibleId ? requestedResponsibleId : null
        const actionItemData = { ...parsed.data }
        delete actionItemData.responsibleId
       const updated = await tx.actionItem.update({
         where: { id: existing.id },
         data: { ...actionItemData, ...(requestedResponsibleId !== undefined && !pendingResponsibleId ? { responsibleId: requestedResponsibleId } : {}) },
         include: actionItemInclude,
       })
       const linked = linkedBefore
       const ticketData: Prisma.TicketUncheckedUpdateInput = {}
      if (parsed.data.title !== undefined) ticketData.title = parsed.data.title
      if (parsed.data.description !== undefined) ticketData.description = parsed.data.description
      if (parsed.data.priority !== undefined) ticketData.priority = actionItemToTicketPriority[parsed.data.priority]
       if (requestedResponsibleId !== undefined && !pendingResponsibleId) ticketData.assignedToId = requestedResponsibleId
      if (parsed.data.dueDate !== undefined) ticketData.dueDate = parsed.data.dueDate
      if (parsed.data.status !== undefined) ticketData.status = actionItemToTicketStatus[parsed.data.status]
        let linkedTicketId: string
          if (linked) {
            linkedTicketId = linked.id
            if (Object.keys(ticketData).length > 0) {
              const updatedTicket = await tx.ticket.update({ where: { id: linked.id }, data: ticketData, include: ticketInclude })
              await ticketAuditWriteDiff(tx, linked.id, request.user!, ticketAuditSnapshot(linked), ticketAuditSnapshot(updatedTicket), { actionItemId: updated.id, origin: 'ACTION_ITEM' })
            }
          } else {
            const createdTicket = await tx.ticket.create({ data: ticketDataFromActionItem({ title: updated.title, description: updated.description, status: updated.status, priority: updated.priority, responsibleId: updated.responsibleId, dueDate: updated.dueDate, actionItemId: updated.id, createdById: request.user!.id }, pendingResponsibleId ? null : updated.responsibleId), include: ticketInclude })
            linkedTicketId = createdTicket.id
            await ticketAuditWrite(tx, {
             ticketId: createdTicket.id,
           eventType: TicketAuditEventType.TICKET_CREATED,
           summary: 'Ticket de actividad creado',
           actor: request.user!,
            changes: ticketAuditCreatedChanges(ticketAuditSnapshot(createdTicket)),
            metadata: { actionItemId: updated.id, origin: 'ACTION_ITEM' },
          })
          }
       const assignmentApproval = pendingResponsibleId
         ? await createTicketAssignmentApproval(tx, {
           ticketId: linkedTicketId,
           requestedById: request.user!.id,
           proposedAssigneeId: pendingResponsibleId,
           source: existing.actionPlan.strategySource ? TicketAssignmentApprovalSource.STRATEGY_TASK : TicketAssignmentApprovalSource.ACTION_ITEM,
           replacePending: true,
           actor: request.user!,
         })
         : null
       if (justCompleted) {
         await notifyMitigationPlanCompleted(tx, updated.actionPlanId)
       }
       return { item: updated, assignmentApproval }
     })
     response.json({ item: actionItemView(result.item), ...(result.assignmentApproval ? { assignmentApproval: result.assignmentApproval } : {}) })
  }))

  app.delete('/api/action-items/:id', authMiddleware, userWriteGuard, asyncHandler(async (request, response) => {
    const existing = await db.actionItem.findUnique({ where: { id: String(request.params.id) }, include: { actionPlan: { include: { diagnostic: { include: { company: { select: { id: true } } } } } } } })
    if (!existing || !canAccessCompany(request, existing.actionPlan.diagnostic.company)) {
      response.status(404).json({ error: 'Action item not found' })
      return
    }
    // Orden de limpieza: primero se confirma en base de datos (borrar el ticket borra en cascada
    // sus filas de evidencia) y solo después se toca el disco. Un archivo que no se pueda borrar
    // queda huérfano y se registra, nunca al revés: no se borra nada del disco sin haber borrado
    // la fila que lo referenciaba.
    const evidenceFiles = await db.$transaction(async (tx) => {
      const linked = await tx.ticket.findUnique({ where: { actionItemId: existing.id }, select: { id: true } })
      const files = linked ? await tx.ticketEvidenceFile.findMany({ where: { ticketId: linked.id }, select: { id: true, ticketId: true, storedName: true, storageProvider: true } }) : []
      if (files.some((file) => file.storageProvider === 'R2' && evidenceStorage.kind !== 'R2')) return null
      const invalidR2File = linked && files.find((file) => file.storageProvider === 'R2' && !isEvidenceObjectKeyFor(file.storedName, { companyId: existing.actionPlan.diagnostic.company.id, module: 'tickets', resourceId: linked.id }))
      if (invalidR2File) return { invalidKey: true as const, evidenceFileId: invalidR2File.id }
      if (linked) {
        await cancelPendingTicketAssignmentApprovals(tx, {
          ticketId: linked.id,
          actor: request.user!,
          comment: 'Solicitud cancelada porque se elimino la actividad.',
        })
        await tx.ticket.delete({ where: { id: linked.id } })
      }
      await tx.actionItem.delete({ where: { id: existing.id } })
      return files
    })
    if (evidenceFiles === null) {
      response.status(503).json({ error: 'El proveedor R2 de la evidencia del ticket no está configurado en el servidor', reason: 'R2_PROVIDER_REQUIRED' })
      return
    }
    if ('invalidKey' in evidenceFiles) {
      response.status(422).json({ error: 'La clave R2 de evidencia no pertenece al ticket autorizado', evidenceFileId: evidenceFiles.evidenceFileId })
      return
    }
    for (const evidenceFile of evidenceFiles) {
      const provider = evidenceFile.storageProvider === 'R2' ? evidenceStorage : localEvidenceStorage
      const objectKeyContext = evidenceFile.storageProvider === 'R2'
        ? { companyId: existing.actionPlan.diagnostic.company.id, module: 'tickets' as const, resourceId: evidenceFile.ticketId }
        : undefined
      await provider.remove({ storedName: evidenceFile.storedName, objectKeyContext }).catch((error) => console.error('[evidence] no se pudo borrar una evidencia tras eliminar la actividad', { actionItemId: existing.id, storedName: evidenceFile.storedName, provider: evidenceFile.storageProvider, error }))
    }
    response.status(204).send()
  }))

  app.get('/api/tickets', authMiddleware, asyncHandler(async (request, response) => {
    const parsed = ticketQuerySchema.safeParse(request.query)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid filters', details: parsed.error.issues })
      return
    }
    const { status, priority, search } = parsed.data
    const where: Prisma.TicketWhereInput = { ...scopeForUser(request), ...(status ? { status } : {}), ...(priority ? { priority } : {}) }
    if (search) where.AND = [{ OR: [{ title: { contains: search, mode: 'insensitive' } }, { description: { contains: search, mode: 'insensitive' } }] }]
    const tickets = await db.ticket.findMany({ where, include: ticketInclude, orderBy: { updatedAt: 'desc' } })
    response.json({ tickets: tickets.map(ticketView) })
  }))

  const canAssignTickets = (request: Request) => request.user?.role === Role.SUPERUSER || request.user?.role === Role.COMPANY_ADMIN

  app.post('/api/tickets', authMiddleware, asyncHandler(async (request, response) => {
    const parsed = ticketCreateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid ticket data', details: parsed.error.issues })
      return
    }
    if (parsed.data.assignedToId !== undefined && !canAssignTickets(request)) {
      response.status(403).json({ error: 'Only company admins and superusers can assign tickets' })
      return
    }
    if (parsed.data.assignedToId) {
      const assignee = await db.user.findUnique({ where: { id: parsed.data.assignedToId }, select: { id: true, companyId: true } })
      if (!assignee) {
        response.status(400).json({ error: 'Assigned user not found' })
        return
      }
      if (request.user?.role === Role.COMPANY_ADMIN && assignee.companyId !== request.user?.companyId) {
        response.status(403).json({ error: 'You can only assign tickets to users of your own company' })
        return
      }
    }
    const result = await db.$transaction(async (tx) => {
      const proposedAssigneeId = parsed.data.assignedToId ?? null
       const created = await tx.ticket.create({ data: { title: parsed.data.title, description: parsed.data.description, status: parsed.data.status, priority: parsed.data.priority, dueDate: parsed.data.dueDate ?? null, createdById: request.user!.id, assignedToId: null }, include: ticketInclude })
      await ticketAuditWrite(tx, {
        ticketId: created.id,
        eventType: TicketAuditEventType.TICKET_CREATED,
        summary: 'Ticket creado',
        actor: request.user!,
        changes: ticketAuditCreatedChanges(ticketAuditSnapshot(created)),
        metadata: { origin: 'DIRECT' },
      })
      const assignmentApproval = proposedAssigneeId
        ? await createTicketAssignmentApproval(tx, {
          ticketId: created.id,
          requestedById: request.user!.id,
          proposedAssigneeId,
          source: TicketAssignmentApprovalSource.DIRECT,
          actor: request.user!,
        })
        : null
      return { ticket: created, assignmentApproval }
    })
    response.status(201).json({ ticket: ticketView(result.ticket), ...(result.assignmentApproval ? { assignmentApproval: result.assignmentApproval } : {}) })
  }))

  app.get('/api/tickets/history', authMiddleware, asyncHandler(async (request, response) => {
    const parsed = ticketHistoryQuerySchema.safeParse(request.query)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid history query', details: parsed.error.issues })
      return
    }
    const { page, pageSize, status, priority, search, assignedToId, eventType, from, to } = parsed.data
    const ticketWhere: Prisma.TicketWhereInput = {
      ...scopeForUser(request),
      ...(status ? { status } : {}),
      ...(priority ? { priority } : {}),
      ...(assignedToId ? { assignedToId } : {}),
      ...(search ? { OR: [{ title: { contains: search, mode: 'insensitive' } }, { description: { contains: search, mode: 'insensitive' } }] } : {}),
    }
    const visibleTickets: Prisma.TicketAuditEventWhereInput = request.user?.role === Role.SUPERUSER
      ? { OR: [{ ticket: ticketWhere }, { ticketId: null }] }
      : { OR: [{ ticket: ticketWhere }, { ticketId: null, companyId: request.user?.companyId ?? 'none' }] }
    const where: Prisma.TicketAuditEventWhereInput = {
      ...visibleTickets,
      ...(eventType ? { eventType } : {}),
      ...((from || to) ? { occurredAt: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}),
    }
    const [total, events] = await Promise.all([
      db.ticketAuditEvent.count({ where }),
      db.ticketAuditEvent.findMany({
        where,
        include: ticketAuditEventInclude,
        orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ])
    response.json({ events: events.map(ticketAuditEventView), total, page, pageSize })
  }))

  app.get('/api/tickets/:id/history', authMiddleware, asyncHandler(async (request, response) => {
    const parsedQuery = ticketHistoryQuerySchema.safeParse(request.query)
    if (!parsedQuery.success) {
      response.status(400).json({ error: 'Invalid history query', details: parsedQuery.error.issues })
      return
    }
    const ticketId = String(request.params.id)
    const ticket = await db.ticket.findUnique({ where: { id: ticketId }, include: ticketInclude })
    if (!ticket || !canAccessTicket(request, ticket)) {
      const deletedHistory = typeof db.ticketAuditEvent.findFirst === 'function'
        ? await db.ticketAuditEvent.findFirst({ where: { ticketId, eventType: TicketAuditEventType.TICKET_DELETED, ...(request.user?.role === Role.SUPERUSER ? {} : { companyId: request.user?.companyId ?? 'none' }) } })
        : null
      if (!deletedHistory) {
        response.status(404).json({ error: 'Ticket not found' })
        return
      }
    }
    const { page, pageSize, eventType, from, to } = parsedQuery.data
    const where: Prisma.TicketAuditEventWhereInput = {
      ticketId,
      ...(eventType ? { eventType } : {}),
      ...((from || to) ? { occurredAt: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}),
    }
    const [total, events] = await Promise.all([
      db.ticketAuditEvent.count({ where }),
      db.ticketAuditEvent.findMany({
        where,
        include: ticketAuditEventInclude,
        orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ])
    response.json({ events: events.map(ticketAuditEventView), total, page, pageSize })
  }))

  app.get('/api/tickets/:id', authMiddleware, asyncHandler(async (request, response) => {
    const ticket = await db.ticket.findUnique({ where: { id: String(request.params.id) }, include: ticketInclude })
    if (!ticket || !canAccessTicket(request, ticket)) {
      response.status(404).json({ error: 'Ticket not found' })
      return
    }
    response.json({ ticket: ticketView(ticket) })
  }))

  const findAccessibleTicket = async (request: Request, ticketId: string) => {
    const ticket = await db.ticket.findUnique({ where: { id: ticketId }, include: ticketInclude })
    return ticket && canAccessTicket(request, ticket) ? ticket : null
  }

  type TicketEvidenceWriteAuthorization =
    | { allowed: true; ticket: Prisma.TicketGetPayload<{ include: typeof ticketInclude }> }
    | { allowed: false; status: 403 | 404 | 409 | 422 | 503; error: string }

  const lockTicketForEvidenceWrite = async (
    tx: Prisma.TransactionClient,
    request: Request,
    ticketId: string,
    expectedCompanyId: string,
  ): Promise<TicketEvidenceWriteAuthorization> => {
    if (request.user) {
      await lockUserForUpdate(tx, request.user.id)
      const actor = await tx.user.findUnique({ where: { id: request.user.id }, select: { id: true, role: true, companyId: true, isActive: true } })
      if (!actor || actor.isActive === false || actor.role !== request.user.role || actor.companyId !== request.user.companyId) {
        return { allowed: false, status: 403, error: 'Insufficient permissions' }
      }
    }
    if (typeof tx.$queryRaw === 'function') {
      await tx.$queryRaw`SELECT "id" FROM "Ticket" WHERE "id" = ${ticketId} FOR UPDATE`
    }
    const ticket = await tx.ticket.findUnique({ where: { id: ticketId }, include: ticketInclude })
    if (!ticket || !canAccessTicket(request, ticket)) {
      return { allowed: false, status: 404, error: 'Ticket not found' }
    }
    if (!canOperateTicketEvidence(request, ticket)) {
      return { allowed: false, status: 403, error: 'You can only operate evidence for tickets you created or are assigned to' }
    }
    if (ticketCompanyId(ticket) !== expectedCompanyId) {
      return { allowed: false, status: 409, error: 'The ticket authorization changed; retry the operation' }
    }
    return { allowed: true, ticket }
  }

  // Google Picker recibe un access token corto. El refresh token de la conexión de empresa nunca
  // sale del servidor y el ticket sigue siendo el límite de autorización del usuario.
  app.get('/api/tickets/:id/google-drive/picker-config', authMiddleware, asyncHandler(async (request, response) => {
    const ticket = await findAccessibleTicket(request, String(request.params.id))
    if (!ticket) {
      response.status(404).json({ error: 'Ticket not found' })
      return
    }
    if (!canOperateAssignedActionItemTicket(request, ticket)) {
      response.status(403).json({ error: 'You can only operate evidence for activities assigned to you' })
      return
    }
    const companyId = ticket.createdBy.companyId ?? ticket.assignedTo?.companyId
    const connection = companyId ? await activeDriveConnection(companyId) : null
    if (!connection) {
      response.status(409).json({ error: 'La empresa no tiene una conexión Google Drive activa' })
      return
    }
    if (!env.GOOGLE_PICKER_API_KEY || !env.GOOGLE_PICKER_APP_ID || !env.GOOGLE_DRIVE_EVIDENCE_ROOT_FOLDER_ID) {
      response.status(503).json({ error: 'Google Picker o la carpeta raíz de evidencias no están configurados en el servidor' })
      return
    }
    const correlationId = randomUUID()
    let folderContext: Awaited<ReturnType<typeof ticketDriveFolderContext>>
    try {
      folderContext = await ticketDriveFolderContext(companyId!, connection, correlationId)
    } catch (error) {
      // ticketDriveFolderContext ya registró etapa, estado y código con esta correlación.
      response.status(error instanceof GoogleDriveError && error.retryable ? 503 : 502).json({ error: 'No se pudo preparar Google Picker' })
      return
    }
    if (!folderContext) {
      response.status(503).json({ error: 'La carpeta raíz o la subcarpeta de la empresa no está disponible en Google Drive' })
      return
    }
    let accessToken: string
    try {
      accessToken = await driveGateway.accessToken(folderContext.token)
    } catch (error) {
      logGoogleDriveFlowFailure({ correlationId, stage: 'ISSUE_PICKER_ACCESS_TOKEN', ...googleDriveErrorFields(error) })
      response.status(error instanceof GoogleDriveError && error.retryable ? 503 : 502).json({ error: 'No se pudo preparar Google Picker' })
      return
    }
    response.json({ accessToken, developerKey: env.GOOGLE_PICKER_API_KEY, appId: env.GOOGLE_PICKER_APP_ID, rootFolderId: folderContext.rootFolderId, companyFolderId: folderContext.companyFolderId })
  }))

  app.get('/api/tickets/:id/drive-evidence', authMiddleware, asyncHandler(async (request, response) => {
    const ticket = await findAccessibleTicket(request, String(request.params.id))
    if (!ticket) {
      response.status(404).json({ error: 'Ticket not found' })
      return
    }
    const references = await db.ticketDriveReference.findMany({ where: { ticketId: ticket.id }, include: driveReferenceInclude, orderBy: { createdAt: 'desc' } })
    response.json({ references: references.map(driveReferenceView) })
  }))

  app.post('/api/tickets/:id/drive-evidence', authMiddleware, asyncHandler(async (request, response) => {
    const parsed = ticketDriveReferenceCreateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid Google Drive file reference', details: parsed.error.issues })
      return
    }
    const ticket = await findAccessibleTicket(request, String(request.params.id))
    if (!ticket) {
      response.status(404).json({ error: 'Ticket not found' })
      return
    }
    if (!canOperateAssignedActionItemTicket(request, ticket)) {
      response.status(403).json({ error: 'You can only operate evidence for activities assigned to you' })
      return
    }
    const companyId = ticket.createdBy.companyId ?? ticket.assignedTo?.companyId
    const connection = companyId ? await activeDriveConnection(companyId) : null
    if (!connection || !companyId) {
      response.status(409).json({ error: 'La empresa no tiene una conexión Google Drive activa' })
      return
    }
    const correlationId = randomUUID()
    let folderContext: Awaited<ReturnType<typeof ticketDriveFolderContext>>
    try {
      folderContext = await ticketDriveFolderContext(companyId, connection, correlationId)
    } catch (error) {
      // ticketDriveFolderContext ya registró etapa, estado y código con esta correlación.
      response.status(error instanceof GoogleDriveError && !error.retryable ? 502 : 503).json({ error: 'No se pudo validar la carpeta de evidencias de Google Drive' })
      return
    }
    if (!folderContext) {
      response.status(503).json({ error: 'La carpeta raíz o la subcarpeta de la empresa no está disponible en Google Drive' })
      return
    }
    const existing = await db.ticketDriveReference.findFirst({ where: { ticketId: ticket.id, driveFileId: parsed.data.driveFileId }, select: { id: true } })
    if (existing) {
      response.status(409).json({ error: 'El archivo de Google Drive ya está asociado a un ticket' })
      return
    }
    let metadata
    try {
      metadata = await driveGateway.fileMetadata(folderContext.token, parsed.data.driveFileId)
    } catch (error) {
      logGoogleDriveFlowFailure({ correlationId, stage: 'FETCH_FILE_METADATA', ...googleDriveErrorFields(error) })
      if (error instanceof GoogleDriveError && [403, 404].includes(error.status ?? 0)) {
        response.status(422).json({ error: 'El archivo no está disponible para la conexión Google Drive de la empresa' })
        return
      }
      throw error
    }
    let ancestry: Awaited<ReturnType<typeof driveGateway.verifyFileAncestry>>
    try {
      ancestry = await driveGateway.verifyFileAncestry(folderContext.token, metadata.id, folderContext.rootFolderId, folderContext.companyFolderId, companyId)
    } catch (error) {
      logGoogleDriveFlowFailure({ correlationId, stage: 'VERIFY_FILE_ANCESTRY', ...googleDriveErrorFields(error) })
      response.status(error instanceof GoogleDriveError && !error.retryable ? 422 : 503).json({ error: 'No se pudo verificar la carpeta del archivo en Google Drive' })
      return
    }
    if (!ancestry.allowed) {
      logGoogleDriveFlowFailure({ correlationId, stage: 'VERIFY_FILE_ANCESTRY', reason: ancestry.reason })
      response.status(422).json({ error: 'El archivo debe pertenecer a la carpeta raíz de EvidentIA y a la subcarpeta autorizada de la empresa' })
      return
    }
    if (metadata.mimeType !== 'application/pdf') {
      response.status(415).json({ error: 'Solo se pueden asociar archivos PDF de Google Drive' })
      return
    }
    if (metadata.size !== null && metadata.size > MAX_TICKET_DRIVE_REFERENCE_BYTES) {
      response.status(413).json({ error: 'El PDF de Google Drive supera el tamaño máximo de 10 MB' })
      return
    }
    const created = await db.$transaction(async (tx) => {
      const reference = await tx.ticketDriveReference.create({
        data: {
          ticketId: ticket.id,
          companyId,
          connectionId: connection.id,
          driveFileId: metadata.id,
          filename: metadata.name,
          mimeType: metadata.mimeType,
          size: metadata.size,
          driveUrl: metadata.webViewLink ?? `https://drive.google.com/file/d/${metadata.id}/view`,
          createdById: request.user!.id,
        },
        include: driveReferenceInclude,
      })
      await ticketAuditWrite(tx, {
        ticketId: ticket.id,
        eventType: TicketAuditEventType.EVIDENCE_ATTACHED,
        summary: `Evidencia Drive asociada: ${metadata.name}`,
        actor: request.user!,
        changes: [{ field: 'filename', label: 'Archivo Drive', previousValue: null, newValue: metadata.name }],
        metadata: { source: 'GOOGLE_DRIVE', referenceId: reference.id, driveFileId: metadata.id, mimeType: metadata.mimeType, size: metadata.size },
      })
      return reference
    })
    response.status(201).json({ reference: driveReferenceView(created) })
  }))

  app.delete('/api/tickets/:id/drive-evidence/:referenceId', authMiddleware, asyncHandler(async (request, response) => {
    const ticket = await findAccessibleTicket(request, String(request.params.id))
    if (!ticket) {
      response.status(404).json({ error: 'Ticket not found' })
      return
    }
    if (!canOperateAssignedActionItemTicket(request, ticket)) {
      response.status(403).json({ error: 'You can only operate evidence for activities assigned to you' })
      return
    }
    const reference = await db.ticketDriveReference.findFirst({ where: { id: String(request.params.referenceId), ticketId: ticket.id }, select: { id: true, filename: true, driveFileId: true } })
    if (!reference) {
      response.status(404).json({ error: 'Google Drive reference not found' })
      return
    }
    await db.$transaction(async (tx) => {
      await tx.ticketDriveReference.delete({ where: { id: reference.id } })
      await ticketAuditWrite(tx, {
        ticketId: ticket.id,
        eventType: TicketAuditEventType.EVIDENCE_DELETED,
        summary: `Referencia Drive retirada: ${reference.filename}`,
        actor: request.user!,
        changes: [{ field: 'filename', label: 'Archivo Drive', previousValue: reference.filename, newValue: null }],
        metadata: { source: 'GOOGLE_DRIVE', referenceId: reference.id, driveFileId: reference.driveFileId },
      })
    })
    response.status(204).send()
  }))

  // ---- Evidencia PDF de los tickets ----
  // Los archivos viven en el directorio privado EVIDENCE_UPLOAD_DIR con nombre generado por el
  // servidor; aquí solo se guardan/sirven metadatos y referencias. Todas las operaciones pasan
  // antes por la misma comprobación de acceso al ticket (canAccessTicket), así un usuario que no
  // puede abrir el ticket tampoco ve, descarga ni borra su evidencia. La lista por plan respeta la
  // misma visibilidad, de modo que cada fila mostrada es una fila que efectivamente se puede abrir.
  app.post('/api/tickets/:id/evidence', authMiddleware, asyncHandler(async (request, response) => {
    const ticket = await findAccessibleTicket(request, String(request.params.id))
    if (!ticket) {
      response.status(404).json({ error: 'Ticket not found' })
      return
    }
    if (!canOperateTicketEvidence(request, ticket)) {
      response.status(403).json({ error: 'You can only operate evidence for tickets you created or are assigned to' })
      return
    }
    // El cuerpo se lee a mano: express.json solo procesa application/json y aquí llega binario.
    const contentTypeHeader = String(request.headers['content-type'] ?? '')
    if (!/^multipart\/form-data\b/i.test(contentTypeHeader.trim())) {
      throw new MultipartError(415, 'La evidencia debe subirse como multipart/form-data con el campo "file"')
    }
    const raw = await readRequestBuffer(request, MAX_UPLOAD_REQUEST_BYTES)
    const file = findMultipartFile(parseMultipartFormData(raw, contentTypeHeader), 'file')
    if (!file) {
      throw new MultipartError(400, 'Falta el archivo PDF en el campo "file"')
    }
    // Toda la validación (extensión, MIME declarado, firma %PDF y tamaño) ocurre ANTES de tocar
    // disco: si algo falla, no queda ni fila ni archivo.
    const upload = validateEvidenceUpload({ filename: sanitizeUploadFilename(file.filename ?? ''), contentType: file.contentType, data: file.data })
    const companyId = ticketCompanyId(ticket)
    if (!companyId) {
      response.status(409).json({ error: 'El ticket no tiene una empresa asociada para almacenar la evidencia' })
      return
    }
    const stored = await evidenceStorage.upload({
      filename: upload.filename,
      mimeType: upload.mimeType,
      data: file.data,
      objectKey: evidenceStorage.kind === 'R2' ? nextEvidenceObjectKey({ companyId, module: 'tickets', resourceId: ticket.id }) : undefined,
    })
    const objectKeyContext = evidenceStorage.kind === 'R2'
      ? { companyId, module: 'tickets' as const, resourceId: ticket.id }
      : undefined
    try {
      const result = await db.$transaction(async (tx) => {
        const authorization = await lockTicketForEvidenceWrite(tx, request, ticket.id, companyId)
        if (!authorization.allowed) return authorization
        const evidence = await tx.ticketEvidenceFile.create({
          data: {
            ticketId: authorization.ticket.id,
            filename: upload.filename,
            storedName: stored.storedName!,
            storageProvider: evidenceStorage.kind,
            mimeType: upload.mimeType,
            size: upload.size,
            uploadedById: request.user!.id,
          },
          include: evidenceInclude,
        })
        await ticketAuditWrite(tx, {
          ticketId: authorization.ticket.id,
          eventType: TicketAuditEventType.EVIDENCE_ATTACHED,
          summary: `Evidencia adjuntada: ${upload.filename}`,
          actor: request.user!,
          changes: [
            { field: 'filename', label: 'Archivo', previousValue: null, newValue: upload.filename },
            { field: 'size', label: 'Tamano', previousValue: null, newValue: upload.size },
          ],
          metadata: { evidenceId: evidence.id, mimeType: upload.mimeType, size: upload.size },
        })
        return { allowed: true as const, evidence }
      })
      if (!result.allowed) {
        await evidenceStorage.remove({ storedName: stored.storedName, objectKeyContext }).catch(() => undefined)
        response.status(result.status).json({ error: result.error })
        return
      }
      const created = result.evidence
      response.status(201).json({ evidence: evidenceView(created) })
    } catch (error) {
      await evidenceStorage.remove({ storedName: stored.storedName, objectKeyContext }).catch((cleanupError) => console.error('[evidence] no se pudo retirar el archivo tras fallar la escritura de la fila', { ticketId: ticket.id, stored, cleanupError }))
      throw error
    }
  }))

  app.get('/api/tickets/:id/evidence', authMiddleware, asyncHandler(async (request, response) => {
    const ticket = await findAccessibleTicket(request, String(request.params.id))
    if (!ticket) {
      response.status(404).json({ error: 'Ticket not found' })
      return
    }
    const evidence = await db.ticketEvidenceFile.findMany({ where: { ticketId: ticket.id }, include: evidenceInclude, orderBy: { createdAt: 'desc' } })
    response.json({ evidence: evidence.map(evidenceView) })
  }))

  app.get('/api/tickets/:id/evidence/:evidenceId', authMiddleware, asyncHandler(async (request, response) => {
    const ticket = await findAccessibleTicket(request, String(request.params.id))
    if (!ticket) {
      response.status(404).json({ error: 'Ticket not found' })
      return
    }
    const record = await db.ticketEvidenceFile.findFirst({ where: { id: String(request.params.evidenceId), ticketId: ticket.id }, include: evidenceInclude })
    if (!record) {
      response.status(404).json({ error: 'Evidence not found' })
      return
    }
    if (record.storageProvider === 'R2' && evidenceStorage.kind !== 'R2') {
      response.status(503).json({ error: 'El proveedor de almacenamiento de esta evidencia no está configurado en el servidor' })
      return
    }
    const companyId = ticketCompanyId(ticket)
    const objectKeyContext = record.storageProvider === 'R2' && companyId
      ? { companyId, module: 'tickets' as const, resourceId: ticket.id }
      : undefined
    if (record.storageProvider === 'R2' && (!objectKeyContext || !isEvidenceObjectKeyFor(record.storedName, objectKeyContext))) {
      response.status(422).json({ error: 'La clave R2 de evidencia no pertenece al ticket autorizado' })
      return
    }
    let data: Buffer
    try {
      const provider = record.storageProvider === 'R2' ? evidenceStorage : localEvidenceStorage
      data = await provider.read({ storedName: record.storedName, objectKeyContext })
    } catch (error) {
      // Fila sin archivo detrás (limpieza incompleta): se informa como no disponible, no como 500.
      if (error instanceof Error && 'code' in error && (error as NodeJS.ErrnoException).code === 'ENOENT') {
        response.status(404).json({ error: 'El archivo de evidencia ya no está disponible' })
        return
      }
      throw error
    }
    response.setHeader('Content-Type', record.mimeType)
    response.setHeader('Content-Length', String(data.length))
    // El nombre ya vino saneado de la subida; se vuelve a sanear por si la fila viniera de otra
    // vía, para que no haya comillas ni saltos de línea en la cabecera.
    response.setHeader('Content-Disposition', `attachment; filename="${sanitizeUploadFilename(record.filename)}"`)
    response.setHeader('X-Content-Type-Options', 'nosniff')
    response.setHeader('Cache-Control', 'private, no-store')
    response.send(data)
  }))

  app.delete('/api/tickets/:id/evidence/:evidenceId', authMiddleware, asyncHandler(async (request, response) => {
    const ticket = await findAccessibleTicket(request, String(request.params.id))
    if (!ticket) {
      response.status(404).json({ error: 'Ticket not found' })
      return
    }
    if (!canOperateTicketEvidence(request, ticket)) {
      response.status(403).json({ error: 'You can only operate evidence for tickets you created or are assigned to' })
      return
    }
    const record = await db.ticketEvidenceFile.findFirst({ where: { id: String(request.params.evidenceId), ticketId: ticket.id }, select: { id: true, filename: true, storedName: true, storageProvider: true } })
    if (!record) {
      response.status(404).json({ error: 'Evidence not found' })
      return
    }
    if (record.storageProvider === 'R2' && evidenceStorage.kind !== 'R2') {
      response.status(503).json({ error: 'El proveedor de almacenamiento de esta evidencia no está configurado en el servidor' })
      return
    }
    const companyId = ticketCompanyId(ticket)
    if (!companyId) {
      response.status(409).json({ error: 'El ticket no tiene una empresa asociada para almacenar la evidencia' })
      return
    }
    const objectKeyContext = record.storageProvider === 'R2'
      ? { companyId, module: 'tickets' as const, resourceId: ticket.id }
      : undefined
    if (record.storageProvider === 'R2' && !isEvidenceObjectKeyFor(record.storedName, objectKeyContext!)) {
      response.status(422).json({ error: 'La clave R2 de evidencia no pertenece al ticket autorizado' })
      return
    }
    // El ticket se bloquea y se vuelve a autorizar dentro de la transacción antes de retirar la fila.
    const result = await db.$transaction(async (tx) => {
      const authorization = await lockTicketForEvidenceWrite(tx, request, ticket.id, companyId)
      if (!authorization.allowed) return authorization
      const currentRecord = await tx.ticketEvidenceFile.findFirst({ where: { id: record.id, ticketId: authorization.ticket.id }, select: { id: true, filename: true, storedName: true, storageProvider: true } })
      if (!currentRecord) return { allowed: false as const, status: 404 as const, error: 'Evidence not found' }
      if (currentRecord.storageProvider === 'R2' && evidenceStorage.kind !== 'R2') {
        return { allowed: false as const, status: 503 as const, error: 'El proveedor de almacenamiento de esta evidencia no está configurado en el servidor' }
      }
      const currentObjectKeyContext = currentRecord.storageProvider === 'R2'
        ? { companyId, module: 'tickets' as const, resourceId: authorization.ticket.id }
        : undefined
      if (currentRecord.storageProvider === 'R2' && !isEvidenceObjectKeyFor(currentRecord.storedName, currentObjectKeyContext!)) {
        return { allowed: false as const, status: 422 as const, error: 'La clave R2 de evidencia no pertenece al ticket autorizado' }
      }
      await tx.ticketEvidenceFile.delete({ where: { id: currentRecord.id } })
      await ticketAuditWrite(tx, {
        ticketId: authorization.ticket.id,
        eventType: TicketAuditEventType.EVIDENCE_DELETED,
        summary: 'Evidencia eliminada',
        actor: request.user!,
        changes: [{ field: 'filename', label: 'Archivo', previousValue: currentRecord.filename, newValue: null }],
        metadata: { evidenceId: currentRecord.id },
      })
      return { allowed: true as const, record: currentRecord, objectKeyContext: currentObjectKeyContext }
    })
    if (!result.allowed) {
      response.status(result.status).json({ error: result.error })
      return
    }
    const provider = result.record.storageProvider === 'R2' ? evidenceStorage : localEvidenceStorage
    await provider.remove({ storedName: result.record.storedName, objectKeyContext: result.objectKeyContext }).catch((error) => console.error('[evidence] archivo no borrado tras eliminar la evidencia', { ticketId: ticket.id, storedName: result.record.storedName, provider: result.record.storageProvider, error }))
    response.status(204).send()
  }))

  app.patch('/api/tickets/:id', authMiddleware, asyncHandler(async (request, response) => {
    const parsed = ticketUpdateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid ticket data', details: parsed.error.issues })
      return
    }
    const existing = await db.ticket.findUnique({ where: { id: String(request.params.id) }, include: ticketInclude })
    if (!existing || !canAccessTicket(request, existing)) {
      response.status(404).json({ error: 'Ticket not found' })
      return
    }
    if (!canOperateAssignedActionItemTicket(request, existing)) {
      response.status(403).json({ error: 'You can only update tickets for activities assigned to you' })
      return
    }
    if (request.user?.role === Role.COMPANY_USER && existing.actionItemId && Object.keys(parsed.data).some((field) => field !== 'status')) {
      response.status(403).json({ error: 'Company users can only update activity status' })
      return
    }
    if (existing.auditCorrectiveActionId) {
      response.status(403).json({ error: 'Corrective action tickets must be updated from the audit action' })
      return
    }
    if (parsed.data.assignedToId !== undefined && !canAssignTickets(request)) {
      response.status(403).json({ error: 'Only company admins and superusers can assign tickets' })
      return
    }
    if (parsed.data.assignedToId) {
      const assignee = await db.user.findUnique({ where: { id: parsed.data.assignedToId }, select: { id: true, companyId: true } })
      if (!assignee) {
        response.status(400).json({ error: 'Assigned user not found' })
        return
      }
      if (request.user?.role === Role.COMPANY_ADMIN && assignee.companyId !== request.user?.companyId) {
        response.status(403).json({ error: 'You can only assign tickets to users of your own company' })
        return
      }
    }
    const newStatus = parsed.data.status
    const result = await db.$transaction(async (tx) => {
      await lockTicketForUpdate(tx, existing.id)
      const current = await tx.ticket.findUnique({ where: { id: existing.id }, include: ticketInclude })
      if (!current) return existing
      const requestedAssigneeId = parsed.data.assignedToId
      const assignmentChanged = requestedAssigneeId !== undefined && requestedAssigneeId !== current.assignedToId
      const ticketData: Prisma.TicketUncheckedUpdateInput = { ...parsed.data }
      delete ticketData.assignedToId
      // Gate de evidencia: cerrar (RESOLVED/CLOSED) la actividad de un plan de mitigación de un
      // riesgo exige al menos un PDF en el ticket. Los estados se traducen con el mismo mapa que
      // sincroniza la actividad: si la transición deja la actividad COMPLETED y no lo estaba, el
      // gate corre; un ticket ya cerrado que se reescribe no vuelve a exigir evidencia. Al lanzar
      // dentro de la transacción, el 409 invierte también cualquier escritura previa de aquí.
      if (newStatus !== undefined) {
        await assertMitigationEvidence(tx, {
          ticketId: current.id,
          actionItemId: current.actionItemId,
          willCompleteActivity: ticketStatusToActionItemStatus[newStatus] === ActionItemStatus.COMPLETED,
          wasActivityCompleted: ticketStatusToActionItemStatus[current.status] === ActionItemStatus.COMPLETED,
        })
      }
      if (assignmentChanged && requestedAssigneeId === null) {
        const pending = await tx.ticketAssignmentApproval.findFirst({ where: { ticketId: current.id, status: TicketAssignmentApprovalStatus.PENDING }, select: { id: true } })
        if (pending) await supersedeTicketAssignmentApproval(tx, { id: pending.id, actor: request.user!, comment: 'Solicitud reemplazada por una desasignacion.' })
      }
      if (requestedAssigneeId !== undefined && !assignmentChanged) delete ticketData.assignedToId
      if (requestedAssigneeId === null) ticketData.assignedToId = null
      const updated = await tx.ticket.update({ where: { id: current.id }, data: ticketData, include: ticketInclude })
      await ticketAuditWriteDiff(tx, current.id, request.user!, ticketAuditSnapshot(current), ticketAuditSnapshot(updated), { origin: current.actionItemId ? 'ACTION_ITEM_SYNC' : 'DIRECT' })
      if (newStatus !== undefined && newStatus !== current.status && current.actionItemId) {
        // La tarea es la fuente de verdad del progreso del plan; el estado antes de escribirlo
        // decide si esto cierra la mitigación (p. ej. ticket RESOLVED -> actividad COMPLETED).
        const itemBefore = await tx.actionItem.findUnique({ where: { id: current.actionItemId }, select: { status: true, actionPlanId: true } })
        await tx.actionItem.update({ where: { id: current.actionItemId }, data: { status: ticketStatusToActionItemStatus[newStatus] } })
        if (itemBefore && itemBefore.status !== ActionItemStatus.COMPLETED && ticketStatusToActionItemStatus[newStatus] === ActionItemStatus.COMPLETED) {
          await notifyMitigationPlanCompleted(tx, itemBefore.actionPlanId)
        }
      }
      // Trazabilidad en el historial del riesgo de origen: solo los tickets derivados de una
      // aprobación llevan riskApprovals (0 o 1), y solo los cambios de estado relevantes quedan
      // registrados. Se escribe en la MISMA transacción que la modificación del ticket, con el
      // actor de la sesión (quien hizo el cambio) y los estados antes/después en metadata.
      const originApproval = current.riskApprovals?.[0]
      if (newStatus !== undefined && newStatus !== current.status && originApproval?.riskId) {
        await riskAuditWrite(tx, {
          riskId: originApproval.riskId,
          eventType: 'TICKET_STATUS_CHANGED',
          summary: `Estado del ticket: ${ticketStatusNames[newStatus]}`,
          actor: request.user!,
          metadata: {
            ticketId: current.id,
            approvalId: originApproval.id,
            previousStatus: current.status,
            status: newStatus,
          },
        })
      }
      const assignmentApproval = assignmentChanged && requestedAssigneeId
        ? await createTicketAssignmentApproval(tx, {
          ticketId: current.id,
          requestedById: request.user!.id,
          proposedAssigneeId: requestedAssigneeId,
          source: current.actionItem?.actionPlan.strategySource
            ? TicketAssignmentApprovalSource.STRATEGY_TASK
            : current.actionItemId
              ? TicketAssignmentApprovalSource.ACTION_ITEM
              : TicketAssignmentApprovalSource.DIRECT,
          replacePending: true,
          actor: request.user!,
        })
        : null
      return { ticket: updated, assignmentApproval }
    })
    if ('ticket' in result) {
      response.json({ ticket: ticketView(result.ticket), ...(result.assignmentApproval ? { assignmentApproval: result.assignmentApproval } : {}) })
    } else {
      response.json({ ticket: ticketView(result) })
    }
  }))

  app.delete('/api/tickets/:id', authMiddleware, asyncHandler(async (request, response) => {
    const existing = await db.ticket.findUnique({
      where: { id: String(request.params.id) },
        select: { id: true, title: true, createdById: true, assignedToId: true, auditCorrectiveActionId: true, createdBy: { select: { companyId: true } }, assignedTo: { select: { companyId: true } } },
    })
    if (!existing || !canAccessTicket(request, existing)) {
      response.status(404).json({ error: 'Ticket not found' })
      return
    }
    if (request.user?.role !== Role.SUPERUSER && existing.createdById !== request.user?.id) {
      response.status(403).json({ error: 'Only the creator or a superuser can delete a ticket' })
      return
    }
    // Orden de limpieza: se leen los nombres en disco, se borra la fila del ticket (y en cascada
    // sus evidencias) y SOLO entonces se borran los archivos. Un archivo que no salga se registra
    // como huérfano; nunca se borra primero el disco, porque si la escritura fallara quedarían filas
    // de evidencia apuntando a un archivo ya borrado.
    const evidenceFiles = await db.ticketEvidenceFile.findMany({ where: { ticketId: existing.id }, select: { ticketId: true, storedName: true, storageProvider: true } })
    if (evidenceFiles.some((file) => file.storageProvider === 'R2' && evidenceStorage.kind !== 'R2')) {
      response.status(503).json({ error: 'El proveedor R2 de la evidencia del ticket no está configurado en el servidor', reason: 'R2_PROVIDER_REQUIRED' })
      return
    }
    if (existing.auditCorrectiveActionId) {
      response.status(409).json({ error: 'A corrective action ticket can only be removed with its corrective action' })
      return
    }
    const companyId = ticketCompanyId(existing)
    const invalidR2File = companyId && evidenceFiles.find((file) => file.storageProvider === 'R2' && !isEvidenceObjectKeyFor(file.storedName, { companyId, module: 'tickets', resourceId: existing.id }))
    if (invalidR2File) {
      response.status(422).json({ error: 'La clave R2 de evidencia no pertenece al ticket autorizado' })
      return
    }
    await db.$transaction(async (tx) => {
      await cancelPendingTicketAssignmentApprovals(tx, {
        ticketId: existing.id,
        actor: request.user!,
        comment: 'Solicitud cancelada porque se elimino el ticket.',
      })
      await ticketAuditWrite(tx, {
        ticketId: existing.id,
        ticketTitle: existing.title,
        companyId: existing.createdBy.companyId ?? existing.assignedTo?.companyId ?? null,
        eventType: TicketAuditEventType.TICKET_DELETED,
        summary: `Ticket eliminado: ${existing.title}`,
        actor: request.user!,
        changes: [{ field: 'title', label: 'Titulo', previousValue: existing.title, newValue: null }],
      })
      await tx.ticket.delete({ where: { id: existing.id } })
    })
    for (const evidenceFile of evidenceFiles) {
      const provider = evidenceFile.storageProvider === 'R2' ? evidenceStorage : localEvidenceStorage
      const objectKeyContext = evidenceFile.storageProvider === 'R2' && companyId
        ? { companyId, module: 'tickets' as const, resourceId: evidenceFile.ticketId }
        : undefined
      await provider.remove({ storedName: evidenceFile.storedName, objectKeyContext }).catch((error) => console.error('[evidence] no se pudo borrar una evidencia tras eliminar el ticket', { ticketId: existing.id, storedName: evidenceFile.storedName, provider: evidenceFile.storageProvider, error }))
    }
    response.status(204).send()
  }))

  app.get('/api/dashboard', authMiddleware, asyncHandler(async (request, response) => {
    const dashboard = await getDashboardData(db, request)
    response.json(dashboard)
  }))

  app.use((_request, response) => response.status(404).json({ error: 'Not found' }))
  app.use((error: unknown, _request: Request, response: Response, next: NextFunction) => {
    void next
    if (error instanceof UserManagementError) {
      response.status(error.status).json({ error: error.message })
      return
    }
    if (error instanceof UserAssignmentError) {
      response.status(error.status).json({ error: error.message })
      return
    }
    if (error instanceof TicketAssignmentApprovalError) {
      response.status(error.status).json({ error: error.message })
      return
    }
    if (error instanceof StrategicObjectiveSuggestionAcceptanceError) {
      response.status(error.status).json({ error: error.message, ...(error.details ?? {}) })
      return
    }
    // Subida de evidencia: formato/tamaño/tipo del archivo, ya con su estado (400/413/415).
    if (error instanceof MultipartError || error instanceof EvidenceValidationError) {
      response.status(error.status).json({ error: error.message })
      return
    }
    // Gate de evidencia: la actividad de mitigación intenta cerrarse sin PDF adjunto.
    if (error instanceof MitigationEvidenceRequiredError) {
      response.status(409).json({ error: error.message, reason: error.reason })
      return
    }
    if (error instanceof SyntaxError) {
      response.status(400).json({ error: 'Invalid JSON body' })
      return
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      response.status(409).json({ error: 'A resource with that value already exists' })
      return
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003') {
      response.status(409).json({ error: 'The resource cannot be deleted because it is referenced by other records' })
      return
    }
    // Logging de diagnóstico: nombre, código de Prisma y stack. Sin cuerpos de petición, sin
    // tokens y sin claves. Un P2021 aquí significa que la base de datos está por detrás de las
    // migraciones del repositorio, que es la causa más habitual de un 500 en estas rutas.
    const detail = error instanceof Prisma.PrismaClientKnownRequestError
      ? { name: error.name, code: error.code, model: (error.meta as { modelName?: string } | undefined)?.modelName, message: error.message, stack: error.stack }
      : error instanceof Error
        ? { name: error.name, message: error.message, stack: error.stack }
        : { value: String(error) }
    console.error('[api] unhandled error', detail)
    response.status(500).json({ error: 'Internal server error' })
  })
  return app
}
