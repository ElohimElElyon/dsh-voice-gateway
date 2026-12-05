export const PLUGIN_ID = 'dsh-voice-gateway'
export const PROVIDER_ID = 'vercel-gateway'
export const DEFAULT_MODEL = 'spacexai/grok-stt'
export const GATEWAY_ENDPOINT = 'https://ai-gateway.vercel.sh/v4/ai/transcription-model'
export const GATEWAY_MODELS_URL = 'https://ai-gateway.vercel.sh/v1/models'
export const KEY_REFS = Object.freeze(['VERCEL_AI_GATEWAY_API_KEY', 'AI_GATEWAY_API_KEY'])
export const AUTH_MODES = Object.freeze(['provider', 'api-key'])
export const SUPPORTED_LANGUAGES = Object.freeze(['auto', 'en', 'ru', 'zh', 'de', 'fr', 'es', 'ja', 'ko', 'pt'])

export const DEFAULT_CONFIG = Object.freeze({
  authMode: 'provider',
  apiKey: '',
  model: DEFAULT_MODEL,
})

const unwrap = (v) => (v && typeof v === 'object' && typeof v.get === 'function' ? v.get() : v)

export function normalizeConfig(raw) {
  const s = raw && typeof raw === 'object' ? raw : {}
  const mode = unwrap(s.authMode)
  const key = unwrap(s.apiKey)
  const model = unwrap(s.model)
  return {
    authMode: AUTH_MODES.includes(mode) ? mode : 'provider',
    apiKey: typeof key === 'string' ? key.trim() : '',
    model: typeof model === 'string' && model.trim() ? model.trim() : DEFAULT_MODEL,
  }
}

export function providerOfModel(modelId) {
  const i = typeof modelId === 'string' ? modelId.indexOf('/') : -1
  return i > 0 ? modelId.slice(0, i) : ''
}

export function extractTranscriptionGroups(payload) {
  const byProvider = new Map()
  for (const item of (Array.isArray(payload?.data) ? payload.data : [])) {
    if (item?.type !== 'transcription' || typeof item.id !== 'string' || !item.id.trim()) continue
    if (Array.isArray(item.supported_specifications) && !item.supported_specifications.includes('v4')) continue
    const id = item.id.trim()
    const provider = (typeof item.owned_by === 'string' && item.owned_by.trim()) || providerOfModel(id) || 'other'
    const cost = Number(item.pricing?.transcription_duration_cost_per_second)
    if (!byProvider.has(provider)) byProvider.set(provider, [])
    byProvider.get(provider).push({ id, cost: Number.isFinite(cost) && cost >= 0 ? cost : Infinity })
  }
  return [...byProvider.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([id, models]) => ({ id, models: models.sort((a, b) => (a.cost - b.cost) || a.id.localeCompare(b.id)) }))
}
