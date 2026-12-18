import { useState, type ReactNode } from 'react'
import type {
  Audit,
  AuditChecklistItem,
  AuditFinding,
} from '../../types'
import { checklistItemContext, checklistResultLabels } from './quality.model'

type ResourceIds = {
  checklistItems: string[]
  findings: string[]
}

type ResourceItem = { id: string; label: string; detail?: string }

type ResourceLinksPanelProps = {
  audit: Audit
  linkedIds: ResourceIds
  editable: boolean
  onToggle: (resource: 'checklistItems', id: string) => void
  onOpenChecklistItem: (itemId: string) => void
}

export function ResourceLinksPanel({ audit, linkedIds, editable, onToggle, onOpenChecklistItem }: ResourceLinksPanelProps) {
  const [search, setSearch] = useState('')
  const [expandedIds, setExpandedIds] = useState<string[]>([])
  const checklistItems = (audit.checklists ?? []).flatMap((checklist) => checklist.items)
  const checklistItemById = new Map(checklistItems.map((item) => [item.id, item]))
  const missingLinkedChecklistItems = linkedIds.checklistItems.filter((id) => !checklistItemById.has(id))
  const relatedFindings = new Map<string, AuditFinding[]>(checklistItems.map((item) => [item.id, (audit.findings ?? []).filter((finding) => finding.itemId === item.id)]))
  const items: ResourceItem[] = checklistItems.map((item: AuditChecklistItem) => ({ id: item.id, label: item.description, detail: item.result }))
  const linkedCount = linkedIds.checklistItems.length
  const searchTerm = search.trim().toLowerCase()
  const visibleItems = items.filter((item) => !searchTerm || `${item.label} ${item.detail ?? ''}`.toLowerCase().includes(searchTerm))
  const visibleMissingChecklistItems = missingLinkedChecklistItems.filter((itemId) => !searchTerm || `pregunta no disponible ${itemId}`.includes(searchTerm))
  const visibleCardIds = [...visibleItems.map((item) => `checklistItems:${item.id}`), ...visibleMissingChecklistItems.map((itemId) => `checklistItems:${itemId}`)]
  const isExpanded = (id: string) => expandedIds.includes(`checklistItems:${id}`)
  const toggleExpanded = (id: string) => {
    const key = `checklistItems:${id}`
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
            <input className="audit-plan-resource-checkbox" type="checkbox" checked={linked} disabled={!editable} onChange={() => onToggle('checklistItems', item.id)} />
          </label>
          <button type="button" className="audit-plan-resource-card-toggle" onClick={() => toggleExpanded(item.id)} aria-expanded={expanded}>
            <span className="audit-plan-resource-copy"><strong>{item.label}</strong>{item.detail && <small>{item.detail}</small>}</span>
            <span className={`audit-plan-resource-linked-badge${linked ? '' : ' is-unlinked'}`}>{linked ? 'Vinculado' : 'No vinculado'}</span>
            <span className="audit-plan-resource-chevron" aria-hidden="true">{expanded ? '▾' : '▸'}</span>
          </button>
        </div>
        {expanded && details}
      </div>
    )
  }

  return (
    <div className="audit-plan-resource-links">
      <div className="audit-plan-resource-heading">
        <div><strong>Checklist</strong><span>{linkedCount} {linkedCount === 1 ? 'pregunta vinculada' : 'preguntas vinculadas'} · Los vínculos no modifican la pregunta original.</span></div>
        {editable && <small>Selecciona o deselecciona para guardar</small>}
      </div>
      {linkedCount === 0 && <div className="audit-plan-resource-empty-banner"><span className="audit-plan-resource-empty-icon" aria-hidden="true">i</span><div><strong>Ninguna pregunta vinculada</strong><span>Selecciona preguntas del checklist para asociarlas a esta actividad.</span></div></div>}
      <section className="audit-plan-resource-panel" aria-label="Checklist">
        <div className="audit-plan-resource-panel-heading"><div><h3>Checklist</h3><span>Preguntas oficiales y contexto de evaluación</span></div><div className="audit-plan-resource-panel-actions"><button type="button" className="text-button" onClick={expandAll} disabled={visibleCardIds.length === 0}>Expandir todo</button><button type="button" className="text-button" onClick={collapseAll} disabled={visibleCardIds.length === 0}>Contraer todo</button></div></div>
        <label className="audit-plan-resource-search"><span aria-hidden="true">⌕</span><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar en checklist…" aria-label="Buscar en checklist" /></label>
        <div className="audit-plan-resource-list">
          {items.length === 0 && visibleMissingChecklistItems.length === 0 ? <div className="audit-plan-resource-list-empty"><strong>No hay ítems de checklist disponibles.</strong><span>No hay preguntas disponibles para vincular en la auditoría.</span></div> : visibleItems.length === 0 && visibleMissingChecklistItems.length === 0 ? <div className="audit-plan-resource-list-empty"><strong>No encontramos recursos</strong><span>Prueba con otro término de búsqueda.</span></div> : (
            <>
              {visibleItems.map((item) => {
                const checklistItem = checklistItemById.get(item.id)
                const linked = linkedIds.checklistItems.includes(item.id) && Boolean(checklistItem)
                const context = checklistItem ? checklistItemContext(checklistItem.criteria ?? '') : null
                const findings = relatedFindings.get(item.id) ?? []
                return resourceCard(item, linked, checklistItem && isExpanded(item.id) ? <div className="audit-plan-checklist-context"><div className="audit-plan-checklist-context-copy"><span>Pregunta oficial · {checklistItem.result ? checklistResultLabels[checklistItem.result] : 'Sin evaluar'}</span><p><strong>Criterio</strong>{checklistItem.criteria || 'No disponible en la respuesta actual.'}</p><p><strong>Observaciones</strong>{checklistItem.observations || 'Sin observaciones registradas.'}</p><p><strong>Origen</strong>{context?.origin ?? 'No disponible'} · <strong>Fuente</strong>{context?.source ?? 'No especificada'} · <strong>Dimensión</strong>{context?.dimension ?? 'No especificada'}</p>{findings.length > 0 && <p><strong>Relaciones</strong> {findings.length} hallazgo(s)</p>}{findings.length > 0 && <ul className="audit-plan-checklist-context-list">{findings.map((finding) => <li key={finding.id}>{finding.title} · {finding.status}</li>)}</ul>}</div><button type="button" className="button secondary small-button" onClick={() => onOpenChecklistItem(item.id)}>Abrir en checklist</button></div> : undefined)
              })}
              {visibleMissingChecklistItems.map((itemId) => <div key={itemId} className="audit-plan-resource-card is-linked is-unavailable"><div className="audit-plan-resource-card-header"><span className="audit-plan-resource-card-select"><span className="audit-plan-resource-unavailable-icon" aria-hidden="true">!</span></span><span className="audit-plan-resource-copy"><strong>Pregunta no disponible</strong><small>El ítem vinculado ya no está en el checklist oficial. ID: {itemId}</small></span><button type="button" className="text-button" onClick={() => onOpenChecklistItem(itemId)}>Ver mensaje</button></div></div>)}
            </>
          )}
        </div>
      </section>
    </div>
  )
}
