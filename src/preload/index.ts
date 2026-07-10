import { contextBridge, ipcRenderer } from 'electron'
import {
  IpcInvoke,
  IpcEvent,
  type SafeBotConfig,
  type SaveConfigInput,
  type TestResult,
  type WaStatus,
  type LogEntry
} from '../shared/ipc'

/** API exposta ao renderer via window.api (contextIsolation ligado). */
const api = {
  getConfig: (): Promise<SafeBotConfig> => ipcRenderer.invoke(IpcInvoke.getConfig),
  saveConfig: (input: SaveConfigInput): Promise<SafeBotConfig> =>
    ipcRenderer.invoke(IpcInvoke.saveConfig, input),
  testEagenda: (): Promise<TestResult> => ipcRenderer.invoke(IpcInvoke.testEagenda),

  waStart: (): Promise<WaStatus> => ipcRenderer.invoke(IpcInvoke.waStart),
  waStop: (): Promise<WaStatus> => ipcRenderer.invoke(IpcInvoke.waStop),
  waLogout: (): Promise<WaStatus> => ipcRenderer.invoke(IpcInvoke.waLogout),
  waStatus: (): Promise<WaStatus> => ipcRenderer.invoke(IpcInvoke.waStatus),
  botSetEnabled: (enabled: boolean): Promise<WaStatus> =>
    ipcRenderer.invoke(IpcInvoke.botSetEnabled, enabled),

  // Assinaturas de eventos push (retornam função para cancelar).
  onWaState: (cb: (status: WaStatus) => void): (() => void) => {
    const listener = (_e: unknown, status: WaStatus): void => cb(status)
    ipcRenderer.on(IpcEvent.waState, listener)
    return () => ipcRenderer.removeListener(IpcEvent.waState, listener)
  },
  onWaQr: (cb: (dataUrl: string) => void): (() => void) => {
    const listener = (_e: unknown, dataUrl: string): void => cb(dataUrl)
    ipcRenderer.on(IpcEvent.waQr, listener)
    return () => ipcRenderer.removeListener(IpcEvent.waQr, listener)
  },
  onLog: (cb: (entry: LogEntry) => void): (() => void) => {
    const listener = (_e: unknown, entry: LogEntry): void => cb(entry)
    ipcRenderer.on(IpcEvent.logEntry, listener)
    return () => ipcRenderer.removeListener(IpcEvent.logEntry, listener)
  }
}

export type BotApi = typeof api

contextBridge.exposeInMainWorld('api', api)
