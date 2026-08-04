import { app } from 'electron'
import { join } from 'path'
import { EventEmitter } from 'events'
import QRCode from 'qrcode'
import { Client, LocalAuth, type Message } from 'whatsapp-web.js'
import type { WaConnectionState, WaStatus } from '../../shared/ipc'
import { logger } from '../logger'
import { toWhatsApp } from '../bot/format'

export interface IncomingMessage {
  from: string          // ex.: 55119...@c.us
  phone: string         // só dígitos
  contactName: string
  body: string
  isGroup: boolean
  /** Tipo do conteúdo: texto, áudio (voz/arquivo) ou outro (imagem/doc/figurinha...). */
  kind: 'text' | 'audio' | 'other'
  /** Mídia baixada (só para áudio, para transcrição). */
  media?: { mimetype: string; data: string }
}

/** Assinatura que o motor de conversa (milestone futuro) irá implementar. */
export type MessageHandler = (msg: IncomingMessage) => Promise<string | null>

interface WhatsAppServiceOptions {
  /** Chamado a cada mensagem recebida quando o bot está habilitado.
   *  Retorna o texto de resposta, ou null para não responder. */
  onMessage?: MessageHandler
  /** Se o bot está habilitado (controla se respondemos automaticamente). */
  isBotEnabled: () => boolean
  humanization: () => { minMs: number; maxMs: number }
}

/**
 * Encapsula o cliente whatsapp-web.js: ciclo de vida, sessão persistente,
 * QR, estado da conexão e envio "humanizado" de mensagens.
 *
 * IMPORTANTE: automação sobre o WhatsApp Web viola os Termos da Meta e pode
 * levar ao banimento do número. Esta classe aplica atrasos e simulação de
 * digitação para reduzir (não eliminar) esse risco.
 */
export class WhatsAppService extends EventEmitter {
  private client: Client | null = null
  private state: WaConnectionState = 'disconnected'
  private qrDataUrl?: string
  private lastError?: string
  private me?: { pushname?: string; number?: string }
  private starting = false

  constructor(private readonly opts: WhatsAppServiceOptions) {
    super()
  }

  getStatus(): WaStatus {
    return {
      state: this.state,
      me: this.me,
      qrDataUrl: this.state === 'qr' ? this.qrDataUrl : undefined,
      lastError: this.lastError,
      botEnabled: this.opts.isBotEnabled()
    }
  }

  private setState(state: WaConnectionState, error?: string): void {
    this.state = state
    this.lastError = error
    if (state !== 'qr') this.qrDataUrl = undefined
    this.emit('status', this.getStatus())
  }

  async start(): Promise<void> {
    if (this.client || this.starting) {
      logger.warn('wa', 'start() ignorado: cliente já iniciado.')
      return
    }
    this.starting = true
    this.setState('initializing')
    logger.info('wa', 'Inicializando cliente do WhatsApp...')

    const sessionPath = join(app.getPath('userData'), 'wa-session')

    this.client = new Client({
      authStrategy: new LocalAuth({ clientId: 'eagenda-bot', dataPath: sessionPath }),
      takeoverOnConflict: true,
      takeoverTimeoutMs: 10_000,
      // A Meta atualiza o WhatsApp Web com frequência. Se o whatsapp-web.js
      // usa um HTML defasado, o celular escaneia o QR e mostra
      // "não foi possível conectar". Apontamos aqui para um HTML mantido pela
      // comunidade (repositório wa-version), que é atualizado a cada release
      // do WhatsApp Web. O arquivo é baixado 1x e cacheado localmente.
      // Se voltar a dar erro no futuro, basta atualizar a versão abaixo
      // consultando https://github.com/wppconnect-team/wa-version/tree/main/html
      webVersionCache: {
        type: 'remote',
        remotePath:
          'https://raw.githubusercontent.com/wppconnect-team/wa-version/main/html/2.3000.1044344916-alpha.html'
      },
      puppeteer: {
        headless: true,
        args: [
          '--no-sandbox',
          '--disable-setuid-sandbox',
          '--disable-dev-shm-usage',
          '--disable-gpu',
          // Reduz a chance da Meta detectar automação (não elimina).
          '--disable-blink-features=AutomationControlled'
        ]
      }
    })

    this.wireEvents(this.client)

    try {
      await this.client.initialize()
    } catch (err) {
      const message = (err as Error).message
      logger.error('wa', `Falha ao inicializar: ${message}`)
      this.setState('auth_failure', message)
      await this.destroyClient()
    } finally {
      this.starting = false
    }
  }

