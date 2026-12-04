import { describe, expect, it } from 'vitest'
import { richTextToPlainText, sanitizeRichTextHtml } from './rich-text.js'
import { companyCreateSchema } from './validation.js'

describe('rich text sanitization', () => {
  it('keeps the supported formatting and safe alignment styles', () => {
    expect(sanitizeRichTextHtml('<p style="text-align: justify; color: red"><strong>Empresa</strong><br><em>ágil</em></p>'))
      .toBe('<p style="text-align: justify"><strong>Empresa</strong><br><em>ágil</em></p>')
  })

  it('removes executable content and unsupported attributes', () => {
    expect(sanitizeRichTextHtml('<p onclick="alert(1)">Seguro</p><script>alert(2)</script><a href="javascript:alert(3)">enlace</a>'))
      .toBe('<p>Seguro</p>enlace')
  })

  it('converts formatted content to text without exposing markup', () => {
    expect(richTextToPlainText('<p>Primera línea</p><p><strong>Segunda</strong></p>')).toBe('Primera línea Segunda')
  })

  it('sanitizes company descriptions before persistence', () => {
    const result = companyCreateSchema.safeParse({
      name: 'Acme',
      identification: '900123',
      industry: 'Servicios',
      description: '<p onclick="alert(1)">Empresa <strong>segura</strong></p>',
    })

    expect(result.success).toBe(true)
    if (result.success) expect(result.data.description).toBe('<p>Empresa <strong>segura</strong></p>')
  })
})
