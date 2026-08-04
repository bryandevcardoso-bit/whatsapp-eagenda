import type { BotConfig } from '../../shared/ipc'
import type { IncomingMessage } from '../whatsapp/WhatsAppService'
import { EagendaClient } from '../eagenda/EagendaClient'
import { BotTools, type ToolContext } from './tools'
import { MenuEngine } from './MenuEngine'
import { OpenAiEngine } from './OpenAiEngine'
import { providerInfo, type AiProvider, type AiProviderInfo } from './aiProviders'
import { SessionStore, type Session } from './session'
import { normalizePhone, phoneFromText, phoneFromWhatsApp } from './phone'
import { logger } from '../logger'

const RESET_WORDS = ['menu', 'inicio', 'início', 'voltar', 'recomeçar', 'recomecar']

/**
 * Roteia cada mensagem para o modo IA (se houver chave OpenAI) ou para o modo
 * menu determinístico. Mantém a sessão por telefone e cuida do handoff humano.
 * A camada de ferramentas (BotTools) sobre o EagendaClient é a mesma nos dois modos.
 */
export class ConversationEngine {
  private store = new SessionStore()

  // Componentes reconstruídos quando a configuração relevante muda.
  private signature = ''
  private client!: EagendaClient
  private tools!: BotTools
  private menu!: MenuEngine
  private ai: OpenAiEngine | null = null

  constructor(private readonly getConfig: () => BotConfig) {}

  private ensure(cfg: BotConfig): void {
    const sig = [
      cfg.eagendaToken,
      cfg.platform,
      cfg.eagendaBaseUrlOverride,
      cfg.aiProvider,
      cfg.openaiApiKey,
      cfg.openaiModel
    ].join('|')
    if (sig === this.signature && this.client) return

    this.signature = sig
    this.client = new EagendaClient(cfg)
    this.tools = new BotTools(this.client)
    this.menu = new MenuEngine(this.client, () => this.tools.getCalendars())

    const info = providerInfo(cfg.aiProvider)
    this.ai = cfg.openaiApiKey
      ? new OpenAiEngine({
          apiKey: cfg.openaiApiKey,
          model: resolveChatModel(cfg.aiProvider, cfg.openaiModel, info),
          baseURL: info.baseURL,
          transcriptionModel: info.transcriptionModel
        })
      : null
    logger.info(
      'bot',
      `Motor de conversa pronto (modo ${this.ai ? `IA · ${info.label}` : 'menu'}).`
    )
  }

  async handle(msg: IncomingMessage): Promise<string | null> {
    const cfg = this.getConfig()
    this.ensure(cfg)

    // Resolve o texto da mensagem, tratando áudio e outros arquivos.
    let text = msg.body.trim()
    if (msg.kind === 'audio') {
      if (this.ai && msg.media) {
        try {
          text = await this.ai.transcribe(msg.media.data, msg.media.mimetype)
          logger.info('bot', `Áudio transcrito: "${text}"`)
        } catch (err) {
          logger.error('bot', `Falha ao transcrever áudio: ${(err as Error).message}`)
          return 'Não consegui entender o áudio 😕. Pode escrever sua mensagem, por favor?'
        }
      } else {
        return 'Recebi seu áudio 🎧, mas por aqui só consigo ler mensagens de texto. Pode escrever, por favor?'
      }
    } else if (msg.kind === 'other') {
      return 'Recebi seu arquivo, mas só consigo ajudar por mensagens de texto para agendamentos. Pode escrever o que precisa? 🙂'
    }

    if (!text) return null

    const session = this.store.get(msg.phone, msg.contactName)
    const low = text.toLowerCase()

    // Handoff humano por palavra-chave configurável (tem prioridade).
    const handoffWord = cfg.humanHandoffKeyword.trim().toLowerCase()
    if (handoffWord && low.includes(handoffWord)) {
      session.handedOff = true
      logger.info('bot', `Handoff solicitado por ${msg.contactName}.`)
      return 'Certo! Vou encaminhar você para um atendente. Um instante, por favor. 🙂'
    }

    // Já em atendimento humano: bot fica em silêncio, exceto se pedirem o menu.
    if (session.handedOff) {
      if (RESET_WORDS.includes(low)) {
        this.store.reset(msg.phone)
      } else {
        return null
      }
    }

    // Resolve o telefone real do cliente. O WhatsApp às vezes entrega um LID
    // (id opaco) em vez do número; nesse caso perguntamos uma vez e guardamos.
    if (!session.clientPhone) {
      const fromWa = phoneFromWhatsApp(msg.phone)
      if (fromWa) {
        session.clientPhone = fromWa
      } else {
        const phoneMsg = this.collectPhone(session, text)
        if (phoneMsg) return phoneMsg // ainda coletando o telefone
      }
    }

    const ctx: ToolContext = {
      phone: session.clientPhone ?? normalizePhone(msg.phone),
      contactName: msg.contactName
    }

    try {
      if (this.ai) {
        return await this.ai.reply(session, text, this.tools, ctx, this.companyHint(cfg))
      }
      return await this.menu.reply(session, text, ctx)
    } catch (err) {
      logger.error('bot', `Erro no motor de conversa: ${(err as Error).message}`)
      return cfg.fallbackMessage
    }
  }

