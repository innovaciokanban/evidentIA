import { describe, expect, it, vi } from 'vitest'
import request from './test-request.js'
import { createApp } from './app.js'

const diagnosticId = 'cmdiagnostic-resolution0001'
const companyId = 'cmcompany-resolution0001'
const user = { id: 'cmuser-resolution000001', name: 'Ana Resolución', email: 'ana@resolution.test', role: 'COMPANY_ADMIN', companyId, isActive: true }
const session = { id: 'cmsession-resolution0001', diagnosticId, diagnostic: { company: { id: companyId } } }
const message = { id: 'cmmessage-resolution0001', sessionId: session.id, role: 'CHECKY', category: 'REVIEW_ASPECTS', status: 'ACCEPTED', evidenceIds: [] }
const factorId = '550e8400-e29b-41d4-a716-446655440001'
const crossId = '550e8400-e29b-41d4-a716-446655440002'
const objectiveId = '550e8400-e29b-41d4-a716-446655440003'
const indicatorId = '550e8400-e29b-41d4-a716-446655440004'

function makeDb(overrides: Record<string, unknown> = {}) {
  const resolutionCreate = vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: 'cmresolution000000000001', createdAt: new Date('2026-12-01T10:00:00Z'), ...data }))
  const db = {
    session: { findUnique: vi.fn(async () => ({ id: 'session-auth', expiresAt: new Date(Date.now() + 60_000), user })) },
    checkySession: { findUnique: vi.fn(async () => session) },
    checkyMessage: { findUnique: vi.fn(async () => message) },
    sWOTItem: { findMany: vi.fn(async () => [{ id: factorId, type: 'STRENGTH', description: 'Equipo preparado', updatedAt: new Date('2026-11-30') }]) },
    strategicCross: { findMany: vi.fn(async () => [{ id: crossId, crossType: 'FO', strategy: 'Impulsar el mercado', updatedAt: new Date('2026-11-29'), factor1: { id: factorId, type: 'STRENGTH', description: 'Equipo preparado' }, factor2: { id: '550e8400-e29b-41d4-a716-446655440005', type: 'OPPORTUNITY', description: 'Mercado digital' } }]) },
    strategicObjective: { findMany: vi.fn(async () => [{ id: objectiveId, title: 'Mejorar respuesta', status: 'DRAFT', updatedAt: new Date('2026-11-28') }]) },
    strategicObjectiveIndicator: { findMany: vi.fn(async () => [{ id: indicatorId, objectiveId, name: 'Tiempo de respuesta', targetValue: '24 horas', deadline: new Date('2026-12-31'), updatedAt: new Date('2026-11-27') }]) },
    checkyMessageResolution: { create: resolutionCreate },
    ...overrides,
  }
  return { db, resolutionCreate }
}

const auth = { Authorization: 'Bearer resolution-test-token' }

describe('resolución explícita de recomendaciones de Checky', () => {
  it('guarda una confirmación con snapshot de referencias y actor', async () => {
    const { db, resolutionCreate } = makeDb()
    const app = createApp(db as never, {} as never)
    const response = await request(app).post(`/api/checky/suggestions/${message.id}/resolve`).set(auth).send({
      reviewedReferences: { factorIds: [factorId], crossIds: [crossId], objectiveIds: [objectiveId], indicatorIds: [indicatorId] },
    })

    expect(response.status).toBe(201)
    expect(resolutionCreate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ messageId: message.id, actorId: user.id, actorName: user.name, decision: 'CONFIRMED' }) }))
    expect(response.body.resolution.reviewedReferences).toMatchObject({ factors: [{ id: factorId }], crosses: [{ id: crossId }], objectives: [{ id: objectiveId }], indicators: [{ id: indicatorId }] })
  })

  it('no permite resolver una recomendación que todavía no fue aceptada', async () => {
    const { db } = makeDb({ checkyMessage: { findUnique: vi.fn(async () => ({ ...message, status: 'PENDING' })) } })
    const app = createApp(db as never, {} as never)
    const response = await request(app).post(`/api/checky/suggestions/${message.id}/resolve`).set(auth).send({ reviewedReferences: {} })

    expect(response.status).toBe(409)
  })

  it('rechaza referencias que no pertenecen al diagnóstico', async () => {
    const { db, resolutionCreate } = makeDb({ sWOTItem: { findMany: vi.fn(async () => []) } })
    const app = createApp(db as never, {} as never)
    const response = await request(app).post(`/api/checky/suggestions/${message.id}/resolve`).set(auth).send({ reviewedReferences: { factorIds: [factorId] } })

    expect(response.status).toBe(400)
    expect(resolutionCreate).not.toHaveBeenCalled()
  })
})
