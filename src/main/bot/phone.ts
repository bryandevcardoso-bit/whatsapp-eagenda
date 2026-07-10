/**
 * Normalização de telefone para E.164, ciente do "9º dígito" do Brasil.
 *
 * Motivo: o WhatsApp às vezes entrega números BR no formato LEGADO (sem o 9 do
 * celular, ex.: 55 38 99242087). O eAgenda ACEITA esse formato ao criar (ele
 * normaliza internamente para +5538999242087), mas REJEITA no filtro de busca
 * (`GET /appointments|/people ?phone=`) com "número inválido". Para que criar e
 * consultar usem o mesmo valor válido, inserimos o 9 aqui.
 */

/** Retorna o telefone em E.164 ("+55..."), ou '' se não houver dígitos. */
export function normalizePhone(raw: string): string {
  let d = (raw || '').replace(/\D/g, '')
  if (!d) return ''

  // Número nacional BR (10–11 dígitos, sem DDI) -> prefixa 55.
  if (d.length === 10 || d.length === 11) d = `55${d}`

  // 9º dígito: 55 + DDD(2) + 8 dígitos de celular (inicia 6–9) -> insere o 9.
  if (d.length === 12 && d.startsWith('55')) {
    const ddd = d.slice(2, 4)
    const rest = d.slice(4)
    if (/^[6-9]/.test(rest)) d = `55${ddd}9${rest}`
  }

  return `+${d}`
}

/**
 * Aceita um telefone vindo do WhatsApp só se tiver cara de número real
 * (12–13 dígitos, com DDI). Um LID (14+ dígitos) é rejeitado -> pediremos.
 * Retorna já normalizado (E.164, com 9º dígito) ou null.
 */
export function phoneFromWhatsApp(raw: string): string | null {
  const d = (raw || '').replace(/\D/g, '')
  if (d.length < 12 || d.length > 13) return null
  return normalizePhone(d)
}

/** Formata para exibição amigável: "+5538999999999" -> "(38) 99999-9999". */
export function formatPhoneBR(e164: string): string {
  const d = (e164 || '').replace(/\D/g, '')
  if (d.startsWith('55') && (d.length === 12 || d.length === 13)) {
    const ddd = d.slice(2, 4)
    const rest = d.slice(4)
    const num = rest.length === 9 ? `${rest.slice(0, 5)}-${rest.slice(5)}` : `${rest.slice(0, 4)}-${rest.slice(4)}`
    return `(${ddd}) ${num}`
  }
  return e164
}

/** Telefone digitado pelo cliente (aceita nacional 10–11 díg. ou com DDI). */
export function phoneFromText(text: string): string | null {
  const d = (text || '').replace(/\D/g, '')
  if (d.length < 10 || d.length > 13) return null
  return normalizePhone(d)
}
