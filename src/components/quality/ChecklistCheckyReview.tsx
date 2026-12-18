import checkyImage from '../../assets/Aprobado por checky.png'
import {
  auditChecklistAIDimensionLabels,
  type AuditChecklistAIDimension,
  type AuditChecklistAIProposal,
  type AuditChecklistAIProposalContext,
} from './quality.model'

export type ChecklistActivityContext = {
  activityId: string
  activityLabel: string
  activityStatus: 'PLANNED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED'
  processLabel: string | null
  mode: 'manual' | 'checky'
  dimension: AuditChecklistAIDimension | ''
  createdItemIds: string[]
  linkedItemIds: string[]
  activityTitle?: string
}

type ProposalCard = { proposal: AuditChecklistAIProposal; context: AuditChecklistAIProposalContext }

export type ChecklistCheckyReviewProps = {
  context?: ChecklistActivityContext
  auditTitle: string
  proposals: AuditChecklistAIProposal[]
  visibleProposalCards: ProposalCard[]
  aiGenerating: boolean
  aiError: string
  aiMissingInformation: string[]
  busy: boolean
  aiProcessFilter: 'ALL' | 'STRATEGIC' | 'MISSIONAL' | 'SUPPORT'
  aiDimensionFilter: AuditChecklistAIProposal['dimension'] | 'ALL'
  aiExpandedProposalIds: Set<string>
  selectedAIProposalCount: number
  allVisibleAIProposalsSelected: boolean
  contextualChecklistItemsCount: number
  linkPending?: boolean
  autoLink?: boolean
  onDimensionChange: (dimension: AuditChecklistAIDimension | '') => void
  onGenerate: () => void
  onProcessFilterChange: (filter: ChecklistCheckyReviewProps['aiProcessFilter']) => void
  onDimensionFilterChange: (dimension: ChecklistCheckyReviewProps['aiDimensionFilter']) => void
  onSetVisibleSelection: (selected: boolean) => void
  onUpdateProposal: (id: string, changes: Partial<AuditChecklistAIProposal>) => void
  onToggleProposalDetails: (id: string) => void
  onDiscardProposal: (id: string) => void
  onSave: () => void
  onLinkAccepted?: () => void
  onClose?: () => void
}

