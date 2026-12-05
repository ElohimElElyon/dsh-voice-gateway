import z from '@deepseek-ai/schemastery'
import { AUTH_MODES, DEFAULT_MODEL, PLUGIN_ID, normalizeConfig } from './shared.js'
import { createGatewaySpeechProvider } from './host.js'

export const name = PLUGIN_ID
const live = (s) => (typeof s.volatile === 'function' ? s.volatile() : s)

export const Config = z.object({
  authMode: live(z.union([...AUTH_MODES]).default('provider').description('Use DSH Vercel AI Gateway provider or a direct API key.')),
  apiKey: live(z.string().default('').description('Direct Vercel AI Gateway API key used in api-key mode.')),
  model: live(z.string().min(1).default(DEFAULT_MODEL).description('Vercel AI Gateway transcription model (provider/model).')),
})

export function apply(ctx, config) {
  let source = config
  ctx.on?.('config', (next) => { source = next })
  const provider = createGatewaySpeechProvider(() => normalizeConfig(source), { getCredentials: () => ctx.get?.('credentials') })
  const mount = (scope) => scope.effect(() => {
    const unregister = scope.speechToText.register(provider)
    return async () => { await unregister?.() }
  })
  if (typeof ctx.inject === 'function') ctx.inject(['speechToText'], mount)
  else if (ctx.speechToText) mount(ctx)
}
