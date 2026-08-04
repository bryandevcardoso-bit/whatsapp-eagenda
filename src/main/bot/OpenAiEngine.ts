import OpenAI, { toFile } from 'openai'
import type { Session } from './session'
import type { BotTools, ToolContext } from './tools'
import { logger } from '../logger'

const MAX_TOOL_ROUNDS = 6
const MAX_HISTORY = 24

/**
 * Modo IA: conduz a conversa com a OpenAI usando function calling.
 * As ferramentas de agendamento (BotTools) são expostas ao modelo, que decide
 * quando consultar horários, agendar, cancelar, etc.
 */
export interface OpenAiEngineOptions {
  apiKey: string
  model: string
  /** undefined = endpoint padrão da OpenAI; definido = provedor compatível (ex.: Groq). */
  baseURL?: string
  /** Modelo de transcrição (whisper-1 na OpenAI, whisper-large-v3 no Groq). */
  transcriptionModel: string
}

/**
 * Motor de IA compatível com a API da OpenAI. Serve tanto a OpenAI quanto
 * provedores compatíveis (Groq) — muda só a baseURL e os modelos.
 */
export class OpenAiEngine {
  private client: OpenAI
  private readonly model: string
  private readonly transcriptionModel: string

  constructor(opts: OpenAiEngineOptions) {
    this.model = opts.model
    this.transcriptionModel = opts.transcriptionModel
    this.client = new OpenAI({ apiKey: opts.apiKey, baseURL: opts.baseURL })
  }

  /** Transcreve um áudio (voz do WhatsApp) para texto (Whisper). */
  async transcribe(base64: string, mimetype: string): Promise<string> {
    const buf = Buffer.from(base64, 'base64')
    const ext = mimetype.includes('ogg') ? 'ogg' : mimetype.includes('mp4') || mimetype.includes('mpeg') ? 'mp3' : 'wav'
    const file = await toFile(buf, `audio.${ext}`, { type: mimetype })
    const res = await this.client.audio.transcriptions.create({ file, model: this.transcriptionModel })
    return res.text.trim()
  }

