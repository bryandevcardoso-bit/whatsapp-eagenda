import { useEffect, useState, useCallback } from 'react'
import type { LogEntry, SafeBotConfig, WaStatus } from '@shared/ipc'
import { RiskBanner } from './components/RiskBanner'
import { StatusPanel } from './components/StatusPanel'
import { Settings } from './components/Settings'
import { LiveLog } from './components/LiveLog'
import { Welcome } from './components/Welcome'
import { ConnectLanding } from './components/ConnectLanding'

type Tab = 'log' | 'settings'

const INITIAL_STATUS: WaStatus = { state: 'disconnected', botEnabled: false }

export default function App(): JSX.Element {
  const [config, setConfig] = useState<SafeBotConfig | null>(null)
  const [status, setStatus] = useState<WaStatus>(INITIAL_STATUS)
  const [logs, setLogs] = useState<LogEntry[]>([])
  const [tab, setTab] = useState<Tab>('log')
  const [busy, setBusy] = useState(false)
  // Landing inicial: mostra o botão Conectar central quando o app abre.
  // Uma vez que o usuário sai daqui (conectar ou abrir configurações), não
  // volta mais para essa tela durante a sessão — mesmo se ele parar depois.
  const [showLanding, setShowLanding] = useState(true)

  // Carrega config + status e assina os eventos push do main.
  useEffect(() => {
    void window.api.getConfig().then(setConfig)
    void window.api.waStatus().then(setStatus)

    const offState = window.api.onWaState(setStatus)
    const offQr = window.api.onWaQr(() =>
      // O QR chega também via onWaState; aqui só garantimos atualização.
      window.api.waStatus().then(setStatus)
    )
    const offLog = window.api.onLog((entry) =>
      setLogs((prev) => [...prev.slice(-499), entry])
    )
    return () => {
      offState()
      offQr()
      offLog()
    }
  }, [])

  const withBusy = useCallback(async (fn: () => Promise<WaStatus>) => {
    setBusy(true)
    try {
      setStatus(await fn())
    } finally {
      setBusy(false)
    }
  }, [])

  // Aceita os termos (1ª execução). Não conecta automaticamente — o usuário
  // vai para a landing e decide quando conectar.
  const acceptTerms = useCallback(async () => {
    setBusy(true)
    try {
      const saved = await window.api.saveConfig({ termsAccepted: true })
      setConfig(saved)
    } finally {
      setBusy(false)
    }
  }, [])

  const connectFromLanding = useCallback(async () => {
    // Não fecha a landing aqui — a tela mostra o loading e depois o QR.
    // Só saímos da landing quando o status ficar "connected" (efeito abaixo).
    await withBusy(() => window.api.waStart())
  }, [withBusy])

  const openSettingsFromLanding = useCallback(() => {
    setShowLanding(false)
    setTab('settings')
  }, [])

  // Assim que a conexão for concluída, sai da landing para o painel principal.
  useEffect(() => {
    if (status.state === 'connected' && showLanding) {
      setShowLanding(false)
    }
  }, [status.state, showLanding])

  if (!config) {
    return <div style={{ padding: 40 }}>Carregando…</div>
  }

  if (!config.termsAccepted) {
    return <Welcome onAccept={acceptTerms} busy={busy} />
  }

  if (showLanding) {
    return (
      <ConnectLanding
        busy={busy}
        status={status}
        onConnect={connectFromLanding}
        onOpenSettings={openSettingsFromLanding}
      />
    )
  }

  return (
    <div className="app">
      <div className="shell">
        <header className="topbar">
          <div className="brand-badge">💬</div>
          <div>
            <div className="title">Assistente de Agendamentos</div>
            <div className="subtitle">WhatsApp × eAgenda</div>
          </div>
        </header>
        <RiskBanner />
        <div className="main">
          <aside className="sidebar">
            <StatusPanel
              status={status}
              busy={busy}
              onStart={() => withBusy(() => window.api.waStart())}
              onStop={() => withBusy(() => window.api.waStop())}
              onLogout={() => withBusy(() => window.api.waLogout())}
              onToggleBot={(enabled) => withBusy(() => window.api.botSetEnabled(enabled))}
            />
          </aside>

          <section className="content">
            <nav className="tabs">
              <button className={tab === 'log' ? 'active' : ''} onClick={() => setTab('log')}>
                Atividade
              </button>
              <button
                className={tab === 'settings' ? 'active' : ''}
                onClick={() => setTab('settings')}
              >
                Configurações
              </button>
            </nav>
            <div className="tab-body">
              {tab === 'log' ? (
                <LiveLog entries={logs} />
              ) : (
                <Settings config={config} onSaved={setConfig} />
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  )
}
