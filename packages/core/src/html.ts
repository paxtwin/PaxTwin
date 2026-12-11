// Small helpers for modules that render results sections.

export const escapeHtml = (s: unknown): string => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

/** A results table. Cells that are numbers are right-aligned and formatted with thousands separators. */
export function table(head: string[], rows: Array<Array<string | number>>, foot?: Array<string | number>): string {
  const cell = (v: string | number, tag: string) => typeof v === 'number'
    ? `<${tag} class="n">${v.toLocaleString('en-GB', { maximumFractionDigits: 0 })}</${tag}>`
    : `<${tag}>${escapeHtml(v)}</${tag}>`;
  return `<div class="scroll"><table><thead><tr>${head.map((h, i) => `<th${i ? ' class="n"' : ''}>${escapeHtml(h)}</th>`).join('')}</tr></thead><tbody>`
    + rows.map(r => `<tr>${r.map(v => cell(v, 'td')).join('')}</tr>`).join('')
    + `</tbody>${foot ? `<tfoot><tr>${foot.map(v => cell(v, 'th')).join('')}</tr></tfoot>` : ''}</table></div>`;
}
