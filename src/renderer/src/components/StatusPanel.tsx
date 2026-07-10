import type { WaStatus } from '@shared/ipc'

const STATE_LABEL: Record<WaStatus['state'], { text: string; dot: string }> = {
  disconnected: { text: 'Desconectado', dot: 'dot-off' },
  initializing: { text: 'Iniciando...', dot: 'dot-init' },
  qr: { text: 'Aguardando QR', dot: 'dot-qr' },
  authenticated: { text: 'Sincronizando...', dot: 'dot-init' },
  connected: { text: 'Conectado', dot: 'dot-connected' },
  auth_failure: { text: 'Falha de autenticação', dot: 'dot-err' },
  conflict: { text: 'Sessão em conflito', dot: 'dot-err' }
}

interface Props {
  status: WaStatus
  busy: boolean
  onStart: () => void
  onStop: () => void
  onLogout: () => void
  onToggleBot: (enabled: boolean) => void
}

export function StatusPanel({
  status,
  busy,
  onStart,
  onStop,
  onLogout,
  onToggleBot
}: Props): JSX.Element {
  const label = STATE_LABEL[status.state]
  const connected = status.state === 'connected'
  const running = status.state !== 'disconnected' && status.state !== 'auth_failure'

  return (
    <div className="status-card">
      <h2>Conexão WhatsApp</h2>
      <p style={{ margin: '6px 0 14px' }}>
        <span className={`status-dot ${label.dot}`} />
        {label.text}
      </p>

      {status.state === 'qr' && status.qrDataUrl && (
        <>
          <div className="qr-wrap">
            <img src={status.qrDataUrl} alt="QR Code do WhatsApp" />
          </div>
          <p className="hint">
            Abra o WhatsApp no celular → <b>Aparelhos conectados</b> → <b>Conectar aparelho</b> e
            escaneie o código.
          </p>
        </>
      )}

      {connected && (
        <p className="hint">
          Conectado como <b>{status.me?.pushname || '—'}</b>
          <br />
          Número: <b>{status.me?.number || '—'}</b>
        </p>
      )}

      {status.lastError && status.state === 'auth_failure' && (
        <div className="toast err">{status.lastError}</div>
      )}

      <div style={{ display: 'flex', gap: 8, marginTop: 16, justifyContent: 'center' }}>
        {!running ? (
          <button className="primary" disabled={busy} onClick={onStart}>
            Conectar
          </button>
        ) : (
          <button disabled={busy} onClick={onStop}>
            Parar
          </button>
        )}
        <button className="danger" disabled={busy || !running} onClick={onLogout}>
          Sair da conta
        </button>
      </div>

      <div className="section-title" style={{ marginTop: 26 }}>
        Robô de atendimento
      </div>
      <div className="toggle-row">
        <div style={{ textAlign: 'left' }}>
          <div style={{ fontWeight: 600 }}>Responder automaticamente</div>
          <div className="hint">
            {connected
              ? 'Responde mensagens recebidas usando as regras configuradas.'
              : 'Conecte o WhatsApp para ativar.'}
          </div>
        </div>
        <label className="switch">
          <input
            type="checkbox"
            checked={status.botEnabled}
            disabled={busy}
            onChange={(e) => onToggleBot(e.target.checked)}
          />
          <span />
        </label>
      </div>
    </div>
  )
}
