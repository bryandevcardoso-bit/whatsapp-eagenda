import type { WaStatus } from '@shared/ipc'
import logo from '../assets/logo.png'

interface Props {
  busy: boolean
  status: WaStatus
  onConnect: () => void
  onOpenSettings: () => void
}

/**
 * Tela inicial (landing) do app.
 *
 * Fluxo:
 *  - Desconectado: mostra o botão *Conectar* central + atalho de configurações.
 *  - Iniciando/Autenticado: mostra um loading enquanto o WhatsApp Web sobe.
 *  - QR: mostra o QR code central com instruções para escanear.
 *  - Falha de autenticação: mensagem de erro + botão para tentar novamente.
 *
 * A landing só é dispensada quando o usuário clica em "Configurações" ou
 * quando a conexão fica *connected* (transição feita no App.tsx).
 */
export function ConnectLanding({ busy, status, onConnect, onOpenSettings }: Props): JSX.Element {
  const state = status.state
  const isInitializing =
    state === 'initializing' || state === 'authenticated' || (busy && state === 'disconnected')
  const isQr = state === 'qr' && !!status.qrDataUrl
  const isError = state === 'auth_failure' || state === 'conflict'

  return (
    <div className="landing">
      <div className="landing-card">
        <img className="welcome-logo brand-img" src={logo} alt="Logo" />
        <h1>Assistente de Agendamentos</h1>

        {isInitializing && (
          <>
            <p className="sub">Preparando a conexão com o WhatsApp…</p>
            <div className="landing-spinner" aria-label="Carregando" />
            <p className="hint" style={{ marginTop: 14 }}>
              Isso pode levar alguns segundos na primeira vez.
            </p>
          </>
        )}

        {isQr && (
          <>
            <p className="sub">Escaneie o QR code para conectar seu WhatsApp.</p>
            <div className="qr-wrap landing-qr">
              <img src={status.qrDataUrl} alt="QR Code do WhatsApp" />
            </div>
            <p className="hint">
              Abra o WhatsApp no celular → <b>Aparelhos conectados</b> →{' '}
              <b>Conectar aparelho</b> e aponte para o código acima.
            </p>
          </>
        )}

        {!isInitializing && !isQr && (
          <>
            <p className="sub">
              Conecte o WhatsApp da sua empresa para começar a atender.
            </p>

            {isError && status.lastError && <div className="toast err">{status.lastError}</div>}

            <button
              className="primary landing-connect"
              disabled={busy}
              onClick={onConnect}
              autoFocus
            >
              {isError ? 'Tentar novamente' : 'Conectar WhatsApp'}
            </button>

            <button className="link-btn" disabled={busy} onClick={onOpenSettings}>
              Abrir configurações
            </button>
          </>
        )}
      </div>
    </div>
  )
}
