import type { Audit, AuditPlan, AuditTeamMember } from '../../types'
import { teamReadiness } from './audit-team.model'
import { isTerminalAudit, type AuditWorkspaceSection } from './quality.model'

export type AuditNavigationFacts = {
  teamMembers: AuditTeamMember[] | null
  plan: AuditPlan | null
}

const navigationSections: AuditWorkspaceSection[] = ['resumen', 'equipo', 'plan', 'checklist', 'hallazgos', 'informe']

export const executionStarted = (plan: AuditPlan | null): boolean => Boolean(plan?.activities.some((activity) => (
  activity.status === 'IN_PROGRESS'
  || activity.status === 'COMPLETED'
  || Boolean(activity.execution?.actualStart)
)))

export const executionHasResults = (plan: AuditPlan | null): boolean => Boolean(plan?.activities.some((activity) => (
  activity.status === 'COMPLETED' || Boolean(activity.execution?.result)
)))

export function enabledAuditSections(audit: Audit, facts: AuditNavigationFacts): Set<AuditWorkspaceSection> {
  if (isTerminalAudit(audit)) return new Set(navigationSections)

  const teamReady = facts.teamMembers !== null && teamReadiness(facts.teamMembers) === 'READY'
  const planAvailable = teamReady || Boolean(facts.plan)
  const checklistAvailable = facts.plan?.status === 'APPROVED'
  const findingsAvailable = executionStarted(facts.plan)
  const reportAvailable = executionHasResults(facts.plan)

  return new Set([
    'resumen',
    ...(audit.status !== 'PLANNED' ? ['equipo' as const] : []),
    ...(planAvailable ? ['plan' as const] : []),
    ...(checklistAvailable ? ['checklist' as const] : []),
    ...(findingsAvailable ? ['hallazgos' as const] : []),
    ...(reportAvailable ? ['informe' as const] : []),
  ])
}