  private wireEvents(client: Client): void {
    client.on('qr', async (qr) => {
      try {
        this.qrDataUrl = await QRCode.toDataURL(qr, { margin: 1, width: 320 })
        logger.info('wa', 'Novo QR gerado — escaneie no WhatsApp do celular.')
        this.setState('qr')
        this.emit('qr', this.qrDataUrl)
      } catch (err) {
        logger.error('wa', `Erro ao gerar QR: ${(err as Error).message}`)
      }
    })

    client.on('authenticated', () => {
      logger.info('wa', 'Autenticado. Sincronizando...')
      this.setState('authenticated')
    })

    client.on('auth_failure', (m) => {
      logger.error('wa', `Falha de autenticação: ${m}`)
      this.setState('auth_failure', String(m))
    })

    client.on('ready', () => {
      const info = client.info
      this.me = {
        pushname: info?.pushname,
        number: info?.wid?.user
      }
      logger.info('wa', `Conectado como ${this.me.pushname ?? ''} (${this.me.number ?? '?'}).`)
      this.setState('connected')
    })

    client.on('change_state', (s) => {
      const st = String(s)
      logger.info('wa', `Estado interno: ${st}`)
      if (st === 'CONFLICT' || st === 'UNPAIRED') this.setState('conflict')
    })

    client.on('disconnected', async (reason) => {
      logger.warn('wa', `Desconectado: ${reason}`)
      this.me = undefined
      this.setState('disconnected', String(reason))
      await this.destroyClient()
    })

    client.on('message', (msg) => {
      void this.handleIncoming(msg)
    })
  }

  private async handleIncoming(msg: Message): Promise<void> {
    // Ignora status, mensagens próprias e (por ora) grupos.
    if (msg.fromMe) return
    if (msg.from === 'status@broadcast') return
    const isGroup = msg.from.endsWith('@g.us')

    // Classifica o tipo e IGNORA mensagens de sistema/protocolo do WhatsApp
    // (ex.: e2e_notification, notificações de grupo, chamadas, ciphertext,
    // mensagens apagadas). Elas não são conversa e não devem gerar resposta.
    const type = String(msg.type)
    const kind = classifyMessage(type)
    if (kind === 'ignore') return

    // ATENÇÃO: `msg.from` é o ID do chat. Com o novo sistema de LID do WhatsApp,
    // esse ID (e às vezes `contact.number`) NÃO é o telefone real, e sim um
    // identificador opaco. Resolvemos o telefone tentando, em ordem:
    // getFormattedNumber() -> contact.number -> id do chat (se for @c.us).
    const chatIdUser = msg.from.split('@')[0]
    const isLid = msg.from.endsWith('@lid')
    let phone = isLid ? '' : chatIdUser
    let contactName = chatIdUser
    try {
      const contact = await msg.getContact()
      contactName = contact.pushname || contact.name || chatIdUser
      let formatted = ''
      try {
        formatted = await contact.getFormattedNumber()
      } catch {
        /* alguns contatos não expõem número formatado */
      }
      const serialized = contact.id?._serialized ?? ''
      logger.info(
        'wa',
        `diag telefone: from=${msg.from} number=${contact.number ?? ''} formatted=${formatted} id=${serialized}`
      )
      phone = pickPhone([formatted, contact.number, isLid ? '' : chatIdUser]) || phone
    } catch {
      /* mantém o default */
    }

    const logBody = msg.body || (kind === 'audio' ? '[áudio]' : `[${type}]`)
    logger.chat('in', contactName, logBody)

    if (isGroup) return
    if (!this.opts.isBotEnabled()) return
    if (!this.opts.onMessage) return

    // Baixa a mídia apenas para áudio (transcrição). Outros tipos não baixamos.
    let media: IncomingMessage['media']
    if (kind === 'audio' && msg.hasMedia) {
      try {
        const m = await msg.downloadMedia()
        if (m) media = { mimetype: m.mimetype, data: m.data }
      } catch (err) {
        logger.warn('wa', `Falha ao baixar áudio: ${(err as Error).message}`)
      }
    }

    try {
      const reply = await this.opts.onMessage({
        from: msg.from,
        phone,
        contactName,
        body: msg.body,
        isGroup,
        kind,
        media
      })
      if (reply && reply.trim()) {
        await this.sendMessage(msg.from, reply)
      }
    } catch (err) {
      logger.error('bot', `Erro ao processar mensagem: ${(err as Error).message}`)
    }
  }

