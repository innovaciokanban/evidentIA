import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { api, ApiError, apiUrl } from '../../api'
import type { AuditReport, AuditReportEditable, AuditReportSnapshot } from '../../types'
import { askConfirm } from '../ui/useConfirm'
import { formatAuditPlannedPeriod } from './quality.model'

const emptyEditable: AuditReportEditable = { executiveSummary: '', conclusions: '', recommendations: '' }
const statusLabels = { DRAFT: 'Borrador', IN_REVIEW: 'En revisión', APPROVED: 'Aprobado' } as const
const reportStages: Array<AuditReport['status']> = ['DRAFT', 'IN_REVIEW', 'APPROVED']
const findingStatusLabels: Record<string, string> = { OPEN: 'Abierto', IN_PROGRESS: 'En curso', RESOLVED: 'Resuelto', VERIFIED: 'Verificado' }
const findingTypeLabels: Record<string, string> = { NONCONFORMITY: 'No conformidad', OBSERVATION: 'Observación', OPPORTUNITY: 'Oportunidad' }
const outcomeLabels: Record<string, string> = { EFFECTIVE: 'Eficaz', PARTIALLY_EFFECTIVE: 'Parcialmente eficaz', INEFFECTIVE: 'No eficaz', PENDING: 'Pendiente' }
const checklistResultLabels: Record<string, string> = { PENDING: 'Pendiente', CONFORM: 'Conforme', NON_CONFORM: 'No conforme', OPPORTUNITY: 'Oportunidad de mejora', OBSERVATION: 'Observación', NOT_APPLICABLE: 'No aplica' }
const planStatusLabels: Record<string, string> = { DRAFT: 'Borrador', READY: 'Listo para aprobación', APPROVED: 'Aprobado', FINALIZADO: 'Finalizado', CANCELLED: 'Cancelado' }
const activityStatusLabels: Record<string, string> = { PLANNED: 'Planificada', IN_PROGRESS: 'En curso', COMPLETED: 'Completada', CANCELLED: 'Cancelada' }
const actionStatusLabels: Record<string, string> = { OPEN: 'Abierta', IN_PROGRESS: 'En curso', COMPLETED: 'Completada', CANCELLED: 'Cancelada' }
const severityLabels: Record<string, string> = { LOW: 'Baja', MEDIUM: 'Media', HIGH: 'Alta', CRITICAL: 'Crítica' }

const formatDate = (value: string | null | undefined): string => value ? new Intl.DateTimeFormat('es-CO', { dateStyle: 'medium' }).format(new Date(value)) : '—'
const formatDateTime = (value: string): string => new Intl.DateTimeFormat('es-CO', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
const formatBytes = (value: number): string => value < 1024 * 1024 ? `${Math.max(1, Math.round(value / 1024))} KB` : `${(value / (1024 * 1024)).toFixed(1)} MB`

type ReportResponse = { report: AuditReport | null; currentSourceFingerprint: string }

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback
}

function reportSnapshotForValidity(report: AuditReport): AuditReportSnapshot | null {
  if (report.status === 'APPROVED') return report.versions.find((version) => version.id === report.approvedVersionId)?.snapshot ?? null
  return report.draftSnapshot
}

