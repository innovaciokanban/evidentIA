import { useState, type ReactNode } from 'react'
import type {
  Audit,
  AuditChecklistItem,
  AuditEvidence,
  AuditEvidenceFile,
  AuditFinding,
} from '../../types'
import { checklistItemContext, checklistResultLabels, findingSeverityLabels, findingStatusLabels, findingTypeLabels } from './quality.model'

const resourceLabels = {
  checklistItems: 'Checklist',
  evidences: 'Evidencias URL',
  evidenceFiles: 'Archivos PDF',
  findings: 'Hallazgos',
} as const

type ResourceKey = keyof typeof resourceLabels
type ResourceIds = Record<ResourceKey, string[]>
type ResourceItem = { id: string; label: string; detail?: string }

const resourceTabMeta: Record<ResourceKey, { icon: string; description: string }> = {
  checklistItems: { icon: '✓', description: 'Preguntas oficiales y contexto de evaluación' },
  evidences: { icon: '↗', description: 'Enlaces registrados como evidencia' },
  evidenceFiles: { icon: 'PDF', description: 'Archivos documentales de la auditoría' },
  findings: { icon: '!', description: 'Hallazgos y su trazabilidad' },
}

const formatExecutionDate = (value: string | null | undefined): string => value
  ? new Intl.DateTimeFormat('es-CO', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
  : 'Pendiente'

type ResourceLinksPanelProps = {
  audit: Audit
  linkedIds: ResourceIds
  editable: boolean
  findingPickerOpen: boolean
  onToggle: (resource: ResourceKey, id: string) => void
  onOpenChecklistItem: (itemId: string) => void
  onOpenFinding: (findingId: string) => void
  onOpenEvidence: (kind: 'url' | 'pdf', evidenceId: string) => void
}

export function ResourceLinksPanel({ audit, linkedIds, editable, findingPickerOpen, onToggle, onOpenChecklistItem, onOpenFinding, onOpenEvidence }: ResourceLinksPanelProps) {
  const [activeResource, setActiveResource] = useState<ResourceKey>('checklistItems')
  const [search, setSearch] = useState('')
  const [expandedIds, setExpandedIds] = useState<string[]>([])
  const checklistItems = (audit.checklists ?? []).flatMap((checklist) => checklist.items)
  const checklistItemById = new Map(checklistItems.map((item) => [item.id, item]))
  const evidenceById = new Map((audit.evidences ?? []).map((evidence) => [evidence.id, evidence]))
  const evidenceFileById = new Map((audit.evidenceFiles ?? []).map((file) => [file.id, file]))
  const missingLinkedChecklistItems = linkedIds.checklistItems.filter((id) => !checklistItemById.has(id))
  const relatedFindings = new Map<string, AuditFinding[]>(checklistItems.map((item) => [item.id, (audit.findings ?? []).filter((finding) => finding.itemId === item.id)]))
  const relatedEvidenceFiles = new Map<string, AuditEvidenceFile[]>(checklistItems.map((item) => [item.id, (audit.evidenceFiles ?? []).filter((file) => file.itemId === item.id)]))
  const groups: Array<{ key: ResourceKey; items: ResourceItem[]; empty: string }> = [
    { key: 'checklistItems', items: checklistItems.map((item: AuditChecklistItem) => ({ id: item.id, label: item.description, detail: item.result })), empty: 'No hay ítems de checklist disponibles.' },
    { key: 'evidences', items: (audit.evidences ?? []).map((evidence: AuditEvidence) => ({ id: evidence.id, label: evidence.name, detail: evidence.url })), empty: 'No hay evidencias URL disponibles.' },
    { key: 'evidenceFiles', items: (audit.evidenceFiles ?? []).map((file: AuditEvidenceFile) => ({ id: file.id, label: file.filename, detail: file.storageState })), empty: 'No hay archivos PDF disponibles.' },
    { key: 'findings', items: (audit.findings ?? []).map((finding: AuditFinding) => ({ id: finding.id, label: finding.title, detail: `${finding.type} · ${finding.status}` })), empty: 'No hay hallazgos disponibles.' },
  ]
  const linkedTotal = Object.values(linkedIds).reduce((total, ids) => total + ids.length, 0)
  const visibleResource = findingPickerOpen ? 'findings' : activeResource
  const activeGroup = groups.find((group) => group.key === visibleResource) ?? groups[0]
  const searchTerm = search.trim().toLowerCase()
  const visibleItems = activeGroup.items.filter((item) => !searchTerm || `${item.label} ${item.detail ?? ''}`.toLowerCase().includes(searchTerm))
  const visibleMissingChecklistItems = visibleResource === 'checklistItems'
    ? missingLinkedChecklistItems.filter((itemId) => !searchTerm || `pregunta no disponible ${itemId}`.includes(searchTerm))
    : []
  const visibleCardIds = [...visibleItems.map((item) => `${visibleResource}:${item.id}`), ...visibleMissingChecklistItems.map((itemId) => `${visibleResource}:${itemId}`)]
  const hasLinkedResources = linkedTotal > 0
  const isExpanded = (id: string) => expandedIds.includes(`${visibleResource}:${id}`)
  const toggleExpanded = (id: string) => {
    const key = `${visibleResource}:${id}`
    setExpandedIds((current) => current.includes(key) ? current.filter((item) => item !== key) : [...current, key])
  }
  const expandAll = () => setExpandedIds((current) => [...new Set([...current, ...visibleCardIds])])
  const collapseAll = () => setExpandedIds((current) => current.filter((id) => !visibleCardIds.includes(id)))

  function resourceCard(item: ResourceItem, linked: boolean, details?: ReactNode) {
    const expanded = isExpanded(item.id)
    return (
      <div key={item.id} className={`audit-plan-resource-card${linked ? ' is-linked' : ''}${expanded ? ' is-expanded' : ''}`}>
        <div className="audit-plan-resource-card-header">
          <label className="audit-plan-resource-card-select">
            <input className="audit-plan-resource-checkbox" type="checkbox" checked={linked} disabled={!editable} onChange={() => onToggle(visibleResource, item.id)} />
          </label>
          <button type="button" className="audit-plan-resource-card-toggle" onClick={() => toggleExpanded(item.id)} aria-expanded={expanded}>
            <span className="audit-plan-resource-copy"><strong>{item.label}</strong>{item.detail && <small>{item.detail}</small>}</span>
            <span className={`audit-plan-resource-linked-badge${linked ? '' : ' is-unlinked'}`}>{linked ? 'Vinculado' : 'No vinculado'}</span>
            <span className="audit-plan-resource-chevron" aria-hidden="true">{expanded ? '⌃' : '⌄'}</span>
          </button>
        </div>
        {expanded && details}
      </div>
    )
  }

  return (
    <div className="audit-plan-resource-links">
      <div className="audit-plan-resource-heading"><div><strong>Recursos vinculados</strong><span>{linkedTotal} {linkedTotal === 1 ? 'recurso' : 'recursos'} · Los vínculos no modifican el recurso original.</span></div>{editable && <small>Selecciona o deselecciona para guardar</small>}</div>
      {!hasLinkedResources && <div className="audit-plan-resource-empty-banner"><span className="audit-plan-resource-empty-icon" aria-hidden="true">i</span><div><strong>Ningún recurso vinculado</strong><span>Selecciona recursos de la categoría correspondiente para asociarlos a esta actividad.</span></div></div>}
      <div className="audit-plan-resource-tabs" role="tablist" aria-label="Categorías de recursos">
        {groups.map((group) => <button key={group.key} id={`audit-plan-resource-tab-${group.key}`} type="button" role="tab" aria-selected={visibleResource === group.key} aria-controls={`audit-plan-resource-panel-${group.key}`} className={`audit-plan-resource-tab${visibleResource === group.key ? ' is-active' : ''}`} onClick={() => setActiveResource(group.key)}><span className={`audit-plan-resource-tab-icon is-${group.key}`} aria-hidden="true">{resourceTabMeta[group.key].icon}</span><span>{resourceLabels[group.key]}</span><strong>{linkedIds[group.key].length}</strong></button>)}
      </div>
      <section id={`audit-plan-resource-panel-${visibleResource}`} className="audit-plan-resource-panel" role="tabpanel" aria-labelledby={`audit-plan-resource-tab-${visibleResource}`}>
        <div className="audit-plan-resource-panel-heading"><div><h3>{resourceLabels[visibleResource]}</h3><span>{resourceTabMeta[visibleResource].description}</span></div><div className="audit-plan-resource-panel-actions"><button type="button" className="text-button" onClick={expandAll} disabled={visibleCardIds.length === 0}>Expandir todo</button><button type="button" className="text-button" onClick={collapseAll} disabled={visibleCardIds.length === 0}>Contraer todo</button></div></div>
        <label className="audit-plan-resource-search"><span aria-hidden="true">⌕</span><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder={`Buscar en ${resourceLabels[visibleResource].toLowerCase()}…`} aria-label={`Buscar en ${resourceLabels[visibleResource]}`} /></label>
        <div id={visibleResource === 'findings' ? 'audit-plan-findings-selector' : visibleResource === 'evidences' ? 'audit-plan-evidence-selector' : undefined} className={`audit-plan-resource-list${visibleResource === 'findings' && findingPickerOpen ? ' is-focused' : ''}`}>
          {activeGroup.items.length === 0 && visibleMissingChecklistItems.length === 0 ? <div className="audit-plan-resource-list-empty"><strong>{activeGroup.empty}</strong><span>No hay recursos de este tipo disponibles para vincular en la auditoría.</span></div> : visibleItems.length === 0 && visibleMissingChecklistItems.length === 0 ? <div className="audit-plan-resource-list-empty"><strong>No encontramos recursos</strong><span>Prueba con otro término de búsqueda.</span></div> : (
            <>
              {visibleItems.map((item) => {
                const linked = linkedIds[visibleResource].includes(item.id)
                if (visibleResource === 'checklistItems') {
                  const checklistItem = checklistItemById.get(item.id)
                  const context = checklistItem ? checklistItemContext(checklistItem.criteria ?? '') : null
                  const findings = relatedFindings.get(item.id) ?? []
                  const evidenceFiles = relatedEvidenceFiles.get(item.id) ?? []
                  return resourceCard(item, linked && Boolean(checklistItem), checklistItem && isExpanded(item.id) ? <div className="audit-plan-checklist-context"><div className="audit-plan-checklist-context-copy"><span>Pregunta oficial · {checklistItem.result ? checklistResultLabels[checklistItem.result] : 'Sin evaluar'}</span><p><strong>Criterio</strong>{checklistItem.criteria || 'No disponible en la respuesta actual.'}</p><p><strong>Observaciones</strong>{checklistItem.observations || 'Sin observaciones registradas.'}</p><p><strong>Origen</strong>{context?.origin ?? 'No disponible'} · <strong>Fuente</strong>{context?.source ?? 'No especificada'} · <strong>Dimensión</strong>{context?.dimension ?? 'No especificada'}</p>{(evidenceFiles.length > 0 || findings.length > 0) && <p><strong>Relaciones</strong>{evidenceFiles.length > 0 ? ` ${evidenceFiles.length} evidencia(s) PDF` : ''}{evidenceFiles.length > 0 && findings.length > 0 ? ' · ' : ''}{findings.length > 0 ? ` ${findings.length} hallazgo(s)` : ''}</p>}{evidenceFiles.length > 0 && <ul className="audit-plan-checklist-context-list">{evidenceFiles.map((file) => <li key={file.id}>{file.filename} · {file.storageState}</li>)}</ul>}{findings.length > 0 && <ul className="audit-plan-checklist-context-list">{findings.map((finding) => <li key={finding.id}>{finding.title} · {finding.status}</li>)}</ul>}</div><button type="button" className="button secondary small-button" onClick={() => onOpenChecklistItem(item.id)}>Abrir en checklist</button></div> : undefined)
                }
                if (visibleResource === 'findings') {
                  const finding = (audit.findings ?? []).find((candidate) => candidate.id === item.id)
                  const evidenceCount = finding ? (audit.evidences ?? []).filter((evidence) => evidence.findingId === finding.id).length + (audit.evidenceFiles ?? []).filter((file) => file.findingId === finding.id).length : 0
                  const actionCount = finding?.actions?.length ?? 0
                  return resourceCard({ ...item, label: finding?.title ?? item.label, detail: finding ? `${findingTypeLabels[finding.type]} · ${findingSeverityLabels[finding.severity]} · ${findingStatusLabels[finding.status]}` : item.detail }, linked, finding && isExpanded(item.id) ? <div className="audit-plan-finding-context"><p>{finding.description}</p><div className="audit-plan-finding-meta"><span>{finding.process ? `${finding.process.code} · ${finding.process.name}` : 'Sin proceso'}</span><span>{finding.procedure ? `${finding.procedure.code} · ${finding.procedure.name}` : 'Sin procedimiento'}</span>{finding.item && <span>Pregunta: {finding.item.description}</span>}<span>Responsable: {finding.responsible?.name ?? 'Sin asignar'}</span><span>Fecha límite: {finding.dueDate ? formatExecutionDate(finding.dueDate) : 'Sin fecha límite'}</span><span>{evidenceCount} evidencia(s) · {actionCount} acción(es) correctiva(s)</span></div><button type="button" className="button secondary small-button" onClick={() => onOpenFinding(finding.id)}>Abrir hallazgo oficial</button></div> : undefined)
                }
                const evidence = visibleResource === 'evidences' ? evidenceById.get(item.id) : undefined
                const evidenceFile = visibleResource === 'evidenceFiles' ? evidenceFileById.get(item.id) : undefined
                return resourceCard(item, linked, isExpanded(item.id) && (evidence || evidenceFile) ? <div className="audit-plan-evidence-context">{evidence?.description && <p>{evidence.description}</p>}{evidenceFile && <span>{evidenceFile.storageState} · {formatExecutionDate(evidenceFile.createdAt)}</span>}{evidence && <span>Registrada el {formatExecutionDate(evidence.createdAt)}</span>}<button type="button" className="text-button audit-plan-resource-open" onClick={() => onOpenEvidence(visibleResource === 'evidences' ? 'url' : 'pdf', item.id)}>{visibleResource === 'evidences' ? 'Abrir evidencia oficial' : 'Consultar PDF oficial'}</button></div> : undefined)
              })}
              {visibleMissingChecklistItems.map((itemId) => <div key={itemId} className="audit-plan-resource-card is-linked is-unavailable"><div className="audit-plan-resource-card-header"><span className="audit-plan-resource-card-select"><span className="audit-plan-resource-unavailable-icon" aria-hidden="true">!</span></span><span className="audit-plan-resource-copy"><strong>Pregunta no disponible</strong><small>El ítem vinculado ya no está en el checklist oficial. ID: {itemId}</small></span><button type="button" className="text-button" onClick={() => onOpenChecklistItem(itemId)}>Ver mensaje</button></div></div>)}
            </>
          )}
        </div>
      </section>
    </div>
  )
}
