/**
 * Contrato de IPC compartilhado entre main <-> preload <-> renderer.
 * Mantém os nomes de canais e os tipos em um só lugar para evitar divergência.
 */

// ---- Canais invocáveis (renderer -> main, com resposta) ----
export const IpcInvoke = {
  getConfig: 'config:get',
  saveConfig: 'config:save',
  testEagenda: 'eagenda:test',
  waStart: 'wa:start',
  waStop: 'wa:stop',
  waStatus: 'wa:status',
  waLogout: 'wa:logout',
  botSetEnabled: 'bot:set-enabled'
} as const

// ---- Eventos (main -> renderer, push) ----
export const IpcEvent = {
  waState: 'wa:state',       // mudança de estado da conexão
  waQr: 'wa:qr',             // novo QR (dataURL) para exibir
  logEntry: 'log:entry'      // linha de log / conversa ao vivo
} as const

// ---- Estados da conexão WhatsApp ----
export type WaConnectionState =
  | 'disconnected'   // parado
  | 'initializing'   // subindo o cliente
  | 'qr'             // aguardando leitura do QR
  | 'authenticated'  // QR lido, sincronizando
  | 'connected'      // pronto para operar
  | 'auth_failure'   // falha de autenticação
  | 'conflict'       // sessão aberta em outro lugar

export interface WaStatus {
  state: WaConnectionState
  me?: { pushname?: string; number?: string }
  qrDataUrl?: string
  lastError?: string
  botEnabled: boolean
}

// ---- Configuração persistida ----
/** As 3 plataformas de produção + homolog compartilham a MESMA API v3;
 *  só muda a URL base. */
export type EagendaPlatform = 'minhaagendavirtual' | 'eagenda' | 'eagendas' | 'homolog'

export interface BotConfig {
  eagendaToken: string          // token da API (enviado como Bearer)
  platform: EagendaPlatform
  eagendaBaseUrlOverride?: string
  openaiApiKey: string          // opcional; vazio = modo menu determinístico
  openaiModel: string
  // Comportamento do bot
  botEnabled: boolean
  greetingMessage: string
  fallbackMessage: string
  humanHandoffKeyword: string   // palavra que faz o bot silenciar e chamar um humano
  officeHoursOnly: boolean
  minReplyDelayMs: number       // humanização: atraso mínimo antes de responder
  maxReplyDelayMs: number       // humanização: atraso máximo
  reminderPollMinutes: number   // frequência do polling de lembretes
  termsAccepted: boolean        // se o usuário já aceitou os termos (1ª execução)
}

/** Config segura para enviar ao renderer: segredos vêm mascarados. */
export interface SafeBotConfig extends Omit<BotConfig, 'eagendaToken' | 'openaiApiKey'> {
  eagendaTokenSet: boolean
  openaiApiKeySet: boolean
  eagendaTokenMasked: string
  openaiApiKeyMasked: string
}

/** Payload de salvamento: segredos são opcionais (só reescreve se enviado). */
export type SaveConfigInput = Partial<Omit<BotConfig, 'eagendaToken' | 'openaiApiKey'>> & {
  eagendaToken?: string
  openaiApiKey?: string
}

export interface LogEntry {
  ts: number
  level: 'info' | 'warn' | 'error' | 'chat'
  source: 'wa' | 'eagenda' | 'bot' | 'app'
  message: string
  // Para linhas de conversa:
  direction?: 'in' | 'out'
  contact?: string
}

export interface TestResult {
  ok: boolean
  detail: string
}
