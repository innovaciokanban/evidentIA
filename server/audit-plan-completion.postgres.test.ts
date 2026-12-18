import { randomUUID } from 'node:crypto'
import type { PrismaClient } from '@prisma/client'
import bcrypt from 'bcryptjs'
import { expect, it } from 'vitest'
import { createApp } from './app.js'
import { buildAuditReportSnapshot } from './audit-report.service.js'
import { prisma as db } from './prisma.js'
import request from './test-request.js'

// Opt in with RUN_AUDIT_PLAN_POSTGRES=1. Uses the current API, authentication and a real local DB.
it.skipIf(process.env.RUN_AUDIT_PLAN_POSTGRES !== '1')('commits verification, closure and draft together; rolls back a failed refresh', async () => {
  const url = new URL(process.env.DATABASE_URL!)
  expect(['localhost', '127.0.0.1']).toContain(url.hostname)
  const companyId = randomUUID(), userId = randomUUID(), auditId = randomUUID(), findingId = randomUUID()
  const tag = `qa-plan-${companyId}`, email = `${userId}@local.invalid`, password = randomUUID()
  const passwordHash = await bcrypt.hash(password, 6)
  const report = await db.$transaction(async tx => {
    await tx.company.create({ data: { id: companyId, name: tag, identification: tag, industry: 'QA', description: tag } })
    await tx.user.create({ data: { id: userId, companyId, email, passwordHash, name: tag, role: 'COMPANY_ADMIN' } })
    const process = await tx.process.create({ data: { companyId, name: tag, objective: tag, type: 'SUPPORT' } })
    await tx.audit.create({ data: { id: auditId, processId: process.id, title: tag, code: tag, scope: tag, criteria: tag, status: 'IN_PROGRESS' } })
    await tx.auditPlan.create({ data: { auditId, methodology: tag, status: 'APPROVED', activities: { create: {
      description: tag, status: 'COMPLETED', executionResult: 'SATISFACTORY', scheduledStart: new Date(), scheduledEnd: new Date(),
    } } } })
    await tx.auditFinding.createMany({ data: [
      { id: findingId, auditId, title: tag, description: tag, severity: 'MINOR', type: 'NONCONFORMITY', status: 'RESOLVED', resolution: tag },
      { auditId, title: tag, description: tag, severity: 'MINOR', type: 'OBSERVATION', status: 'VERIFIED' },
    ] })
    return tx.auditReport.create({ data: { auditId, createdById: userId, draftSnapshot: await buildAuditReportSnapshot(tx, auditId, { executiveSummary: '', conclusions: tag, recommendations: '' }) } })
  })
  try {
    let failRefresh = true, injected = false
    const client = db.$extends({ query: { auditReport: { update({ args, query }) {
      // Force a real P2025 on the final write, scoped to our own temporary report.
      if (failRefresh && args.where.id === report.id) {
        injected = true
        return query({ ...args, where: { ...args.where, AND: [{ NOT: { auditId } }] } })
      }
      return query(args)
    } } } })
    const agent = request.agent(createApp(client as unknown as PrismaClient))
    expect((await agent.post('/api/auth/login').send({ email, password })).status).toBe(200)
    const path = `/api/audits/${auditId}/findings/${findingId}`
    const patch = await agent.patch(path).send({ efficacyVerification: 'Eficacia comprobada mediante muestreo.' })
    expect(patch.status).toBe(200)
    expect(patch.body.completion.efficacy).toEqual({ required: 1, satisfied: 1, pending: 0 })
    const readPlan = () => db.auditPlan.findUniqueOrThrow({ where: { auditId } })
    const readReport = () => db.auditReport.findUniqueOrThrow({ where: { auditId } })
    const verify = () => agent.post(`${path}/status`).send({ status: 'VERIFIED' })
    const initial = await readPlan()
    expect(initial).toMatchObject({ status: 'APPROVED', completionSummary: null, completedAt: null })
    const initialEvents = await db.auditEvent.count({ where: { auditId } })
    expect((await verify()).status).toBeGreaterThanOrEqual(400)
    expect(injected).toBe(true)
    expect(await readPlan()).toEqual(initial)
    expect(await readReport()).toEqual(report)
    expect(await db.auditFinding.findUniqueOrThrow({ where: { id: findingId } })).toMatchObject({ status: 'RESOLVED', verifiedAt: null })
    expect(await db.auditEvent.count({ where: { auditId } })).toBe(initialEvents)

    failRefresh = false
    const responses = await Promise.all([verify(), verify()])
    expect(responses.map(r => r.status).sort()).toEqual([200, 409])
    const final = await readPlan() // Independent connection; no GET /plan anywhere in this test.
    expect(final).toMatchObject({ status: 'FINALIZADO', completedAt: expect.any(Date), completionSummary: {
      efficacy: { required: 1, satisfied: 1, pending: 0 }, findings: { total: 2, closed: 2, pending: 0 }, pending: [],
    } })
    const refreshed = await readReport()
    expect(refreshed).toMatchObject({ id: report.id, status: 'DRAFT', draftSnapshot: { official: { plan: { status: 'FINALIZADO' } }, editable: { conclusions: tag } } })
    expect((await verify()).status).toBe(409)
    expect(await readPlan()).toEqual(final)
    expect(await readReport()).toEqual(refreshed)
    expect(await db.auditReportVersion.count({ where: { reportId: report.id } })).toBe(0)
    expect(await db.auditEvent.count({ where: { auditId, eventType: 'AUDIT_PLAN_STATUS_CHANGED' } })).toBe(1)
    expect(await db.auditEvent.count({ where: { auditId, eventType: 'FINDING_STATUS_CHANGED' } })).toBe(1)
  } finally {
    await db.$transaction(async tx => {
      await tx.audit.delete({ where: { id: auditId } })
      await tx.session.deleteMany({ where: { userId } })
      await tx.user.delete({ where: { id: userId } })
      await tx.company.delete({ where: { id: companyId } })
    })
  }
}, 60000)
