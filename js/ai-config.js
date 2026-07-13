// Paste your Firebase Cloud Function's details below (see functions/README.md
// for the one-time setup -- deploys to the same Firebase project as Firestore).
// Unlike firebase-config.js, AI_APP_SECRET is only a basic gate against random bots hitting
// your public function URL -- it's visible in this client-side file to anyone who looks, so
// it's not a real access boundary. That's an accepted tradeoff for this small trusted-group app.

const AI_WORKER_URL =
  "https://us-central1-japan-trip-78967.cloudfunctions.net/askAi";
const AI_APP_SECRET = "planner";

const AI_CONFIG_IS_PLACEHOLDER =
  AI_WORKER_URL === "PASTE_YOUR_FUNCTION_URL_HERE" ||
  AI_APP_SECRET === "PASTE_YOUR_APP_SECRET_HERE";
