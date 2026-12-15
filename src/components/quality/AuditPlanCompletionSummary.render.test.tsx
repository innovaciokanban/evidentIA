import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { PlanCompletionSummary } from './AuditPlanSection'

const completion = {
  schemaVersion: 1 as const,
  activities: { total: 3, completed: 2, cancelled: 1, pending: 0 },
  findings: { total: 2, closed: 1, pending: 1 },
  actions: { total: 2, completed: 2, cancelled: 0, pending: 0 },
  tickets: { total: 2, resolvedOrClosed: 1, pending: 1 },
  efficacy: { required: 1, satisfied: 1, pending: 0 },
  pending: [{ key: 'FINDINGS_PENDING', count: 1, label: 'Hallazgo pendiente de verificación' }],
}

describe('PlanCompletionSummary', () => {
  it('renders completion bars and pending requirements', () => {
    const markup = renderToStaticMarkup(<PlanCompletionSummary completion={completion} />)

    expect(markup).toContain('Cumplimiento del plan')
    expect(markup).toContain('Actividades')
    expect(markup).toContain('Hallazgos')
    expect(markup).toContain('Tickets')
    expect(markup).toContain('Hallazgo pendiente de verificación')
    expect(markup).toContain('aria-valuenow="1"')
  })
})
