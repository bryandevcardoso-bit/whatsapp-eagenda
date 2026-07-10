import type { EagendaClient } from '../eagenda/EagendaClient'
import type { Appointment, Calendar } from '../eagenda/types'
import type { Session, MenuState } from './session'
import type { ToolContext } from './tools'
import { formatDateTimeBR, formatDayBR, formatTimeBR } from './format'
import { cleanName, isFullName } from './name'
import { phoneFromText, formatPhoneBR } from './phone'

const MAX_DAYS = 8
const MAX_SLOTS = 12

/**
 * Modo menu: fluxo determinístico numerado, sem IA. Cobre agendar, consultar,
 * cancelar, remarcar e confirmar. Usa o mesmo EagendaClient do modo IA.
 */
export class MenuEngine {
  constructor(
    private readonly client: EagendaClient,
    private readonly getCalendars: () => Promise<Calendar[]>
  ) {}

  async reply(session: Session, text: string, ctx: ToolContext): Promise<string> {
    const t = text.trim()
    const low = t.toLowerCase()
    const m = session.menu

    // Atalhos globais.
    if (['menu', 'inicio', 'início', 'voltar', 'oi', 'olá', 'ola'].includes(low)) {
      m.step = 'idle'
      return this.mainMenu()
    }
    if (low === '0' || low.includes('atendente') || low.includes('humano')) {
      session.handedOff = true
      return 'Certo! Vou encaminhar para um atendente. 🙂'
    }

    switch (m.step) {
      case 'idle':
        return this.handleIdle(low, m, ctx)
      case 'book_cal':
        return this.handleBookCal(t, m)
      case 'book_day':
        return this.handleBookDay(t, m)
      case 'book_slot':
        return this.handleBookSlot(t, m, ctx)
      case 'book_name':
        return this.handleBookName(t, m, ctx)
      case 'book_phone':
        return this.handleBookPhone(t, m, ctx)
      case 'book_confirm':
        return this.handleBookConfirm(low, m, ctx)
      case 'cancel_pick':
        return this.handleCancelPick(t, m)
      case 'cancel_confirm':
        return this.handleCancelConfirm(low, m)
      case 'resched_pick':
        return this.handleReschedPick(t, m)
      case 'resched_day':
        return this.handleReschedDay(t, m)
      case 'resched_slot':
        return this.handleReschedSlot(t, m)
      case 'resched_confirm':
        return this.handleReschedConfirm(low, m, ctx)
      case 'confirm_pick':
        return this.handleConfirmPick(t, m)
      default:
        m.step = 'idle'
        return this.mainMenu()
    }
  }

  private mainMenu(): string {
    return [
      'Como posso ajudar? Responda com o número:',
      '1️⃣ Agendar um horário',
      '2️⃣ Meus agendamentos',
      '3️⃣ Cancelar',
      '4️⃣ Remarcar',
      '5️⃣ Confirmar presença',
      '0️⃣ Falar com atendente'
    ].join('\n')
  }

  // ---- idle / roteamento -----------------------------------------------------

  private async handleIdle(low: string, m: MenuState, ctx: ToolContext): Promise<string> {
    if (low === '1' || low.includes('agendar') || low.includes('marcar')) return this.startBooking(m)
    if (low === '2' || low.includes('meus') || low.includes('consultar')) return this.myAppointments(ctx)
    if (low === '3' || low.includes('cancelar')) return this.startCancel(m, ctx)
    if (low === '4' || low.includes('remarcar') || low.includes('reagendar')) return this.startReschedule(m, ctx)
    if (low === '5' || low.includes('confirmar')) return this.startConfirm(m, ctx)
    return this.mainMenu()
  }

  // ---- Agendar ---------------------------------------------------------------

  private async startBooking(m: MenuState): Promise<string> {
    const cals = await this.getCalendars()
    if (!cals.length) return 'No momento não há agendas disponíveis para agendamento.'
    if (cals.length === 1) return this.setCalendarAndOfferDays(m, cals[0])
    m.step = 'book_cal'
    m.offeredCalKeys = cals.map((c) => c.calendar_key)
    const list = cals.map((c, i) => `${i + 1}) ${c.calendar_name}`).join('\n')
    return `Para qual agenda você quer agendar?\n${list}`
  }