export function ChecklistCheckyReview({ context, auditTitle, proposals, visibleProposalCards, aiGenerating, aiError, aiMissingInformation, busy, aiProcessFilter, aiDimensionFilter, aiExpandedProposalIds, selectedAIProposalCount, allVisibleAIProposalsSelected, contextualChecklistItemsCount, linkPending = false, autoLink = false, onDimensionChange, onGenerate, onProcessFilterChange, onDimensionFilterChange, onSetVisibleSelection, onUpdateProposal, onToggleProposalDetails, onDiscardProposal, onSave, onLinkAccepted, onClose }: ChecklistCheckyReviewProps) {
  const pendingIds = context?.createdItemIds.filter((itemId) => !context.linkedItemIds.includes(itemId)) ?? []

  return (
    <>
      {context && <section className="quality-checklist-activity-context" aria-label="Contexto de actividad">
        <div className="quality-checklist-context-copy">
          <div className="quality-checklist-context-heading"><p className="detail-label">CONTEXTO DE ACTIVIDAD</p><h3>Preguntas solicitadas a Checky</h3></div>
          <div className="quality-checklist-context-facts"><span><small>Actividad</small><strong>{context.activityLabel ?? context.activityTitle}</strong></span><span><small>Proceso vinculado</small><strong>{context.processLabel ?? 'Actividad general'}</strong></span></div>
          <div className="quality-checklist-context-generator">
            <label htmlFor={autoLink ? 'audit-plan-checky-dimension' : 'quality-checklist-context-dimension'}>Dimensión para Checky <span className="field-optional">Opcional</span>
              <select id={autoLink ? 'audit-plan-checky-dimension' : 'quality-checklist-context-dimension'} value={context.dimension} onChange={(event) => onDimensionChange(event.target.value as AuditChecklistAIDimension | '')} disabled={busy || aiGenerating || proposals.length > 0 || context.activityStatus !== 'IN_PROGRESS'}>
                <option value="">Todas las dimensiones</option>
                {(Object.entries(auditChecklistAIDimensionLabels) as Array<[AuditChecklistAIDimension, string]>).map(([dimension, label]) => <option key={dimension} value={dimension}>{label}</option>)}
              </select>
            </label>
            <button type="button" className="button secondary small-button" onClick={onGenerate} disabled={busy || aiGenerating || context.activityStatus !== 'IN_PROGRESS'} aria-busy={aiGenerating}>{aiGenerating ? 'Preparando sugerencias…' : 'Solicitar preguntas a Checky'}</button>
          </div>
          {aiGenerating && <div className="quality-checky-loading" role="status" aria-live="polite"><div className="quality-checky-loading-avatar"><img src={checkyImage} alt="Checky" /></div><div><strong>Checky está preparando las preguntas</strong><p>Analizando el contexto de la actividad y sus fuentes. Puedes esperar aquí; tus avances se conservarán.</p></div><span className="quality-checky-loading-dots" aria-hidden="true"><i /><i /><i /></span></div>}
          <div className="quality-checklist-context-notes"><span>Dimensión enviada: <strong>{context.dimension ? auditChecklistAIDimensionLabels[context.dimension] : 'Todas las dimensiones'}</strong></span>{contextualChecklistItemsCount > 0 && <span>{contextualChecklistItemsCount} pregunta(s) creada(s) en el checklist oficial.</span>}{contextualChecklistItemsCount === 0 && <span>Revisa y acepta las propuestas; no se incorporarán hasta que las guardes explícitamente.</span>}</div>
        </div>
        {!autoLink && <div className="quality-checklist-activity-actions">
          {pendingIds.length > 0 && context.activityStatus === 'IN_PROGRESS' && !busy && <button type="button" className="button secondary small-button" onClick={onLinkAccepted} disabled={busy}>Vincular preguntas aceptadas</button>}
          {context.createdItemIds.length > 0 && pendingIds.length === 0 && <span className="quality-checklist-activity-linked">Preguntas vinculadas a la actividad</span>}
          <button type="button" className="text-button" onClick={onClose}>Volver a la actividad</button>
        </div>}
      </section>}
      {aiError && <p className="form-error" role="alert">{aiError}</p>}
      {aiMissingInformation.length > 0 && <div className="quality-attention-note" role="status"><strong>Documentación incompleta:</strong> {aiMissingInformation.join(' ')}</div>}
      {proposals.length > 0 && (
        <section className="quality-ai-review" aria-labelledby={autoLink ? 'audit-plan-checky-review-title' : 'quality-ai-review-title'}>
          <header className="quality-ai-review-head checky-context-header">
            <div className="quality-ai-avatar-frame checky-context-avatar"><img src={checkyImage} alt="IA-Checky" /></div>
            <div className="quality-ai-review-identity">
              <p className="detail-label">ASISTENCIA CONTEXTUAL · REVISIÓN HUMANA</p>
              <h3 id={autoLink ? 'audit-plan-checky-review-title' : 'quality-ai-review-title'}>IA-Checky</h3>
              <p className="quality-ai-review-role">Tu consultor experto en auditorías y gestión por procesos</p>
              <p className="quality-ai-review-welcome">Preparé estas preguntas para <strong>{auditTitle}</strong>. Revisa cada propuesta y conserva solo las que tengan sentido para tu auditoría.</p>
            </div>
            <div className="quality-ai-review-count" aria-label={`${proposals.length} preguntas generadas`}><strong>{proposals.length}</strong><span>preguntas generadas</span></div>
          </header>
          <div className="quality-ai-review-toolbar">
            <div className="quality-ai-review-filters" aria-label="Filtros de propuestas">
              <label>Proceso<select value={aiProcessFilter} onChange={(event) => onProcessFilterChange(event.target.value as ChecklistCheckyReviewProps['aiProcessFilter'])} disabled={busy}><option value="ALL">Todos los procesos</option><option value="STRATEGIC">Estratégico</option><option value="MISSIONAL">Misional</option><option value="SUPPORT">Apoyo</option></select></label>
              <label>Dimensión<select value={aiDimensionFilter} onChange={(event) => onDimensionFilterChange(event.target.value as ChecklistCheckyReviewProps['aiDimensionFilter'])} disabled={busy}><option value="ALL">Todas las dimensiones</option>{(Object.keys(auditChecklistAIDimensionLabels) as AuditChecklistAIProposal['dimension'][]).map((dimension) => <option key={dimension} value={dimension}>{auditChecklistAIDimensionLabels[dimension]}</option>)}</select></label>
            </div>
            <div className="quality-ai-review-selection-cluster" aria-label="Acciones de selección">
              <div className="quality-ai-review-selection" aria-live="polite"><strong>{selectedAIProposalCount} de {proposals.length}</strong> seleccionadas<span>{visibleProposalCards.length} visibles</span></div>
              <div className="quality-ai-review-bulk-actions"><button type="button" className="text-button" onClick={() => onSetVisibleSelection(true)} disabled={busy || visibleProposalCards.length === 0 || allVisibleAIProposalsSelected}>Seleccionar visibles</button><button type="button" className="text-button" onClick={() => onSetVisibleSelection(false)} disabled={busy || visibleProposalCards.length === 0 || !visibleProposalCards.some(({ proposal }) => proposal.selected)}>Desmarcar visibles</button></div>
            </div>
          </div>
          <div className="quality-ai-review-savebar">
             <p className="quality-ai-review-save-note">Las preguntas seleccionadas se incorporarán al Checklist oficial de esta auditoría.</p>
             <button type="button" className="button primary" onClick={onSave} disabled={busy || aiGenerating || (!linkPending && selectedAIProposalCount === 0)} aria-busy={busy}>{busy ? 'Guardando…' : linkPending ? 'Reintentar vínculo' : <>Guardar seleccionadas <span aria-hidden="true">→</span></>}</button>
          </div>
          {visibleProposalCards.length === 0 ? <div className="quality-ai-review-empty" role="status"><span aria-hidden="true">⌕</span><strong>No hay propuestas con estos filtros</strong><p>Prueba otra combinación de proceso o dimensión. Tus ediciones y selecciones se conservan.</p></div> : (
            <div className="quality-ai-proposal-grid">{visibleProposalCards.map(({ proposal, context: proposalContext }, index) => {
              const expanded = aiExpandedProposalIds.has(proposal.id)
              return <article key={proposal.id} className={`quality-ai-proposal-card${proposal.selected ? ' is-selected' : ''}`}>
                <div className="quality-ai-proposal-card-top"><label className="quality-ai-proposal-select"><input type="checkbox" checked={proposal.selected} onChange={(event) => onUpdateProposal(proposal.id, { selected: event.target.checked })} disabled={busy} /><span>Incluir propuesta</span></label><span className={`quality-ai-dimension quality-ai-dimension-${proposal.dimension.toLowerCase()}`}>{auditChecklistAIDimensionLabels[proposal.dimension]}</span><button type="button" className="text-button danger" onClick={() => onDiscardProposal(proposal.id)} disabled={busy}>Descartar</button></div>
                <div className="quality-ai-question-field"><span className="quality-ai-card-kicker">Pregunta {index + 1}</span><textarea aria-label={`Pregunta propuesta ${index + 1}`} value={proposal.question} onChange={(event) => onUpdateProposal(proposal.id, { question: event.target.value })} rows={3} maxLength={2000} disabled={busy} /></div>
                <div className="quality-ai-proposal-context"><div><span>Proceso</span><strong>{proposalContext.process ?? 'No identificado en la fuente'}</strong></div><div><span>{proposalContext.procedure ? 'Procedimiento' : 'Origen documental'}</span><strong>{proposalContext.procedure ?? `${proposalContext.sourceTypeLabel} · ${proposalContext.source}`}</strong></div></div>
                <button type="button" className="quality-ai-details-toggle" aria-expanded={expanded} aria-controls={`quality-ai-details-${proposal.id}`} onClick={() => onToggleProposalDetails(proposal.id)}><span>{expanded ? 'Ocultar evidencia y fuente' : 'Ver evidencia y fuente'}</span><span aria-hidden="true">{expanded ? '−' : '+'}</span></button>
                {expanded && <div id={`quality-ai-details-${proposal.id}`} className="quality-ai-proposal-details"><label>Evidencia esperada<textarea value={proposal.expectedEvidence} onChange={(event) => onUpdateProposal(proposal.id, { expectedEvidence: event.target.value })} rows={3} maxLength={1600} disabled={busy} /></label><label>Fuente documental<input value={proposal.source} onChange={(event) => onUpdateProposal(proposal.id, { source: event.target.value })} maxLength={240} disabled={busy} /></label></div>}
              </article>
            })}</div>
          )}
        </section>
      )}
    </>
  )
}

export function ChecklistCheckyModal(props: ChecklistCheckyReviewProps & { context: ChecklistActivityContext }) {
  return <div className="drawer-backdrop centered-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) props.onClose?.() }}>
    <section className={`drawer centered-modal company-modal audit-checky-modal ${props.proposals.length > 0 ? 'has-results' : 'is-configuring'}`} role="dialog" aria-modal="true" aria-labelledby="audit-checky-modal-title">
      <header className="company-modal-header"><div className="company-modal-icon audit-checky-modal-icon">✦</div><div className="company-modal-title"><p className="eyebrow">REVISIÓN CONTEXTUAL</p><h2 id="audit-checky-modal-title">Preguntas para la actividad</h2><p className="company-modal-subtitle">Genera, revisa y vincula preguntas al checklist oficial sin salir de la ejecución.</p></div><button type="button" className="icon-button" aria-label="Cerrar" onClick={props.onClose}>×</button></header>
      <div className="audit-checky-modal-body"><ChecklistCheckyReview {...props} autoLink /></div>
    </section>
  </div>
}
