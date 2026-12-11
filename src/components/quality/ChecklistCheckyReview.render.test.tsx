import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ChecklistCheckyModal, type ChecklistCheckyReviewProps } from './ChecklistCheckyReview'

const proposal = {
  id: 'proposal-1',
  question: '¿Se verifica el control definido para la actividad?',
  expectedEvidence: 'Registro firmado de la verificación.',
  sourceId: 'process-1',
  sourceType: 'PROCESS',
  source: 'COM-01 · Compras',
  dimension: 'COMPLIANCE',
  selected: true,
} as const

const props: ChecklistCheckyReviewProps = {
  context: {
    activityId: 'activity-1',
    activityTitle: 'Revisión de proveedores',
    activityStatus: 'IN_PROGRESS',
    processLabel: 'Otro · Gestión de proveedores externos',
    mode: 'checky',
    dimension: '',
    createdItemIds: [],
    linkedItemIds: [],
  },
  auditTitle: 'Auditoría interna',
  proposals: [proposal],
  visibleProposalCards: [{ proposal, context: { process: 'Otro · Gestión de proveedores externos', processType: null, procedure: null, source: proposal.source, sourceTypeLabel: 'Proceso' } }],
  aiGenerating: false,
  aiError: '',
  aiMissingInformation: [],
  busy: false,
  aiProcessFilter: 'ALL',
  aiDimensionFilter: 'ALL',
  aiExpandedProposalIds: new Set(),
  selectedAIProposalCount: 1,
  allVisibleAIProposalsSelected: true,
  contextualChecklistItemsCount: 0,
  onDimensionChange: () => {},
  onGenerate: () => {},
  onProcessFilterChange: () => {},
  onDimensionFilterChange: () => {},
  onSetVisibleSelection: () => {},
  onUpdateProposal: () => {},
  onToggleProposalDetails: () => {},
  onDiscardProposal: () => {},
  onSave: () => {},
}

describe('ChecklistCheckyModal', () => {
  it('keeps activity, custom process and review fields in the modal', () => {
    const markup = renderToStaticMarkup(<ChecklistCheckyModal {...props} context={props.context!} onClose={() => {}} />)

    expect(markup).toContain('Preguntas para la actividad')
    expect(markup).toContain('Revisión de proveedores')
    expect(markup).toContain('Otro · Gestión de proveedores externos')
    expect(markup).toContain('Dimensión para Checky')
    expect(markup).toContain('Incluir propuesta')
    expect(markup).toContain('Checklist oficial')
    expect(markup).toContain('Guardar seleccionadas')
    expect(markup).toContain('has-results')
  })

  it('shows an informative Checky loading state without fake progress', () => {
    const markup = renderToStaticMarkup(<ChecklistCheckyModal {...props} context={props.context!} proposals={[]} visibleProposalCards={[]} aiGenerating onClose={() => {}} />)

    expect(markup).toContain('is-configuring')
    expect(markup).toContain('Checky está preparando las preguntas')
    expect(markup).not.toMatch(/\d+%/)
  })
})