  private async handleBookCal(t: string, m: MenuState): Promise<string> {
    const idx = parseIndex(t, m.offeredCalKeys?.length ?? 0)
    if (idx === null) return 'Escolha um número válido da lista, por favor.'
    const cals = await this.getCalendars()
    const cal = cals.find((c) => c.calendar_key === m.offeredCalKeys![idx])
    if (!cal) return this.startBooking(m)
    return this.setCalendarAndOfferDays(m, cal)
  }

  private async setCalendarAndOfferDays(m: MenuState, cal: Calendar): Promise<string> {
    m.calendarKey = cal.calendar_key
    m.calendarName = cal.calendar_name
    m.accountSlug = cal.account_slug
    m.accountKey = cal.account_key
    return this.offerDays(m)
  }

  private async offerDays(m: MenuState): Promise<string> {
    const days = (await this.client.listDays(m.calendarKey!))
      .filter((d) => d.is_active && !d.is_blocked && d.available_slots > 0)
      .sort((a, b) => a.day.localeCompare(b.day))
      .slice(0, MAX_DAYS)
    if (!days.length) {
      m.step = 'idle'
      return `Não encontrei dias com horários livres em "${m.calendarName}" no momento.`
    }
    m.offeredDays = days.map((d) => d.day)
    m.step = m.step === 'resched_day' || m.step === 'resched_pick' ? 'resched_day' : 'book_day'
    const list = days.map((d, i) => `${i + 1}) ${formatDayBR(d.day)} — ${d.available_slots} horário(s)`).join('\n')
    return `📅 Dias disponíveis em *${m.calendarName}*:\n${list}\n\nResponda com o número do dia.`
  }

  private async handleBookDay(t: string, m: MenuState): Promise<string> {
    const day = this.pickDay(t, m)
    if (!day) return 'Escolha um número válido da lista de dias.'
    return this.offerSlots(m, day, 'book_slot')
  }

  private async offerSlots(m: MenuState, day: string, nextStep: 'book_slot' | 'resched_slot'): Promise<string> {
    const slots = await this.client.listAvailableSlots(m.calendarKey!, day)
    if (!slots.length) return 'Esse dia não tem mais horários livres. Escolha outro dia, por favor.'
    const sorted = slots.sort((a, b) => a.start_date.localeCompare(b.start_date)).slice(0, MAX_SLOTS)
    m.day = day
    m.offeredSlots = sorted.map((s) => s.start_date)
    m.step = nextStep
    const list = sorted.map((s, i) => `${i + 1}) ${formatTimeBR(s.start_date)}`).join('\n')
    return `🕐 Horários em ${formatDayBR(day)}:\n${list}\n\nResponda com o número do horário.`
  }

  private handleBookSlot(t: string, m: MenuState, ctx: ToolContext): string {
    const start = this.pickSlot(t, m)
    if (!start) return 'Escolha um número válido da lista de horários.'
    m.pendingStart = start
    m.step = 'book_name'
    // O nome do WhatsApp pode vir quebrado/emoji; por isso confirmamos.
    const suggestion = cleanName(ctx.contactName)
    m.pendingName = suggestion // guarda a sugestão até o cliente confirmar
    return suggestion
      ? `Em nome de quem é o agendamento? Se for para *${suggestion}*, responda *sim*; senão, envie o nome completo.`
      : 'Em nome de quem é o agendamento? (envie o nome completo)'
  }

  private handleBookName(t: string, m: MenuState, ctx: ToolContext): string {
    const typed = t.trim()
    // "sim" aceita a sugestão (nome do WhatsApp); senão usa o que foi digitado.
    const name = isYes(typed.toLowerCase()) ? (m.pendingName ?? '') : cleanName(typed)
    // Exige nome completo (nome + sobrenome) — nunca agenda só com o primeiro nome.
    if (!isFullName(name)) {
      return 'Preciso do *nome completo* (nome e sobrenome) para o agendamento. Como é o nome completo?'
    }
    m.pendingName = name
    m.step = 'book_phone'
    return `Perfeito, *${name}*. Confirme o telefone de contato: *${formatPhoneBR(ctx.phone)}* está correto?\nResponda *sim*, ou envie o número certo (com DDD).`
  }

