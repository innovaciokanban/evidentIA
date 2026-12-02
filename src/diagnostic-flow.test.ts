import { describe, expect, it } from 'vitest'
import { diagnosticFlow, flowStepStatus } from './diagnostic-flow'

describe('navegación del análisis estratégico', () => {
  it('mantiene Objetivos SMART después de Ponderación dentro del mismo flujo', () => {
    expect(diagnosticFlow.map((step) => step.key)).toEqual(['diagnostico', 'dofa', 'checky', 'ponderacion', 'objetivos'])
    expect(diagnosticFlow.map((step) => step.label)).toEqual(['Análisis estratégico', 'Matriz DOFA', 'Checky', 'Ponderación', 'Objetivos SMART'])
  })

  it('distingue el paso activo del cumplimiento sin usar la visita como avance', () => {
    expect(flowStepStatus(true, false)).toBe('current')
    expect(flowStepStatus(true, true)).toBe('current')
    expect(flowStepStatus(false, true)).toBe('done')
    expect(flowStepStatus(false, false)).toBe('pending')
  })
})
