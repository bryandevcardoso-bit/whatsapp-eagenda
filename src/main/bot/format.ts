import type { Appointment, AvailableSlot } from '../eagenda/types'

/**
 * IMPORTANTE sobre fuso: a API do eAgenda representa horários como "relógio de
 * parede" local. Os slots de /available-date-times/ vêm rotulados com "Z"
 * (ex.: "2026-07-10T08:00:00Z") mas o número JÁ é o horário local — e ao criar
 * um agendamento esse mesmo valor é gravado como local (-03:00). Os
 * agendamentos lidos vêm com offset correto ("...-03:00"). Em AMBOS os casos o
 * horário a exibir é exatamente o que está escrito na string. Portanto NÃO
 * convertemos fuso: lemos os componentes literais (evita o clássico erro de -3h).
 */

const WEEKDAYS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado']

interface Parts {
  y: number
  mo: number
  d: number
  h: number
  mi: number
}

function parse(iso: string): Parts | null {
  const m = /(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/.exec(iso)
  if (!m) return null
  return { y: +m[1], mo: +m[2], d: +m[3], h: +m[4], mi: +m[5] }
}

function weekdayOf(p: Parts): string {
  // Meio-dia evita virada de dia por fuso do runtime; só queremos o nome.
  return WEEKDAYS[new Date(p.y, p.mo - 1, p.d, 12).getDay()]
}

const pad = (n: number): string => String(n).padStart(2, '0')

/** Nome do dia da semana de uma data "YYYY-MM-DD" (ou ISO). Ex.: "quinta". */
export function weekdayName(day: string): string {
  const p = parse(day.length <= 10 ? `${day}T12:00` : day)
  return p ? weekdayOf(p) : ''
}

/** "2026-07-13T14:00:00-03:00" -> "13/07 (segunda) às 14:00" */
export function formatDateTimeBR(iso: string): string {
  const p = parse(iso)
  if (!p) return iso
  return `${pad(p.d)}/${pad(p.mo)} (${weekdayOf(p)}) às ${pad(p.h)}:${pad(p.mi)}`
}

/** Só a hora: "14:00" */
export function formatTimeBR(iso: string): string {
  const p = parse(iso)
  return p ? `${pad(p.h)}:${pad(p.mi)}` : iso
}

/** "2026-07-13" -> "13/07 (segunda)" */
export function formatDayBR(day: string): string {
  const p = parse(`${day}T12:00`)
  if (!p) return day
  return `${pad(p.d)}/${pad(p.mo)} (${weekdayOf(p)})`
}

export function formatSlotList(slots: AvailableSlot[], max = 12): string {
  const sorted = [...slots].sort((a, b) => a.start_date.localeCompare(b.start_date))
  const shown = sorted.slice(0, max)
  const lines = shown.map((s, i) => `${i + 1}) ${formatTimeBR(s.start_date)}`)
  let out = lines.join('\n')
  if (sorted.length > max) out += `\n… e mais ${sorted.length - max} horário(s).`
  return out
}

/**
 * Converte Markdown de chat para a formatação que o WhatsApp entende.
 * O WhatsApp NÃO renderiza `**negrito**` (usa `*negrito*`) nem links
 * `[texto](url)` (mostra literal). Aplicado em todas as saídas do bot.
 */
export function toWhatsApp(text: string): string {
  return (
    text
      // Link markdown [rótulo](url) -> "rótulo: url" (WhatsApp linka a URL crua)
      .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '$1: $2')
      // Negrito **x** / __x__ -> *x*
      .replace(/\*\*(.+?)\*\*/g, '*$1*')
      .replace(/__(.+?)__/g, '*$1*')
      // Marcadores de cabeçalho no início da linha (### Título)
      .replace(/^\s{0,3}#{1,6}\s+/gm, '')
  )
}

export function formatAppointmentList(appts: Appointment[]): string {
  return appts
    .map((a, i) => `${i + 1}) ${formatDateTimeBR(a.start.dateTime)} — ${a.calendar.calendar_name} [${a.search_code}]`)
    .join('\n')
}
