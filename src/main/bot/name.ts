/** Utilidades de nome do cliente/participante. */

/** Remove emojis/símbolos de um nome (ex.: "Luiz 🚀" -> "Luiz"). '' se não sobrar letra. */
export function cleanName(raw: string): string {
  const cleaned = (raw || '')
    .replace(/[^\p{L}\p{N}\s'.\-]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
  return /\p{L}/u.test(cleaned) ? cleaned : ''
}

/** Frases-placeholder que NÃO são nomes reais (a IA às vezes tenta usar). */
const PLACEHOLDER =
  /\b(nome completo|seu nome|sobrenome|nome e sobrenome|nome do cliente|fulano|sicrano|beltrano|informe|exemplo|placeholder)\b/i

/**
 * Nome completo = pelo menos duas palavras com 2+ letras (nome + sobrenome),
 * e que não seja um texto-placeholder ("Seu nome completo", "Nome Sobrenome"...).
 */
export function isFullName(raw: string): boolean {
  const clean = cleanName(raw)
  if (PLACEHOLDER.test(clean)) return false
  const parts = clean.split(/\s+/).filter((p) => p.replace(/[^\p{L}]/gu, '').length >= 2)
  return parts.length >= 2
}
