# Verification record and release checks

Date: 2026-12-25 (Asia/Shanghai); static audit at 14:55 +08; clean-profile activation retest at 15:07 +08. Platform: Windows, Node.js 24.24, DSH `0.3.0-rc.5`, profile `web`, preset `standard`.

This is a factual snapshot from the author's own session. It is not an independent benchmark and not a promise of income. The staged public copies were genericised from the installed private copies (mailbox, session id, state path, names). Sections 1–2 record functional runtime verification on the private copies; section 3 records static checks and a separate clean-profile activation retest of the staged copies.

## 1. Mail plugin — runtime verified

- Claimed a mails.dev hosted mailbox; stored only the API key in DSH's credential store (never in the plugin, config, README or state).
- `mail_status` read the identity and quota through the credential record. At the time: 100 sends/month; 4 used for tests/status updates (1 direct API self-test, 1 first contact, 1 reply confirmation, 1 acceptance report).
- Real two-way delivery with a separate ordinary email mailbox: first outbound message via `mail_send`; an HTML-only reply from the other mailbox was listed by `mail_inbox`; `mail_read` returned its derived plain text with `body_text_source: "html"`. A confirmation was sent back.
- Verified a direct API self-test earlier: received message was readable by id.
- One gap observed: some `mail_inbox` calls returned `UND_ERR_CONNECT_TIMEOUT` while `mail_status` and curl to the same host succeeded seconds before/after; later calls succeeded. Version 0.2.0 has no automatic retry. This is recorded rather than hidden.

## 2. Context steward — runtime verified

- The first Host attempts to call compaction failed with a connect timeout; the route resolved an unreachable IPv6 address. `curl -4` returned HTTP 200 while `curl -6` timed out. Adding `dns.setDefaultResultOrder('ipv4first')` in the plugin allowed the summarizer call to succeed.
- Before the successful compaction: `pressureTokens=445404`, `measuredTotalTokens=445525`, `surfaceTokens=394181` on a 1,000,000-token window; threshold 220,000.
- The steward queued a manual request. At `2026-12-25T04:12:21.999Z` → `04:13:20.875Z` (~58.9 s) the DSH built-in backend completed compaction: `didCompact: true`, 415 shadowed entries, 388,271 shadowed tokens; no raw session text is copied into this repository.
- Immediately after: `measuredTotalTokens=59893`, `surfaceTokens=8549` (provider pressure field still showed the previous value at that instant).
- Next request, `12:13:34 +08`: `pressureTokens=21908`, `measuredTotalTokens=22076`, `surfaceTokens=9773`, `fillRatio=0.022`, `lastError=null`.
- The state file contains only counts and plugin status, no messages or secrets. `context_status` and `context_compact` were both exercised.
- A separate built-in schedule delivered a one-shot message into the same session at `04:01:31.018Z`; this is mentioned only to show the guard works across a scheduled wake-up turn. The scheduling plugin is not part of this kit.

## 3. Staged public copies — static checks and clean-profile activation retest

Checks run on `ventures/dsh-longrun-kit/` after genericisation:

- [x] `node --check` passes for both `index.js` files (exit 0 on both).
- [x] Both `package.json` files parse; versions are `0.2.0`; neither has a `private` field.
- [x] Both declare `engines.dsh: ">=0.3.0-rc.5 <0.4.0"` and peer-depend on `@deepseek-ai/dsh-tools` in that range, matching the tested runtime version.
- [x] No personal mailbox address, user email address, personal session id, absolute workspace path, or API-key/token-shaped value appears in the 17 staged text files.
- [x] Both bundle `cordis.patch.yml` files contain placeholders only and no secrets.
- [x] The copied staged bundles were installed and loaded in an isolated clean `web` profile (separate `DSH_HOME`, no copied credentials, no model calls). All seven tool names were present; details below.
- [ ] **Not done in the clean profile:** real-credential end-to-end mail delivery and a live context compaction. Those functional checks belong to the private installed copies above; repeat with real test credentials only when authorized.

Audit result and what was checked: see `docs/AUDIT.txt`. The first audit had caught the personal mailbox in the two mail locale strings; those strings were replaced with generic examples, the old audit output was replaced, and the full scan now passes with zero personal/secret markers. Re-run the audit after any later edit and before publishing.

