import { app, shell, BrowserWindow, ipcMain } from 'electron'
import { join } from 'path'
import { existsSync } from 'fs'
import { ConfigStore } from './config/ConfigStore'
import { WhatsAppService } from './whatsapp/WhatsAppService'
import { EagendaClient } from './eagenda/EagendaClient'
import { ConversationEngine } from './bot/ConversationEngine'
import { logger } from './logger'
import { IpcInvoke, IpcEvent, type SaveConfigInput } from '../shared/ipc'

let mainWindow: BrowserWindow | null = null

const config = new ConfigStore()
const engine = new ConversationEngine(() => config.getFull())

const whatsapp = new WhatsAppService({
  isBotEnabled: () => config.getFull().botEnabled,
  humanization: () => {
    const c = config.getFull()
    return { minMs: c.minReplyDelayMs, maxMs: c.maxReplyDelayMs }
  },
  onMessage: (msg) => engine.handle(msg)
})

function send(channel: string, payload: unknown): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload)
  }
}

// Encaminha eventos internos para o renderer.
whatsapp.on('status', (status) => send(IpcEvent.waState, status))
whatsapp.on('qr', (dataUrl) => send(IpcEvent.waQr, dataUrl))
logger.on('entry', (entry) => send(IpcEvent.logEntry, entry))

function createWindow(): void {
  // Ícone da janela/taskbar em dev (no app empacotado, o ícone vem do .exe).
  const iconPath = join(__dirname, '../../build/icon.png')
  mainWindow = new BrowserWindow({
    width: 1080,
    height: 760,
    minWidth: 900,
    minHeight: 640,
    show: false,
    autoHideMenuBar: true,
    title: 'eAgenda WhatsApp Bot',
    ...(existsSync(iconPath) ? { icon: iconPath } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  mainWindow.on('ready-to-show', () => mainWindow?.show())

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url)
    return { action: 'deny' }
  })

  const devServerUrl = process.env['ELECTRON_RENDERER_URL']
  if (devServerUrl) {
    void mainWindow.loadURL(devServerUrl)
  } else {
    void mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

function registerIpc(): void {
  ipcMain.handle(IpcInvoke.getConfig, () => config.getSafe())

  ipcMain.handle(IpcInvoke.saveConfig, (_e, input: SaveConfigInput) => {
    const safe = config.save(input)
    // Se mudou o estado de habilitado do bot, reflete no status.
    send(IpcEvent.waState, whatsapp.getStatus())
    return safe
  })

  ipcMain.handle(IpcInvoke.testEagenda, async () => {
    const c = config.getFull()
    const client = new EagendaClient(c)
    return client.test()
  })

  ipcMain.handle(IpcInvoke.waStart, async () => {
    await whatsapp.start()
    return whatsapp.getStatus()
  })

  ipcMain.handle(IpcInvoke.waStop, async () => {
    await whatsapp.stop()
    return whatsapp.getStatus()
  })

  ipcMain.handle(IpcInvoke.waLogout, async () => {
    await whatsapp.logout()
    return whatsapp.getStatus()
  })

  ipcMain.handle(IpcInvoke.waStatus, () => whatsapp.getStatus())

  ipcMain.handle(IpcInvoke.botSetEnabled, (_e, enabled: boolean) => {
    config.setBotEnabled(enabled)
    const status = whatsapp.getStatus()
    send(IpcEvent.waState, status)
    logger.info('bot', `Bot ${enabled ? 'HABILITADO' : 'desabilitado'}.`)
    return status
  })
}

// Instância única: um número por instalação.
const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.focus()
    }
  })

  app.whenReady().then(() => {
    registerIpc()
    createWindow()

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })

  app.on('before-quit', () => {
    void whatsapp.stop()
  })
}
