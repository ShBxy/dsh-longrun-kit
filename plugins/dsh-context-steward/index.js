/**
 * dsh-context-steward — context-budget companion for a long-running DSH session.
 *
 * Built-in compaction (inside the standard preset) only reacts at its own high
 * threshold. This Host plugin adds a lower, configurable budget guard:
 *   - context_status reports the latest measured prompt pressure;
 *   - context_compact queues a manual compaction for when this turn goes idle;
 *   - on idle, the steward compacts the designated session when pressure is at
 *     or above autoCompactAt, with a cooldown so one compaction's retained tail
 *     cannot cause a tight re-summarisation loop.
 *
 * It never edits the session log itself. All context replacement is delegated
 * to the agent's own `compaction` service (compactNow, idle maintenance).
 */

import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { setDefaultResultOrder } from 'node:dns'
import { defineTool } from '@deepseek-ai/dsh-tools'

export const name = 'dsh-context-steward'
export const inject = ['tools', 'tokenMeter']

const DEFAULTS = {
  autoCompactAt: 220000,
  cooldownMs: 900000,
  timeoutMs: 900000,
  sessionId: '',
  statePath: 'context-steward-state.json',
}

function errorSummary(error) {
  return {
    name: typeof error?.name === 'string' ? error.name : 'Error',
    code: typeof error?.code === 'string' ? error.code : undefined,
    message: String(error?.message ?? error).slice(0, 500),
  }
}

function stamp() {
  return new Date().toISOString()
}

function clean(value) {
  if (value === undefined) return null
  if (value === null) return null
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value !== 'object') return value
  if (Array.isArray(value)) return value.map(clean)
  const out = {}
  for (const [key, item] of Object.entries(value)) {
    if (item !== undefined) out[key] = clean(item)
  }
  return out
}

function jsonOutput(description) {
  return {
    schema: { type: 'object', additionalProperties: true, description },
    render(_args, value) {
      return [{ type: 'text', text: JSON.stringify(value, null, 2) }]
    },
  }
}