  /**
   * Coleta o telefone quando o WhatsApp não forneceu um número válido (LID).
   * Retorna a mensagem a enviar enquanto ainda coleta, ou null quando já obteve
   * o telefone (aí o fluxo normal segue).
   */
  private collectPhone(session: Session, text: string): string | null {
    if (session.awaitingPhone) {
      const typed = phoneFromText(text)
      if (typed) {
        session.clientPhone = typed
        session.awaitingPhone = false
        logger.info('bot', `Telefone informado pelo cliente: ${typed}`)
        // Não tratamos a mensagem do número como comando; pedimos o próximo passo.
        return 'Perfeito, obrigado! ✅ Como posso ajudar? (digite *menu* para ver as opções)'
      }
      return 'Não consegui identificar o número. 📱 Envie seu telefone com DDD, por exemplo: *38 99999-9999*.'
    }
    session.awaitingPhone = true
    return 'Antes de começar, me confirme seu telefone com DDD (ex.: *38 99999-9999*), por favor. 📱'
  }

  private companyHint(cfg: BotConfig): string {
    // Dá ao modelo o tom desejado; os detalhes (agendas/horários) ele obtém
    // pelas ferramentas.
    const parts = [
      `Contexto: você atende pelo WhatsApp oficial da empresa. Mensagem de saudação preferida: "${cfg.greetingMessage}".`
    ]
    if (cfg.aiInstructions?.trim()) {
      parts.push(
        `Instruções específicas da empresa (siga-as à risca, respeitando as regras acima):\n${cfg.aiInstructions.trim()}`
      )
    }
    return parts.join('\n')
  }
}

/**
 * Escolhe o modelo de chat do provedor. Se o modelo salvo claramente pertence a
 * OUTRO provedor (ex.: 'gpt-4o-mini' salvo mas provedor = Groq), ignora e usa o
 * padrão do provedor atual — evita mandar modelo inexistente e tomar 404.
 */
function resolveChatModel(provider: AiProvider, stored: string, info: AiProviderInfo): string {
  const m = (stored || '').trim()
  if (!m) return info.defaultChatModel
  const looksOpenAi = /^(gpt-|o1|o3|chatgpt|text-|davinci)/i.test(m)
  const looksOpenModel = /(llama|mixtral|gemma|qwen|deepseek)/i.test(m)
  if (provider === 'groq' && looksOpenAi) return info.defaultChatModel
  if (provider === 'openai' && looksOpenModel) return info.defaultChatModel
  return m
}

