# Ask AI — one-time Worker setup

This folder holds a tiny Cloudflare Worker that lets the app's "Ask AI" tab
answer questions about your trip, without ever putting an Anthropic API key
in the browser. One person in the group does this setup once; everyone else
just uses the app.

Takes about 15 minutes. Free tier is enough for a small group.

## 1. Get an Anthropic API key

1. Go to https://console.anthropic.com and sign in (or create an account).
2. Add a small amount of credit (a few dollars covers a very large number of
   trip-planning questions -- this Worker uses Claude Haiku, the cheapest model).
3. Go to **API Keys** → **Create Key**. Copy the key (starts with `sk-ant-`).
   You won't be able to see it again after this.

## 2. Create the Cloudflare Worker

1. Go to https://dash.cloudflare.com and sign in (free account is fine).
2. **Workers & Pages** → **Create** → **Workers** → **Create Worker**.
3. Give it any name, e.g. `japan-trip-ai`. Deploy the default "Hello World" starter.
4. Click **Edit code**. Delete everything in the editor and paste in the
   entire contents of `ai-worker.js` from this folder. Click **Deploy**.

## 3. Set the two secrets

Still on the Worker's page: **Settings** → **Variables and Secrets** → **Add**.
Add both of these as **Secret** (not plain text):

| Name | Value |
|---|---|
| `ANTHROPIC_API_KEY` | The `sk-ant-...` key from step 1 |
| `APP_SHARED_SECRET` | Any random string you make up (e.g. mash your keyboard, or use a password generator) |

Click **Deploy** to apply them.

## 4. Copy the Worker's URL

At the top of the Worker's page you'll see a URL like:

```
https://japan-trip-ai.yourname.workers.dev
```

Copy it.

## 5. Point the app at it

Open `js/ai-config.js` in this project and fill in:

```js
const AI_WORKER_URL = "https://japan-trip-ai.yourname.workers.dev";
const AI_APP_SECRET = "the same random string you set as APP_SHARED_SECRET above";
```

Save, redeploy/refresh the app, and the "Ask AI" tab will start working for
everyone using the app (they don't need their own key or Worker -- this one
Worker serves the whole group).

## Notes

- **Cost:** Claude Haiku 4.5 is priced at $1 / $5 per million input/output
  tokens. A typical question against this trip's data costs a small fraction
  of a cent. Cloudflare Workers' free tier (100,000 requests/day) is far more
  than a small group will ever use.
- **Security model:** `APP_SHARED_SECRET` is a basic gate against random bots
  finding your Worker's public URL and running up your Anthropic bill --
  it is visible in the app's client-side code to anyone who looks, so it is
  not a strong access boundary. That's an intentional, acceptable tradeoff
  for a small trusted-group app (the same spirit as this project's open
  Firestore rules), not something to reuse for anything higher-stakes.
- **Rotating the key:** if the shared secret or API key ever leaks somewhere
  you don't want, generate a new one in the relevant dashboard, update the
  Worker secret, and update `js/ai-config.js` to match.