  /** Envio humanizado: presença + "digitando" + atraso proporcional. */
  async sendMessage(to: string, text: string): Promise<void> {
    if (!this.client || this.state !== 'connected') {
      logger.warn('wa', 'sendMessage ignorado: cliente não está conectado.')
      return
    }
    // Converte Markdown de chat para a formatação do WhatsApp (negrito *x*,
    // sem links [texto](url)). Vale para todas as saídas (IA e menu).
    const out = toWhatsApp(text)
    const { minMs, maxMs } = this.opts.humanization()
    const delay = this.pickDelay(out, minMs, maxMs)
    try {
      // "Digitando..." é cosmético e pode falhar em algumas versões do WhatsApp
      // Web — nunca deve impedir o envio de fato.
      try {
        const chat = await this.client.getChatById(to)
        await chat.sendStateTyping()
      } catch {
        /* ignora: seguimos direto para o envio */
      }
      await this.sleep(delay)
      await this.client.sendMessage(to, out)
      const contactName = to.split('@')[0]
      logger.chat('out', contactName, out)
    } catch (err) {
      const e = err as Error
      logger.error('wa', `Falha ao enviar mensagem: ${e.message || String(err)}`)
      if (e.stack) logger.error('wa', e.stack.split('\n').slice(0, 3).join(' | '))
    }
  }

  /** Atraso pseudo-aleatório baseado no tamanho do texto (mais humano). */
  private pickDelay(text: string, minMs: number, maxMs: number): number {
    const base = Math.min(maxMs, minMs + text.length * 30)
    const jitter = (base - minMs) * (0.4 + this.rand() * 0.6)
    return Math.round(minMs + jitter)
  }

  // Evita Math.random() direto por consistência; simples o bastante aqui.
  private rand(): number {
    return (Date.now() % 1000) / 1000
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((r) => setTimeout(r, ms))
  }

  async logout(): Promise<void> {
    if (this.client) {
      try {
        await this.client.logout()
        logger.info('wa', 'Logout efetuado; sessão removida.')
      } catch (err) {
        logger.error('wa', `Erro no logout: ${(err as Error).message}`)
      }
    }
    await this.destroyClient()
    this.me = undefined
    this.setState('disconnected')
  }

  async stop(): Promise<void> {
    await this.destroyClient()
    this.setState('disconnected')
  }

  private async destroyClient(): Promise<void> {
    if (!this.client) return
    const c = this.client
    this.client = null
    try {
      await c.destroy()
    } catch {
      /* ignore */
    }
  }

  isConnected(): boolean {
    return this.state === 'connected'
  }
}

/**
 * Escolhe o melhor candidato a telefone. Um telefone internacional real tem
 * 10–13 dígitos; um LID do WhatsApp costuma ter 14+ dígitos. Por isso
 * priorizamos o primeiro candidato dentro da faixa de telefone; se nenhum
 * couber, devolve o primeiro não-vazio (que a validação do eAgenda ainda pode
 * recusar, mas aí o diagnóstico já foi registrado).
 */
/**
 * Classifica a mensagem pelo tipo do whatsapp-web.js.
 * - 'text'  : mensagem de texto ('chat')
 * - 'audio' : voz/áudio ('ptt' | 'audio') -> transcrição
 * - 'other' : mídia real (imagem/vídeo/documento/figurinha) -> "só texto"
 * - 'ignore': notificações de sistema/protocolo -> não responder
 */
function classifyMessage(type: string): 'text' | 'audio' | 'other' | 'ignore' {
  if (type === 'chat') return 'text'
  if (type === 'ptt' || type === 'audio') return 'audio'
  if (type === 'image' || type === 'video' || type === 'document' || type === 'sticker') {
    return 'other'
  }
  // e2e_notification, notification_template, gp2, group_notification, call_log,
  // ciphertext, revoked, location, vcard, etc. -> não é conversa.
  return 'ignore'
}

function pickPhone(candidates: Array<string | null | undefined>): string {
  const cleaned = candidates.map((c) => (c ?? '').replace(/\D/g, '')).filter(Boolean)
  const phoneLike = cleaned.find((d) => d.length >= 10 && d.length <= 13)
  return phoneLike ?? cleaned[0] ?? ''
}
