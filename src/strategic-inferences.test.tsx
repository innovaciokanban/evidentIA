import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { AiFindingCard } from './App'
import type { AIFinding } from './types'

const finding: AIFinding = {
  finding: 'La organización puede convertir su equipo comprometido en una ventaja sostenible si documenta el proceso completo y establece responsables claros para cada etapa.',
  basis: 'INFERENCE',
  evidenceIds: ['factor-strength-1', 'factor-threat-1'],
  evidence: [
    { type: 'STRENGTH', description: 'Equipo comprometido y con experiencia en la operación diaria.' },
    { type: 'THREAT', description: 'Cambios regulatorios que pueden afectar la continuidad del servicio.' },
  ],
  interpretation: 'Checky interpreta que la capacidad interna debe conectarse con una respuesta preventiva frente al entorno.',
}

describe('tarjetas de inferencias estratégicas', () => {
  it('muestra los tres bloques completos, numeración y factores DOFA enlazables', () => {
    const markup = renderToStaticMarkup(<AiFindingCard entry={finding} index={2} />)

    expect(markup).toContain('03')
    expect(markup).toContain('Conclusión principal')
    expect(markup).toContain(finding.finding)
    expect(markup).toContain('Factores DOFA relacionados')
    expect(markup).toContain('Equipo comprometido y con experiencia en la operación diaria.')
    expect(markup).toContain('Cambios regulatorios que pueden afectar la continuidad del servicio.')
    expect(markup).toContain('Interpretación de Checky')
    expect(markup).toContain(finding.interpretation)
    expect(markup).toContain('class="checky-evidence-chip factor strength"')
    expect(markup).toContain('class="checky-evidence-chip factor threat"')
    expect(markup).not.toContain('Ver completo')
    expect(markup).not.toContain('…')
  })
})