export function AuditReportPanel({ auditId, companyName, canWrite, onError, onNotice, onOpenFinding, onOpenTicket }: { auditId: string; companyName?: string; canWrite: boolean; onError: (message: string) => void; onNotice: (message: string) => void; onOpenFinding?: (findingId: string) => void; onOpenTicket?: (ticketId: string) => void }) {
  const [report, setReport] = useState<AuditReport | null>(null)
  const [currentFingerprint, setCurrentFingerprint] = useState('')
  const [editable, setEditable] = useState<AuditReportEditable>(emptyEditable)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [returning, setReturning] = useState(false)
  const [returnJustification, setReturnJustification] = useState('')

  const loadReport = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const result = await api<ReportResponse>(`/audits/${auditId}/report`)
      setReport(result.report)
      setCurrentFingerprint(result.currentSourceFingerprint)
      setEditable(result.report?.draftSnapshot.editable ?? emptyEditable)
    } catch (requestError) {
      const message = errorMessage(requestError, 'No se pudo cargar el informe de auditoría.')
      setError(message)
      onError(message)
    } finally {
      setLoading(false)
    }
  }, [auditId, onError])

  useEffect(() => {
    const timer = window.setTimeout(() => { void loadReport() }, 0)
    return () => window.clearTimeout(timer)
  }, [loadReport])

  async function generateDraft() {
    setBusy(true)
    setError('')
    try {
      const result = await api<{ report: AuditReport }>(`/audits/${auditId}/report/draft`, { method: 'POST', body: JSON.stringify({}) })
      setReport(result.report)
      setEditable(result.report.draftSnapshot.editable)
      await loadReport()
      onNotice('Borrador de informe generado desde el expediente oficial.')
    } catch (requestError) {
      setError(errorMessage(requestError, 'No se pudo generar el borrador.'))
    } finally {
      setBusy(false)
    }
  }

  async function saveDraft(event?: FormEvent) {
    event?.preventDefault()
    setBusy(true)
    setError('')
    try {
      const result = await api<{ report: AuditReport }>(`/audits/${auditId}/report`, { method: 'PATCH', body: JSON.stringify(editable) })
      setReport(result.report)
      setEditable(result.report.draftSnapshot.editable)
      onNotice('Cambios del borrador guardados.')
    } catch (requestError) {
      setError(errorMessage(requestError, 'No se pudo guardar el borrador.'))
    } finally {
      setBusy(false)
    }
  }

  async function submitForReview() {
    setBusy(true)
    setError('')
    try {
      const result = await api<{ report: AuditReport }>(`/audits/${auditId}/report/submit`, { method: 'POST', body: JSON.stringify({}) })
      setReport(result.report)
      onNotice('El informe fue enviado a revisión.')
    } catch (requestError) {
      setError(errorMessage(requestError, 'No se pudo enviar el informe a revisión.'))
    } finally {
      setBusy(false)
    }
  }

  async function returnToDraft(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const result = await api<{ report: AuditReport }>(`/audits/${auditId}/report/return-to-draft`, { method: 'POST', body: JSON.stringify({ justification: returnJustification }) })
      setReport(result.report)
      setReturning(false)
      setReturnJustification('')
      onNotice('El informe volvió a borrador con la justificación registrada.')
    } catch (requestError) {
      setError(errorMessage(requestError, 'No se pudo devolver el informe a borrador.'))
    } finally {
      setBusy(false)
    }
  }

  async function approve() {
    const confirmed = await askConfirm({ title: 'Aprobar informe', message: 'Se generará una versión oficial inmutable y su PDF.', confirmLabel: 'Aprobar' })
    if (!confirmed) return
    setBusy(true)
    setError('')
    try {
      const result = await api<{ report: AuditReport }>(`/audits/${auditId}/report/approve`, { method: 'POST', body: JSON.stringify({}) })
      setReport(result.report)
      onNotice('Informe aprobado y PDF oficial almacenado.')
    } catch (requestError) {
      setError(errorMessage(requestError, 'No se pudo aprobar el informe.'))
    } finally {
      setBusy(false)
    }
  }

  async function downloadPdf(versionId: string, filename: string) {
    setBusy(true)
    setError('')
    try {
      const response = await fetch(apiUrl(`/audits/${auditId}/report/versions/${versionId}/pdf`), { credentials: 'include' })
      if (!response.ok) {
        const body = await response.json().catch(() => ({})) as { error?: string }
        throw new ApiError(body.error ?? 'No se pudo descargar el PDF oficial.', response.status)
      }
      const objectUrl = URL.createObjectURL(await response.blob())
      const link = document.createElement('a')
      link.href = objectUrl
      link.download = filename
      document.body.appendChild(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(objectUrl)
    } catch (requestError) {
      setError(errorMessage(requestError, 'No se pudo descargar el PDF oficial.'))
    } finally {
      setBusy(false)
    }
  }

  if (loading) return <div className="panel audit-report-loading" role="status"><span className="loader" />Cargando informe de auditoría…</div>
  if (error && !report) return <section className="panel audit-report-panel"><div className="form-error page-alert" role="alert"><span>{error}</span><button type="button" className="button secondary small-button" onClick={() => void loadReport()}>Reintentar</button></div></section>

  const snapshot = report ? reportSnapshotForValidity(report) : null
  const isCurrent = Boolean(snapshot && currentFingerprint && snapshot.sourceFingerprint === currentFingerprint)
  const editableReport = report?.status === 'DRAFT' && canWrite
  const official = snapshot?.official
  const displayedEditable = report?.status === 'APPROVED' ? snapshot?.editable ?? editable : editable
  const reportStageIndex = report ? reportStages.indexOf(report.status) : 0
  const allChecklistItems = official?.checklists.flatMap((checklist) => checklist.items) ?? []
  const countResult = (result: string) => allChecklistItems.filter((item) => item.result === result).length
  const conformCount = official?.results.conform ?? countResult('CONFORM')
  const nonConformCount = official?.results.nonConform ?? countResult('NON_CONFORM')
  const opportunityCount = official?.results.opportunity ?? countResult('OPPORTUNITY')
  const observationCount = official?.results.observation ?? countResult('OBSERVATION')
  const notApplicableCount = official?.results.checklistNotApplicable ?? countResult('NOT_APPLICABLE')
  const scoredCount = official?.results.checklistScored ?? conformCount + nonConformCount + opportunityCount + observationCount
  const pendingCount = Math.max(0, (official?.results.checklistTotal ?? 0) - conformCount - nonConformCount - opportunityCount - observationCount - notApplicableCount)
  const checklistPercent = official?.results.evaluationProgressPercent ?? (official && official.results.checklistTotal > 0 ? Math.round((official.results.checklistEvaluated / official.results.checklistTotal) * 100) : 0)
  const conformityPercent = official?.results.conformityPercent ?? (scoredCount > 0 ? Math.round((conformCount / scoredCount) * 100) : 0)
  const findingsResolvedPercent = official && official.results.findingsTotal > 0 ? Math.round(((official.results.findingsTotal - official.results.findingsOpen) / official.results.findingsTotal) * 100) : 0
  const reportTextComplete = Boolean(editable.executiveSummary.trim() && editable.conclusions.trim() && editable.recommendations.trim())
  const activityCount = official?.plan?.activities.length ?? 0
  const distribution = [
    { key: 'CONFORM', label: 'Conforme', count: conformCount, tone: 'conform' },
    { key: 'NON_CONFORM', label: 'No conforme', count: nonConformCount, tone: 'nonconform' },
    { key: 'OPPORTUNITY', label: 'Oportunidad', count: opportunityCount, tone: 'opportunity' },
    { key: 'OBSERVATION', label: 'Observación', count: observationCount, tone: 'observation' },
    { key: 'NOT_APPLICABLE', label: 'No aplica', count: notApplicableCount, tone: 'notapplicable' },
    { key: 'PENDING', label: 'Pendiente', count: pendingCount, tone: 'pending' },
  ]
  const distributionTotal = Math.max(official?.results.checklistTotal ?? 0, distribution.reduce((total, item) => total + item.count, 0))
  const distributionColors: Record<string, string> = { conform: '#16a34a', nonconform: '#dc2626', opportunity: '#7c3aed', observation: '#2563eb', notapplicable: '#64748b', pending: '#cbd5e1' }
  let distributionOffset = 0
  const distributionGradient = distribution.map((item) => {
    const start = distributionOffset
    const end = distributionTotal > 0 ? start + (item.count / distributionTotal) * 100 : start
    distributionOffset = end
    return `${distributionColors[item.tone]} ${start}% ${end}%`
  }).join(', ')
  const findingCode = (id: string) => `H-${id.slice(-6).toUpperCase()}`

  return (
    <div className="audit-report-panel-wrap">
      <section className="panel audit-report-panel">
        <header className="audit-report-hero">
          <div className="audit-report-hero-copy">
            <div className="audit-report-kicker"><span className="audit-report-kicker-mark" aria-hidden="true">/</span><span>Expediente ejecutivo</span><span className="audit-report-kicker-rule" aria-hidden="true" /></div>
            <h2>Informe de auditoría</h2>
            <p className="audit-report-hero-description">Una lectura ejecutiva del alcance, la evidencia y las decisiones que quedan documentadas en este ciclo de auditoría.</p>
            {official && <div className="audit-report-identity-grid">
              <div><span>Código</span><strong>{official.identification.code}</strong></div>
              <div><span>Empresa</span><strong>{companyName ?? 'Empresa actual'}</strong></div>
              <div><span>Periodo</span><strong>{formatAuditPlannedPeriod(official.dates.plannedDate, official.dates.plannedEndDate ?? null, formatDate)}</strong></div>
              <div><span>Plan</span><strong>{planStatusLabels[official.plan?.status ?? ''] ?? 'Sin plan'}</strong></div>
            </div>}
          </div>
          {report && <div className="audit-report-hero-state"><span className="audit-report-hero-state-label">Estado del informe</span><span className={`audit-report-status ${report.status.toLowerCase()}`}>{statusLabels[report.status]}</span><span className={`audit-report-validity ${isCurrent ? 'current' : 'stale'}`}><i aria-hidden="true" />{isCurrent ? 'Snapshot vigente' : 'Requiere sincronización'}</span></div>}
        </header>
        <nav className="audit-report-route" aria-label="Estado del informe">
          {reportStages.map((stage, index) => <div className={`audit-report-route-step${index < reportStageIndex ? ' complete' : index === reportStageIndex ? ' current' : ''}`} key={stage}><span aria-hidden="true">{index < reportStageIndex ? '✓' : index + 1}</span><strong>{statusLabels[stage]}</strong>{index < reportStages.length - 1 && <i aria-hidden="true" />}</div>)}
        </nav>

        {error && <div className="form-error page-alert" role="alert"><span>{error}</span><button type="button" className="icon-button" aria-label="Cerrar error" onClick={() => setError('')}>×</button></div>}

        {!report ? (
          <div className="audit-report-empty">
            <div className="audit-report-empty-mark" aria-hidden="true">✦</div>
            <div><h3>Aún no hay un informe preparado</h3><p>Genera un borrador para consolidar resultados, hallazgos y evidencias de esta auditoría.</p></div>
            {canWrite ? <button type="button" className="button primary" onClick={() => void generateDraft()} disabled={busy}>{busy ? 'Generando…' : 'Generar borrador'}</button> : <span className="muted">No tienes permisos para preparar el informe.</span>}
          </div>
        ) : (
          <>
            {!isCurrent && <div className="audit-report-stale" role="status"><strong>El informe necesita actualización.</strong><span>El expediente oficial cambió desde que se generó este snapshot. Regenera el borrador antes de enviarlo o aprobarlo.</span>{report.status !== 'APPROVED' && canWrite && <button type="button" className="text-button" onClick={() => void generateDraft()} disabled={busy}>Actualizar desde el expediente</button>}</div>}
            <div className="audit-report-toolbar">
              <span className="muted">Última actualización: {formatDateTime(report.updatedAt)}</span>
              <div className="audit-report-actions">
                {report.status !== 'APPROVED' && canWrite && <button type="button" className="button secondary small-button" onClick={() => void generateDraft()} disabled={busy}>Sincronizar expediente</button>}
                {report.status === 'DRAFT' && canWrite && <button type="button" className="button primary small-button" onClick={() => void submitForReview()} disabled={busy || !isCurrent}>{busy ? 'Enviando…' : 'Enviar a revisión'}</button>}
                {report.status === 'IN_REVIEW' && canWrite && <><button type="button" className="button secondary small-button" onClick={() => setReturning((current) => !current)} disabled={busy}>Devolver a borrador</button><button type="button" className="button primary small-button" onClick={() => void approve()} disabled={busy || !isCurrent}>{busy ? 'Aprobando…' : 'Aprobar informe'}</button></>}
              </div>
            </div>
            <section className="audit-report-requirements" aria-label="Requisitos y preparación del informe">
              <div><p className="detail-label">PREPARACIÓN</p><h3>Estado del documento</h3></div>
              <ul><li className={isCurrent ? 'done' : 'pending'}><span aria-hidden="true">{isCurrent ? '✓' : '!'}</span><div><strong>Snapshot vigente</strong><small>{isCurrent ? 'El informe refleja el expediente oficial actual.' : 'Sincroniza el informe antes de continuar.'}</small></div></li><li className={reportTextComplete ? 'done' : 'pending'}><span aria-hidden="true">{reportTextComplete ? '✓' : '!'}</span><div><strong>Redacción completa</strong><small>{reportTextComplete ? 'Resumen, conclusiones y recomendaciones registrados.' : 'Completa las tres secciones de redacción.'}</small></div></li><li className={report.status === 'APPROVED' ? 'done' : 'pending'}><span aria-hidden="true">{report.status === 'APPROVED' ? '✓' : '○'}</span><div><strong>Versión oficial</strong><small>{report.status === 'APPROVED' ? 'PDF inmutable disponible en el historial.' : 'Se crea al aprobar el informe.'}</small></div></li></ul>
            </section>
            {returning && <form className="audit-report-return" onSubmit={returnToDraft}><label>Motivo de devolución<textarea value={returnJustification} onChange={(event) => setReturnJustification(event.target.value)} minLength={3} maxLength={5000} required rows={3} placeholder="Explica qué debe corregirse antes de volver a revisar el informe." /></label><div><button type="button" className="button secondary small-button" onClick={() => setReturning(false)}>Cancelar</button><button type="submit" className="button primary small-button" disabled={busy}>{busy ? 'Guardando…' : 'Confirmar devolución'}</button></div></form>}

             {official && <>
                <section className="audit-report-summary-block" aria-labelledby="audit-report-summary-title">
                  <div className="audit-report-section-heading audit-report-summary-heading"><div><p className="detail-label">LECTURA RÁPIDA</p><h3 id="audit-report-summary-title">Resumen ejecutivo</h3></div><span>Datos del snapshot oficial</span></div>
                  <div className="audit-report-results" aria-label="Resultados consolidados">
                    <div className="is-progress"><span>Preguntas evaluadas</span><strong>{official.results.checklistEvaluated}<small> / {official.results.checklistTotal}</small></strong><em>{checklistPercent}% de avance</em></div>
                    <div className="is-activity"><span>Actividades</span><strong>{activityCount}</strong><em>En el plan de auditoría</em></div>
                    <div className="is-conform"><span>Conformes</span><strong>{conformCount}</strong><em>Resultado favorable</em></div>
                    <div className="is-nonconform"><span>No conformes</span><strong>{nonConformCount}</strong><em>Requieren tratamiento</em></div>
                    <div className="is-opportunity"><span>Oportunidades</span><strong>{opportunityCount}</strong><em>Mejora identificada</em></div>
                    <div className="is-observation"><span>Observaciones</span><strong>{observationCount}</strong><em>Seguimiento profesional</em></div>
                    <div className="is-findings"><span>Hallazgos abiertos</span><strong>{official.results.findingsOpen}<small> / {official.results.findingsTotal}</small></strong><em>{findingsResolvedPercent}% resueltos</em></div>
                  </div>
                </section>
                <section className="audit-report-analytics" aria-label="Análisis de resultados">
                  <div className="audit-report-distribution">
                    <div className="audit-report-section-heading"><div><p className="detail-label">DISTRIBUCIÓN</p><h3>Resultados de las preguntas</h3></div><span>{distributionTotal} respuestas registradas</span></div>
                    <div className="audit-report-donut-layout">
                      <div className="audit-report-donut" role="img" aria-label={`Distribución del checklist: ${conformCount} conformes, ${nonConformCount} no conformes, ${opportunityCount} oportunidades, ${observationCount} observaciones, ${notApplicableCount} no aplica y ${pendingCount} pendientes.`} style={{ background: distributionTotal > 0 ? `conic-gradient(${distributionGradient})` : 'var(--bg-hover)' }}><div><strong>{checklistPercent}%</strong><span>evaluado</span></div></div>
                      <div className="audit-report-distribution-legend">{distribution.map((item) => { const percent = distributionTotal > 0 ? Math.round((item.count / distributionTotal) * 100) : 0; return <div key={item.key}><span className={`audit-report-result-dot ${item.tone}`} aria-hidden="true" /><span>{item.label}</span><strong>{item.count}</strong><small>{percent}%</small></div> })}</div>
                    </div>
                    <p className="audit-report-legend-note">Pendiente completa el total del checklist. No aplica conserva el contexto de evaluación y queda excluido del porcentaje de conformidad.</p>
                  </div>
                  <div className="audit-report-measures">
                    <div className="audit-report-section-heading"><div><p className="detail-label">INDICADORES</p><h3>Dos lecturas distintas</h3></div></div>
                    <div className="audit-report-measure-card evaluation"><div><span>Avance de evaluación</span><strong>{checklistPercent}%</strong></div><span className="audit-report-chart-track" role="progressbar" aria-label={`Avance de evaluación ${checklistPercent}%`} aria-valuenow={checklistPercent} aria-valuemin={0} aria-valuemax={100}><i className="checklist" style={{ width: `${checklistPercent}%` }} /></span><small>Preguntas con resultado distinto de Pendiente / total. Incluye No aplica.</small></div>
                    <div className="audit-report-measure-card conformity"><div><span>Porcentaje de conformidad</span><strong>{conformityPercent}%</strong></div><span className="audit-report-chart-track" role="progressbar" aria-label={`Porcentaje de conformidad ${conformityPercent}%`} aria-valuenow={conformityPercent} aria-valuemin={0} aria-valuemax={100}><i className="conform" style={{ width: `${conformityPercent}%` }} /></span><small>Conformes / respuestas calificables ({scoredCount}). No aplica queda excluido.</small></div>
                    <div className="audit-report-measure-foot"><span>Hallazgos resueltos</span><strong>{findingsResolvedPercent}%</strong><small>{official.results.findingsTotal - official.results.findingsOpen} de {official.results.findingsTotal}</small></div>
                  </div>
                </section>
                <p className="audit-report-formula-note"><strong>Cómo leerlo:</strong> el avance indica cuánto del checklist fue respondido; la conformidad mide únicamente las respuestas calificables. {notApplicableCount > 0 ? `${notApplicableCount} pregunta(s) No aplica se excluyen de la conformidad.` : 'Las preguntas No aplica se excluyen de la conformidad.'}</p>
                {official.plan && <section className="audit-report-activity-results" aria-label="Resultados por actividad y proceso">
                  <div className="audit-report-section-heading"><div><p className="detail-label">EJECUCIÓN DEL PLAN</p><h3>Resultados por actividad y proceso</h3><p className="audit-report-section-description">Abre una actividad para revisar sus preguntas, criterios y observaciones de ejecución.</p></div><span>{official.plan.activities.length} actividades</span></div>
                  <div className="audit-report-activity-list">
                    {official.plan.activities.map((activity, index) => {
                      const title = 'title' in activity ? activity.title : [activity.typeLabel, activity.description].filter(Boolean).join(' · ')
                      const items = activity.checklistItems ?? []
                      return <details className={`audit-report-activity-card status-${activity.status.toLowerCase()}`} key={activity.id} open={index === 0}>
                        <summary><span className="audit-report-activity-toggle" aria-hidden="true">⌄</span><div className="audit-report-activity-summary"><span className="audit-report-activity-status">{activityStatusLabels[activity.status] ?? activity.status}</span><h4>{title || 'Actividad de agenda'}</h4><span className="audit-report-activity-process">{activity.process ? `${activity.process.code ?? 'Sin código'} · ${activity.process.name}` : 'Actividad general'}</span></div><div className="audit-report-activity-count"><strong>{items.length}</strong><span>{items.length === 1 ? 'pregunta' : 'preguntas'}</span></div></summary>
                        <div className="audit-report-activity-body">
                          {items.length === 0 ? <p className="audit-report-activity-empty"><span aria-hidden="true">—</span>Sin preguntas vinculadas. No se genera una calificación artificial para esta actividad.</p> : <div className="audit-report-question-list">{items.map((item) => <article key={item.id} className={`audit-report-question is-${item.result.toLowerCase()}`}><div className="audit-report-question-head"><strong>{item.description}</strong><span>{checklistResultLabels[item.result] ?? item.result}</span></div><dl><div><dt>Criterio</dt><dd>{item.criteria || 'Sin criterio registrado'}</dd></div><div><dt>Observaciones de ejecución</dt><dd>{item.observations?.trim() || 'Sin observaciones registradas'}</dd></div></dl></article>)}</div>}
                        </div>
                      </details>
                    })}
                  </div>
                </section>}
              <section className="audit-report-section audit-report-findings"><div className="audit-report-section-heading"><div><p className="detail-label">TRAZABILIDAD</p><h3>Hallazgos y tratamiento</h3><p className="audit-report-section-description">Cada hallazgo conserva el vínculo con su pregunta, acciones correctivas, tickets y verificación de eficacia.</p></div><span>{official.findings.length} registrados</span></div>{official.findings.length === 0 ? <div className="audit-report-empty-inline"><span aria-hidden="true">✓</span><div><strong>Sin hallazgos registrados</strong><p>El expediente no contiene desviaciones u oportunidades que requieran tratamiento.</p></div></div> : <div className="audit-report-finding-list">{official.findings.map((finding) => { const efficacy = finding.efficacyEvaluations[finding.efficacyEvaluations.length - 1]; return <article key={finding.id} className={`audit-report-finding-card severity-${finding.severity.toLowerCase()}`}>
                <header className="audit-report-finding-card-header"><div className="audit-report-finding-identity"><span className="audit-report-finding-code">{findingCode(finding.id)}</span><span className="audit-report-finding-type">{findingTypeLabels[finding.type] ?? finding.type}</span><h4>{finding.title}</h4></div>{onOpenFinding && <button type="button" className="button secondary small-button" onClick={() => onOpenFinding(finding.id)}>Abrir expediente</button>}</header>
                <p className="audit-report-finding-description">{finding.description}</p>
                {finding.checklistItem && <p className="audit-report-finding-question"><span>Pregunta vinculada</span>{finding.checklistItem.description}</p>}
                <div className="audit-report-finding-meta"><span className={`finding-status-${finding.status.toLowerCase()}`}>{findingStatusLabels[finding.status] ?? finding.status}</span><span>{severityLabels[finding.severity] ?? finding.severity}</span><span>{finding.responsible?.name ?? 'Sin responsable'}</span><span>Vence {formatDate(finding.dueDate)}</span></div>
                <div className="audit-report-treatment-grid"><section><div className="audit-report-treatment-heading"><span>Acciones correctivas</span><strong>{finding.actions.length}</strong></div>{finding.actions.length === 0 ? <p className="audit-report-treatment-empty">Sin acciones registradas.</p> : <div className="audit-report-treatment-list">{finding.actions.map((action) => <div className="audit-report-treatment-item" key={action.id}><div><strong>{action.title}</strong><span>{actionStatusLabels[action.status] ?? action.status} · {action.progressPercent}%</span></div>{action.ticket ? <button type="button" className="audit-report-ticket-link" onClick={() => onOpenTicket?.(action.ticket!.id)} disabled={!onOpenTicket}>{action.ticket.title} · {action.ticket.status}</button> : <small>Sin ticket relacionado</small>}</div>)}</div>}</section><section><div className="audit-report-treatment-heading"><span>Eficacia</span><strong>{efficacy ? outcomeLabels[efficacy.outcome] ?? efficacy.outcome : 'Pendiente'}</strong></div>{efficacy ? <p className="audit-report-treatment-copy">{efficacy.conclusion?.trim() || 'Evaluación registrada sin conclusión escrita.'}</p> : <p className="audit-report-treatment-empty">No hay una verificación de eficacia registrada.</p>}</section></div>
              </article> })}</div>}</section>

              <div className="audit-report-official-grid">
                <section className="audit-report-section"><div className="audit-report-section-heading"><div><p className="detail-label">SÍNTESIS DEL AUDITOR</p><h3>Lectura oficial del expediente</h3></div><span>{official.findings.length} hallazgos</span></div><dl className="audit-report-facts"><div><dt>Alcance</dt><dd>{official.scope}</dd></div><div><dt>Criterios</dt><dd>{official.criteria}</dd></div><div><dt>Fechas</dt><dd>{formatDate(official.dates.startDate)} · planificada {formatAuditPlannedPeriod(official.dates.plannedDate, official.dates.plannedEndDate ?? null, formatDate)}</dd></div></dl></section>
                <section className="audit-report-section"><div className="audit-report-section-heading"><div><p className="detail-label">DOCUMENTACIÓN</p><h3>Fuentes consolidadas</h3></div></div><div className="audit-report-source-list"><span>{official.checklists.length} checklist</span><span>{official.evidences.length + official.evidenceFiles.length} evidencias</span><span>{official.processes.length} procesos</span><span>{official.procedures.length} procedimientos</span></div></section>
              </div>

              {report.status === 'APPROVED' ? <section className="audit-report-conclusions-readonly" aria-label="Conclusiones del informe aprobado"><div className="audit-report-section-heading"><div><p className="detail-label">REDACCIÓN OFICIAL</p><h3>Conclusiones del informe</h3></div><span className="audit-report-locked">Versión protegida</span></div><div className="audit-report-conclusions-grid"><article><span>Resumen ejecutivo</span><p>{displayedEditable.executiveSummary.trim() || 'No se registró un resumen ejecutivo en la versión aprobada.'}</p></article><article><span>Conclusiones</span><p>{displayedEditable.conclusions.trim() || 'No se registraron conclusiones en la versión aprobada.'}</p></article><article><span>Recomendaciones</span><p>{displayedEditable.recommendations.trim() || 'No se registraron recomendaciones en la versión aprobada.'}</p></article></div></section> : <form className="audit-report-editor" onSubmit={saveDraft}>
                <div className="audit-report-section-heading"><div><p className="detail-label">REDACCIÓN</p><h3>Conclusiones del informe</h3></div></div>
                <label>Resumen ejecutivo<textarea value={editable.executiveSummary} onChange={(event) => setEditable((current) => ({ ...current, executiveSummary: event.target.value }))} disabled={!editableReport} maxLength={20000} rows={5} placeholder="Resume el propósito, alcance y resultado global de la auditoría." /></label>
                <div className="audit-report-editor-grid"><label>Conclusiones<textarea value={editable.conclusions} onChange={(event) => setEditable((current) => ({ ...current, conclusions: event.target.value }))} disabled={!editableReport} maxLength={20000} rows={6} placeholder="Explica qué concluye el equipo auditor frente a los criterios." /></label><label>Recomendaciones<textarea value={editable.recommendations} onChange={(event) => setEditable((current) => ({ ...current, recommendations: event.target.value }))} disabled={!editableReport} maxLength={20000} rows={6} placeholder="Registra las recomendaciones formales para la organización." /></label></div>
                {editableReport && <div className="audit-report-savebar"><span className="muted">Guarda el borrador antes de enviarlo a revisión.</span><button type="submit" className="button secondary small-button" disabled={busy}>{busy ? 'Guardando…' : 'Guardar borrador'}</button></div>}
              </form>}
            </>}
          </>
        )}
      </section>

      {report && report.versions.length > 0 && <section className="panel audit-report-versions"><div className="audit-report-section-heading"><div><p className="detail-label">HISTORIAL DOCUMENTAL</p><h3>Versiones aprobadas</h3><p className="audit-report-section-description">Cada versión es inmutable y conserva el PDF oficial que se almacenó al aprobar.</p></div><span>{report.versions.length} {report.versions.length === 1 ? 'versión' : 'versiones'}</span></div><div className="audit-report-version-list">{report.versions.map((version) => <article key={version.id}><div className="audit-report-version-main"><span className="audit-report-version-mark" aria-hidden="true">PDF</span><div><div className="audit-report-version-title"><strong>Versión {version.version}</strong><span className="audit-report-version-state">Oficial</span></div><span>Aprobada {formatDateTime(version.approvedAt)} por {version.approvedBy?.name ?? 'Administrador'}</span><small>{formatBytes(version.pdfEvidenceFile?.size ?? 0)} · Hash {version.snapshotHash.slice(0, 16)}…</small></div></div>{version.pdfEvidenceFile ? <button type="button" className="button secondary small-button" onClick={() => void downloadPdf(version.id, version.pdfEvidenceFile?.filename ?? `informe-v${version.version}.pdf`)} disabled={busy}><span aria-hidden="true">↓</span>{busy ? 'Preparando…' : 'Descargar PDF'}</button> : <span className="audit-report-version-unavailable">PDF no disponible</span>}</article>)}</div></section>}
    </div>
  )
}
