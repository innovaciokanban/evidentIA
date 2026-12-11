import type { Application, NextFunction, Request, RequestHandler, Response } from 'express'
import type { PrismaClient } from '@prisma/client'
import { validateDocumentUpload } from './evidence-storage.js'
import { type EvidenceStorage } from './evidence-provider.js'
import { findMultipartFile, parseMultipartFormData, readRequestBuffer, sanitizeUploadFilename, MAX_UPLOAD_REQUEST_BYTES, MultipartError } from './multipart.js'
import { nextEvidenceObjectKey, type EvidenceObjectKeyContext } from './evidence-keys.js'
import {
  auditorCompetencyCreateSchema,
  auditorCompetencyUpdateSchema,
  auditorCreateSchema,
  auditorQuerySchema,
  auditorUpdateSchema,
  idReference,
} from './validation.js'

type AuditorPerson = { id: string; name: string; email: string; isActive: boolean }
type AuditorCompetencyRecord = {
  id: string
  auditorId: string
  name: string
  nameKey: string
  level: number
  evidence: string | null
  documents?: AuditorCompetencyDocumentRecord[]
  createdAt: Date
  updatedAt: Date
}
type AuditorCompetencyDocumentRecord = {
  id: string
  competencyId: string
  filename: string
  storedName: string
  storageProvider: 'LOCAL' | 'R2'
  mimeType: string
  size: number
  uploadedById: string
  createdAt: Date
}
type AuditorRecord = {
  id: string
  companyId: string
  name: string
  email: string
  phone: string | null
  type: 'INTERNAL' | 'EXTERNAL'
  position: string | null
  organization: string | null
  experience: string | null
  status: 'AVAILABLE' | 'UNAVAILABLE' | 'INACTIVE'
  observations: string | null
  createdById: string | null
  createdBy: AuditorPerson | null
  competencies: AuditorCompetencyRecord[]
  createdAt: Date
  updatedAt: Date
}

type AuditorDelegate = {
  findMany: (args?: Record<string, unknown>) => Promise<AuditorRecord[]>
  findUnique: (args: Record<string, unknown>) => Promise<AuditorRecord | null>
  create: (args: Record<string, unknown>) => Promise<AuditorRecord>
  update: (args: Record<string, unknown>) => Promise<AuditorRecord>
}

type AuditorCompetencyDelegate = {
  findMany: (args?: Record<string, unknown>) => Promise<AuditorCompetencyRecord[]>
  findUnique: (args: Record<string, unknown>) => Promise<AuditorCompetencyRecord | null>
  create: (args: Record<string, unknown>) => Promise<AuditorCompetencyRecord>
  update: (args: Record<string, unknown>) => Promise<AuditorCompetencyRecord>
  delete: (args: Record<string, unknown>) => Promise<unknown>
}

type AuditorCompetencyDocumentDelegate = {
  findMany: (args?: Record<string, unknown>) => Promise<AuditorCompetencyDocumentRecord[]>
  findUnique: (args: Record<string, unknown>) => Promise<AuditorCompetencyDocumentRecord | null>
  create: (args: Record<string, unknown>) => Promise<AuditorCompetencyDocumentRecord>
  delete: (args: Record<string, unknown>) => Promise<unknown>
}

type AuditorCompanyDelegate = {
  findUnique: (args: Record<string, unknown>) => Promise<{ id: string } | null>
}

type AuditorDb = {
  auditor: AuditorDelegate
  auditorCompetency: AuditorCompetencyDelegate
  auditorCompetencyDocument?: AuditorCompetencyDocumentDelegate
  company: AuditorCompanyDelegate
  $transaction?: <T>(operation: (client: AuditorDb) => Promise<T>) => Promise<T>
}

type AuditorServiceArgs = {
  app: Application
  db: PrismaClient
  authMiddleware: RequestHandler
  adminMiddleware: RequestHandler
  evidenceStorage: EvidenceStorage
  localEvidenceStorage: EvidenceStorage
}

const auditorInclude = {
  createdBy: { select: { id: true, name: true, email: true, isActive: true } },
  competencies: { orderBy: [{ name: 'asc' }], include: { documents: { orderBy: [{ createdAt: 'asc' }] } } },
}

class AuditorError extends Error {
  readonly status: 400 | 403 | 404 | 409

  constructor(status: 400 | 403 | 404 | 409, message: string) {
    super(message)
    this.status = status
    this.name = 'AuditorError'
  }
}

