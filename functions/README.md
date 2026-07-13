# Ask AI — one-time Firebase Functions setup

This folder holds the Cloud Function that lets the app's "Ask AI" tab answer
questions about your trip, using the **same Firebase project** you already
have for Firestore -- no separate Cloudflare account needed.

Straight talk before you start: this path needs Node.js and the Firebase CLI
installed on your computer (a terminal, not just a browser), and it requires
upgrading your Firebase project to the pay-as-you-go **Blaze** plan -- a card
on file -- because Google doesn't allow Cloud Functions to deploy on the free
Spark plan at all. In practice this feature's actual usage will cost $0 (a
small group's trip questions are nowhere near Firebase's free monthly quota
of 2 million function calls), but the card requirement itself is real and
worth knowing going in. If you'd rather avoid that, the previous no-card,
paste-in-a-browser Cloudflare Worker setup is preserved in `worker.bak/` --
just rename it back to `worker/` and follow its README instead.

Takes about 20 minutes the first time.

## 1. Get an Anthropic API key

1. Go to https://console.anthropic.com and sign in (or create an account).
2. Add a small amount of credit (a few dollars covers a very large number of
   trip-planning questions -- this uses Claude Haiku, the cheapest model).
3. Go to **API Keys** → **Create Key**. Copy the key (starts with `sk-ant-`).
   You won't be able to see it again after this.

## 2. Upgrade your Firebase project to Blaze

1. Go to https://console.firebase.google.com → your project (`japan-trip-78967`).
2. Bottom-left corner → **Upgrade** → choose **Blaze (Pay as you go)** → add a
   billing method.

## 3. Enable the Secret Manager API

This function's two secrets (`ANTHROPIC_API_KEY`, `APP_SHARED_SECRET`) are
stored in Google Cloud's Secret Manager. Firebase auto-enables most of the
Google Cloud APIs a deploy needs, but not this one -- enable it once, manually:

1. Go to https://console.developers.google.com/apis/api/secretmanager.googleapis.com/overview?project=japan-trip-78967
2. Click **Enable**.
3. Wait a couple of minutes for it to take effect before deploying (step 6).

## 4. Install the tools (one-time, on whoever's computer is doing this setup)

```bash
# Install Node.js first if you don't have it: https://nodejs.org (LTS version)
npm install -g firebase-tools
firebase login
```

## 5. Install this function's dependencies

Cloud Functions won't deploy unless its own dependencies are installed first
(this is a one-time step, and again any time you change `functions/package.json`):

```bash
cd functions
npm install
cd ..
```

## 6. Deploy the function

From this project's root folder (the one containing this `functions/` folder):

```bash
firebase deploy --only functions
```

The project is already pointed at `japan-trip-78967` (see `.firebaserc`), so
there's no separate linking step. The first deploy will prompt you to paste
in values for two secrets -- have these ready:

- `ANTHROPIC_API_KEY` → the `sk-ant-...` key from step 1.
- `APP_SHARED_SECRET` → any random string you make up yourself (mash your
  keyboard, or use a password generator).

## 7. Copy the function's URL

When the deploy finishes, the terminal prints a URL that looks like:

```
https://askai-abc123xyz-uc.a.run.app
```

Copy it.

## 8. Point the app at it

Open `js/ai-config.js` in this project and fill in:

```js
const AI_WORKER_URL = "https://askai-abc123xyz-uc.a.run.app";
const AI_APP_SECRET = "the same random string you set as APP_SHARED_SECRET above";
```

Save, redeploy/refresh the app, and the "Ask AI" tab will start working for
everyone using the app (they don't need their own key or setup -- this one
function serves the whole group).

## Notes

- **Cost:** Claude Haiku 4.5 is priced at $1 / $5 per million input/output
  tokens -- a typical question against this trip's data costs a small
  fraction of a cent. Firebase's Blaze free tier (2M function invocations/
  month) comfortably covers a small group.
- **Security model:** `APP_SHARED_SECRET` is a basic gate against random bots
  finding your function's public URL and running up your Anthropic bill --
  it's visible in the app's client-side code to anyone who looks, so it is
  not a strong access boundary. Same accepted tradeoff as this project's open
  Firestore rules, for a small trusted-group app.
- **Rotating a secret:** `firebase functions:secrets:set ANTHROPIC_API_KEY`
  (or `APP_SHARED_SECRET`), paste the new value, then
  `firebase deploy --only functions` to pick it up.
- **Region:** the function deploys to `us-central1` by default (set in
  `functions/index.js`). Fine for a small group regardless of where everyone
  actually is -- change the `region` option there if you want it closer to
  your group.
