import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  DEFAULT_CONFIG,
  DEFAULT_MODEL,
  GATEWAY_ENDPOINT,
  extractTranscriptionGroups,
  normalizeConfig,
  providerOfModel,
} from '../src/shared.js'
import {
  buildLanguageProviderOptions,
  createGatewaySpeechProvider,
  resolveApiKey,
  transcribeViaGateway,
} from '../src/host.js'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

function makeTestWav(seconds = 1) {
  return new Uint8Array(44 + Math.round(seconds * 32000))
}

test('config normalization, catalog grouping, and API key resolution work cleanly', async () => {
  assert.deepEqual(normalizeConfig({}), DEFAULT_CONFIG)
  assert.equal(normalizeConfig({ model: { get: () => 'openai/gpt-transcribe' } }).model, 'openai/gpt-transcribe')
  assert.equal(providerOfModel('spacexai/grok-stt'), 'spacexai')

  assert.equal(await resolveApiKey({ authMode: 'api-key', apiKey: 'direct-key' }, { env: { VERCEL_AI_GATEWAY_API_KEY: 'env-key' } }), 'direct-key')
  assert.equal(await resolveApiKey({ authMode: 'api-key', apiKey: '' }, { env: { VERCEL_AI_GATEWAY_API_KEY: 'env-key' } }), '')
  assert.equal(await resolveApiKey({ authMode: 'provider' }, {
    credentials: { resolve: async (ref) => (ref === 'VERCEL_AI_GATEWAY_API_KEY' ? { value: 'dsh-ref' } : undefined) },
    env: {},
  }), 'dsh-ref')
  assert.equal(await resolveApiKey({ authMode: 'provider' }, {
    credentials: { readRecord: async (k) => (k === 'llm-pi-ai/vercel-ai-gateway' ? { key: 'dsh-rec' } : undefined) },
    env: {},
  }), 'dsh-rec')
  assert.equal(await resolveApiKey({ authMode: 'provider' }, { env: { AI_GATEWAY_API_KEY: 'env-key' } }), 'env-key')

  const groups = extractTranscriptionGroups({
    data: [
      { id: 'openai/whisper-1', owned_by: 'openai', type: 'transcription', supported_specifications: ['v4'], pricing: { transcription_duration_cost_per_second: '0.0001' } },
      { id: 'openai/gpt-4o-mini-transcribe', owned_by: 'openai', type: 'transcription', supported_specifications: ['v4'], pricing: { transcription_duration_cost_per_second: '0.00005' } },
      { id: 'spacexai/grok-stt', owned_by: 'spacexai', type: 'transcription', supported_specifications: ['v4'], pricing: { transcription_duration_cost_per_second: '0.000028' } },
      { id: 'spacexai/grok-tts', owned_by: 'spacexai', type: 'speech', supported_specifications: ['v4'] },
    ],
  })
  assert.deepEqual(groups.map((g) => g.id), ['openai', 'spacexai'])
  assert.deepEqual(groups[0].models.map((m) => m.id), ['openai/gpt-4o-mini-transcribe', 'openai/whisper-1'])
})

test('transcribeViaGateway posts v4 payload with providerOptions language', async () => {
  const calls = []
  const fakeFetch = async (url, init) => {
    calls.push({ url, init })
    return { ok: true, status: 200, async json() { return { text: '  hello  ', durationInSeconds: 1 } } }
  }

  const provider = createGatewaySpeechProvider(() => normalizeConfig({ authMode: 'api-key', apiKey: 'test-secret' }), { fetch: fakeFetch })
  assert.equal(provider.info.location, 'cloud')
  assert.equal('preparation' in provider, false)

  const res = await provider.transcribe({ audio: makeTestWav(1), language: 'ru' }, new AbortController().signal)
  assert.equal(res.text, 'hello')
  assert.equal(res.audioSeconds, 1)
  assert.equal(calls[0].url, GATEWAY_ENDPOINT)
  assert.equal(calls[0].init.headers['ai-model-id'], DEFAULT_MODEL)
  const body = JSON.parse(calls[0].init.body)
  assert.deepEqual(body.providerOptions, { xai: { language: 'ru' } })
  assert.equal('language' in body, false)

  assert.deepEqual(buildLanguageProviderOptions('elevenlabs/scribe-v2', 'ru'), { elevenlabs: { languageCode: 'ru' } })
  assert.equal(buildLanguageProviderOptions('spacexai/grok-stt', 'auto'), undefined)

  await assert.rejects(
    () => transcribeViaGateway({ audio: makeTestWav(1), language: 'auto' }, {}, new AbortController().signal, { fetch: fakeFetch, env: {} }),
    /key/i,
  )
})

test('all files are strict 7-bit ASCII and contain zero live secrets', () => {
  const icon = readFileSync(resolve(root, 'icon.svg'), 'utf8')
  assert.match(icon, /viewBox="0 0 36 36"/)
  for (const rel of [
    'package.json', 'cordis.patch.yml', 'icon.svg', 'README.md',
    'locale/en.json', 'meta/detail.md', 'scripts/build.mjs',
    'src/shared.js', 'src/host.js', 'src/index.js', 'src/client.js',
    'lib/index.js', 'lib/client.js', 'test/voice-gateway.test.mjs',
  ]) {
    const text = readFileSync(resolve(root, rel), 'utf8')
    assert.doesNotMatch(text, /vck_[A-Za-z0-9]{10,}/, `Unexpected live Vercel key in ${rel}`)
    for (let i = 0; i < text.length; i += 1) {
      assert.ok(text.charCodeAt(i) <= 0x7f, `Non-ASCII byte in ${rel} at offset ${i}`)
    }
  }
})
