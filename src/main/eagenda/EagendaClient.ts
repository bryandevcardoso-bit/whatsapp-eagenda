import type { BotConfig, EagendaPlatform, TestResult } from '../../shared/ipc'
import { logger } from '../logger'
import type {
  Appointment,
  AppointmentStatus,
  AvailableSlot,
  Calendar,
  CreateAppointmentInput,
  Day,
  Paginated,
  Person,
  Service
} from './types'

/** As 3 plataformas de produção + homolog usam a MESMA API v3; só muda a URL. */
const PLATFORM_BASE_URLS: Record<EagendaPlatform, string> = {
  minhaagendavirtual: 'https://minhaagendavirtual.com.br/api/v3',
  eagenda: 'https://eagenda.com.br/api/v3',
  eagendas: 'https://eagendas.com/api/v3',
  // Ambiente de homologação (confirmado ao vivo com token de teste).
  homolog: 'https://homolog23.minhaagendavirtual.com.br/api/v3'
}

type Query = Record<string, string | number | boolean | string[] | undefined>

/**
 * Cliente da API v3 do eAgenda.
 *
 * Autenticação: `Authorization: Bearer <token>` (confirmado em produção/homolog,
 * apesar de o schema OpenAPI só documentar basic/cookie).
 *
 * Todos os métodos foram validados contra o homolog real
 * (criar/confirmar/cancelar agendamento, listar agendas/dias/horários/pessoas).
 */
export class EagendaClient {
  constructor(
    private readonly cfg: Pick<BotConfig, 'eagendaToken' | 'platform' | 'eagendaBaseUrlOverride'>
  ) {}

  get baseUrl(): string {
    const override = this.cfg.eagendaBaseUrlOverride?.trim()
    return (override || PLATFORM_BASE_URLS[this.cfg.platform]).replace(/\/$/, '')
  }

  /** Host web da plataforma (sem o "/api/v3"), para montar links públicos. */
  get webBaseUrl(): string {
    return this.baseUrl.replace(/\/api\/v3\/?$/, '')
  }

  /**
   * Link público do recibo/comprovante do agendamento. Padrão confirmado:
   * {host}/agendamentos/concluido/{account_slug}/{appointment_key}
   */
  receiptUrl(accountSlug: string | undefined, appointmentKey: string): string {
    return `${this.webBaseUrl}/agendamentos/concluido/${accountSlug ?? ''}/${appointmentKey}`
  }

  private headers(): Record<string, string> {
    return {
      Authorization: `Bearer ${this.cfg.eagendaToken}`,
      'Content-Type': 'application/json',
      Accept: 'application/json'
    }
  }

  private buildUrl(path: string, query?: Query): string {
    const url = new URL(this.baseUrl + path)
    if (query) {
      for (const [k, v] of Object.entries(query)) {
        if (v === undefined) continue
        if (Array.isArray(v)) v.forEach((item) => url.searchParams.append(k, item))
        else url.searchParams.set(k, String(v))
      }
    }
    return url.toString()
  }

  async request<T = unknown>(
    method: string,
    path: string,
    body?: unknown,
    query?: Query
  ): Promise<T> {
    const res = await fetch(this.buildUrl(path, query), {
      method,
      headers: this.headers(),
      body: body !== undefined ? JSON.stringify(body) : undefined
    })
    const text = await res.text()
    const data = text ? safeJson(text) : null
    if (!res.ok) {
      const detail = typeof data === 'object' && data ? JSON.stringify(data) : text
      throw new Error(`eAgenda ${res.status} ${res.statusText}: ${detail}`)
    }
    return data as T
  }

  /** Percorre a paginação e devolve todos os resultados (com limite de segurança). */
  private async listAll<T>(path: string, query?: Query, maxPages = 20): Promise<T[]> {
    const out: T[] = []
    let page = 1
    for (; page <= maxPages; page++) {
      const res = await this.request<Paginated<T>>('GET', path, undefined, {
        ...query,
        page,
        page_size: 100
      })
      out.push(...res.results)
      if (!res.next) break
    }
    return out
  }

  // ---------------------------------------------------------------------------
  // Leitura — "o que pode ser agendado" e disponibilidade
  // ---------------------------------------------------------------------------

  listCalendars(): Promise<Calendar[]> {
    return this.listAll<Calendar>('/calendars/')
  }

  listServices(accountSlug?: string): Promise<Service[]> {
    return this.listAll<Service>('/services/', { account_slug: accountSlug })
  }

  /** Dias com informação de disponibilidade para uma agenda. */
  listDays(calendarKey: string): Promise<Day[]> {
    return this.listAll<Day>('/days/', { calendar_key: calendarKey })
  }

  /** Horários disponíveis para agendar em um dia específico.
   *  `action`: 'client' respeita as restrições de agendamento por clientes. */
  async listAvailableSlots(
    calendarKey: string,
    day: string,
    opts: { action?: 'new' | 'client' | 'waiting' | 'force'; serviceKeys?: string[] } = {}
  ): Promise<AvailableSlot[]> {
    const res = await this.request<Paginated<AvailableSlot>>('GET', '/available-date-times/', undefined, {
      calendar_key: calendarKey,
      day,
      action_new_appointment: opts.action ?? 'client',
      service_keys: opts.serviceKeys,
      page_size: 100
    })
    // Só o que está de fato agendável.
    return res.results.filter((s) => s.is_open && !s.booked && !s.blocked && s.number_available > 0)
  }

