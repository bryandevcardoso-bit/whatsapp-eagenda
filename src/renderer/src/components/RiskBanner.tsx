export function RiskBanner(): JSX.Element {
  return (
    <div className="risk-banner">
      <span>⚠️</span>
      <span>
        <strong>Uso por sua conta e risco.</strong> Este app automatiza o WhatsApp Web, o que{' '}
        <strong>viola os Termos da Meta</strong> e pode levar ao{' '}
        <strong>banimento do número</strong>. Projeto educacional, open source, sem suporte oficial
        nem vínculo com o eAgenda.
      </span>
    </div>
  )
}
