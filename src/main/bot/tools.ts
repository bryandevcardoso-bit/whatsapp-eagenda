import type OpenAI from 'openai'
import type { EagendaClient } from '../eagenda/EagendaClient'
import type { Calendar } from '../eagenda/types'
import { formatDateTimeBR, formatDayBR, weekdayName } from './format'
import { normalizePhone } from './phone'
import { isFullName } from './name'

export interface ToolContext {
  phone: string // E.164 do cliente (vem do WhatsApp)
  contactName: string
}

interface ToolSpec {
  def: OpenAI.Chat.Completions.ChatCompletionTool
  run: (args: Record<string, unknown>, ctx: ToolContext) => Promise<string>
}

/**
 * Ferramentas de agendamento sobre o EagendaClient.
 * São a única porta de escrita do bot; tanto o modo IA quanto o menu passam
 * por aqui. O telefone do cliente vem do WhatsApp (ToolContext), então o bot
 * nunca precisa perguntá-lo.
 */
export class BotTools {
  private calendarsCache: { at: number; data: Calendar[] } | null = null

  constructor(private readonly client: EagendaClient) {}

  async getCalendars(): Promise<Calendar[]> {
    if (this.calendarsCache && Date.now() - this.calendarsCache.at < 5 * 60_000) {
      return this.calendarsCache.data
    }
    const data = (await this.client.listCalendars()).filter((c) => c.is_active && !c.is_internal)
    this.calendarsCache = { at: Date.now(), data }
    return data
  }

  /** Resolve a agenda: pela chave, ou a única existente, senão null. */
  private async resolveCalendar(key?: string): Promise<Calendar | null> {
    const cals = await this.getCalendars()
    if (key) return cals.find((c) => c.calendar_key === key) ?? null
    return cals.length === 1 ? cals[0] : null
  }

  // -- Definições + implementações das ferramentas (para o modo IA) -----------