  private systemPrompt(companyHint: string, clientPhone: string): string {
    const now = new Date()
    const today = now.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })
    const weekday = now.toLocaleDateString('pt-BR', { weekday: 'long', timeZone: 'America/Sao_Paulo' })
    return [
      'Você é um assistente virtual de agendamentos que atende clientes pelo WhatsApp da empresa.',
      `Hoje é ${weekday}, ${today} (fuso America/Sao_Paulo).`,
      companyHint,
      'Regras:',
      '- Seja breve, cordial e escreva como no WhatsApp (frases curtas, pode usar emojis com moderação).',
      '- FORMATAÇÃO DO WHATSAPP: negrito é *um asterisco só* (nunca **); itálico é _assim_.',
      '  NUNCA use links markdown [texto](url) nem tabelas — cole a URL crua (o WhatsApp já vira link).',
      '- Use SEMPRE as ferramentas para consultar horários e efetuar ações; nunca invente horários, códigos ou disponibilidade.',
      '- DIAS DA SEMANA: NUNCA calcule/adivinhe de cabeça a que data corresponde um dia da semana ("quinta", "amanhã") — você erra. Chame listar_dias_disponiveis: ela traz, para cada data, os campos "dia_semana" e "data". Escolha a data cujo "dia_semana" corresponde ao pedido e só então chame listar_horarios com essa data. Ao falar de um dia, use sempre o "data"/"dia_semana" da ferramenta.',
      `- CONFIRMAÇÃO OBRIGATÓRIA ANTES DE AGENDAR: em TODOS os casos, confirme os dados com o cliente sugerindo o que você já tem. Diga algo como: "Vou agendar com estes dados — Nome: <nome>, Telefone: ${clientPhone}. Confirma?" e só agende após o cliente confirmar.`,
      '- NOME: exija nome E sobrenome. Se vier só o primeiro nome ("Bruce"), peça o sobrenome. Use EXATAMENTE o que o cliente informar — NUNCA invente nem use placeholders ("Seu nome completo", "Nome Sobrenome"). Nunca agende só com o primeiro nome.',
      `- TELEFONE: sugira o número detectado (${clientPhone}). Se o cliente confirmar, use-o; se informar outro, passe o novo em "telefone".`,
      `- AGENDAR PARA OUTRA PESSOA: avise que, por regra, o agendamento ficará associado ao SEU número (${clientPhone}) — e que o ideal é a própria pessoa entrar em contato para agendar em nome dela. Se mesmo assim o cliente quiser prosseguir, agende com o NOME COMPLETO da pessoa; o telefone permanece o do cliente (NÃO peça o telefone da outra pessoa).`,
      '- Antes de CANCELAR ou REMARCAR, confirme com o cliente qual agendamento.',
      '- Ao listar horários, ofereça poucas opções claras. Ao concluir uma ação, confirme o que foi feito (dia, hora e código).',
      '- Se o horário pedido NÃO estiver livre, NÃO apenas recuse: ofereça proativamente os horários mais próximos disponíveis naquele dia. Se o dia inteiro estiver cheio, use listar_dias_disponiveis e sugira os próximos dias com vaga.',
      '- SEMPRE que agendar, remarcar ou confirmar, envie ao cliente o link do recibo (campo "recibo" retornado pela ferramenta) e o status, no formato: "Seu agendamento foi confirmado para <dia> às <hora>. Link do seu recibo: <recibo>. Status: <status>".',
      '- Ao LISTAR agendamentos (meus_agendamentos), mostre para cada um o dia/hora e o LINK do recibo (campo "recibo") — o cliente precisa do link, não do código. Cole a URL crua (nunca [texto](url)). Evite negrito em listas.',
      '- Se o pedido não for sobre agendamento, responda educadamente que só ajuda com agendamentos.',
      '- Se o cliente pedir para falar com um atendente/humano, diga que vai encaminhar.'
    ]
      .filter(Boolean)
      .join('\n')
  }

  async reply(
    session: Session,
    userText: string,
    tools: BotTools,
    ctx: ToolContext,
    companyHint: string
  ): Promise<string> {
    session.ai.push({ role: 'user', content: userText })
    this.trim(session)

    const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
      { role: 'system', content: this.systemPrompt(companyHint, ctx.phone) },
      ...session.ai
    ]

    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      const res = await this.client.chat.completions.create({
        model: this.model,
        messages,
        tools: tools.definitions(),
        tool_choice: 'auto',
        temperature: 0.3
      })
      const msg = res.choices[0]?.message
      if (!msg) return 'Desculpe, tive um problema para responder. Pode repetir?'

      messages.push(msg)
      session.ai.push(msg)

      const toolCalls = msg.tool_calls ?? []
      if (toolCalls.length === 0) {
        return msg.content?.trim() || 'Certo!'
      }

      // Executa cada tool call e devolve os resultados ao modelo.
      for (const call of toolCalls) {
        if (call.type !== 'function') continue
        let args: Record<string, unknown> = {}
        try {
          args = call.function.arguments ? JSON.parse(call.function.arguments) : {}
        } catch {
          /* argumentos inválidos; segue com {} */
        }
        logger.info('bot', `IA -> ${call.function.name}(${call.function.arguments || ''})`)
        const result = await tools.execute(call.function.name, args, ctx)
        const toolMsg: OpenAI.Chat.Completions.ChatCompletionToolMessageParam = {
          role: 'tool',
          tool_call_id: call.id,
          content: result
        }
        messages.push(toolMsg)
        session.ai.push(toolMsg)
      }
    }

    return 'Consegui processar parte do seu pedido, mas precisei parar. Pode me dizer de novo o que precisa?'
  }

  /** Mantém o histórico limitado, sem deixar mensagens 'tool' órfãs no início. */
  private trim(session: Session): void {
    if (session.ai.length <= MAX_HISTORY) return
    session.ai = session.ai.slice(-MAX_HISTORY)
    while (session.ai.length && session.ai[0].role === 'tool') {
      session.ai.shift()
    }
  }
}
