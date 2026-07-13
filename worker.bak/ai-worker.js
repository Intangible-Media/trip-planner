// Cloudflare Worker: proxies chat questions to the Anthropic API so the
// Anthropic API key never touches the browser. Deploy this once (see
// README.md in this folder), then point js/ai-config.js at its URL.
//
// Security model: this Worker is public (anyone with the URL can call it),
// gated only by a shared secret header the client also knows. That secret is
// visible in the app's client-side JS to anyone who views source -- it is
// NOT a real access boundary, just a speed bump against random bots/scanners
// hitting the URL. This matches the trust model already used elsewhere in
// this app (e.g. open Firestore rules) for a small, trusted travel group.
// Do not reuse this pattern for anything with real stakes.

const MODEL = "claude-haiku-4-5";
const ANTHROPIC_VERSION = "2023-06-01";
const MAX_HISTORY_TURNS = 10;

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { headers: corsHeaders() });
    }
    if (request.method !== "POST") {
      return json({ error: "Method not allowed" }, 405);
    }

    if (!env.APP_SHARED_SECRET || request.headers.get("x-app-secret") !== env.APP_SHARED_SECRET) {
      return json({ error: "Unauthorized" }, 401);
    }
    if (!env.ANTHROPIC_API_KEY) {
      return json({ error: "Worker is missing its ANTHROPIC_API_KEY secret" }, 500);
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return json({ error: "Invalid JSON body" }, 400);
    }

    const question = typeof body.question === "string" ? body.question.trim() : "";
    if (!question) return json({ error: "Missing 'question'" }, 400);
    if (question.length > 4000) return json({ error: "Question too long" }, 400);

    const context = typeof body.context === "string" ? body.context.slice(0, 60000) : "";
    const history = sanitizeHistory(body.history);

    const messages = [...history, { role: "user", content: question }];

    let anthropicRes;
    try {
      anthropicRes = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": env.ANTHROPIC_API_KEY,
          "anthropic-version": ANTHROPIC_VERSION,
        },
        body: JSON.stringify({
          model: MODEL,
          max_tokens: 1024,
          system:
            "You are a helpful assistant answering questions about one specific group trip to Japan. " +
            "Use ONLY the trip data provided below -- do not invent hotels, dates, costs, or people. " +
            "If the data doesn't cover what's asked, say so plainly instead of guessing. Keep answers concise.\n\n" +
            "TRIP DATA:\n" +
            (context || "(no trip data available)"),
          messages,
        }),
      });
    } catch (err) {
      return json({ error: "Could not reach Anthropic API", detail: String(err) }, 502);
    }

    if (!anthropicRes.ok) {
      const detail = await anthropicRes.text();
      return json({ error: "Anthropic API error", detail }, anthropicRes.status);
    }

    const data = await anthropicRes.json();
    const textBlock = Array.isArray(data.content) ? data.content.find((b) => b.type === "text") : null;
    return json({ answer: textBlock ? textBlock.text : "" });
  },
};

// Only keep well-formed {role, content} string turns, capped to the last N --
// this is untrusted client input, so never pass it to the Anthropic call unchecked.
function sanitizeHistory(history) {
  if (!Array.isArray(history)) return [];
  const wellFormed = history
    .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
    .slice(-MAX_HISTORY_TURNS)
    .map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }));

  // Anthropic rejects non-alternating role sequences, and this request always
  // appends a fresh "user" turn after this array -- so walk backward keeping
  // only a clean run that ends in "assistant", dropping anything before the
  // first break instead of trusting the client sent a well-formed sequence.
  const result = [];
  let expected = "assistant";
  for (let i = wellFormed.length - 1; i >= 0; i--) {
    if (wellFormed[i].role !== expected) break;
    result.unshift(wellFormed[i]);
    expected = expected === "assistant" ? "user" : "assistant";
  }
  return result;
}

function corsHeaders() {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "content-type, x-app-secret",
  };
}

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { "content-type": "application/json", ...corsHeaders() },
  });
}
