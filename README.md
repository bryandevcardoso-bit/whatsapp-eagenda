<p align="center">
  <img src="docs/logo.png" width="120" alt="Logo" />
</p>

<h1 align="center">eAgenda WhatsApp Bot</h1>

Aplicativo desktop (Windows) que conecta o **próprio número de WhatsApp** de uma
empresa ao **eAgenda**, permitindo que um bot receba mensagens, entenda pedidos
de agendamento e conduza a conversa — sem a API Oficial da Meta.

O usuário lê um QR Code (WhatsApp Web), informa o **token da API do eAgenda** e,
opcionalmente, uma **chave da OpenAI** para tornar as respostas mais naturais.

> 🌐 **Página do projeto:** https://bryandevcardoso-bit.github.io/whatsapp-eagenda/
> — entenda a proposta (e os custos da API Oficial da Meta que ela evita).
>
> 💡 **Precisa de ajuda para instalar, hospedar ou customizar?** O projeto é
> gratuito e open source, mas há serviços pagos opcionais — veja a página acima.

---

## ⚠️ Aviso importante — leia antes de usar

Este projeto **automatiza o WhatsApp Web**, o que **viola os Termos de Serviço
da Meta** e pode resultar no **banimento permanente do número**.

- É um projeto **educacional** e **open source**, disponibilizado **como está**.
- **Não** tem vínculo comercial com o eAgenda, **não** tem suporte oficial e
  **não** incentiva seu uso.
- Quem optar por utilizá-lo o faz **por sua própria conta e risco**.
- Recomenda-se fortemente testar com um número **descartável**, nunca com o
  número principal da empresa.

O app aplica atrasos e simulação de digitação para reduzir — **não eliminar** —
o risco de detecção. Não há garantia de funcionamento contínuo: a Meta muda o
protocolo do WhatsApp Web com frequência e a biblioteca pode parar de funcionar.

---

## Stack

| Camada | Tecnologia |
|---|---|
| App desktop | Electron + electron-vite |
| Interface | React + TypeScript |
| WhatsApp | [whatsapp-web.js](https://github.com/pedroslopez/whatsapp-web.js) (Puppeteer) |
| eAgenda | API v3 (REST, `Authorization: Bearer <token>`) |
| IA (opcional) | OpenAI |
| Segredos | Electron `safeStorage` (DPAPI no Windows) |

## Arquitetura

```
Renderer (React)  ──IPC──►  Main (Node, background)
  QR / status                 WhatsAppService (whatsapp-web.js, sessão persistente)
  configurações               EagendaClient (API v3)
  atividade/logs              ConversationEngine (modo IA | modo menu)
  liga/desliga bot            ReminderScheduler (polling)  [próximo milestone]
                              ConfigStore (segredos criptografados)
```

Uma instalação = **um número de WhatsApp + um token do eAgenda** (uma empresa).
Como toda mensagem recebida já pertence àquela empresa, o bot não precisa
perguntar "com qual empresa você quer falar".

## Desenvolvimento

Requisitos: **Node 18+** e Windows.

```bash
npm install        # baixa também o Chromium do Puppeteer (pode demorar)
npm run dev        # abre o app em modo desenvolvimento (HMR)
npm run typecheck  # checagem de tipos (main + renderer)
npm run build      # build de produção
npm run dist:win   # gera o instalador .exe (NSIS) em release/
```

### Primeiro uso

1. Abra o app e vá em **Configurações** → cole o **token do eAgenda** e escolha
   a região → **Testar conexão**.
2. (Opcional) Informe a **chave da OpenAI** para o modo inteligente.
3. Volte ao painel e clique em **Conectar** → escaneie o **QR Code** no WhatsApp
   do celular (**Aparelhos conectados → Conectar aparelho**).
4. Ative **Responder automaticamente**.

A sessão fica salva localmente (`userData/wa-session`), então nas próximas vezes
não é preciso ler o QR de novo.

## Roadmap

- [x] **Milestone 1 — Base** *(este)*: app Electron, login WhatsApp por QR com
      sessão persistente, envio/recebimento, configurações (token/OpenAI/bot),
      logs ao vivo, segredos criptografados.
- [ ] **Milestone 2 — Integração eAgenda**: consultar horários, agendar,
      remarcar, cancelar, confirmar presença (endpoints `/appointments`,
      `/available-date-times`, `/people`, etc.).
- [ ] **Milestone 3 — Motor de conversa**: modo menu determinístico + modo IA
      (OpenAI function calling sobre as ferramentas do eAgenda).
- [ ] **Milestone 4 — Lembretes**: polling de agendamentos e disparo automático
      de lembretes/confirmações.
- [ ] **Milestone 5 — Robustez**: reconexão automática, rate-limiting,
      horário de atendimento, histórico de conversas.

## Licença

AGPL-3.0. Sem garantias. Sem suporte.