const asDb = (db: PrismaClient): AuditorDb => db as unknown as AuditorDb
const isUniqueConflict = (error: unknown): boolean => Boolean(error && typeof error === 'object' && (error as { code?: unknown }).code === 'P2002')
const normalizeCompetencyName = (name: string) => name.trim().toLowerCase()
const canAccessCompany = (request: Request, companyId: string): boolean => request.user?.role === 'SUPERUSER' || request.user?.companyId === companyId

const companyForWrite = async (db: AuditorDb, request: Request, requestedCompanyId?: string): Promise<string> => {
  if (request.user?.role === 'SUPERUSER') {
    if (!requestedCompanyId) throw new AuditorError(400, 'companyId is required for a superuser')
    const company = await db.company.findUnique({ where: { id: requestedCompanyId }, select: { id: true } })
    if (!company) throw new AuditorError(404, 'Company not found')
    return company.id
  }
  const ownCompanyId = request.user?.companyId
  if (!ownCompanyId) throw new AuditorError(403, 'The user is not assigned to a company')
  if (requestedCompanyId && requestedCompanyId !== ownCompanyId) throw new AuditorError(403, 'You can only manage auditors in your own company')
  return ownCompanyId
}

const companyForQuery = async (db: AuditorDb, request: Request, requestedCompanyId?: string): Promise<string | undefined> => {
  if (requestedCompanyId && request.user?.role !== 'SUPERUSER' && !canAccessCompany(request, requestedCompanyId)) {
    throw new AuditorError(404, 'Company not found')
  }
  if (requestedCompanyId) {
    const company = await db.company.findUnique({ where: { id: requestedCompanyId }, select: { id: true } })
    if (!company) throw new AuditorError(404, 'Company not found')
  }
  if (request.user?.role === 'SUPERUSER') return requestedCompanyId
  if (!request.user?.companyId) throw new AuditorError(403, 'The user is not assigned to a company')
  return request.user.companyId
}

const findAuditor = async (db: AuditorDb, request: Request, auditorId: string): Promise<AuditorRecord> => {
  const parsedId = idReference.safeParse(auditorId)
  if (!parsedId.success) throw new AuditorError(400, 'Invalid auditor id')
  const auditor = await db.auditor.findUnique({ where: { id: parsedId.data }, include: auditorInclude })
  if (!auditor || !canAccessCompany(request, auditor.companyId)) throw new AuditorError(404, 'Auditor not found')
  return auditor
}

const findCompetency = async (db: AuditorDb, request: Request, auditorId: string, competencyId: string) => {
  const auditor = await findAuditor(db, request, auditorId)
  const parsedId = idReference.safeParse(competencyId)
  if (!parsedId.success) throw new AuditorError(400, 'Invalid auditor competency id')
  const competency = await db.auditorCompetency.findUnique({ where: { id: parsedId.data } })
  if (!competency || competency.auditorId !== auditor.id) throw new AuditorError(404, 'Auditor competency not found')
  return { auditor, competency }
}

const documentContextFor = (auditor: AuditorRecord): EvidenceObjectKeyContext => ({ companyId: auditor.companyId, module: 'auditors', resourceId: auditor.id })

const transactionFor = async <T>(db: AuditorDb, operation: (client: AuditorDb) => Promise<T>): Promise<T> => db.$transaction ? db.$transaction(operation) : operation(db)

const removeCompetencyDocumentObject = async (document: AuditorCompetencyDocumentRecord, auditor: AuditorRecord, evidenceStorage: EvidenceStorage, localEvidenceStorage: EvidenceStorage): Promise<void> => {
  const provider = document.storageProvider === 'LOCAL' ? localEvidenceStorage : evidenceStorage
  try {
    await provider.remove({ storedName: document.storedName, objectKeyContext: document.storageProvider === 'R2' ? documentContextFor(auditor) : undefined })
  } catch (error) {
    console.error('[auditor] no se pudo retirar el documento de soporte', { documentId: document.id, auditorId: auditor.id, error })
  }
}

const viewDocument = (document: AuditorCompetencyDocumentRecord) => ({
  id: document.id,
  competencyId: document.competencyId,
  filename: document.filename,
  mimeType: document.mimeType,
  size: document.size,
  createdAt: document.createdAt,
})

const viewCompetency = (competency: AuditorCompetencyRecord) => ({
  id: competency.id,
  auditorId: competency.auditorId,
  name: competency.name,
  level: competency.level,
  evidence: competency.evidence,
  documents: (competency.documents ?? []).map(viewDocument),
  createdAt: competency.createdAt,
  updatedAt: competency.updatedAt,
})

