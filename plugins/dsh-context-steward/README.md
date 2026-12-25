# dsh-context-steward

Host-only DeepSeek Harness companion that reports context pressure and triggers DSH's own context compaction at a configurable absolute token budget. Release v0.2.0.

The `standard` preset in the tested Web profile already mounts the shipped compaction tools. With a 1,000,000-token window the default policy may wait much longer than a budget-conscious operator wants. This steward adds an earlier guard and a way to ask for compaction on demand.

## Tools

| Tool | Purpose |
| --- | --- |
| `context_status` | Latest measured pressure for the calling session, window, fill ratio, threshold, pending flag, last compaction, last error. |
| `context_compact` | Queues compaction; runs at the next model pre-step or when the turn goes idle. Returns immediately. |

## Configuration

```yaml
- insert:
    - id: dsh-context-steward
      name: dsh-context-steward
      config:
        autoCompactAt: 220000        # measured prompt tokens
        cooldownMs: 900000           # 15 minutes
        timeoutMs: 900000            # timeout for the idle-path compaction call
        sessionId: ""                # "" = all sessions; or one exact session id
        statePath: context-steward-state.json
```

Set `statePath` to an absolute path in your workspace if you are unsure of the DSH process working directory. The state file contains token counts and plugin status only; it never stores messages, summaries or credentials. It is written with a temp file plus rename.

## Behaviour

- The guard value is `tokenMeter.measure(session).totalTokens`, falling back to `tokenMeter.contextPressure(session).pressureTokens`.
- On `agent/pre-step` (global, prepend) for the configured session, if the guard value is at or above `autoCompactAt` or `context_compact` queued a request, it calls the agent's compaction backend via `compaction.compactIfNeeded(agent, 'context-overflow', signal)`. That path prunes oversized results, chooses a range, and compacts with whole-surface stability under the turn's abort signal.
- On `agent/status` → `idle`, a pending request still waiting for a pre-step uses `compaction.compactNow(agent, AbortSignal.timeout(timeoutMs))`.
- After success, a 15-minute cooldown applies per session. If the backend is missing or errors, `lastError` records a bounded summary and history is unchanged by the steward.
- The Host process calls `dns.setDefaultResultOrder('ipv4first')` at apply time. The original session could reach the model endpoint but not its IPv6 addresses; before this change the summarizer failed with `UND_ERR_CONNECT_TIMEOUT`. If your network has working IPv6 this setting is harmless; if your deployment should not change process-wide DNS ordering, review this line before installing.
- The steward does not edit the session log. DSH's compaction engine records the summary and replaced ranges.

## Backend availability

In the tested host, the preset-scoped compaction service was not visible to Host `ctx.get('compaction')`. Enabling the root-level `@deepseek-ai/dsh-compaction-basic` row (through the plugin manager) gave the Host access and the guard worked. The standard preset group stayed in place. Version differences may change service scoping; verify on your DSH before relying on this. Do not run several uncoordinated auto-compactors unless you have tested their interaction.

## Verified result (our own session)

DSH `0.3.0-rc.5`, Windows, 1,000,000-token window, threshold 220,000:

- Before: pressureTokens 445,404; measured total 445,525; surface 394,181.
- Manual queue → pre-step compaction succeeded in ~59 s. DSH reported the shadowed range and summary; `lastError` cleared.
- Immediately after: measured total 59,893; surface 8,549.
- On the next request: provider pressure 21,908; measured total 22,076; surface 9,773.
- State and results are in the session's `ops/state/` files; this repository only includes the sanitized summary in `../../docs/VERIFICATION.md`.

This is a single-environment observation, not a performance claim on other models/sizes.

## Limits

- Compaction is a model-written summary. Durable facts should live in files, not only in chat.
- A manual `context_compact` call returns before compaction; check `context_status.lastCompaction` and `measuredTotalTokens` afterwards.
- Provider `pressureTokens` can lag one request; the guard uses the measured value.
- MIT licensed; no warranty; not independently audited.

## Files

`index.js`, `cordis.patch.yml`, `locale/en.json`, `locale/zh.json`, `icon.svg`, `package.json`, `README.md`, `LICENSE`.