  private specs(): ToolSpec[] {
    return [
      {
        def: {
          type: 'function',
          function: {
            name: 'listar_agendas',
            description:
              'Lista as agendas/serviços disponíveis para agendamento. Use quando houver mais de uma opção e for preciso o cliente escolher.',
            parameters: { type: 'object', properties: {} }
          }
        },
        run: async () => {
          const cals = await this.getCalendars()
          if (!cals.length) return 'Nenhuma agenda disponível.'
          return JSON.stringify(
            cals.map((c) => ({ calendar_key: c.calendar_key, nome: c.calendar_name }))
          )
        }
      },
      {
        def: {
          type: 'function',
          function: {
            name: 'listar_dias_disponiveis',
            description: 'Lista os próximos dias que têm horários livres em uma agenda.',
            parameters: {
              type: 'object',
              properties: {
                calendar_key: { type: 'string', description: 'Chave da agenda (opcional se só houver uma).' }
              }
            }
          }
        },
        run: async (args) => {
          const cal = await this.resolveCalendar(args.calendar_key as string | undefined)
          if (!cal) return 'PRECISA_ESCOLHER_AGENDA: use listar_agendas primeiro.'
          const days = (await this.client.listDays(cal.calendar_key))
            .filter((d) => d.is_active && !d.is_blocked && d.available_slots > 0)
            .sort((a, b) => a.day.localeCompare(b.day))
            .slice(0, 14)
          if (!days.length) return 'Não há dias com horários livres no momento.'
          // Inclui o rótulo COM o dia da semana; o modelo NÃO deve calcular datas.
          return JSON.stringify(
            days.map((d) => ({
              dia: d.day,
              dia_semana: weekdayName(d.day),
              data: formatDayBR(d.day),
              vagas: d.available_slots
            }))
          )
        }
      },
      {
        def: {
          type: 'function',
          function: {
            name: 'listar_horarios',
            description: 'Lista os horários livres de um dia específico (formato do dia: YYYY-MM-DD).',
            parameters: {
              type: 'object',
              properties: {
                dia: { type: 'string', description: 'Data no formato YYYY-MM-DD.' },
                calendar_key: { type: 'string', description: 'Chave da agenda (opcional se só houver uma).' }
              },
              required: ['dia']
            }
          }
        },
        run: async (args) => {
          const cal = await this.resolveCalendar(args.calendar_key as string | undefined)
          if (!cal) return 'PRECISA_ESCOLHER_AGENDA: use listar_agendas primeiro.'
          const dia = String(args.dia)
          const slots = await this.client.listAvailableSlots(cal.calendar_key, dia)
          // Inclui o dia da semana REAL para o modelo não confundir a data pedida.
          const cabecalho = { dia, dia_semana: weekdayName(dia), data: formatDayBR(dia) }
          if (!slots.length) return JSON.stringify({ ...cabecalho, horarios: [], aviso: 'Sem horários livres nesse dia.' })
          return JSON.stringify({
            ...cabecalho,
            horarios: slots
              .sort((a, b) => a.start_date.localeCompare(b.start_date))
              .map((s) => ({ inicio: s.start_date, hora: formatDateTimeBR(s.start_date) }))
          })
        }
      },
      {
        def: {
          type: 'function',
          function: {
            name: 'agendar',
            description:
              'Cria um agendamento no horário escolhido, SEMPRE após o cliente confirmar nome e telefone. ' +
              'Use o "inicio" exatamente como retornado por listar_horarios. "nome" é OBRIGATÓRIO e deve ser o nome COMPLETO confirmado. ' +
              'O agendamento fica associado ao telefone do WhatsApp do cliente (inclusive quando for para outra pessoa). ' +
              'Só use "telefone" se o cliente CORRIGIR o próprio número; nunca peça o telefone de terceiros.',
            parameters: {
              type: 'object',
              properties: {
                inicio: { type: 'string', description: 'Data/hora de início (campo "inicio" de listar_horarios).' },
                nome: {
                  type: 'string',
                  description: 'Nome completo confirmado pelo cliente para o agendamento. Obrigatório.'
                },
                telefone: {
                  type: 'string',
                  description:
                    'Use SOMENTE se o cliente corrigir o próprio telefone. Sem isso, usa o número do WhatsApp do cliente.'
                },
                calendar_key: { type: 'string', description: 'Chave da agenda (opcional se só houver uma).' }
              },
              required: ['inicio', 'nome']
            }
          }
        },
        run: async (args, ctx) => {
          const cal = await this.resolveCalendar(args.calendar_key as string | undefined)
          if (!cal) return 'PRECISA_ESCOLHER_AGENDA: use listar_agendas primeiro.'
          const nome = String(args.nome || '')
          // Backstop: nunca agenda só com o primeiro nome.
          if (!isFullName(nome)) {
            return 'ERRO: NOME_INCOMPLETO — peça o nome COMPLETO (nome e sobrenome) ao cliente antes de agendar.'
          }
          const phone = args.telefone ? normalizePhone(String(args.telefone)) : ctx.phone
          const appt = await this.client.createAppointment({
            calendarKey: cal.calendar_key,
            startDateTime: String(args.inicio),
            attendees: [{ name: nome, phone }],
            status: 'CONFIRMED',
            accountSlug: cal.account_slug,
            accountKey: cal.account_key
          })
          return JSON.stringify({
            ok: true,
            appointment_key: appt.appointment_key,
            codigo: appt.search_code,
            status: appt.status,
            quando: formatDateTimeBR(appt.start.dateTime),
            agenda: appt.calendar.calendar_name,
            recibo: this.client.receiptUrl(appt.account_slug, appt.appointment_key)
          })
        }
      },
      {
        def: {
          type: 'function',
          function: {
            name: 'meus_agendamentos',
            description: 'Lista os agendamentos ativos (não cancelados) do cliente atual, pelo telefone.',
            parameters: { type: 'object', properties: {} }
          }
        },
        run: async (_args, ctx) => {
          const appts = await this.client.listAppointmentsByPhone(ctx.phone, { onlyUpcoming: true })
          if (!appts.length) return 'Nenhum agendamento ativo encontrado para este telefone.'
          return JSON.stringify(
            appts.map((a) => ({
              appointment_key: a.appointment_key,
              codigo: a.search_code,
              quando: formatDateTimeBR(a.start.dateTime),
              agenda: a.calendar.calendar_name,
              status: a.status,
              recibo: this.client.receiptUrl(a.account_slug, a.appointment_key)
            }))
          )
        }
      },
      {
        def: {
          type: 'function',
          function: {
            name: 'confirmar_agendamento',
            description: 'Confirma a presença em um agendamento existente.',
            parameters: {
              type: 'object',
              properties: { appointment_key: { type: 'string' } },
              required: ['appointment_key']
            }
          }
        },
        run: async (args) => {
          const a = await this.client.confirm(String(args.appointment_key))
          return JSON.stringify({
            ok: true,
            status: a.status,
            quando: formatDateTimeBR(a.start.dateTime),
            recibo: this.client.receiptUrl(a.account_slug, a.appointment_key)
          })
        }
      },
      {
        def: {
          type: 'function',
          function: {
            name: 'cancelar_agendamento',
            description: 'Cancela um agendamento. Confirme com o cliente antes de chamar.',
            parameters: {
              type: 'object',
              properties: { appointment_key: { type: 'string' } },
              required: ['appointment_key']
            }
          }
        },
        run: async (args) => {
          const a = await this.client.cancel(String(args.appointment_key))
          return JSON.stringify({ ok: true, status: a.status })
        }
      },
      {
        def: {
          type: 'function',
          function: {
            name: 'remarcar_agendamento',
            description:
              'Remarca um agendamento para um novo horário. Use o "inicio" de listar_horarios como novo_inicio.',
            parameters: {
              type: 'object',
              properties: {
                appointment_key: { type: 'string' },
                novo_inicio: { type: 'string', description: 'Nova data/hora (campo "inicio" de listar_horarios).' }
              },
              required: ['appointment_key', 'novo_inicio']
            }
          }
        },
        run: async (args) => {
          const a = await this.client.reschedule(String(args.appointment_key), String(args.novo_inicio))
          return JSON.stringify({
            ok: true,
            appointment_key: a.appointment_key,
            quando: formatDateTimeBR(a.start.dateTime),
            status: a.status,
            recibo: this.client.receiptUrl(a.account_slug, a.appointment_key)
          })
        }
      }
    ]
  }

  /** Definições no formato de tools da OpenAI. */
  definitions(): OpenAI.Chat.Completions.ChatCompletionTool[] {
    return this.specs().map((s) => s.def)
  }

  // (helper de telefone abaixo do módulo)

  /** Executa uma tool pelo nome; erros viram texto para o modelo reagir. */
  async execute(name: string, args: Record<string, unknown>, ctx: ToolContext): Promise<string> {
    const spec = this.specs().find((s) => s.def.function.name === name)
    if (!spec) return `ERRO: ferramenta desconhecida "${name}".`
    try {
      return await spec.run(args, ctx)
    } catch (err) {
      return `ERRO: ${(err as Error).message}`
    }
  }
}