  /** Próximos horários livres (independente do dia), útil p/ sugestão rápida. */
  async randomSlots(
    calendarKey: string,
    opts: { quantity?: number; startDate?: string; endDate?: string; serviceKeys?: string[] } = {}
  ): Promise<AvailableSlot[]> {
    const res = await this.request<Paginated<AvailableSlot>>(
      'GET',
      '/available-date-times/random/',
      undefined,
      {
        calendar_key: calendarKey,
        quantity: opts.quantity ?? 3,
        start_date: opts.startDate,
        end_date: opts.endDate,
        service_keys: opts.serviceKeys
      }
    )
    return res.results
  }

  // ---------------------------------------------------------------------------
  // Pessoas e agendamentos do cliente (identificação pelo telefone do WhatsApp)
  // ---------------------------------------------------------------------------

  /** Procura uma pessoa pelo telefone (E.164). Retorna a 1ª correspondência. */
  async findPersonByPhone(phone: string): Promise<Person | null> {
    const res = await this.request<Paginated<Person>>('GET', '/people/', undefined, {
      phone,
      page_size: 5
    })
    const digits = onlyDigits(phone)
    return (
      res.results.find((p) => p.phone && onlyDigits(p.phone).endsWith(digits.slice(-8))) ??
      res.results[0] ??
      null
    )
  }

  /** Agendamentos de um telefone. Por padrão, só os que ainda valem (futuros/ativos). */
  async listAppointmentsByPhone(
    phone: string,
    opts: { onlyUpcoming?: boolean } = {}
  ): Promise<Appointment[]> {
    const res = await this.request<Paginated<Appointment>>('GET', '/appointments/', undefined, {
      phone,
      is_cancelled: opts.onlyUpcoming ? false : undefined,
      page_size: 50
    })
    let list = res.results
    if (opts.onlyUpcoming) {
      list = list.filter((a) => !a.status.startsWith('CANCELED'))
    }
    return list
  }

  getAppointment(key: string): Promise<Appointment> {
    return this.request<Appointment>('GET', `/appointments/${key}/`)
  }

  // ---------------------------------------------------------------------------
  // Escrita — agendar, confirmar, cancelar, remarcar
  // ---------------------------------------------------------------------------

  createAppointment(input: CreateAppointmentInput): Promise<Appointment> {
    const body = {
      calendar_key: input.calendarKey,
      start: { dateTime: input.startDateTime },
      attendees: input.attendees.map((a) => ({
        name: a.name,
        phone: a.phone,
        email: a.email,
        identification_code: a.identification_code
      })),
      status: input.status ?? 'PENDING',
      service_list: input.serviceKeys?.map((service_key) => ({ service_key })),
      description: input.description,
      send_email: input.sendEmail ?? false,
      account_slug: input.accountSlug,
      account_key: input.accountKey
    }
    return this.request<Appointment>('POST', '/appointments/', body)
  }

  /** Atualiza a situação (PATCH). Ex.: CONFIRMED, ATTENDED, NO_SHOW, CANCELED. */
  updateStatus(key: string, status: AppointmentStatus, sendEmail = false): Promise<Appointment> {
    return this.request<Appointment>('PATCH', `/appointments/${key}/`, {
      status,
      send_email: sendEmail
    })
  }

  confirm(key: string, sendEmail = false): Promise<Appointment> {
    return this.updateStatus(key, 'CONFIRMED', sendEmail)
  }

  /** Cancela via DELETE (a API responde com o agendamento em status CANCELED). */
  cancel(key: string, sendEmail = false): Promise<Appointment> {
    return this.request<Appointment>('DELETE', `/appointments/${key}/`, undefined, {
      send_email: sendEmail
    })
  }

  /**
   * Remarca: como a API v3 de produção NÃO tem endpoint de reschedule, fazemos
   * criar-novo + cancelar-antigo (nessa ordem, para não perder a vaga se a
   * criação falhar). Mantém os mesmos participantes e agenda.
   */
  async reschedule(key: string, newStartDateTime: string, sendEmail = false): Promise<Appointment> {
    const old = await this.getAppointment(key)
    const created = await this.createAppointment({
      calendarKey: old.calendar.calendar_key,
      startDateTime: newStartDateTime,
      attendees: old.attendees.map((p) => ({
        name: p.name,
        phone: p.phone ?? undefined,
        email: p.email ?? undefined
      })),
      serviceKeys: old.service_list.map((s) => s.service_key),
      status: old.status.startsWith('CANCELED') ? 'PENDING' : old.status,
      description: old.description,
      sendEmail,
      accountSlug: old.account_slug,
      accountKey: old.account_key
    })
    await this.cancel(key, false)
    return created
  }

  // ---------------------------------------------------------------------------

  /** Valida o token consultando um endpoint leve e autenticado. */
  async test(): Promise<TestResult> {
    if (!this.cfg.eagendaToken) {
      return { ok: false, detail: 'Token do eAgenda não informado.' }
    }
    try {
      const cals = await this.request<Paginated<Calendar>>('GET', '/calendars/', undefined, {
        page_size: 1
      })
      logger.info('eagenda', `Conexão OK (${this.baseUrl}). ${cals.count} agenda(s).`)
      return {
        ok: true,
        detail: `Conectado (${this.baseUrl}) · ${cals.count} agenda(s) disponível(is).`
      }
    } catch (err) {
      let detail = (err as Error).message
      logger.error('eagenda', `Teste de conexão falhou: ${detail}`)
      if (detail.includes('401')) {
        detail =
          'Token inválido ou não aceito. Verifique se o token e a PLATAFORMA selecionada correspondem (o token vem da área de Integrações da plataforma certa).'
      }
      return { ok: false, detail }
    }
  }
}

function onlyDigits(s: string): string {
  return s.replace(/\D/g, '')
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}
