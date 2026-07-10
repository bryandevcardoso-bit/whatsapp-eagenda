/**
 * Tipos das entidades da API v3 do eAgenda.
 * Baseados no schema de produção E confirmados com respostas reais de homolog
 * (homolog23.minhaagendavirtual.com.br).
 */

export interface Paginated<T> {
  count: number
  next: string | null
  previous: string | null
  results: T[]
}

/** Data/hora como a API devolve (leitura). */
export interface ApiDateTime {
  dateTime: string // ISO 8601, ex.: "2026-07-15T14:00:00-03:00"
  timeZone?: string // ex.: "America/Sao_Paulo"
}

export type AppointmentStatus =
  | 'ATTENDED'
  | 'CANCELED'
  | 'CANCELED_CLIENT'
  | 'CANCELED_GOOGLE'
  | 'CONFIRMED'
  | 'IN_PROGRESS'
  | 'NO_SHOW'
  | 'PENDING'
  | 'PENDING_COMPANIONS'
  | 'PENDING_FORM'
  | 'PENDING_PAYMENT'

export interface Person {
  person_key: string
  name: string
  email: string | null
  phone: string | null // E.164, ex.: "+5538998178526"
  identification_code: string | null
  identification_type: string | null
  external_id: string | null
}

/** Pessoa para envio (criação de agendamento): só `name` é obrigatório. */
export interface PersonInput {
  name: string
  phone?: string
  email?: string
  identification_code?: string
}

export interface CalendarRef {
  calendar_key: string
  calendar_name: string
}

export interface Calendar extends CalendarRef {
  slug: string | null
  is_active: boolean
  is_internal: boolean
  service_list: Service[]
  appointment_link?: string
  max_people?: number
  max_services?: number
  request_email?: boolean
  email_required?: boolean
  request_phone?: boolean
  phone_required?: boolean
  appointment_mode?: string
  account_slug?: string
  account_key?: string
}

export interface Service {
  service_key: string
  name?: string
  service_name?: string
  duration?: string
  price?: string | number | null
  [k: string]: unknown
}

export interface Day {
  calendar: CalendarRef
  day: string // "2026-07-13"
  is_blocked: boolean
  is_holiday: boolean
  is_active: boolean
  available_slots: number
}

/** Um horário disponível retornado por /available-date-times/. */
export interface AvailableSlot {
  calendar: CalendarRef
  day: string
  start_date: string // wall-clock; repassar como está na criação
  end_date: string
  booked: boolean
  blocked: boolean
  max_number_people: number
  number_people: number
  number_available: number
  is_open: boolean
}

export interface Appointment {
  appointment_key: string
  search_code: string
  status: AppointmentStatus
  calendar: CalendarRef
  service_list: Service[]
  tag_list: unknown[]
  attendees: Person[]
  owner_user: unknown | null
  start: ApiDateTime
  end: ApiDateTime
  description: string
  created_at?: ApiDateTime
  location?: string
  account_slug?: string
  account_key?: string
}

/** Corpo de criação de agendamento (POST /appointments/). */
export interface CreateAppointmentInput {
  calendarKey: string
  /** dateTime do slot escolhido (use o start_date de AvailableSlot). */
  startDateTime: string
  attendees: PersonInput[]
  status?: AppointmentStatus // default PENDING
  serviceKeys?: string[]
  description?: string
  sendEmail?: boolean
  accountSlug?: string
  accountKey?: string
}
