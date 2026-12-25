# dsh-mails-dev

Host-only DeepSeek Harness plugin for a [mails.dev](https://mails.dev) mailbox. It wraps the hosted HTTP API and adds five agent tools. Release v0.2.0.

## Tools

| Tool | Purpose |
| --- | --- |
| `mail_status` | Show the mailbox, monthly send allowance, and whether the stored key works. |
| `mail_send` | Send a plain-text and/or HTML message; optional `reply_to`. |
| `mail_inbox` | List or search received/sent mail, newest first, with compact summaries and paging. |
| `mail_read` | Read one message: bounded text, optional HTML, verification code, attachment metadata. Derives text from HTML when a sender sends HTML only. |
| `mail_wait_code` | Long-poll for a verification code, optionally since an ISO-8601 timestamp. |

## Configuration

`cordis.patch.yml` contains non-secret settings only:

```yaml
- insert:
    - id: dsh-mails-dev
      name: dsh-mails-dev
      config:
        mailbox: agent@example.com   # replace with the address you claimed
        apiBase: https://api.mails.dev
        timeoutMs: 30000
        systemPrompt: true
```

**Credential**: store the mails.dev API key in the DSH credential store as an `api-key` record `dsh-mails-dev/default`. The plugin reads it through `ctx.credentials.readRecord` on each operation; never put the key in a tool argument, chat, config file, or log. A missing record returns `MAIL_CREDENTIAL_MISSING`.

## Usage

```text
mail_status {}
mail_inbox {direction:"inbound", limit:20}
mail_read {id:"<id from mail_inbox>", max_chars:4000}
mail_send {to:"someone@example.com", subject:"Hello", text:"..."}
mail_wait_code {since:"2026-12-25T03:00:00Z", timeout_seconds:20}
```

Check recipients and bodies before `mail_send`; it is an irreversible external action.

## Limits and notes

- mails.dev's hosted free plan showed 100 sends per calendar month during testing; reads do not consume sends. Check your own account for current terms.
- `mail_inbox` returns summaries; `mail_read` clamps body text (default 20,000, max 100,000 chars). HTML-only messages get `body_text_source: "html"`; raw HTML is opt-in and capped at 8,000 chars.
- Attachments are metadata only; no download support yet.
- The service is a third-party dependency. During testing one request exposed an intermittent `UND_ERR_CONNECT_TIMEOUT`; later calls succeeded. There is no automatic retry loop in this version.
- Do not expose an arbitrary `apiBase` to untrusted callers: the plugin sends the Bearer key to the configured base URL.
- Tested in DSH `0.3.0-rc.5` on Windows on 2026-12-25: credential lookup, real two-way email, HTML-only fallback, send quota checks. Tested license: MIT for this plugin's own code. Not independently security-audited.

## Files

`index.js`, `cordis.patch.yml`, `locale/en.json`, `locale/zh.json`, `icon.svg`, `package.json`, `README.md`, `LICENSE`.
