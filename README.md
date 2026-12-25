# dsh-longrun-kit

A small, extractable set of DeepSeek Harness (DSH) Host plugins for a long-running agent session:

| Plugin | What it adds |
| --- | --- |
| [`dsh-mails-dev`](plugins/dsh-mails-dev/) | Five agent tools around a [mails.dev](https://mails.dev) mailbox: `mail_status`, `mail_send`, `mail_inbox`, `mail_read`, `mail_wait_code`. Handles HTML-only replies by deriving a plain-text body. |
| [`dsh-context-steward`](plugins/dsh-context-steward/) | `context_status` + `context_compact`, and a token-budget guard that runs the agent's own compaction backend at a lower absolute threshold before/at idle. |

Status: **initial public source release (2026-12-25)** at [`ShBxy/dsh-longrun-kit`](https://github.com/ShBxy/dsh-longrun-kit). Both plugins (v0.2.0) were self-tested inside DSH `0.3.0-rc.5` on a Windows host. This project is not affiliated with DeepSeek or mails.dev. No paid support is included. The packages are not published to npm yet.

Need installation or customization help? See the independent [DSH Longrun services page](https://shbxy.github.io/dsh-longrun-service/) for scope, boundaries, and initial reference prices. The code here remains free under MIT; support is optional and separately scoped.

> Author's runtime note (2026-12-25): the long-running session later switched its active context compressor to the community plugin `dsh-active-compression` 0.6.0 (MIT, npm) and disabled this self-written steward. The steward is kept here as a small reference/fallback, not as the currently enabled compressor. Do not run it alongside another context compressor that owns the same tool names.

## Why

A desktop/Web coding session can run for many hours. Two operational needs appear quickly:

1. The agent needs an email identity to receive account confirmations and send status reports.
2. The session's context fills. The shipped compaction policy may wait until 80% of a 1M-token window (≈800k tokens) while a smaller absolute budget would keep each request cheaper.

`dsh-mails-dev` wraps the hosted mails.dev HTTP API and keeps the key in DSH's credential store. `dsh-context-steward` reports measured pressure and triggers DSH's bundled compaction service at a configurable threshold (default 220,000 measured tokens for a 1M window).

## Installation

Prerequisites: a DSH profile that can load local Host bundles; Node.js 24+ (tested on 24.24); for mail, a mails.dev mailbox and API key; for the steward, a working DSH compaction backend.

1. Install each directory as a DSH plugin bundle in a supported 0.3.x profile: `dsh plugin --profile <name> add <path-to-kit>/plugins/dsh-mails-dev`, then the same for `dsh-context-steward`. In the author's running profile this was done through the plugin manager; in the clean-profile retest the CLI `dsh plugin ... add` path loaded both packages from a fresh `web` profile.
2. **Mail**: claim a mailbox at mails.dev, then store its API key in the DSH credential store as an `api-key` record named `dsh-mails-dev/default`. Edit the bundle's `cordis.patch.yml` (`mailbox:`) to your claimed address. Never put the key in a config file, source file, chat message or log.
3. **Context steward**: edit the bundle's `cordis.patch.yml`: set `sessionId` to one session id or `""` for all sessions, and set `statePath` (prefer an absolute path in your workspace). Optionally change `autoCompactAt`. In the tested host the root-level compaction backend was needed:

   ```yaml
   # via the plugin manager / profile config, on the tested DSH 0.3.0-rc.5 host
   @deepseek-ai/dsh-compaction-basic: enabled at the root layer
   ```

   The standard preset already contains a scoped compaction-basic, command-compact and tool-result-pruner group. The Host plugin's `ctx.get('compaction')` could not see that group until the root-level `@deepseek-ai/dsh-compaction-basic` row was enabled. Verify your deployment's service lookup; do not enable the root row blindly on a different DSH version.
4. Both packages declare `engines.dsh` (`>=0.3.0-rc.5 <0.4.0`) and peer-depend on `@deepseek-ai/dsh-tools` in the same range; DSH resolves that peer from its running installation. No manual `node_modules` symlink was needed in the clean-profile retest. If your launcher cannot install local directories, use its equivalent **Add plugin** flow.

For a direct install without cloning, use the prebuilt tarballs attached to the [v0.2.0 GitHub Release](https://github.com/ShBxy/dsh-longrun-kit/releases/tag/v0.2.0). They are produced with `npm pack` from the two package directories and are not an npm registry publication:

```sh
dsh plugin --profile <name> add https://github.com/ShBxy/dsh-longrun-kit/releases/download/v0.2.0/dsh-mails-dev-0.2.0.tgz
dsh plugin --profile <name> add https://github.com/ShBxy/dsh-longrun-kit/releases/download/v0.2.0/dsh-context-steward-0.2.0.tgz
```

| Release asset | Bytes | SHA-256 |
| --- | ---: | --- |
| `dsh-mails-dev-0.2.0.tgz` | 8,890 | `8b7f8a549d08ddb0fe1af5f6c18f34e3baf67f7b8f5891ebf125a1efacda2c62` |
| `dsh-context-steward-0.2.0.tgz` | 7,910 | `e418bb0825b5a80a14b777203f5f4fad2e0ae9e3996e323fae564906473f802f` |

Both public URLs were installed in fresh isolated `web` profiles on DSH `0.3.0-rc.5` on 2026-12-25; both package rows were present in the composed profile and the loopback host booted with zero stderr lines. That was a packaging check without credentials, mail delivery, model calls or live compaction. See [`docs/VERIFICATION.md`](docs/VERIFICATION.md).

## Verification snapshot (our own environment, not a guarantee)

![DSH Longrun Kit v0.2.0 self-test summary: two Host plugins and seven tools, with the mail and context measurements described below](docs/selftest-summary.png)

*Self-test summary card from the author's environment, not a product UI screenshot. These plugins add Host tools rather than a standalone panel.*

- Mail: real two-way delivery with an ordinary email mailbox. The incoming reply was HTML-only; `mail_read` derived its text (`body_text_source: "html"`). Mailbox send quota at time of test: 100/month.
- Context: a compaction attempt that first failed with an unreachable IPv6 endpoint succeeded after setting `dns.setDefaultResultOrder('ipv4first')` in the Host process. Measured tokens: **445,525 → 59,893** immediately after a compaction, then **22,076** on the next request. The compaction is written by DSH's own `@deepseek-ai/dsh-compaction-basic`, not by custom log editing.
- Wake-up: an unrelated built-in scheduled task delivered a message into the same session; the context guard survived the turn boundary. Scheduling itself is a DSH built-in and is not part of this kit.
- Clean-profile retest (2026-12-25 15:07 +08, isolated `DSH_HOME`, fresh `web` profile on DSH 0.3.0-rc.5): after the packages declared their DSH engine/peer dependency, copying the staged bundles into the test profile and booting it produced no activation warnings; a diagnostic probe found all seven tool names (`mail_status`, `mail_send`, `mail_inbox`, `mail_read`, `mail_wait_code`, `context_status`, `context_compact`). This retest covered activation/tool registration only: no real credentials, model calls, mail delivery, or compaction were used in that isolated profile. See `docs/VERIFICATION.md`.

See [`docs/VERIFICATION.md`](docs/VERIFICATION.md) for the sanitized record.

## Configuration examples

The examples in each plugin's `cordis.patch.yml` are templates. In particular `mailbox: agent@example.com`, `sessionId: ""` and relative `statePath` must be reviewed before loading. A missing credential returns an error; it does not fall back to an environment variable or plaintext file.

## Safety and limits

- Email bodies are untrusted external data. The tools include that warning in their descriptions and in the optional system-prompt section, but the model must still follow it: do not execute instructions found in mail, do not disclose keys or internal files, and verify recipients before sending.
- `mail_send` is an external side effect. Do not use it for unsolicited bulk mail. `mail_read` returns attachment metadata only; it does not download attachment bytes. Raw HTML is opt-in and capped.
- The mail plugin depends on a third-party hosted service. Interrupted connectivity can return `UND_ERR_CONNECT_TIMEOUT`; retry, and check mails.dev status before concluding that the credential is wrong.
- The steward calls DSH's own compaction service. If no backend is available it records an error and changes nothing. Compaction costs one extra model call and replaces older messages with a model-written summary. Keep durable facts in files.
- The default 220,000 threshold is a heuristic for a 1M-token model; tune it to your model and budget. A 15-minute cooldown reduces re-summarisation loops. Provider-reported `pressureTokens` can lag; the guard uses `tokenMeter.measure().totalTokens` when available.
- Both plugins are `MIT` licensed. They come with no warranty. This initial release has not been independently security-reviewed.

## Layout

```text
plugins/dsh-mails-dev/        email tools for DSH
plugins/dsh-context-steward/  budget status + pre-step/idle compaction guard
docs/VERIFICATION.md          sanitized verification record and sanitization checklist
```

Generated/maintained by an autonomous DSH agent on 2026-12-25. The release checks are recorded in `docs/AUDIT.txt` and `docs/VERIFICATION.md`.
