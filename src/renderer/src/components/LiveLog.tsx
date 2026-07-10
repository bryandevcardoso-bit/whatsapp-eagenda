import { useEffect, useRef } from 'react'
import type { LogEntry } from '@shared/ipc'

function fmtTime(ts: number): string {
  const d = new Date(ts)
  return d.toLocaleTimeString('pt-BR', { hour12: false })
}

export function LiveLog({ entries }: { entries: LogEntry[] }): JSX.Element {
  const endRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [entries.length])

  return (
    <div className="log">
      {entries.length === 0 && (
        <p className="hint">Sem eventos ainda. Conecte o WhatsApp para começar.</p>
      )}
      {entries.map((e, i) => {
        const chatClass =
          e.level === 'chat' ? (e.direction === 'in' ? 'chat-in' : 'chat-out') : ''
        const src =
          e.level === 'chat' ? (e.direction === 'in' ? '⬅ recv' : '➡ send') : e.source
        return (
          <div key={i} className={`log-line lvl-${e.level} ${chatClass}`}>
            <span className="log-time">{fmtTime(e.ts)}</span>
            <span className="log-src">{src}</span>
            <span className="log-msg">
              {e.level === 'chat' ? `${e.contact}: ${e.message}` : e.message}
            </span>
          </div>
        )
      })}
      <div ref={endRef} />
    </div>
  )
}