  private handleBookPhone(t: string, m: MenuState, ctx: ToolContext): string {
    const low = t.trim().toLowerCase()
    if (isYes(low)) {
      m.pendingPhone = ctx.phone
    } else {
      const parsed = phoneFromText(t)
      if (!parsed) return 'Não entendi o número. 📱 Envie o telefone com DDD (ex.: *38 99999-9999*) ou responda *sim* para usar o atual.'
      m.pendingPhone = parsed
    }
    m.step = 'book_confirm'
    return `Confirmar agendamento em nome de *${m.pendingName}* para *${formatDateTimeBR(m.pendingStart!)}* em *${m.calendarName}*, telefone *${formatPhoneBR(m.pendingPhone)}*?\nResponda *sim* para confirmar ou *não* para cancelar.`
  }

  private async handleBookConfirm(low: string, m: MenuState, ctx: ToolContext): Promise<string> {
    if (!isYes(low)) {
      m.step = 'idle'
      return 'Tudo bem, não agendei nada. Se quiser, digite *menu* para recomeçar.'
    }
    const appt = await this.client.createAppointment({
      calendarKey: m.calendarKey!,
      startDateTime: m.pendingStart!,
      attendees: [{ name: m.pendingName || cleanName(ctx.contactName) || 'Cliente', phone: m.pendingPhone || ctx.phone }],
      status: 'CONFIRMED',
      accountSlug: m.accountSlug,
      accountKey: m.accountKey
    })
    m.step = 'idle'
    return this.receiptReply('Seu agendamento foi confirmado', appt)
  }

  /** Mensagem-padrão de conclusão com o link do recibo. */
  private receiptReply(titulo: string, appt: Appointment): string {
    const url = this.client.receiptUrl(appt.account_slug, appt.appointment_key)
    return [
      `✅ ${titulo} para *${formatDateTimeBR(appt.start.dateTime)}* em *${appt.calendar.calendar_name}*.`,
      '',
      `📄 Link do seu recibo:\n${url}`,
      '',
      `Status: *${appt.status}*  ·  Código: *${appt.search_code}*`,
      '',
      'Digite *menu* se precisar de mais alguma coisa.'
    ].join('\n')
  }

  // ---- Consultar -------------------------------------------------------------

  private async myAppointments(ctx: ToolContext): Promise<string> {
    const appts = await this.client.listAppointmentsByPhone(ctx.phone, { onlyUpcoming: true })
    if (!appts.length) return 'Você não tem agendamentos ativos. Digite *1* para agendar.'
    const list = appts
      .map(
        (a) =>
          `• ${formatDateTimeBR(a.start.dateTime)} — ${a.calendar.calendar_name}\n  Recibo: ${this.client.receiptUrl(a.account_slug, a.appointment_key)}`
      )
      .join('\n')
    return `Seus agendamentos:\n${list}\n\nDigite *menu* para outras opções.`
  }

  // ---- Cancelar --------------------------------------------------------------

  private async startCancel(m: MenuState, ctx: ToolContext): Promise<string> {
    const appts = await this.client.listAppointmentsByPhone(ctx.phone, { onlyUpcoming: true })
    if (!appts.length) return 'Você não tem agendamentos ativos para cancelar.'
    m.offeredApptKeys = appts.map((a) => a.appointment_key)
    m.step = 'cancel_pick'
    const list = appts
      .map((a, i) => `${i + 1}) ${formatDateTimeBR(a.start.dateTime)} — ${a.calendar.calendar_name}`)
      .join('\n')
    return `Qual agendamento deseja *cancelar*?\n${list}`
  }

  private handleCancelPick(t: string, m: MenuState): string {
    const idx = parseIndex(t, m.offeredApptKeys?.length ?? 0)
    if (idx === null) return 'Escolha um número válido da lista.'
    m.pendingApptKey = m.offeredApptKeys![idx]
    m.step = 'cancel_confirm'
    return 'Tem certeza que deseja cancelar? Responda *sim* ou *não*.'
  }

  private async handleCancelConfirm(low: string, m: MenuState): Promise<string> {
    m.step = 'idle'
    if (!isYes(low)) return 'Ok, não cancelei nada.'
    await this.client.cancel(m.pendingApptKey!)
    return '✅ Agendamento cancelado. Digite *menu* para outras opções.'
  }

