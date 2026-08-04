import { useState } from 'react'
import logo from '../assets/logo.png'

interface Props {
  onAccept: () => void
  busy: boolean
}

export function Welcome({ onAccept, busy }: Props): JSX.Element {
  const [checked, setChecked] = useState(false)

  return (
    <div className="welcome">
      <div className="welcome-card">
        <img className="welcome-logo brand-img" src={logo} alt="Logo" />
        <h1>Bem-vindo ao Assistente de Agendamentos</h1>
        <p className="sub">
          Conecte o WhatsApp da sua empresa ao eAgenda e deixe um assistente cuidar dos
          agendamentos automaticamente.
        </p>

        <div className="terms-box">
          <h3>⚠️ Termos de uso — leia com atenção</h3>
          <p>
            Este aplicativo <strong>automatiza o WhatsApp Web</strong>, o que{' '}
            <strong>viola os Termos de Serviço da Meta</strong> e pode resultar no{' '}
            <strong>banimento do número</strong> utilizado.
          </p>
          <p>
            É um projeto <strong>educacional e open source</strong>, fornecido “como está”, sem
            suporte oficial e sem vínculo comercial com o eAgenda.
          </p>
          <p>
            Ao continuar, você declara estar ciente dos riscos e assume{' '}
            <strong>total responsabilidade</strong> pelo uso. Recomendamos fortemente testar com um
            número secundário.
          </p>
        </div>

        <label className="accept-row">
          <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
          <span>Li e aceito os termos de uso e estou ciente do risco de banimento do número.</span>
        </label>

        <button className="primary" disabled={!checked || busy} onClick={onAccept}>
          {busy ? 'Salvando…' : 'Aceitar e continuar'}
        </button>
      </div>
    </div>
  )
}
