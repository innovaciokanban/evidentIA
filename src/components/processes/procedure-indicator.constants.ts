export const procedureIndicatorUnitOptions = [
  'Porcentaje',
  'Número/Cantidad',
  'Razón/Proporción',
  'Minutos',
  'Horas',
  'Días',
  'Semanas',
  'Meses',
  'Moneda',
  'Kilogramos',
  'Litros',
] as const

export const procedureIndicatorOtherUnit = 'Otro'

export const procedureIndicatorRatioUnits = new Set(['Porcentaje', 'Razón/Proporción'])

export const isProcedureIndicatorKnownUnit = (unit: string) => procedureIndicatorUnitOptions.includes(unit as typeof procedureIndicatorUnitOptions[number])
