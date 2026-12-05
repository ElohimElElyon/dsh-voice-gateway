import {
  GATEWAY_ENDPOINT,
  KEY_REFS,
  PROVIDER_ID,
  SUPPORTED_LANGUAGES,
  normalizeConfig,
  providerOfModel,
} from './shared.js'

const TIMEOUT_MS = 30000
const LANG_FIELD = {
  spacexai: ['xai', 'language'],
  xai: ['xai', 'language'],
  elevenlabs: ['elevenlabs', 'languageCode'],
  assemblyai: ['assemblyai', 'languageCode'],
}

export function buildLanguageProviderOptions(model, language) {
  const lang = typeof language === 'string' ? language.trim() : ''
  const provider = providerOfModel(model)
  if (!lang || lang === 'auto' || !provider) return undefined
  const [ns, field] = LANG_FIELD[provider] || [provider, 'language']
  return { [ns]: { [field]: lang } }
}

export async function resolveApiKey(rawConfig, options = {}) {
  const cfg = normalizeConfig(rawConfig)
  if (cfg.authMode === 'api-key') return cfg.apiKey

  const creds = options.credentials
  if (creds) {
    if (typeof creds.resolve === 'function') {
      for (const ref of KEY_REFS) {
        try {
          const hit = await creds.resolve(ref)
          if (typeof hit?.value === 'string' && hit.value.trim()) return hit.value.trim()
        } catch { /* next ref */ }
      }
    }
    if (typeof creds.readRecord === 'function') {
      try {
        const rec = await creds.readRecord('llm-pi-ai/vercel-ai-gateway')
        if (typeof rec?.key === 'string' && rec.key.trim()) return rec.key.trim()
      } catch { /* fall through */ }
    }
  }

  const env = options.env || process.env
  for (const ref of KEY_REFS) {
    if (typeof env?.[ref] === 'string' && env[ref].trim()) return env[ref].trim()
  }
  return ''
}

function errorText(body, status) {
  try {
    const parsed = JSON.parse(body)
    const msg = parsed?.error?.message || parsed?.message
    if (typeof msg === 'string' && msg.trim()) return msg.trim()
  } catch { /* plain text */ }
  return body.trim().slice(0, 240) || `HTTP ${status}`
}

export async function transcribeViaGateway(input, rawConfig, signal, options = {}) {
  const cfg = normalizeConfig(rawConfig)
  const fetchFn = options.fetch || globalThis.fetch
  if (!(input?.audio instanceof Uint8Array) || input.audio.byteLength === 0) {
    throw new Error('dsh-voice-gateway: empty audio recording')
  }

  const token = await resolveApiKey(cfg, options)
  if (!token) {
    throw new Error(cfg.authMode === 'api-key'
      ? 'dsh-voice-gateway: enter a direct Vercel AI Gateway key in Voice input'
      : 'dsh-voice-gateway: no Vercel AI Gateway key found (add vercel-ai-gateway in DSH Models or switch Authentication to Direct API key)')
  }

  const startedAt = Date.now()
  const payload = {
    audio: Buffer.from(input.audio.buffer, input.audio.byteOffset, input.audio.byteLength).toString('base64'),
    mediaType: 'audio/wav',
  }
  const providerOptions = buildLanguageProviderOptions(cfg.model, input.language)
  if (providerOptions) payload.providerOptions = providerOptions

  const timeout = typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(TIMEOUT_MS) : undefined
  const combined = signal && timeout && typeof AbortSignal?.any === 'function'
    ? AbortSignal.any([signal, timeout])
    : (signal || timeout)

  const res = await fetchFn(GATEWAY_ENDPOINT, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'ai-model-id': cfg.model,
      'ai-gateway-protocol-version': '0.0.1',
    },
    body: JSON.stringify(payload),
    signal: combined,
  })
  if (!res.ok) throw new Error(`Vercel AI Gateway (${cfg.model}) failed: ${errorText(await res.text().catch(() => ''), res.status)}`)

  const data = await res.json()
  const fallbackSec = Math.max(0, (input.audio.byteLength - 44) / 32000)
  return {
    text: typeof data?.text === 'string' ? data.text.trim() : '',
    audioSeconds: typeof data?.durationInSeconds === 'number' && Number.isFinite(data.durationInSeconds) ? data.durationInSeconds : fallbackSec,
    inferenceSeconds: Math.max(0, (Date.now() - startedAt) / 1000),
  }
}

export function createGatewaySpeechProvider(getConfig, options = {}) {
  return {
    info: { id: PROVIDER_ID, name: 'Vercel AI Gateway', location: 'cloud', languages: SUPPORTED_LANGUAGES },
    transcribe: (input, signal) => transcribeViaGateway(input, getConfig(), signal, {
      ...options,
      credentials: typeof options.getCredentials === 'function' ? options.getCredentials() : options.credentials,
    }),
  }
}
