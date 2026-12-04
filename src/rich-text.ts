const allowedTags = new Set(['BR', 'DIV', 'EM', 'I', 'LI', 'OL', 'P', 'SPAN', 'STRONG', 'U', 'UL'])
const allowedAlignments = new Set(['left', 'center', 'right', 'justify'])

const sanitizeStyle = (value: string) => value
  .split(';')
  .map((declaration) => declaration.trim().split(':'))
  .filter(([property, setting]) => property?.trim().toLowerCase() === 'text-align' && setting && allowedAlignments.has(setting.trim().toLowerCase()))
  .map(([property, setting]) => `${property.trim().toLowerCase()}: ${setting.trim().toLowerCase()}`)
  .join('; ')

export function sanitizeRichTextHtml(value: string): string {
  if (typeof document === 'undefined') return value
  const container = document.createElement('div')
  container.innerHTML = value
  container.querySelectorAll('script, style, iframe, object, embed, link, meta, img, svg, math').forEach((element) => element.remove())
  container.querySelectorAll('*').forEach((element) => {
    if (!allowedTags.has(element.tagName)) {
      element.replaceWith(...Array.from(element.childNodes))
      return
    }
    Array.from(element.attributes).forEach((attribute) => {
      if (attribute.name.toLowerCase() === 'style') {
        const style = sanitizeStyle(attribute.value)
        if (style) element.setAttribute('style', style)
        else element.removeAttribute('style')
      } else {
        element.removeAttribute(attribute.name)
      }
    })
  })
  return container.innerHTML
}

export function richTextToPlainText(value: string): string {
  if (typeof document === 'undefined') return value.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
  const parsed = document.createElement('div')
  parsed.innerHTML = sanitizeRichTextHtml(value)
  return (parsed.textContent ?? '').replace(/\s+/g, ' ').trim()
}
