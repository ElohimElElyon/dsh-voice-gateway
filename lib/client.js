window.__ModuleLoader__.load({ id: "dsh-voice-gateway", factory: (require) => {
var module = { exports: {} }; var exports = module.exports;
const PLUGIN_ID = 'dsh-voice-gateway'
const PROVIDER_ID = 'vercel-gateway'
const DEFAULT_MODEL = 'spacexai/grok-stt'
const GATEWAY_ENDPOINT = 'https://ai-gateway.vercel.sh/v4/ai/transcription-model'
const GATEWAY_MODELS_URL = 'https://ai-gateway.vercel.sh/v1/models'
const KEY_REFS = Object.freeze(['VERCEL_AI_GATEWAY_API_KEY', 'AI_GATEWAY_API_KEY'])
const AUTH_MODES = Object.freeze(['provider', 'api-key'])
const SUPPORTED_LANGUAGES = Object.freeze(['auto', 'en', 'ru', 'zh', 'de', 'fr', 'es', 'ja', 'ko', 'pt'])

const DEFAULT_CONFIG = Object.freeze({
  authMode: 'provider',
  apiKey: '',
  model: DEFAULT_MODEL,
})

const unwrap = (v) => (v && typeof v === 'object' && typeof v.get === 'function' ? v.get() : v)

function normalizeConfig(raw) {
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

function providerOfModel(modelId) {
  const i = typeof modelId === 'string' ? modelId.indexOf('/') : -1
  return i > 0 ? modelId.slice(0, i) : ''
}

function extractTranscriptionGroups(payload) {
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

const name = PLUGIN_ID

const STYLE_ID = 'dsh-voice-gateway-ui-style'
const VOICE_BUNDLE_ID = '@deepseek-ai/dsh-experimental-voice-input-bundle'
const AUTH_ITEMS = [
  { id: 'provider', label: 'DSH Vercel provider' },
  { id: 'api-key', label: 'Direct API key' },
]

const CSS = `
[data-plugin-detail="${PLUGIN_ID}"] :not([data-plugin-config]):has(+ [data-plugin-config]) { display: none; }
.dsh-vgw-sec { display: flex; flex-direction: column; gap: 4px; padding-top: 20px; border-top: 0.5px solid var(--dsw-alias-border-l2); }
.dsh-vgw-sec-title { margin: 0; font-size: 14px; line-height: 22px; font-weight: 500; color: var(--dsw-alias-label-primary); }
.dsh-vgw-list { display: flex; flex-direction: column; }
.dsh-vgw-row { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 14px 0; border-bottom: 0.5px solid var(--dsw-alias-border-l2); }
.dsh-vgw-row:last-child { border-bottom: none; }
.dsh-vgw-text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; padding-right: 16px; }
.dsh-vgw-title { font-size: 14px; line-height: 20px; font-weight: 500; color: var(--dsw-alias-label-primary); }
.dsh-vgw-desc { font-size: 13px; line-height: 18px; color: var(--dsw-alias-label-tertiary); }
.dsh-vgw-pill { display: inline-flex; align-items: center; gap: 10px; height: 36px; max-width: 280px; padding: 0 14px; border: none; border-radius: var(--dsw-radius-md); background: var(--dsw-alias-bg-module-platform); font: inherit; font-size: 14px; line-height: 22px; color: var(--dsw-alias-label-primary); cursor: pointer; }
.dsh-vgw-pill:disabled { opacity: 0.5; cursor: default; }
@media (hover: hover) { .dsh-vgw-pill:not(:disabled):hover { background: var(--dsw-alias-interactive-bg-hover); } }
.dsh-vgw-pill-text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsh-vgw-key { display: inline-flex; align-items: center; gap: 8px; flex: none; }
.dsh-vgw-input { width: 220px; height: 36px; padding: 0 12px; border: 0.5px solid var(--dsw-alias-border-l4); border-radius: var(--dsw-radius-md); background: var(--dsw-alias-bg-layer-3); color: var(--dsw-alias-label-primary); font: inherit; font-size: 13px; outline: none; }
.dsh-vgw-input:focus { border-color: var(--dsw-alias-state-business-primary); }
`

function loadMod(req, id) {
  try { const m = req?.(id); return m?.default || m || null } catch { return null }
}

function modelMenuItems(groups, current) {
  const items = groups.some((g) => g.models.some((m) => m.id === current)) ? [] : [{ id: current, label: current }]
  groups.forEach((g, i) => {
    if (items.length) items.push({ type: 'separator', id: `s:${i}` })
    items.push({ type: 'label', id: `l:${g.id}`, text: g.id })
    g.models.forEach((m) => items.push({ id: m.id, label: m.id }))
  })
  return items
}

function apply(ctx, _initialConfig, runtimeRequire) {
  ctx.effect(() => {
    const doc = typeof document !== 'undefined' ? document : null
    if (!doc?.head) return undefined
    const el = doc.getElementById(STYLE_ID) || Object.assign(doc.createElement('style'), { id: STYLE_ID })
    el.textContent = CSS
    if (!el.parentNode) doc.head.appendChild(el)
    return () => { el.parentNode?.removeChild(el) }
  })

  const req = runtimeRequire || (typeof require === 'function' ? require : null)
  const React = loadMod(req, 'react')
  const ui = loadMod(req, '@deepseek-ai/dsh-client-ui-primitives')
  if (!React?.createElement || typeof ctx.inject !== 'function') return

  const h = React.createElement
  let catalog = []
  let catalogPromise = null
  const onCatalog = new Set()

  const ensureCatalog = () => {
    if (catalog.length || catalogPromise || typeof globalThis.fetch !== 'function') return
    catalogPromise = globalThis.fetch(GATEWAY_MODELS_URL)
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        const next = extractTranscriptionGroups(json)
        if (next.length) { catalog = next; onCatalog.forEach((fn) => fn(catalog)) }
      })
      .catch(() => {})
      .finally(() => { catalogPromise = null })
  }

  ctx.inject(['slots', 'configForms'], (scope) => {
    const { slots, configForms } = scope
    const form = configForms?.get?.(PLUGIN_ID)
    if (!slots?.inject || !form) return

    const read = () => {
      const snap = form.getSnapshot?.()
      return { config: normalizeConfig(snap?.value), writable: snap?.writable !== false }
    }
    ensureCatalog()

    function VoiceGatewayCard() {
      const [state, setState] = React.useState(read)
      const [groups, setGroups] = React.useState(() => catalog)
      const [draftKey, setDraftKey] = React.useState('')
      const [openMenu, setOpenMenu] = React.useState(null)
      const pending = React.useRef(0)

      React.useEffect(() => {
        const sync = () => { if (pending.current === 0) setState(read()) }
        sync()
        return form.subscribe?.(sync)
      }, [])

      React.useEffect(() => {
        setGroups(catalog)
        onCatalog.add(setGroups)
        ensureCatalog()
        return () => { onCatalog.delete(setGroups) }
      }, [])

      const set = (key, val) => {
        const next = normalizeConfig({ ...state.config, [key]: val })
        pending.current += 1
        setState((prev) => ({ ...prev, config: next }))
        return Promise.resolve(form.set?.(key, next[key])).finally(() => {
          pending.current = Math.max(0, pending.current - 1)
          if (pending.current === 0) setState(read())
        })
      }

      const { config, writable } = state
      const Chevron = ui?.IconChevronDownOutlineRegular
      const row = (title, desc, control) => h('div', { className: 'dsh-vgw-row', role: 'group', 'aria-label': title },
        h('div', { className: 'dsh-vgw-text' },
          h('div', { className: 'dsh-vgw-title' }, title),
          h('div', { className: 'dsh-vgw-desc' }, desc),
        ),
        control,
      )
      const menu = (id, label, selectedId, items, onPick) => {
        const open = openMenu === id
        const anchor = h('button', {
          type: 'button',
          className: 'dsh-vgw-pill',
          disabled: !writable || !items.length,
          'aria-label': id,
          onClick: () => setOpenMenu(open ? null : id),
        },
          h('span', { className: 'dsh-vgw-pill-text' }, label),
          Chevron ? h(Chevron, { size: 14, 'aria-hidden': 'true' }) : null,
        )
        return ui?.Menu ? h(ui.Menu, {
          open,
          onClose: () => setOpenMenu(null),
          portal: true,
          align: 'end',
          selectedId,
          items,
          onSelect: (v) => { setOpenMenu(null); onPick(v) },
          anchor,
        }) : anchor
      }
      const saveKey = () => {
        if (!draftKey.trim()) return
        void set('apiKey', draftKey.trim())
        setDraftKey('')
      }

      const authLabel = AUTH_ITEMS.find((a) => a.id === config.authMode)?.label || AUTH_ITEMS[0].label
      return h('div', { className: 'dsh-vgw-list' },
        row('Model', 'Vercel AI Gateway transcription route (provider/model).',
          menu('model', config.model, config.model, modelMenuItems(groups, config.model), (id) => { void set('model', id) }),
        ),
        row('Authentication',
          config.authMode === 'provider'
            ? 'Uses your vercel-ai-gateway provider in DSH Models (or AI_GATEWAY_API_KEY).'
            : 'Uses a dedicated Vercel AI Gateway API key saved below.',
          menu('auth', authLabel, config.authMode, AUTH_ITEMS, (m) => { void set('authMode', m) }),
        ),
        config.authMode === 'api-key' ? row('API key',
          config.apiKey ? 'Direct key saved in this profile.' : 'Paste your Vercel AI Gateway key (vck_...).',
          h('div', { className: 'dsh-vgw-key' },
            h('input', {
              type: 'password',
              className: 'dsh-vgw-input',
              disabled: !writable,
              value: draftKey,
              placeholder: config.apiKey ? 'Replace key...' : 'vck_...',
              autoComplete: 'off',
              onChange: (e) => setDraftKey(e.target.value),
              onKeyDown: (e) => { if (e.key === 'Enter') saveKey() },
            }),
            ui?.Button ? h(ui.Button, { variant: 'outline', size: 'sm', disabled: !writable || !draftKey.trim(), onClick: saveKey }, 'Save') : null,
            config.apiKey && ui?.Button ? h(ui.Button, { variant: 'outline', size: 'sm', disabled: !writable, onClick: () => { void set('apiKey', '') } }, 'Clear') : null,
          ),
        ) : null,
      )
    }

    function VoiceInputSection(props) {
      if (props?.subject?.kind !== 'bundle' || props.subject.pkg?.name !== VOICE_BUNDLE_ID) return null
      return h('section', { className: 'dsh-vgw-sec' },
        h('h4', { className: 'dsh-vgw-sec-title' }, 'Vercel AI Gateway'),
        h(VoiceGatewayCard, null),
      )
    }

    const mount = () => {
      const d1 = slots.inject('plugins.bundle.config', () => slots.register({ name: 'plugins.bundle.config', key: PLUGIN_ID }, VoiceGatewayCard))
      const d2 = slots.inject('plugins.detail.section', () => slots.register({ name: 'plugins.detail.section', id: 'voice-gateway-settings', order: 10 }, VoiceInputSection))
      return () => { d2?.(); d1?.() }
    }
    if (typeof configForms.whileServed === 'function') scope.effect(() => configForms.whileServed([PLUGIN_ID], mount))
    else mount()
  })
}

module.exports = { name, apply }
return module.exports; } });
