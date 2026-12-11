import { useState } from 'react'
import { api, apiUploadDocument, apiUrl, ApiError } from '../../api'
import type { Auditor, AuditorCompetency, AuditorCompetencyDocument, Role } from '../../types'
import { askConfirm } from '../ui/useConfirm'
import { AuditorCompetencyForm, type AuditorCompetencyDraft } from './AuditorCompetencyForm'
import { auditorStatusLabels, auditorStatusTone, auditorTypeLabels } from './auditor.model'

type AuditorDetailProps = {
  auditor: Auditor
  companyName?: string
  role: Role
  onBack: () => void
  onEdit: () => void
  onUpdated: (auditor: Auditor) => void
}

const emptyCompetencyDraft: AuditorCompetencyDraft = { name: '', level: '1', evidence: '' }
const errorMessage = (error: unknown, fallback: string) => error instanceof ApiError ? error.message : fallback
const formatDocumentSize = (size: number): string => size < 1024 * 1024 ? `${Math.max(1, Math.round(size / 1024))} KB` : `${(size / (1024 * 1024)).toFixed(1)} MB`

export function AuditorDetail({ auditor, companyName, role, onBack, onEdit, onUpdated }: AuditorDetailProps) {
  const canWrite = role === 'SUPERUSER' || role === 'COMPANY_ADMIN'
  const [competencies, setCompetencies] = useState<AuditorCompetency[]>(auditor.competencies)
  const [competencyForm, setCompetencyForm] = useState<AuditorCompetencyDraft | null>(null)
  const [editingCompetency, setEditingCompetency] = useState<AuditorCompetency | null>(null)
  const [saving, setSaving] = useState(false)
  const [busy, setBusy] = useState(false)
  const [pendingFiles, setPendingFiles] = useState<File[]>([])
  const [deletingDocumentId, setDeletingDocumentId] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  function openNewCompetency() {
    setEditingCompetency(null)
    setCompetencyForm(emptyCompetencyDraft)
    setPendingFiles([])
    setError('')
    setNotice('')
  }

  function openEditCompetency(competency: AuditorCompetency) {
    setEditingCompetency(competency)
    setCompetencyForm({ name: competency.name, level: String(competency.level), evidence: competency.evidence ?? '' })
    setPendingFiles([])
    setError('')
    setNotice('')
  }

  async function saveCompetency(event: React.FormEvent<HTMLFormElement>, files: File[] = pendingFiles) {
    event.preventDefault()
    if (saving || !competencyForm) return
    setSaving(true)
    setError('')
    setNotice('')
    const body = { name: competencyForm.name.trim(), level: Number(competencyForm.level), evidence: competencyForm.evidence.trim() || null }
    try {
      const result = editingCompetency
        ? await api<{ competency: AuditorCompetency }>(`/auditors/${auditor.id}/competencies/${editingCompetency.id}`, { method: 'PATCH', body: JSON.stringify(body) })
        : await api<{ competency: AuditorCompetency }>(`/auditors/${auditor.id}/competencies`, { method: 'POST', body: JSON.stringify(body) })
      const baseDocuments = editingCompetency?.documents ?? result.competency.documents ?? []
      const uploadedDocuments: AuditorCompetencyDocument[] = []
      let uploadError: unknown = null
      for (const file of files) {
        try {
          const uploadResult = await apiUploadDocument<{ document: AuditorCompetencyDocument }>(`/auditors/${auditor.id}/competencies/${result.competency.id}/documents`, file)
          uploadedDocuments.push(uploadResult.document)
          setPendingFiles((current) => current.filter((pending) => pending !== file))
        } catch (requestError) {
          uploadError = requestError
          break
        }
      }
      const savedCompetency = { ...result.competency, documents: [...baseDocuments, ...uploadedDocuments] }
      const next = editingCompetency ? competencies.map((item) => item.id === savedCompetency.id ? savedCompetency : item) : [...competencies, savedCompetency]
      setCompetencies(next)
      onUpdated({ ...auditor, competencies: next })
      if (uploadError) {
        setEditingCompetency(savedCompetency)
        setError(errorMessage(uploadError, 'La competencia se guardó, pero no se pudo adjuntar uno de los documentos.'))
        setNotice('La competencia se guardó. Puedes reintentar los documentos pendientes.')
        return
      }
      setPendingFiles([])
      setCompetencyForm(null)
      setEditingCompetency(null)
      setNotice(`Competencia ${editingCompetency ? 'actualizada' : 'añadida'} correctamente.`)
    } catch (requestError) {
      setError(errorMessage(requestError, 'No se pudo guardar la competencia.'))
    } finally {
      setSaving(false)
    }
  }

  async function removeCompetency(competency: AuditorCompetency) {
    const confirmed = await askConfirm({ title: 'Eliminar competencia', message: `Se quitará «${competency.name}» de la ficha de ${auditor.name}.`, confirmLabel: 'Eliminar competencia' })
    if (!confirmed) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await api(`/auditors/${auditor.id}/competencies/${competency.id}`, { method: 'DELETE' })
      const next = competencies.filter((item) => item.id !== competency.id)
      setCompetencies(next)
      onUpdated({ ...auditor, competencies: next })
      setNotice('Competencia eliminada correctamente.')
    } catch (requestError) {
      setError(errorMessage(requestError, 'No se pudo eliminar la competencia.'))
    } finally {
      setBusy(false)
    }
  }

  async function removeDocument(competency: AuditorCompetency, document: AuditorCompetencyDocument) {
    const confirmed = await askConfirm({ title: 'Retirar documento', message: `Se retirará «${document.filename}» de la competencia «${competency.name}».`, confirmLabel: 'Retirar documento' })
    if (!confirmed) return
    setDeletingDocumentId(document.id)
    setError('')
    setNotice('')
    try {
      await api(`/auditors/${auditor.id}/competencies/${competency.id}/documents/${document.id}`, { method: 'DELETE' })
      const next = competencies.map((item) => item.id === competency.id ? { ...item, documents: (item.documents ?? []).filter((current) => current.id !== document.id) } : item)
      const nextCompetency = next.find((item) => item.id === competency.id)
      setCompetencies(next)
      if (editingCompetency?.id === competency.id) setEditingCompetency(nextCompetency ?? null)
      onUpdated({ ...auditor, competencies: next })
      setNotice('Documento retirado correctamente.')
    } catch (requestError) {
      setError(errorMessage(requestError, 'No se pudo retirar el documento.'))
    } finally {
      setDeletingDocumentId(null)
    }
  }

  async function deactivate() {
    const confirmed = await askConfirm({ title: 'Desactivar auditor', message: `${auditor.name} quedará inactivo y conservará su ficha y competencias.`, confirmLabel: 'Desactivar auditor' })
    if (!confirmed) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const result = await api<{ auditor: Auditor }>(`/auditors/${auditor.id}/deactivate`, { method: 'POST' })
      onUpdated({ ...result.auditor, competencies })
      setNotice('Auditor desactivado correctamente.')
    } catch (requestError) {
      setError(errorMessage(requestError, 'No se pudo desactivar el auditor.'))
    } finally {
      setBusy(false)
    }
  }

  return <div className="auditor-detail-view">
    <div className="auditor-detail-topbar"><button type="button" className="text-button auditor-detail-back" onClick={onBack}>← Volver al banco</button></div>
    <header className="panel auditor-detail-header"><div className="auditor-detail-avatar" aria-hidden="true">{auditor.name.trim().slice(0, 1).toUpperCase()}</div><div className="auditor-detail-title"><p className="eyebrow">FICHA DEL AUDITOR</p><h1>{auditor.name}</h1><div className="auditor-detail-meta"><span className="auditor-type-label">{auditorTypeLabels[auditor.type]}</span><span className={`auditor-status ${auditorStatusTone(auditor.status)}`}>{auditorStatusLabels[auditor.status]}</span>{auditor.position && <span className="auditor-detail-context">{auditor.position}</span>}{companyName && <span className="auditor-detail-context">{companyName}</span>}</div></div>{canWrite && <div className="auditor-detail-actions"><button type="button" className="button secondary" onClick={onEdit}>Editar</button>{auditor.status !== 'INACTIVE' && <button type="button" className="button danger" onClick={() => void deactivate()} disabled={busy}>Desactivar</button>}</div>}</header>
    {notice && <div className="notice success" role="status">{notice}</div>}
    {error && !competencyForm && <div className="notice error" role="alert">{error}</div>}
    <div className="auditor-detail-layout">
      <section className="panel auditor-profile-panel"><div className="auditor-detail-section-heading"><div><span className="detail-label">PERFIL PROFESIONAL</span><h2>Contacto y experiencia</h2></div></div><div className="auditor-contact-grid"><AuditorField icon="@" label="Correo electrónico" value={auditor.email} /><AuditorField icon="☎" label="Teléfono" value={auditor.phone ?? 'No registrado'} /><AuditorField icon="▦" label="Organización" value={auditor.organization ?? 'Independiente'} /></div><div className="auditor-longform-grid"><AuditorTextBlock label="Experiencia" value={auditor.experience} fallback="No hay experiencia registrada." /><AuditorTextBlock label="Observaciones" value={auditor.observations} fallback="No hay observaciones registradas." /></div></section>
      <section className="panel auditor-competencies-panel"><div className="auditor-detail-section-heading"><div><span className="detail-label">COMPETENCIAS</span><div className="auditor-competencies-title"><h2>Áreas de conocimiento</h2><span className="auditor-competency-total" aria-label={`${competencies.length} ${competencies.length === 1 ? 'competencia' : 'competencias'}`}><strong>{competencies.length}</strong><span>{competencies.length === 1 ? 'competencia' : 'competencias'}</span></span></div><p>{competencies.length === 0 ? 'Registra normas, especialidades o dominios para identificar rápidamente dónde puede aportar este auditor.' : 'Nivel de dominio y evidencia disponible para cada competencia.'}</p></div>{canWrite && auditor.status !== 'INACTIVE' && <button type="button" className="button primary small-button" onClick={openNewCompetency}>+ Añadir competencia</button>}</div>{competencies.length > 0 ? <div className="auditor-competency-list">{competencies.map((competency) => <article className="auditor-competency-row" key={competency.id}><div className="auditor-competency-main"><div><strong>{competency.name}</strong>{competency.evidence ? <p>{competency.evidence}</p> : <p className="auditor-competency-no-evidence">Sin evidencia descrita.</p>}</div><span className="auditor-level-badge" aria-label={`Nivel ${competency.level} de 5`}>{competency.level}/5</span></div>{(competency.documents ?? []).length > 0 && <div className="auditor-competency-documents"><span className="auditor-competency-documents-heading">Documentos de soporte</span>{(competency.documents ?? []).map((document) => <div className="auditor-competency-document" key={document.id}><a href={apiUrl(`/auditors/${auditor.id}/competencies/${competency.id}/documents/${document.id}`)} download={document.filename}>{document.filename}</a><span>{formatDocumentSize(document.size)}</span>{canWrite && auditor.status !== 'INACTIVE' && <button type="button" className="text-button danger" onClick={() => void removeDocument(competency, document)} disabled={deletingDocumentId === document.id}>{deletingDocumentId === document.id ? 'Retirando…' : 'Retirar'}</button>}</div>)}</div>}{canWrite && auditor.status !== 'INACTIVE' && <div className="auditor-competency-actions"><button type="button" className="text-button" onClick={() => openEditCompetency(competency)}>Editar</button><button type="button" className="text-button danger" onClick={() => void removeCompetency(competency)} disabled={busy}>Eliminar</button></div>}</article>)}</div> : <div className="auditor-competencies-empty" role="status"><span className="auditor-competencies-empty-icon" aria-hidden="true">✦</span><div><strong>Aún no hay competencias</strong><p>Agrega la primera norma, especialidad o área de conocimiento para completar esta ficha.</p></div>{canWrite && auditor.status !== 'INACTIVE' && <button type="button" className="button secondary small-button" onClick={openNewCompetency}>Añadir competencia</button>}</div>}</section>
    </div>
    {competencyForm && <AuditorCompetencyForm draft={competencyForm} editing={Boolean(editingCompetency)} saving={saving} error={error} existingDocuments={editingCompetency?.documents ?? []} pendingFiles={pendingFiles} onPendingFilesChange={setPendingFiles} auditorId={auditor.id} competencyId={editingCompetency?.id} onDeleteDocument={(document) => { if (editingCompetency) void removeDocument(editingCompetency, document) }} deletingDocumentId={deletingDocumentId} onChange={(field, value) => setCompetencyForm((current) => current ? { ...current, [field]: value } : current)} onSubmit={saveCompetency} onClose={() => { if (!saving) setCompetencyForm(null) }} />}
  </div>
}

function AuditorField({ icon, label, value }: { icon: string; label: string; value: string }) {
  return <div className="auditor-profile-field"><span className="auditor-profile-icon" aria-hidden="true">{icon}</span><div><span>{label}</span><strong>{value}</strong></div></div>
}

function AuditorTextBlock({ label, value, fallback }: { label: string; value: string | null; fallback: string }) {
  return <article className="auditor-longform-block"><span className="detail-label">{label}</span><p>{value?.trim() || fallback}</p></article>
}
