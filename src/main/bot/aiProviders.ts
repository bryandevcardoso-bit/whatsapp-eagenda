/**
 * Reexporta o registro de provedores de IA definido em shared/ipc.ts
 * (compartilhado com o renderer). Mantido aqui só para imports curtos no main.
 */
export { AI_PROVIDERS, providerInfo } from '../../shared/ipc'
export type { AiProvider, AiProviderInfo } from '../../shared/ipc'
