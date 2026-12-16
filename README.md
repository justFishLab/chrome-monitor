# chrome-monitor

Persistent Chrome session for monitoring ~20 tabs whose state is **not reproducible from a URL**.

## Why this exists

The tabs being monitored are reached through in-app navigation that never changes the URL.
That means the browser process can never be restarted without losing the state, so the
design goal is: **keep one Chrome process alive, read from it over CDP, never navigate.**

## Phase 1 proof of concept

`.github/workflows/poc.yml` validates the core hypothesis:

| Question | How it is tested |
| --- | --- |
| Can Chrome run headful on a GitHub runner? | Xvfb `:99` + real `google-chrome` |
| Can we reach it without navigating? | CDP on `:9222`, `Runtime.evaluate` only |
| Does live JS state survive? | Each tab is stamped with `window.__poc` + `performance.timeOrigin` |
| Does Chrome discard background tabs? | Soak test, then re-verify every stamp |
| **Does Chrome survive VNC shutdown?** | `x11vnc`/`websockify` are killed, then every stamp is re-verified |
| Is the profile portable between runs? | `--password-store=basic`, cookie store is tarred and measured |

A stamp that disappears means the tab reloaded, which is exactly the failure this
project has to avoid.

## Known constraints

- GitHub-hosted runners terminate every job at **6 hours**, and the disk is ephemeral.
- Caching the profile preserves the Google login, but **not** live tab state.
- `--password-store=basic` is mandatory: without a keyring the cookie encryption key
  is regenerated each run and the cached login becomes unreadable.
- Any cached profile holds live Google cookies and must be encrypted and kept private.