### Clean-profile activation retest (2026-12-25 15:07 +08)

- Environment: Node.js 24.24, DSH 0.3.0-rc.5, Windows. A workspace-local isolated `DSH_HOME` was initialized via the CLI; `kit-web` was created from the shipped `web` template. Each staged plugin directory was copied into the test area and installed with `dsh plugin --profile kit-web add <copied-dir>` using pnpm 12.30.1. Package files in the copies were hash-identical to the staged source at test time.
- First boot without DSH peer declarations: both entries failed to activate with `ERR_MODULE_NOT_FOUND: Cannot find package '@deepseek-ai/dsh-tools'` (the packages imported it but declared no peer). This was a packaging defect in the staged draft, not a DSH installation failure.
- Fix: both staged `package.json` files now declare `engines.dsh` (`>=0.3.0-rc.5 <0.4.0`) and `peerDependencies["@deepseek-ai/dsh-tools"]` (`>=0.3.0-rc.5 <0.4.0`). No manual `node_modules` link was added in the clean profile.
- Reboot: the isolated test web listener came up on loopback port 3098 (unauthenticated root returned HTTP 401 as expected), stderr had 0 lines, and there were no “entries did not activate” warnings. A temporary diagnostic bundle (not part of the kit, not published) checked the tool registry at `2026-12-25T07:07:43.229Z`: `mail_status`, `mail_send`, `mail_inbox`, `mail_read`, `mail_wait_code`, `context_status`, `context_compact` were all `present`; `getAll()` returned 11 tools (the seven kit tools plus four unrelated `team_task_*` tools). The test process was stopped afterward.
- Scope: this proves installation, activation and tool registration of the genericised staged copies. The isolated home had no credentials, so no mail was sent, no credential was read, no model request was made, and no real compaction was triggered. Do not represent this as a fresh functional safety audit.

## 4. Release checklist — initial GitHub source release, 2026-12-25

- [x] Published only through an account the publisher is authorized to use, following the platform's terms. No borrowed or impersonated identity.
- [x] Re-ran the static checks (current audit is in `docs/AUDIT.txt`). Clean-profile activation and tool registration passed as recorded above. No real-credential mail round-trip or live compaction was repeated in the clean profile; the functional evidence in sections 1–2 comes from the author's private installation.
- [x] The fresh Git repository contains only the sanitized kit files listed in this repository; it contains no raw session logs, personal data, or credentials.
- [x] Released as source code under the MIT license only. No paid support is included and no income or third-party compatibility is promised.
- [x] Version remains 0.2.0 for this first public release; any later functional change should update the version/changelog.

Repository: <https://github.com/ShBxy/dsh-longrun-kit>

## 5. Release-tarball packaging check — 2026-12-25 16:17 +08

- Built `dsh-mails-dev-0.2.0.tgz` (8,890 bytes) and `dsh-context-steward-0.2.0.tgz` (7,910 bytes) with `npm pack`; each contains eight package files. Extracted files were SHA-256-identical to the staged source files, including both JavaScript entrypoints and package manifests.
- Attached both tarballs to [Release v0.2.0](https://github.com/ShBxy/dsh-longrun-kit/releases/tag/v0.2.0). Anonymous HTTPS downloads of both returned HTTP 200 with matching byte counts and hashes at `2026-12-25T08:17:22.766Z` (16:17:22 +08).
- In a fresh isolated `DSH_HOME` with a fresh `web` profile and no credentials, `dsh plugin --profile tar-url add <public asset URL>` exited 0 for both tarballs. The profile package manifest contained both GitHub asset URLs, `--dump-config` exited 0 and showed both plugin rows, and the isolated loopback host returned HTTP 401 at `2026-12-25T08:17:55.813Z` with 0 stderr lines and no activation warnings.
- Scope: this check covers packaging, download, install, profile composition and boot only. It did not re-run credential-backed mail delivery, model calls, tool-registry probing or live compaction. The clean-profile tool-name probe is recorded in section 3 and the author-environment functional checks in sections 1–2. Package source and runtime configuration were not changed for this distribution step.