const viewAuditor = (auditor: AuditorRecord) => ({
  id: auditor.id,
  companyId: auditor.companyId,
  name: auditor.name,
  email: auditor.email,
  phone: auditor.phone,
  type: auditor.type,
  position: auditor.position,
  organization: auditor.organization,
  experience: auditor.experience,
  status: auditor.status,
  observations: auditor.observations,
  createdById: auditor.createdById,
  createdBy: auditor.createdBy,
  competencies: (auditor.competencies ?? []).map(viewCompetency),
  createdAt: auditor.createdAt,
  updatedAt: auditor.updatedAt,
})

const route = (handler: (request: Request, response: Response) => Promise<void>): RequestHandler => (request, response, next: NextFunction) => {
  Promise.resolve(handler(request, response)).catch((error: unknown) => {
    if (error instanceof AuditorError) {
      response.status(error.status).json({ error: error.message })
      return
    }
    next(error)
  })
}

export const registerAuditorRoutes = ({ app, db: rawDb, authMiddleware, adminMiddleware, evidenceStorage, localEvidenceStorage }: AuditorServiceArgs): void => {
  const db = asDb(rawDb)

  app.get('/api/auditors', authMiddleware, route(async (request, response) => {
    const parsed = auditorQuerySchema.safeParse(request.query)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid auditor query', details: parsed.error.issues })
      return
    }
    const companyId = await companyForQuery(db, request, parsed.data.companyId)
    const auditors = await db.auditor.findMany({
      where: {
        ...(companyId ? { companyId } : {}),
        ...(parsed.data.type ? { type: parsed.data.type } : {}),
        ...(parsed.data.status ? { status: parsed.data.status } : {}),
        ...(parsed.data.search ? { OR: [{ name: { contains: parsed.data.search, mode: 'insensitive' } }, { email: { contains: parsed.data.search, mode: 'insensitive' } }, { organization: { contains: parsed.data.search, mode: 'insensitive' } }] } : {}),
      },
      include: auditorInclude,
      orderBy: [{ name: 'asc' }, { email: 'asc' }],
    })
    response.json({ auditors: auditors.map(viewAuditor) })
  }))

  app.get('/api/auditors/:auditorId/competencies', authMiddleware, route(async (request, response) => {
    const auditor = await findAuditor(db, request, String(request.params.auditorId))
    const competencies = await db.auditorCompetency.findMany({ where: { auditorId: auditor.id }, orderBy: [{ name: 'asc' }], include: { documents: { orderBy: [{ createdAt: 'asc' }] } } })
    response.json({ competencies: competencies.map(viewCompetency) })
  }))

  app.post('/api/auditors/:auditorId/competencies', authMiddleware, adminMiddleware, route(async (request, response) => {
    const auditor = await findAuditor(db, request, String(request.params.auditorId))
    const parsed = auditorCompetencyCreateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid auditor competency data', details: parsed.error.issues })
      return
    }
    const nameKey = normalizeCompetencyName(parsed.data.name)
    try {
      const competency = await db.auditorCompetency.create({ data: { auditorId: auditor.id, name: parsed.data.name, nameKey, level: parsed.data.level, evidence: parsed.data.evidence ?? null } })
      response.status(201).json({ competency: viewCompetency(competency) })
    } catch (error) {
      if (isUniqueConflict(error)) throw new AuditorError(409, 'This competency is already registered for the auditor')
      throw error
    }
  }))

  app.patch('/api/auditors/:auditorId/competencies/:competencyId', authMiddleware, adminMiddleware, route(async (request, response) => {
    const auditor = await findAuditor(db, request, String(request.params.auditorId))
    const parsed = auditorCompetencyUpdateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid auditor competency data', details: parsed.error.issues })
      return
    }
    const competencyId = idReference.safeParse(String(request.params.competencyId))
    if (!competencyId.success) throw new AuditorError(400, 'Invalid auditor competency id')
    const existing = await db.auditorCompetency.findUnique({ where: { id: competencyId.data } })
    if (!existing || existing.auditorId !== auditor.id) throw new AuditorError(404, 'Auditor competency not found')
    const data: Record<string, unknown> = {}
    if (parsed.data.name !== undefined) {
      data.name = parsed.data.name
      data.nameKey = normalizeCompetencyName(parsed.data.name)
    }
    if (parsed.data.level !== undefined) data.level = parsed.data.level
    if (parsed.data.evidence !== undefined) data.evidence = parsed.data.evidence ?? null
    try {
      const competency = await db.auditorCompetency.update({ where: { id: existing.id }, data })
      response.json({ competency: viewCompetency(competency) })
    } catch (error) {
      if (isUniqueConflict(error)) throw new AuditorError(409, 'This competency is already registered for the auditor')
      throw error
    }
  }))

  app.delete('/api/auditors/:auditorId/competencies/:competencyId', authMiddleware, adminMiddleware, route(async (request, response) => {
    const auditor = await findAuditor(db, request, String(request.params.auditorId))
    const competencyId = idReference.safeParse(String(request.params.competencyId))
    if (!competencyId.success) throw new AuditorError(400, 'Invalid auditor competency id')
    const existing = await db.auditorCompetency.findUnique({ where: { id: competencyId.data } })
    if (!existing || existing.auditorId !== auditor.id) throw new AuditorError(404, 'Auditor competency not found')
    const documents = db.auditorCompetencyDocument ? await db.auditorCompetencyDocument.findMany({ where: { competencyId: existing.id } }) : []
    await db.auditorCompetency.delete({ where: { id: existing.id } })
    await Promise.all(documents.map((document) => removeCompetencyDocumentObject(document, auditor, evidenceStorage, localEvidenceStorage)))
    response.status(204).send()
  }))

  app.post('/api/auditors/:auditorId/competencies/:competencyId/documents', authMiddleware, adminMiddleware, route(async (request, response) => {
    const { auditor, competency } = await findCompetency(db, request, String(request.params.auditorId), String(request.params.competencyId))
    const contentTypeHeader = String(request.headers['content-type'] ?? '')
    if (!/^multipart\/form-data\b/i.test(contentTypeHeader.trim())) throw new MultipartError(415, 'El documento debe subirse como multipart/form-data con el campo "file"')
    const raw = await readRequestBuffer(request, MAX_UPLOAD_REQUEST_BYTES)
    const parts = parseMultipartFormData(raw, contentTypeHeader)
    const file = findMultipartFile(parts, 'file')
    if (!file) throw new MultipartError(400, 'Falta el documento de soporte en el campo "file"')
    const upload = validateDocumentUpload({ filename: sanitizeUploadFilename(file.filename ?? ''), contentType: file.contentType, data: file.data })
    const objectKeyContext = evidenceStorage.kind === 'R2' ? documentContextFor(auditor) : undefined
    const stored = await evidenceStorage.upload({
      filename: upload.filename,
      mimeType: upload.mimeType,
      extension: upload.extension,
      data: file.data,
      objectKey: objectKeyContext ? nextEvidenceObjectKey(objectKeyContext, upload.extension) : undefined,
    })
    if (!stored.storedName) throw new Error('El almacenamiento no devolvió una referencia de documento')
    try {
      const document = await transactionFor(db, async (tx) => {
        const linked = await tx.auditorCompetency.findUnique({ where: { id: competency.id } })
        if (!linked || linked.auditorId !== auditor.id) return null
        if (!tx.auditorCompetencyDocument) throw new Error('El almacenamiento de documentos de competencias no está disponible')
        return tx.auditorCompetencyDocument.create({ data: {
          competencyId: competency.id,
          filename: upload.filename,
          storedName: stored.storedName,
          storageProvider: evidenceStorage.kind,
          mimeType: upload.mimeType,
          size: upload.size,
          uploadedById: request.user!.id,
        } })
      })
      if (!document) {
        await evidenceStorage.remove({ storedName: stored.storedName, objectKeyContext })
        response.status(404).json({ error: 'Auditor competency not found' })
        return
      }
      response.status(201).json({ document: viewDocument(document) })
    } catch (error) {
      try {
        await evidenceStorage.remove({ storedName: stored.storedName, objectKeyContext })
      } catch (cleanupError) {
        console.error('[auditor] no se pudo retirar el recurso tras fallar el registro', { auditorId: auditor.id, competencyId: competency.id, stored, cleanupError })
      }
      throw error
    }
  }))

  app.get('/api/auditors/:auditorId/competencies/:competencyId/documents', authMiddleware, route(async (request, response) => {
    const { competency } = await findCompetency(db, request, String(request.params.auditorId), String(request.params.competencyId))
    if (!db.auditorCompetencyDocument) {
      response.json({ documents: [] })
      return
    }
    const documents = await db.auditorCompetencyDocument.findMany({ where: { competencyId: competency.id }, orderBy: [{ createdAt: 'asc' }] })
    response.json({ documents: documents.map(viewDocument) })
  }))

  app.get('/api/auditors/:auditorId/competencies/:competencyId/documents/:documentId', authMiddleware, route(async (request, response) => {
    const { auditor, competency } = await findCompetency(db, request, String(request.params.auditorId), String(request.params.competencyId))
    const documentId = idReference.safeParse(String(request.params.documentId))
    if (!documentId.success) throw new AuditorError(400, 'Invalid auditor competency document id')
    if (!db.auditorCompetencyDocument) throw new AuditorError(404, 'Auditor competency document not found')
    const document = await db.auditorCompetencyDocument.findUnique({ where: { id: documentId.data } })
    if (!document || document.competencyId !== competency.id) throw new AuditorError(404, 'Auditor competency document not found')
    const provider = document.storageProvider === 'LOCAL' ? localEvidenceStorage : evidenceStorage
    const data = await provider.read({ storedName: document.storedName, objectKeyContext: document.storageProvider === 'R2' ? documentContextFor(auditor) : undefined })
    response.setHeader('Content-Type', document.mimeType)
    response.setHeader('Content-Length', String(data.length))
    response.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(document.filename)}`)
    response.setHeader('Cache-Control', 'private, no-store')
    response.send(data)
  }))

  app.delete('/api/auditors/:auditorId/competencies/:competencyId/documents/:documentId', authMiddleware, adminMiddleware, route(async (request, response) => {
    const { auditor, competency } = await findCompetency(db, request, String(request.params.auditorId), String(request.params.competencyId))
    const documentId = idReference.safeParse(String(request.params.documentId))
    if (!documentId.success) throw new AuditorError(400, 'Invalid auditor competency document id')
    if (!db.auditorCompetencyDocument) throw new AuditorError(404, 'Auditor competency document not found')
    const document = await db.auditorCompetencyDocument.findUnique({ where: { id: documentId.data } })
    if (!document || document.competencyId !== competency.id) throw new AuditorError(404, 'Auditor competency document not found')
    await db.auditorCompetencyDocument.delete({ where: { id: document.id } })
    await removeCompetencyDocumentObject(document, auditor, evidenceStorage, localEvidenceStorage)
    response.status(204).send()
  }))

  app.get('/api/auditors/:auditorId', authMiddleware, route(async (request, response) => {
    const auditor = await findAuditor(db, request, String(request.params.auditorId))
    response.json({ auditor: viewAuditor(auditor) })
  }))

  app.post('/api/auditors', authMiddleware, adminMiddleware, route(async (request, response) => {
    const parsed = auditorCreateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid auditor data', details: parsed.error.issues })
      return
    }
    const companyId = await companyForWrite(db, request, parsed.data.companyId)
    try {
      const auditor = await db.auditor.create({
        data: {
          companyId,
          name: parsed.data.name,
          email: parsed.data.email,
          phone: parsed.data.phone ?? null,
          type: parsed.data.type,
          position: parsed.data.position ?? null,
          organization: parsed.data.organization ?? null,
          experience: parsed.data.experience ?? null,
          status: parsed.data.status ?? 'AVAILABLE',
          observations: parsed.data.observations ?? null,
          createdById: request.user!.id,
        },
        include: auditorInclude,
      })
      response.status(201).json({ auditor: viewAuditor(auditor) })
    } catch (error) {
      if (isUniqueConflict(error)) throw new AuditorError(409, 'An auditor with this email already exists in the company')
      throw error
    }
  }))

  app.patch('/api/auditors/:auditorId', authMiddleware, adminMiddleware, route(async (request, response) => {
    const auditor = await findAuditor(db, request, String(request.params.auditorId))
    const parsed = auditorUpdateSchema.safeParse(request.body)
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid auditor data', details: parsed.error.issues })
      return
    }
    const data: Record<string, unknown> = {}
    for (const field of ['name', 'email', 'phone', 'type', 'position', 'organization', 'experience', 'status', 'observations'] as const) {
      if (parsed.data[field] !== undefined) data[field] = parsed.data[field] ?? null
    }
    try {
      const updated = await db.auditor.update({ where: { id: auditor.id }, data, include: auditorInclude })
      response.json({ auditor: viewAuditor(updated) })
    } catch (error) {
      if (isUniqueConflict(error)) throw new AuditorError(409, 'An auditor with this email already exists in the company')
      throw error
    }
  }))

  app.post('/api/auditors/:auditorId/deactivate', authMiddleware, adminMiddleware, route(async (request, response) => {
    const auditor = await findAuditor(db, request, String(request.params.auditorId))
    const updated = await db.auditor.update({ where: { id: auditor.id }, data: { status: 'INACTIVE' }, include: auditorInclude })
    response.json({ auditor: viewAuditor(updated) })
  }))
}
