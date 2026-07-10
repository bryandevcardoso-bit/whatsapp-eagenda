import type { BotApi } from './index'

declare global {
  interface Window {
    api: BotApi
  }
}

export {}
