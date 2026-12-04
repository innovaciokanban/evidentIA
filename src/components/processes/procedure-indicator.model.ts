import type { ProcedureIndicator } from '../../types'
import type { KpiIndicatorDraft } from './KpiForm'
import { kpiMissingFields, type KpiUser } from './process-kpi.model'
import { isProcedureIndicatorKnownUnit, procedureIndicatorOtherUnit, procedureIndicatorRatioUnits } from './procedure-indicator.constants'

export type ProcedureIndicatorDraft = KpiIndicatorDraft & {
  numerator: string
  denominator: string
  unitCustom: string
}

export type ProcedureIndicatorEntry = {
  key: string
  id?: string
  draft: ProcedureIndicatorDraft
}

export const emptyProcedureIndicatorDraft: ProcedureIndicatorDraft = {
  name: '',
  description: '',
  frequency: '',
  target: '',
  formula: '',
  dataSource: '',
  unit: '',
  reportResponsibleId: '',
  monitorResponsibleId: '',
  greenThreshold: '',
  yellowThreshold: '',
  redThreshold: '',
  baselineValue: '',
  measurementMethod: '',
  deadline: '',
  numerator: '',
  denominator: '',
  unitCustom: '',
}

export const procedureIndicatorDisplayUnitOf = (draft: Pick<ProcedureIndicatorDraft, 'unit' | 'unitCustom'>) => draft.unit === procedureIndicatorOtherUnit ? draft.unitCustom : draft.unit

export const procedureIndicatorFormulaOf = (draft: Pick<ProcedureIndicatorDraft, 'unit' | 'unitCustom' | 'numerator' | 'denominator' | 'formula'>) => {
  const numerator = draft.numerator.trim()
  const denominator = draft.denominator.trim()
  if (!numerator) return draft.formula.trim()
  if (!denominator) return numerator
  return draft.unit === 'Porcentaje' ? `(${numerator} / ${denominator}) × 100` : `${numerator} / ${denominator}`
}

export const procedureIndicatorEntryFromIndicator = (indicator: ProcedureIndicator): ProcedureIndicatorEntry => ({
  key: indicator.id,
  id: indicator.id,
  draft: {
    name: indicator.name,
    description: indicator.description,
    frequency: indicator.frequency,
    target: indicator.target,
    formula: indicator.formula,
    dataSource: indicator.dataSource,
    unit: isProcedureIndicatorKnownUnit(indicator.unit) ? indicator.unit : procedureIndicatorOtherUnit,
    reportResponsibleId: indicator.reportResponsible?.id ?? '',
    monitorResponsibleId: indicator.monitorResponsible?.id ?? '',
    greenThreshold: indicator.greenThreshold ?? '',
    yellowThreshold: indicator.yellowThreshold ?? '',
    redThreshold: indicator.redThreshold ?? '',
    baselineValue: indicator.baselineValue ?? '',
    measurementMethod: indicator.measurementMethod ?? '',
    deadline: indicator.deadline ? indicator.deadline.slice(0, 10) : '',
    numerator: indicator.numerator ?? '',
    denominator: indicator.denominator ?? '',
    unitCustom: indicator.unitCustom ?? (isProcedureIndicatorKnownUnit(indicator.unit) ? '' : indicator.unit),
  },
})

export function procedureIndicatorPayloadOf(draft: ProcedureIndicatorDraft) {
  const text = (value: string) => value.trim() || null
  return {
    name: draft.name.trim(),
    description: draft.description.trim(),
    frequency: draft.frequency.trim(),
    target: draft.target.trim(),
    formula: procedureIndicatorFormulaOf(draft),
    dataSource: draft.dataSource.trim(),
    unit: procedureIndicatorDisplayUnitOf(draft).trim(),
    unitCustom: draft.unit === procedureIndicatorOtherUnit ? draft.unitCustom.trim() || null : null,
    numerator: text(draft.numerator),
    denominator: text(draft.denominator),
    reportResponsibleId: draft.reportResponsibleId || null,
    monitorResponsibleId: draft.monitorResponsibleId || null,
    greenThreshold: text(draft.greenThreshold),
    yellowThreshold: text(draft.yellowThreshold),
    redThreshold: text(draft.redThreshold),
    baselineValue: text(draft.baselineValue),
    measurementMethod: text(draft.measurementMethod),
  }
}

export function procedureIndicatorMissingFields(draft: ProcedureIndicatorDraft, editing = false): string[] {
  const missing = kpiMissingFields(draft).filter((field) => field !== 'fórmula' && field !== 'unidad')
  const displayUnit = procedureIndicatorDisplayUnitOf(draft).trim()
  const generatedFormula = procedureIndicatorFormulaOf(draft)
  if (!displayUnit) missing.push('unidad')
  if (draft.unit === procedureIndicatorOtherUnit && !draft.unitCustom.trim()) missing.push('unidad personalizada')
  if (!draft.numerator.trim() && !editing && !draft.formula.trim()) missing.push('numerador')
  if (procedureIndicatorRatioUnits.has(draft.unit) && draft.numerator.trim() && !draft.denominator.trim()) missing.push('denominador')
  if (!generatedFormula && (editing || draft.numerator.trim())) missing.push('fórmula')
  return missing
}

export type ProcedureIndicatorUser = KpiUser
