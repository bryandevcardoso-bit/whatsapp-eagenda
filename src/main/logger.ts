import { EventEmitter } from 'events'
import type { LogEntry } from '../shared/ipc'

/**
 * Logger central em memória. Emite cada entrada para quem estiver ouvindo
 * (o main encaminha ao renderer) e mantém um buffer curto para a UI que
 * abre depois conseguir mostrar o histórico recente.
 */
class Logger extends EventEmitter {
  private buffer: LogEntry[] = []
  private readonly max = 500

  private push(entry: LogEntry): void {
    this.buffer.push(entry)
    if (this.buffer.length > this.max) this.buffer.shift()
    this.emit('entry', entry)
    // Espelha no console do processo para depuração em `npm run dev`.
    const tag = `[${entry.source}]`
    if (entry.level === 'error') console.error(tag, entry.message)
    else if (entry.level === 'warn') console.warn(tag, entry.message)
    else console.log(tag, entry.message)
  }

  info(source: LogEntry['source'], message: string): void {
    this.push({ ts: Date.now(), level: 'info', source, message })
  }
  warn(source: LogEntry['source'], message: string): void {
    this.push({ ts: Date.now(), level: 'warn', source, message })
  }
  error(source: LogEntry['source'], message: string): void {
    this.push({ ts: Date.now(), level: 'error', source, message })
  }
  chat(direction: 'in' | 'out', contact: string, message: string): void {
    this.push({ ts: Date.now(), level: 'chat', source: 'wa', message, direction, contact })
  }

  history(): LogEntry[] {
    return [...this.buffer]
  }
}

export const logger = new Logger()
