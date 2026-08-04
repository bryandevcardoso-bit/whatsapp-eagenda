import { useEffect, useState } from 'react'
import { AI_PROVIDERS, type SafeBotConfig, type SaveConfigInput, type TestResult } from '@shared/ipc'

interface Props {
  config: SafeBotConfig
  onSaved: (cfg: SafeBotConfig) => void
}

export function Settings({ config, onSaved }: Props): JSX.Element {
  // Segredos: campos vazios = "não alterar"; digitar sobrescreve.
  const [eagendaToken, setEagendaToken] = useState('')
  const [openaiApiKey, setOpenaiApiKey] = useState('')
  const [form, setForm] = useState<SafeBotConfig>(config)
  const [toast, setToast] = useState<{ ok: boolean; msg: string } | null>(null)
  const [testing, setTesting] = useState(false)
  const [saving, setSaving] = useState(false)

  useEffect(() => setForm(config), [config])

  function set<K extends keyof SafeBotConfig>(key: K, value: SafeBotConfig[K]): void {
    setForm((f) => ({ ...f, [key]: value }))
  }

  async function save(): Promise<void> {
    setSaving(true)
    setToast(null)
    const payload: SaveConfigInput = {
      platform: form.platform,
      eagendaBaseUrlOverride: form.eagendaBaseUrlOverride,
      aiProvider: form.aiProvider,
      openaiModel: form.openaiModel,
      greetingMessage: form.greetingMessage,
      fallbackMessage: form.fallbackMessage,
      aiInstructions: form.aiInstructions,
      humanHandoffKeyword: form.humanHandoffKeyword,
      officeHoursOnly: form.officeHoursOnly,
      minReplyDelayMs: Number(form.minReplyDelayMs),
      maxReplyDelayMs: Number(form.maxReplyDelayMs),
      reminderPollMinutes: Number(form.reminderPollMinutes)
    }
    if (eagendaToken) payload.eagendaToken = eagendaToken
    if (openaiApiKey) payload.openaiApiKey = openaiApiKey

    const saved = await window.api.saveConfig(payload)
    onSaved(saved)
    setEagendaToken('')
    setOpenaiApiKey('')
    setToast({ ok: true, msg: 'Configuração salva.' })
    setSaving(false)
  }

  async function testEagenda(): Promise<void> {
    setTesting(true)
    setToast(null)
    // Se o usuário digitou um token novo, salva antes de testar.
    if (eagendaToken || form.platform !== config.platform) {
      await save()
    }
    const res: TestResult = await window.api.testEagenda()
    setToast({ ok: res.ok, msg: res.detail })
    setTesting(false)
  }

  return (
    <div style={{ maxWidth: 620 }}>
      <h2>Configurações</h2>

      <div className="section-title">eAgenda</div>
      <div className="field">
        <label>
          Token da API{' '}
          <span className={`badge ${config.eagendaTokenSet ? 'set' : ''}`}>
            {config.eagendaTokenSet ? `salvo · ${config.eagendaTokenMasked}` : 'não definido'}
          </span>
        </label>
        <input
          type="password"
          placeholder={config.eagendaTokenSet ? 'Deixe em branco para manter' : 'Cole o token aqui'}
          value={eagendaToken}
          onChange={(e) => setEagendaToken(e.target.value)}
        />
      </div>
      <div className="grid-2">
        <div className="field">
          <label>Plataforma</label>
          <select
            value={form.platform}
            onChange={(e) => set('platform', e.target.value as SafeBotConfig['platform'])}
          >
            <option value="minhaagendavirtual">Minha Agenda Virtual (minhaagendavirtual.com.br)</option>
            <option value="eagenda">eAgenda (eagenda.com.br)</option>
            <option value="eagendas">eAgendas (eagendas.com)</option>
            <option value="homolog">Homologação (testes)</option>
          </select>
        </div>
        <div className="field">
          <label>URL base (opcional, sobrepõe a região)</label>
          <input
            value={form.eagendaBaseUrlOverride || ''}
            placeholder="https://..."
            onChange={(e) => set('eagendaBaseUrlOverride', e.target.value)}
          />
        </div>
      </div>
      <button disabled={testing} onClick={testEagenda}>
        {testing ? 'Testando...' : 'Testar conexão'}
      </button>

      <div className="section-title">Inteligência artificial (opcional)</div>
      <div className="field">
        <label>Provedor de IA</label>
        <select
          value={form.aiProvider}
          onChange={(e) => {
            // Ao trocar de provedor, zera o modelo para usar o padrão do novo provedor.
            setForm((f) => ({
              ...f,
              aiProvider: e.target.value as SafeBotConfig['aiProvider'],
              openaiModel: ''
            }))
          }}
        >
          <option value="groq">Groq (grátis)</option>
          <option value="openai">OpenAI (pago)</option>
        </select>
        <p className="hint" style={{ marginTop: 6 }}>
          {AI_PROVIDERS[form.aiProvider].costNote}{' '}
          <a href={AI_PROVIDERS[form.aiProvider].keyUrl} target="_blank" rel="noreferrer">
            Pegar chave
          </a>
        </p>
      </div>
      <div className="field">
        <label>
          Chave da IA{' '}
          <span className={`badge ${config.openaiApiKeySet ? 'set' : ''}`}>
            {config.openaiApiKeySet ? `salva · ${config.openaiApiKeyMasked}` : 'sem IA (modo menu)'}
          </span>
        </label>
        <input
          type="password"
          placeholder={config.openaiApiKeySet ? 'Deixe em branco para manter' : 'Cole a chave (opcional)'}
          value={openaiApiKey}
          onChange={(e) => setOpenaiApiKey(e.target.value)}
        />
        <p className="hint" style={{ marginTop: 6 }}>
          Sem a chave, o bot funciona em modo menu determinístico. Com a chave, ele interpreta as
          mensagens de forma mais natural.
        </p>
      </div>
      <div className="field">
        <label>Modelo (opcional)</label>
        <input
          placeholder={AI_PROVIDERS[form.aiProvider].defaultChatModel}
          value={form.openaiModel}
          onChange={(e) => set('openaiModel', e.target.value)}
        />
      </div>
      <div className="field">
        <label>Instruções / contexto do negócio (só no modo IA)</label>
        <textarea
          rows={6}
          placeholder={
            'Descreva o negócio e regras para a IA seguir. Ex.:\n' +
            '- Somos a Clínica X, atendemos de seg a sex.\n' +
            '- Em caso de dúvida sobre convênio: responda que não atendemos por convênio.\n' +
            '- Ao sugerir horário, prefira os da manhã.'
          }
          value={form.aiInstructions}
          onChange={(e) => set('aiInstructions', e.target.value)}
        />
        <p className="hint" style={{ marginTop: 6 }}>
          Essas instruções são enviadas à IA junto de cada conversa. Use para dar contexto do
          negócio e respostas para casos específicos.
        </p>
      </div>

      <div className="section-title">Comportamento do bot</div>
      <div className="field">
        <label>Mensagem de boas-vindas</label>
        <textarea
          rows={2}
          value={form.greetingMessage}
          onChange={(e) => set('greetingMessage', e.target.value)}
        />
      </div>
      <div className="field">
        <label>Mensagem de fallback (quando não entende)</label>
        <textarea
          rows={2}
          value={form.fallbackMessage}
          onChange={(e) => set('fallbackMessage', e.target.value)}
        />
      </div>
      <div className="grid-2">
        <div className="field">
          <label>Palavra para chamar atendente</label>
          <input
            value={form.humanHandoffKeyword}
            onChange={(e) => set('humanHandoffKeyword', e.target.value)}
          />
        </div>
        <div className="field">
          <label>Polling de lembretes (min)</label>
          <input
            type="number"
            min={5}
            value={form.reminderPollMinutes}
            onChange={(e) => set('reminderPollMinutes', Number(e.target.value))}
          />
        </div>
      </div>
      <div className="grid-2">
        <div className="field">
          <label>Atraso mínimo de resposta (ms)</label>
          <input
            type="number"
            value={form.minReplyDelayMs}
            onChange={(e) => set('minReplyDelayMs', Number(e.target.value))}
          />
        </div>
        <div className="field">
          <label>Atraso máximo de resposta (ms)</label>
          <input
            type="number"
            value={form.maxReplyDelayMs}
            onChange={(e) => set('maxReplyDelayMs', Number(e.target.value))}
          />
        </div>
      </div>

      <div style={{ display: 'flex', gap: 10, marginTop: 12 }}>
        <button className="primary" disabled={saving} onClick={save}>
          {saving ? 'Salvando...' : 'Salvar configurações'}
        </button>
      </div>

      {toast && <div className={`toast ${toast.ok ? 'ok' : 'err'}`}>{toast.msg}</div>}
    </div>
  )
}
