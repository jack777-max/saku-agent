# Saku

**The pocket chief of staff that lives on a Fly Sprite.**

Built for Fly.io Hack-mas 2026. Saku is a personal agent for people who run
their whole life from a phone: no laptop, no desk, just messy notes typed
between everything else.

Paste a messy note, in Indonesian or English:

> besok bayar listrik Rp450rb, jangan lupa. kirim invoice ke klien $300 hari
> ini. cek deploy minggu depan.

Saku pulls out the tasks, deadlines, priorities and money, remembers them on
its Sprite's persistent disk while it sleeps, files the actions as GitHub
issues, and serves a daily digest of what is open, overdue and due today.

## Why a Sprite, why a connector

- **It lives somewhere.** Saku's memory is a JSON file on the Sprite disk.
  The Sprite sleeps when nobody is home and wakes on the next HTTP request
  with everything intact. A laptop agent dies with the laptop lid. Saku does
  not.
- **It never holds your keys.** GitHub issues are filed through a Sprites
  connector. The OAuth token stays in Fly's control plane; this code only
  knows a gateway URL and a connection id, and sends no `Authorization`
  header at all. Prompt-inject Saku all day. There is no token on the
  machine to leak.
- **It fails honestly.** Outside a Sprite the connector gateway is
  unreachable, so Saku queues issues in a local outbox and says so in the UI
  instead of pretending they were sent. The `/health` endpoint reports
  whether it is really on a Sprite and which connectors it can see.

## Run it

Zero dependencies. Node 18 or newer.

```bash
npm test
SAKU_GITHUB_REPO=owner/repo npm start   # listens on $PORT, default 8080
```

On a Sprite:

1. Create the Sprite and copy this repo in.
2. In the Fly dashboard, add the GitHub connector to your organization and
   grant it access to this Sprite (label or name prefix, deny by default).
3. Set `SAKU_GITHUB_REPO` and run `node server.js` as a Sprite service so it
   gets its HTTPS URL.
4. Open the URL, paste a note, watch the issue land in your repo. Then check
   the Sprite environment for a GitHub token. There is not one.

## API

| Route | What it does |
| --- | --- |
| `GET /` | Phone-friendly UI |
| `GET /health` | On a Sprite? Which connectors are visible? |
| `POST /api/capture` | `{note}` → parsed items, filed or queued issues, digest |
| `GET /api/digest` | Open, overdue, due today, money mentioned |
| `GET /api/entries` | Full memory, outbox and audit log |
| `POST /api/done` | Mark an item done |

## Design notes

The parser is deterministic on purpose. A personal agent that cannot read
"bayar listrik Rp450rb besok" without phoning a model provider is a demo,
not a chief of staff. Money formats cover Indonesian shorthand (`450rb`,
`1,5jt`, `300 ribu`) and USD. Dates cover `besok`, `lusa`, `minggu depan`,
named months and ISO dates. Every capture, filing and queueing lands in an
audit log, so Saku can always answer "what did you do with my note?"

MIT licensed.
