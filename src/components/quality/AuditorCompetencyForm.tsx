import { useState, type DragEvent, type FormEvent } from 'react'
import { apiUrl } from '../../api'
import type { AuditorCompetencyDocument } from '../../types'

export type AuditorCompetencyDraft = { name: string; level: string; evidence: string }

type AuditorCompetencyFormProps = {
  draft: AuditorCompetencyDraft
  editing: boolean
  saving: boolean
  error: string
  onChange: (field: keyof AuditorCompetencyDraft, value: string) => void
  onSubmit: (event: FormEvent<HTMLFormElement>, pendingFiles: File[]) => void
  onClose: () => void
  existingDocuments?: AuditorCompetencyDocument[]
  pendingFiles?: File[]
  onPendingFilesChange?: (files: File[]) => void
  auditorId?: string
  competencyId?: string
  onDeleteDocument?: (document: AuditorCompetencyDocument) => void
  deletingDocumentId?: string | null
}

const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024
const documentMimeByExtension: Record<string, string> = { '.pdf': 'application/pdf', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png' }

const formatDocumentSize = (size: number): string => size < 1024 * 1024 ? `${Math.max(1, Math.round(size / 1024))} KB` : `${(size / (1024 * 1024)).toFixed(1)} MB`

export function AuditorCompetencyForm({ draft, editing, saving, error, onChange, onSubmit, onClose, existingDocuments = [], pendingFiles = [], onPendingFilesChange = () => undefined, auditorId, competencyId, onDeleteDocument, deletingDocumentId }: AuditorCompetencyFormProps) {
  const [dragActive, setDragActive] = useState(false)
  const [documentError, setDocumentError] = useState('')

  function addFiles(files: File[]) {
    const invalid = files.find((file) => !documentMimeByExtension[file.name.slice(file.name.lastIndexOf('.')).toLowerCase()] || file.size === 0 || file.size > MAX_DOCUMENT_BYTES)
    if (invalid) {
      setDocumentError(`${invalid.name}: selecciona un PDF, JPG o PNG de máximo 10 MB.`)
      return
    }
    const nextFiles = files.filter((file) => !pendingFiles.some((current) => current.name === file.name && current.size === file.size && current.lastModified === file.lastModified))
    setDocumentError('')
    onPendingFilesChange([...pendingFiles, ...nextFiles])
  }

  function handleDrop(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault()
    setDragActive(false)
    addFiles(Array.from(event.dataTransfer.files))
  }

  const documentBasePath = auditorId && competencyId ? `/auditors/${auditorId}/competencies/${competencyId}/documents` : null

  return <div className="drawer-backdrop centered-backdrop">
    <form className="drawer centered-modal company-modal auditor-competency-modal" onSubmit={(event) => onSubmit(event, pendingFiles)} role="dialog" aria-modal="true" aria-labelledby="auditor-competency-modal-title">
      <header className="company-modal-header"><div className="company-modal-icon auditor-modal-icon">✦</div><div className="company-modal-title"><p className="eyebrow">COMPETENCIA PROFESIONAL</p><h2 id="auditor-competency-modal-title">{editing ? 'Editar competencia' : 'Añadir competencia'}</h2><p className="company-modal-subtitle">Escribe una norma, especialidad o área de conocimiento libremente.</p></div><button type="button" className="icon-button" onClick={onClose} aria-label="Cerrar modal">×</button></header>
      {error && <div className="form-error" role="alert">{error}</div>}
      <div className="auditor-competency-form-body"><label>Competencia *<input value={draft.name} onChange={(event) => onChange('name', event.target.value)} minLength={2} maxLength={160} required placeholder="Ej. ISO 9001, auditoría financiera o riesgos" /></label><label>Nivel de dominio *<select value={draft.level} onChange={(event) => onChange('level', event.target.value)} required>{[1, 2, 3, 4, 5].map((level) => <option value={level} key={level}>{level} · {level === 1 ? 'Inicial' : level === 2 ? 'Básico' : level === 3 ? 'Competente' : level === 4 ? 'Avanzado' : 'Experto'}</option>)}</select></label><label>Evidencia o experiencia<textarea value={draft.evidence} onChange={(event) => onChange('evidence', event.target.value)} maxLength={5000} rows={4} placeholder="Certificación, años de experiencia o referencias relevantes." /></label><section className="auditor-support-documents"><div className="auditor-support-documents-heading"><div><span>Documentos de soporte</span><small>Opcional · PDF, JPG o PNG · máximo 10 MB por archivo</small></div></div><label className={`auditor-support-dropzone${dragActive ? ' is-dragging' : ''}`} onDragEnter={(event) => { event.preventDefault(); setDragActive(true) }} onDragOver={(event) => event.preventDefault()} onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragActive(false) }} onDrop={handleDrop}><input type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" multiple onChange={(event) => { addFiles(Array.from(event.target.files ?? [])); event.currentTarget.value = '' }} /><span className="auditor-support-dropzone-icon" aria-hidden="true">↥</span><strong>Selecciona o arrastra tus archivos aquí</strong><small>Se vincularán a esta competencia al guardar.</small></label>{documentError && <p className="form-error auditor-support-document-error" role="alert">{documentError}</p>}{existingDocuments.length > 0 && <div className="auditor-support-document-list" aria-label="Documentos de soporte guardados">{existingDocuments.map((document) => <div className="auditor-support-document" key={document.id}><span className="auditor-support-document-type" aria-hidden="true">{document.filename.toLowerCase().endsWith('.pdf') ? 'PDF' : 'IMG'}</span><div><strong>{document.filename}</strong><small>{formatDocumentSize(document.size)}</small></div>{documentBasePath && <a className="text-button" href={apiUrl(`${documentBasePath}/${document.id}`)} download={document.filename}>Ver / descargar</a>}{onDeleteDocument && <button type="button" className="text-button danger" onClick={() => onDeleteDocument(document)} disabled={saving || deletingDocumentId === document.id}>{deletingDocumentId === document.id ? 'Retirando…' : 'Retirar'}</button>}</div>)}</div>}{pendingFiles.length > 0 && <div className="auditor-support-document-list" aria-label="Documentos pendientes de guardar">{pendingFiles.map((file) => <div className="auditor-support-document pending" key={`${file.name}-${file.size}-${file.lastModified}`}><span className="auditor-support-document-type" aria-hidden="true">{file.name.toLowerCase().endsWith('.pdf') ? 'PDF' : 'IMG'}</span><div><strong>{file.name}</strong><small>{formatDocumentSize(file.size)} · Pendiente</small></div><button type="button" className="text-button danger" onClick={() => onPendingFilesChange(pendingFiles.filter((current) => current !== file))} disabled={saving}>Retirar</button></div>)}</div>}</section></div>
      <footer className="drawer-actions"><button type="button" className="button secondary" onClick={onClose} disabled={saving}>Cancelar</button><button type="submit" className="button primary" disabled={saving}>{saving ? 'Guardando…' : editing ? 'Guardar cambios' : 'Añadir competencia'}</button></footer>
    </form>
  </div>
}
