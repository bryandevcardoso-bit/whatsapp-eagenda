import { useEffect, useState } from 'react'
import {
  AI_PROVIDERS,
  type EagendaPlatform,
  type SafeBotConfig,
  type SaveConfigInput,
  type TestResult,
  type WaStatus
} from '@shared/ipc'
import logo from '../assets/logo.png'

interface Props {
  config: SafeBotConfig
  status: WaStatus
  busy: boolean
  onConnect: () => void
  save: (patch: SaveConfigInput) => Promise<SafeBotConfig>
  testEagenda: () => Promise<TestResult>
  onFinish: () => void
}

type AiChoice = 'groq' | 'none'

const STEPS = ['WhatsApp', 'eAgenda', 'Assistente']

export function Onboarding({
  config,
  status,
  busy,
  onConnect,
  save,
  testEagenda,
  onFinish
}: Props): JSX.Element {
  const [step, setStep] = useState(0)

  // Passo 2 (eAgenda)
  const [platform, setPlatform] = useState<EagendaPlatform>(config.platform)
  const [token, setToken] = useState('')
  const [testing, setTesting] = useState(false)
  const [test, setTest] = useState<TestResult | null>(null)

  // Passo 3 (IA)
  const [aiChoice, setAiChoice] = useState<AiChoice>('groq')
  const [aiKey, setAiKey] = useState('')
  const [finishing, setFinishing] = useState(false)

  const connected = status.state === 'connected'
  const groq = AI_PROVIDERS.groq

  // Assim que o WhatsApp conectar, avança do passo 1 para o 2.
  useEffect(() => {
    if (connected && step === 0) setStep(1)
  }, [connected, step])

  // Token validado nesta sessão OU já configurado antes (sem mudanças pendentes).
  const eagendaOk =
    test?.ok === true || (config.eagendaTokenSet && !token && platform === config.platform)

  async function doTest(): Promise<void> {
    setTesting(true)
    setTest(null)
    const patch: SaveConfigInput = { platform }
    if (token) patch.eagendaToken = token
    await save(patch)
    setTest(await testEagenda())
    setTesting(false)
  }

  async function doFinish(): Promise<void> {
    setFinishing(true)
    const patch: SaveConfigInput = { onboardingDone: true }
    if (aiChoice === 'groq') {
      patch.aiProvider = 'groq'
      patch.openaiModel = '' // usa o modelo padrão do Groq
      if (aiKey.trim()) patch.openaiApiKey = aiKey.trim()
    } else {
      patch.openaiApiKey = '' // limpa a chave -> modo menu determinístico
    }
    await save(patch)
    setFinishing(false)
    onFinish()
  }

  return (
    <div className="landing">
      <div className="landing-card wizard-card">
        <img className="wizard-logo brand-img" src={logo} alt="Logo" />
        <div className="stepper">
          {STEPS.map((label, i) => (
            <div
              key={label}
              className={`step-dot ${i === step ? 'active' : ''} ${i < step ? 'done' : ''}`}
            >
              <span>{i < step ? '✓' : i + 1}</span>
              {label}
            </div>
          ))}
        </div>

        {/* -------- Passo 1: WhatsApp -------- */}
        {step === 0 && (
          <>
            <h1>Conecte seu WhatsApp</h1>
            {status.state === 'qr' && status.qrDataUrl ? (
              <>
                <p className="sub">Escaneie o QR code para conectar.</p>
                <div className="qr-wrap landing-qr">
                  <img src={status.qrDataUrl} alt="QR Code do WhatsApp" />
                </div>
                <p className="hint">
                  No celular: <b>Aparelhos conectados</b> → <b>Conectar aparelho</b> e aponte para o
                  código.
                </p>
              </>
            ) : status.state === 'initializing' || status.state === 'authenticated' || busy ? (
              <>
                <p className="sub">Preparando a conexão…</p>
                <div className="landing-spinner" aria-label="Carregando" />
              </>
            ) : (
              <>
                <p className="sub">Vamos usar o número da sua empresa para atender.</p>
                {status.lastError && status.state === 'auth_failure' && (
                  <div className="toast err">{status.lastError}</div>
                )}
                <button
                  className="primary landing-connect"
                  disabled={busy}
                  onClick={onConnect}
                  autoFocus
                >
                  Conectar WhatsApp
                </button>
              </>
            )}
          </>
        )}

        {/* -------- Passo 2: eAgenda -------- */}
        {step === 1 && (
          <>
            <h1>Conecte ao eAgenda</h1>
            <p className="sub">
              Informe o token da API. Ele fica na <b>área de Integrações</b> da sua plataforma.
            </p>
            <div className="field" style={{ textAlign: 'left' }}>
              <label>Plataforma</label>
              <select value={platform} onChange={(e) => setPlatform(e.target.value as EagendaPlatform)}>
                <option value="minhaagendavirtual">Minha Agenda Virtual</option>
                <option value="eagenda">eAgenda</option>
                <option value="eagendas">eAgendas</option>
                <option value="homolog">Homologação (testes)</option>
              </select>
            </div>
            <div className="field" style={{ textAlign: 'left' }}>
              <label>
                Token da API{' '}
                {config.eagendaTokenSet && (
                  <span className="badge set">salvo · {config.eagendaTokenMasked}</span>
                )}
              </label>
              <input
                type="password"
                placeholder={config.eagendaTokenSet ? 'Deixe em branco para manter' : 'Cole o token aqui'}
                value={token}
                onChange={(e) => {
                  setToken(e.target.value)
                  setTest(null)
                }}
              />
            </div>
            <button disabled={testing} onClick={doTest}>
              {testing ? 'Testando…' : 'Testar conexão'}
            </button>
            {test && <div className={`toast ${test.ok ? 'ok' : 'err'}`}>{test.detail}</div>}
          </>
        )}

        {/* -------- Passo 3: IA -------- */}
        {step === 2 && (
          <>
            <h1>Assistente com IA</h1>
            <p className="sub">Deixe as conversas mais naturais — ou use o modo menu, sem IA.</p>

            <div className="choice-row">
              <button
                className={`choice ${aiChoice === 'groq' ? 'sel' : ''}`}
                onClick={() => setAiChoice('groq')}
              >
                <b>{groq.label}</b>
                <small>IA gratuita, entende texto e áudio</small>
              </button>
              <button
                className={`choice ${aiChoice === 'none' ? 'sel' : ''}`}
                onClick={() => setAiChoice('none')}
              >
                <b>Sem IA (menu)</b>
                <small>Atendimento por opções numeradas</small>
              </button>
            </div>

            {aiChoice === 'groq' && (
              <div className="field" style={{ textAlign: 'left', marginTop: 14 }}>
                <label>Chave do Groq</label>
                <input
                  type="password"
                  placeholder="gsk_..."
                  value={aiKey}
                  onChange={(e) => setAiKey(e.target.value)}
                />
                <p className="hint" style={{ marginTop: 6 }}>
                  {groq.costNote}{' '}
                  <a href={groq.keyUrl} target="_blank" rel="noreferrer">
                    Pegue sua chave grátis
                  </a>
                  . Sem chave, o bot funciona no modo menu.
                </p>
              </div>
            )}
          </>
        )}

        {/* -------- Navegação -------- */}
        <div className={`step-nav ${step === 0 ? 'center' : ''}`}>
          {step > 0 && (
            <button className="link-btn" disabled={busy || finishing} onClick={() => setStep(step - 1)}>
              Voltar
            </button>
          )}

          {step === 0 && (
            <button className="primary" disabled={!connected} onClick={() => setStep(1)}>
              {connected ? 'Próximo' : 'Aguardando conexão…'}
            </button>
          )}
          {step === 1 && (
            <button className="primary" disabled={!eagendaOk} onClick={() => setStep(2)}>
              Próximo
            </button>
          )}
          {step === 2 && (
            <button className="primary" disabled={finishing} onClick={doFinish}>
              {finishing ? 'Salvando…' : 'Concluir'}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