  // ---- Remarcar --------------------------------------------------------------

  private async startReschedule(m: MenuState, ctx: ToolContext): Promise<string> {
    const appts = await this.client.listAppointmentsByPhone(ctx.phone, { onlyUpcoming: true })
    if (!appts.length) return 'Você não tem agendamentos ativos para remarcar.'
    m.offeredApptKeys = appts.map((a) => a.appointment_key)
    m.step = 'resched_pick'
    const list = appts
      .map((a, i) => `${i + 1}) ${formatDateTimeBR(a.start.dateTime)} — ${a.calendar.calendar_name}`)
      .join('\n')
    return `Qual agendamento deseja *remarcar*?\n${list}`
  }

  private async handleReschedPick(t: string, m: MenuState): Promise<string> {
    const idx = parseIndex(t, m.offeredApptKeys?.length ?? 0)
    if (idx === null) return 'Escolha um número válido da lista.'
    const key = m.offeredApptKeys![idx]
    const appt = await this.client.getAppointment(key)
    m.pendingApptKey = key
    m.calendarKey = appt.calendar.calendar_key
    m.calendarName = appt.calendar.calendar_name
    m.accountSlug = appt.account_slug
    m.accountKey = appt.account_key
    m.step = 'resched_day'
    return this.offerDays(m)
  }

  private async handleReschedDay(t: string, m: MenuState): Promise<string> {
    const day = this.pickDay(t, m)
    if (!day) return 'Escolha um número válido da lista de dias.'
    return this.offerSlots(m, day, 'resched_slot')
  }

  private handleReschedSlot(t: string, m: MenuState): string {
    const start = this.pickSlot(t, m)
    if (!start) return 'Escolha um número válido da lista de horários.'
    m.pendingStart = start
    m.step = 'resched_confirm'
    return `Remarcar para *${formatDateTimeBR(start)}*? Responda *sim* ou *não*.`
  }

  private async handleReschedConfirm(low: string, m: MenuState, _ctx: ToolContext): Promise<string> {
    m.step = 'idle'
    if (!isYes(low)) return 'Ok, mantive o agendamento como estava.'
    const appt = await this.client.reschedule(m.pendingApptKey!, m.pendingStart!)
    return this.receiptReply('Seu agendamento foi remarcado', appt)
  }

  // ---- Confirmar presença ----------------------------------------------------

  private async startConfirm(m: MenuState, ctx: ToolContext): Promise<string> {
    const appts = await this.client.listAppointmentsByPhone(ctx.phone, { onlyUpcoming: true })
    if (!appts.length) return 'Você não tem agendamentos ativos para confirmar.'
    m.offeredApptKeys = appts.map((a) => a.appointment_key)
    m.step = 'confirm_pick'
    const list = appts
      .map((a, i) => `${i + 1}) ${formatDateTimeBR(a.start.dateTime)} — ${a.calendar.calendar_name} [${a.status}]`)
      .join('\n')
    return `Qual agendamento deseja *confirmar*?\n${list}`
  }

  private async handleConfirmPick(t: string, m: MenuState): Promise<string> {
    const idx = parseIndex(t, m.offeredApptKeys?.length ?? 0)
    if (idx === null) return 'Escolha um número válido da lista.'
    m.step = 'idle'
    const appt = await this.client.confirm(m.offeredApptKeys![idx])
    return this.receiptReply('Sua presença foi confirmada', appt)
  }

  // ---- Helpers ---------------------------------------------------------------

  private pickDay(t: string, m: MenuState): string | null {
    const idx = parseIndex(t, m.offeredDays?.length ?? 0)
    return idx === null ? null : m.offeredDays![idx]
  }

  private pickSlot(t: string, m: MenuState): string | null {
    const idx = parseIndex(t, m.offeredSlots?.length ?? 0)
    return idx === null ? null : m.offeredSlots![idx]
  }
}

/** Converte "3" em índice 2 (0-based), validando o intervalo. */
function parseIndex(text: string, len: number): number | null {
  const n = parseInt(text.replace(/\D/g, ''), 10)
  if (Number.isNaN(n) || n < 1 || n > len) return null
  return n - 1
}

function isYes(low: string): boolean {
  return /\b(sim|s|isso|confirmo|confirmar|ok|pode|claro|quero)\b/.test(low)
}

