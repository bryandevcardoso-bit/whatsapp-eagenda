import type OpenAI from 'openai'

/** Passos do fluxo determinístico (modo menu). */
export type MenuStep =
  | 'idle'
  | 'book_cal'
  | 'book_day'
  | 'book_slot'
  | 'book_name'
  | 'book_phone'
  | 'book_confirm'
  | 'cancel_pick'
  | 'cancel_confirm'
  | 'resched_pick'
  | 'resched_day'
  | 'resched_slot'
  | 'resched_confirm'
  | 'confirm_pick'

export interface MenuState {
  step: MenuStep
  calendarKey?: string
  calendarName?: string
  accountSlug?: string
  accountKey?: string
  day?: string
  offeredCalKeys?: string[] // índice -> calendar_key
  offeredDays?: string[] // índice -> "YYYY-MM-DD"
  offeredSlots?: string[] // índice -> start_date
  offeredApptKeys?: string[] // índice -> appointment_key
  pendingStart?: string // slot escolhido, aguardando confirmação
  pendingName?: string // nome confirmado para o agendamento
  pendingPhone?: string // telefone confirmado para o agendamento
  pendingApptKey?: string // agendamento escolhido (cancelar/remarcar/confirmar)
}

export interface Session {
  phone: string
  contactName: string
  updatedAt: number
  /** Telefone real do cliente (E.164), resolvido do WhatsApp ou perguntado. */
  clientPhone?: string
  /** Estamos aguardando o cliente digitar o telefone. */
  awaitingPhone?: boolean
  /** Cliente pediu atendente humano -> bot silencia até reiniciar a sessão. */
  handedOff: boolean
  /** Histórico para o modo IA. */
  ai: OpenAI.Chat.Completions.ChatCompletionMessageParam[]
  /** Estado do modo menu. */
  menu: MenuState
}

const TTL_MS = 2 * 60 * 60 * 1000 // 2h de inatividade encerram a sessão

export class SessionStore {
  private sessions = new Map<string, Session>()

  get(phone: string, contactName: string): Session {
    this.prune()
    let s = this.sessions.get(phone)
    if (!s) {
      s = this.fresh(phone, contactName)
      this.sessions.set(phone, s)
    }
    s.updatedAt = Date.now()
    if (contactName && contactName !== s.phone) s.contactName = contactName
    return s
  }

  reset(phone: string): void {
    const s = this.sessions.get(phone)
    if (s) {
      s.ai = []
      s.menu = { step: 'idle' }
      s.handedOff = false
      s.awaitingPhone = false
      // clientPhone é mantido de propósito: uma vez informado, não perguntamos de novo.
    }
  }

  private fresh(phone: string, contactName: string): Session {
    return {
      phone,
      contactName: contactName || phone,
      updatedAt: Date.now(),
      handedOff: false,
      ai: [],
      menu: { step: 'idle' }
    }
  }

  private prune(): void {
    const now = Date.now()
    for (const [phone, s] of this.sessions) {
      if (now - s.updatedAt > TTL_MS) this.sessions.delete(phone)
    }
  }
}