export function apply(ctx, config = {}) {
  // This host has no working IPv6 route to the model endpoint (Cloudflare
  // 2606:4700::/32 connect timeouts). Prefer IPv4 for in-process lookups so
  // the compaction summarizer reuses the working model transport promptly.
  // This changes only this Node process.
  try { setDefaultResultOrder('ipv4first') } catch { /* best effort */ }

  const autoCompactAt = Math.max(1000, Math.trunc(Number(config.autoCompactAt) || DEFAULTS.autoCompactAt))
  const cooldownMs = Math.max(0, Math.trunc(Number(config.cooldownMs) || DEFAULTS.cooldownMs))
  const timeoutMs = Math.max(30000, Math.min(3600000, Math.trunc(Number(config.timeoutMs) || DEFAULTS.timeoutMs)))
  const sessionId = typeof config.sessionId === 'string' ? config.sessionId : DEFAULTS.sessionId
  const statePath = typeof config.statePath === 'string' && config.statePath !== '' ? config.statePath : DEFAULTS.statePath

  const pending = new Set()
  const inFlight = new Set()
  const nextAutoAt = new Map()
  const state = {
    version: 1,
    stewardCode: '0.2.0',
    autoCompactAt,
    sessionId,
    observedPreSteps: 0,
    lastPreStepAt: null,
    observedIdleEvents: 0,
    lastIdleAt: null,
    lastCompaction: null,
    lastError: null,
    lastSkipped: null,
  }

  async function readState() {
    try {
      const parsed = JSON.parse(await readFile(statePath, 'utf8'))
      if (parsed && parsed.version === 1) {
        state.observedPreSteps = parsed.observedPreSteps ?? 0
        state.lastPreStepAt = parsed.lastPreStepAt ?? null
        state.observedIdleEvents = parsed.observedIdleEvents ?? 0
        state.lastIdleAt = parsed.lastIdleAt ?? null
        state.lastCompaction = parsed.lastCompaction ?? null
        state.lastError = parsed.lastError ?? null
        state.lastSkipped = parsed.lastSkipped ?? null
      }
    } catch { /* first run */ }
  }

  let persistChain = Promise.resolve()
  function persist() {
    persistChain = persistChain.then(async () => {
      try {
        await mkdir(dirname(statePath), { recursive: true })
        const tmp = `${statePath}.tmp-${process.pid}`
        await writeFile(tmp, `${JSON.stringify(state, null, 2)}\n`, 'utf8')
        await rename(tmp, statePath)
      } catch (error) {
        ctx.logger?.warn?.(`dsh-context-steward: state write failed: ${errorSummary(error).message}`)
      }
    })
    return persistChain
  }

  function pressureOf(session) {
    try {
      const p = ctx.tokenMeter.contextPressure(session) ?? {}
      let m = null
      try { m = ctx.tokenMeter.measure(session) ?? null } catch { /* accounting only */ }
      return {
        pressureTokens: p.pressureTokens ?? null,
        contextWindow: p.contextWindow ?? null,
        measuredTotalTokens: m?.totalTokens ?? null,
        surfaceTokens: m?.surfaceTokens ?? null,
      }
    } catch (error) {
      return { error: errorSummary(error) }
    }
  }

  function guardPressure(p) {
    if (typeof p.measuredTotalTokens === 'number') return p.measuredTotalTokens
    return typeof p.pressureTokens === 'number' ? p.pressureTokens : 0
  }

  function compactResult(result) {
    if (!result) return null
    return {
      compactionId: result.compactionId ?? null,
      startSeq: result.startSeq ?? null,
      summarySeq: result.summarySeq ?? null,
      endSeq: result.endSeq ?? null,
      shadowedCount: Array.isArray(result.shadowedSeqs) ? result.shadowedSeqs.length : null,
      shadowedTokenCount: result.shadowedTokenCount ?? null,
    }
  }

  async function compactIdle(agent, reason) {
    const id = String(agent.session?.id ?? agent.id ?? 'unknown')
    if (inFlight.has(id)) return
    inFlight.add(id)
    const before = pressureOf(agent.session)
    const startedAt = stamp()
    try {
      // The agent's own scoped compaction is the authority inside a preset.
      const compaction = agent.ctx?.get?.('compaction') ?? ctx.get('compaction')
      if (!compaction) throw new Error('No compaction service is available in this agent context')
      state.lastSkipped = null
      ctx.logger?.info?.(`dsh-context-steward: compaction (${reason}) starting for ${id} at ${before.measuredTotalTokens ?? '?'} measured tokens`)
      const result = await compaction.compactNow(agent, AbortSignal.timeout(timeoutMs))
      const after = pressureOf(agent.session)
      state.lastCompaction = {
        startedAt,
        finishedAt: stamp(),
        sessionId: id,
        reason,
        before,
        after,
        ...compactResult(result),
      }
      state.lastError = null
      nextAutoAt.set(id, Date.now() + cooldownMs)
      ctx.logger?.info?.(`dsh-context-steward: compaction (${reason}) finished for ${id}: ${after.measuredTotalTokens ?? '?'} measured tokens`)
    } catch (error) {
      const summary = errorSummary(error)
      state.lastError = { at: stamp(), sessionId: id, reason, ...summary }
      // A busy agent is a normal race with another idle listener; retry at the
      // next idle opportunity instead of backing off for the full cooldown.
      const busy = summary.code === 'busy' || /\bbusy\b/i.test(summary.message)
      nextAutoAt.set(id, Date.now() + (busy ? 5000 : cooldownMs))
      ctx.logger?.warn?.(`dsh-context-steward: compaction (${reason}) failed for ${id}: ${summary.code ?? summary.name}: ${summary.message}`)
    } finally {
      inFlight.delete(id)
      await persist()
    }
  }

  async function compactAtPreStep(agent, signal, reason) {
    const id = String(agent.session?.id ?? agent.id ?? 'unknown')
    if (inFlight.has(id)) return
    inFlight.add(id)
    const before = pressureOf(agent.session)
    const startedAt = stamp()
    try {
      const compaction = agent.ctx?.get?.('compaction') ?? ctx.get('compaction')
      if (!compaction) throw new Error('No compaction service is available in this agent context')
      state.lastSkipped = null
      ctx.logger?.info?.(`dsh-context-steward: compaction (${reason}) starting for ${id} at ${before.measuredTotalTokens ?? '?'} measured tokens`)
      // The backend's public forced-reduction path is safe inside agent/pre-step:
      // it prunes oversized results, chooses a balanced range and compacts with
      // whole-surface stability under the current turn's abort signal.
      const result = await compaction.compactIfNeeded(agent, 'context-overflow', signal ?? new AbortController().signal)
      const after = pressureOf(agent.session)
      state.lastCompaction = {
        startedAt,
        finishedAt: stamp(),
        sessionId: id,
        reason,
        mode: 'pre-step',
        didCompact: result !== null && result !== undefined,
        before,
        after,
        ...compactResult(result),
      }
      state.lastError = null
      nextAutoAt.set(id, Date.now() + cooldownMs)
      ctx.logger?.info?.(`dsh-context-steward: pre-step compaction (${reason}) ${result ? 'finished' : 'found no range'} for ${id}: ${after.measuredTotalTokens ?? '?'} measured tokens`)
    } catch (error) {
      const summary = errorSummary(error)
      state.lastError = { at: stamp(), sessionId: id, reason, ...summary }
      nextAutoAt.set(id, Date.now() + cooldownMs)
      ctx.logger?.warn?.(`dsh-context-steward: pre-step compaction (${reason}) failed for ${id}: ${summary.code ?? summary.name}: ${summary.message}`)
    } finally {
      inFlight.delete(id)
      await persist()
    }
  }

  const tools = [
    defineTool({
      name: 'context_status',
      description: 'Report the calling session/agent own context pressure (latest provider-reported prompt tokens), the model context window, fill ratio, and the context-steward automatic compaction budget. Read-only and cheap; use before and after heavy operations or when a long session may be near its budget.',
      parameters: {},
      output: jsonOutput('Context pressure and steward budget state.'),
      timeoutMs: 15000,
      async execute(_args, exec) {
        const agent = exec.agent
        if (!agent?.session) throw new Error('context_status requires an active agent session')
        const p = pressureOf(agent.session)
        const id = String(agent.session.id ?? agent.id ?? 'unknown')
        return clean({
          ok: p.error === undefined,
          sessionId: id,
          ...p,
          fillRatio: typeof p.pressureTokens === 'number' && typeof p.contextWindow === 'number' && p.contextWindow > 0
            ? Math.round((p.pressureTokens / p.contextWindow) * 1000) / 1000 : null,
          autoCompactAt,
          guardPressure: guardPressure(p),
          pendingCompaction: pending.has(id) || inFlight.has(id),
          lastCompaction: state.lastCompaction,
          lastError: state.lastError,
        })
      },
    }),
    defineTool({
      name: 'context_compact',
      description: 'Ask the context steward to compact this session history into a model-written checkpoint. The operation is queued and runs at the next model pre-step (or at idle if the turn ends first); this tool returns immediately. The summary replaces older messages to reduce prompt pressure. Optional notes are not supported here; write important durable facts to workspace files first.',
      parameters: {},
      output: jsonOutput('Whether the compaction request was queued.'),
      timeoutMs: 15000,
      async execute(_args, exec) {
        const agent = exec.agent
        if (!agent?.session) throw new Error('context_compact requires an active agent session')
        const id = String(agent.session.id ?? agent.id ?? 'unknown')
        if (inFlight.has(id)) return clean({ ok: true, queued: false, reason: 'compaction already in flight' })
        pending.add(id)
        const p = pressureOf(agent.session)
        return clean({
          ok: true,
          queued: true,
          sessionId: id,
          ...p,
          note: 'Compaction will run at the next model pre-step (or at idle if the turn ends first).',
        })
      },
    }),
  ]

  ctx.effect(() => {
    void readState()
    const disposers = tools.map(tool => ctx.tools.register(tool))

    const offPreStep = ctx.on('agent/pre-step', async ({ agent, signal }, next) => {
      try {
        if (!agent?.session) return next()
        const id = String(agent.session.id ?? agent.id ?? 'unknown')
        if (sessionId !== '' && id !== sessionId) return next()
        if (signal?.aborted) return next()
        state.observedPreSteps += 1
        state.lastPreStepAt = stamp()
        void persist()
        if (inFlight.has(id)) return next()
        const p = pressureOf(agent.session)
        const pressure = guardPressure(p)
        const forced = pending.has(id)
        if (!forced) {
          if (pressure < autoCompactAt) return next()
          if (Date.now() < (nextAutoAt.get(id) ?? 0)) {
            state.lastSkipped = { at: stamp(), sessionId: id, measuredTotalTokens: p.measuredTotalTokens ?? null, reason: 'cooldown' }
            void persist()
            return next()
          }
        }
        pending.delete(id)
        await compactAtPreStep(agent, signal, forced ? 'requested-pre-step' : 'budget-pre-step')
      } catch (error) {
        state.lastError = { at: stamp(), reason: 'pre-step-handler', ...errorSummary(error) }
        void persist()
      }
      return next()
    }, { global: true, prepend: true })

    const offStatus = ctx.on('agent/status', ({ agent, status }) => {
      if (status !== 'idle' || !agent?.session) return
      const id = String(agent.session.id ?? agent.id ?? 'unknown')
      if (sessionId !== '' && id !== sessionId) return
      state.observedIdleEvents += 1
      state.lastIdleAt = stamp()
      void persist()
      const forced = pending.delete(id)
      if (inFlight.has(id)) return
      const p = pressureOf(agent.session)
      const pressure = guardPressure(p)
      const now = Date.now()
      if (!forced) {
        if (pressure < autoCompactAt) return
        if (now < (nextAutoAt.get(id) ?? 0)) {
          state.lastSkipped = { at: stamp(), sessionId: id, measuredTotalTokens: p.measuredTotalTokens ?? null, reason: 'cooldown' }
          void persist()
          return
        }
      }
      state.lastSkipped = null
      void compactIdle(agent, forced ? 'requested' : 'budget').then(() => undefined)
    }, { global: true, prepend: true })
    return () => {
      offPreStep()
      offStatus()
      for (const dispose of disposers) dispose()
    }
  }, 'dsh-context-steward: tools and pre-step/idle budget guard')

  ctx.logger?.info?.(`dsh-context-steward: active; budget ${autoCompactAt} tokens for ${sessionId || 'all sessions'}`)
}
