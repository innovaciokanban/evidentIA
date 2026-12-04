const allowedTags = new Set(['br', 'div', 'em', 'i', 'li', 'ol', 'p', 'span', 'strong', 'u', 'ul'])
const allowedAlignments = new Set(['left', 'center', 'right', 'justify'])

const sanitizeStyle = (value: string) => value
  .split(';')
  .map((declaration) => declaration.trim().split(':'))
  .filter(([property, setting]) => property?.trim().toLowerCase() === 'text-align' && setting && allowedAlignments.has(setting.trim().toLowerCase()))
  .map(([property, setting]) => `${property.trim().toLowerCase()}: ${setting.trim().toLowerCase()}`)
  .join('; ')

export function sanitizeRichTextHtml(value: string): string {
  return value
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|iframe|object|embed|link|meta|img|svg|math)(?:\s[^>]*)?>[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<\/?(script|style|iframe|object|embed|link|meta|img|svg|math)(?:\s[^>]*)?\/?>/gi, '')
    .replace(/<([^>]+)>/g, (_source, content: string) => {
      const closing = /^\s*\//.test(content)
      const match = content.match(/^\s*\/?\s*([a-z0-9]+)([\s\S]*)$/i)
      if (!match) return ''
      const tag = match[1].toLowerCase()
      if (!allowedTags.has(tag)) return ''
      if (closing || tag === 'br') return `<${closing ? '/' : ''}${tag}>`
      const attributes = tag === 'span' || tag === 'div' || tag === 'p'
        ? (match[2].match(/\sstyle\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i)?.slice(1).find(Boolean) ?? '')
        : ''
      const style = sanitizeStyle(attributes)
      return style ? `<${tag} style="${style}">` : `<${tag}>`
    })
}

export function richTextToPlainText(value: string): string {
  return sanitizeRichTextHtml(value)
    .replace(/<br\s*\/?>(\s*)/gi, '\n')
    .replace(/<\/(p|div|li|ul|ol)\s*>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}
