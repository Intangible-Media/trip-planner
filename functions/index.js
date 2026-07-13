// Firebase Cloud Function (2nd gen) that proxies "Ask AI" chat questions to
// the Anthropic API, so the API key never touches the browser. This replaces
// the standalone Cloudflare Worker (see ../worker.bak/ for the old version) so
// the whole app -- Firestore and this -- lives under one Firebase project.
//
// Security model: this function is publicly callable (anyone with the URL can
// hit it), gated only by a shared secret header the client also knows. That
// secret is visible in the app's client-side JS to anyone who views source --
// it is NOT a real access boundary, just a speed bump against random bots/
// scanners hitting the URL. This matches the trust model already used
// elsewhere in this app (e.g. open Firestore rules) for a small, trusted
// travel group. Do not reuse this pattern for anything with real stakes.

const { onRequest } = require("firebase-functions/v2/https");
const { defineSecret } = require("firebase-functions/params");

const ANTHROPIC_API_KEY = defineSecret("ANTHROPIC_API_KEY");
const APP_SHARED_SECRET = defineSecret("APP_SHARED_SECRET");

const MODEL = "claude-haiku-4-5";
const ANTHROPIC_VERSION = "2023-06-01";
const MAX_HISTORY_TURNS = 10;
const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];
// Conservative cap on the base64 string itself -- undocumented platform/framework
// body-size limits mean the client is responsible for keeping images small (see
// js/tabs/ai.js's client-side resize), this is just a defensive backstop.
const MAX_IMAGE_BASE64_LENGTH = 6_000_000;

const TOOLS = [
  // Deliberately low-stakes: can only add to the Planning tab (an "idea", not
  // a committed itinerary item) -- never a date, cost, or attendee list, and
  // never a direct write to the real trip plan. The user still has to review
  // it and tap "Make this the plan" themselves, same as if they'd added the
  // idea by hand. The actual Firestore write happens on the CLIENT via the
  // existing Store.addItem() (see js/tabs/ai.js), not here -- this function
  // only decides *whether* to call it and with what input.
  {
    name: "add_planning_idea",
    description:
      "Add a new idea to the group's Planning tab for later review. This does NOT commit it to the " +
      "itinerary -- it just saves the suggestion so a person can review and promote it themselves. Use " +
      "this when the user asks you to add, save, note down, or suggest adding something to their list " +
      "of ideas -- not for general brainstorming where they're just asking what's out there.",
    input_schema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Short name of the activity, restaurant, or place" },
        category: {
          type: "string",
          enum: ["activity", "food", "travel", "lodging", "other"],
          description: "Which category this idea best fits",
        },
        location: { type: "string", description: "City or neighborhood, if known" },
        notes: { type: "string", description: "A short description of what it is and why it might be worth doing" },
      },
      required: ["name", "category"],
    },
  },
  // Higher-stakes than add_planning_idea -- this affects real shared balances
  // between real people. This tool only PROPOSES the expense; the client
  // always renders it as a confirm/cancel card and the Firestore write only
  // happens after the person explicitly clicks Confirm (see js/tabs/ai.js).
  // Never described to the model as already having happened.
  {
    name: "propose_expense",
    description:
      "Propose a real shared expense to add to the group's trip data (e.g. from a receipt photo, or when " +
      "the user describes a purchase). This does NOT save anything by itself -- it shows the person a " +
      "confirmation card and they must explicitly approve it before it's recorded. Use this when the user " +
      "wants to log/record/split a specific real expense that already happened, with a clear total, payer, " +
      "and who's splitting it. All monetary amounts must be converted to US dollars first.",
    input_schema: {
      type: "object",
      properties: {
        name: { type: "string", description: "What this expense was for, e.g. the restaurant or item name" },
        category: {
          type: "string",
          enum: ["activity", "food", "travel", "lodging", "other"],
          description: "Which category this expense best fits",
        },
        cost_usd: { type: "number", description: "Total cost converted to US dollars" },
        original_amount_note: {
          type: "string",
          description:
            "If the original receipt/amount was in a different currency, a short note like '¥12,000 at ~150¥/$1' " +
            "for transparency. Omit if the amount was already in USD.",
        },
        paid_by: { type: "string", description: "Name of the person who paid, matching one of the trip's travelers" },
        attendees: {
          type: "array",
          items: { type: "string" },
          description: "Names of everyone splitting this cost, matching the trip's travelers",
        },
        date: { type: "string", description: "Date in YYYY-MM-DD format if known, otherwise omit" },
      },
      required: ["name", "category", "cost_usd", "paid_by", "attendees"],
    },
  },
];

exports.askAi = onRequest(
  { secrets: [ANTHROPIC_API_KEY, APP_SHARED_SECRET], cors: false, region: "us-central1" },
  async (req, res) => {
    setCorsHeaders(res);

    if (req.method === "OPTIONS") {
      res.status(204).send("");
      return;
    }
    if (req.method !== "POST") {
      res.status(405).json({ error: "Method not allowed" });
      return;
    }

    if (req.get("x-app-secret") !== APP_SHARED_SECRET.value()) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }

    const body = req.body || {};
    const question = typeof body.question === "string" ? body.question.trim() : "";
    const image = validateImage(body.imageBase64, body.imageMediaType);
    if (image === "invalid") {
      res.status(400).json({ error: "Invalid or oversized image" });
      return;
    }
    // A question is normally required, but a bare photo ("what is this?") is a
    // reasonable request too -- only reject empty-of-everything requests.
    if (!question && !image) {
      res.status(400).json({ error: "Missing 'question'" });
      return;
    }
    if (question.length > 4000) {
      res.status(400).json({ error: "Question too long" });
      return;
    }

    const context = typeof body.context === "string" ? body.context.slice(0, 60000) : "";
    const history = sanitizeHistory(body.history);

    // Multimodal content (image + text) when a photo was attached; plain
    // string content otherwise -- matches the Anthropic Messages API shape
    // either way.
    const userContent = image
      ? [
          { type: "image", source: { type: "base64", media_type: image.mediaType, data: image.data } },
          { type: "text", text: question || "What does this show, and is there anything relevant to our trip?" },
        ]
      : question;
    const messages = [...history, { role: "user", content: userContent }];

    let anthropicRes;
    try {
      anthropicRes = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": ANTHROPIC_API_KEY.value(),
          "anthropic-version": ANTHROPIC_VERSION,
        },
        body: JSON.stringify({
          model: MODEL,
          max_tokens: 1024,
          system:
            "You are a helpful travel assistant for one specific group trip to Japan. You have two kinds " +
            "of knowledge, and it's important to use the right one: " +
            "(1) Facts about THIS group's own trip -- what's booked, dates, costs, who's attending, " +
            "balances/who-owes-who. For these, use ONLY the trip data provided below and never invent or " +
            "guess a hotel, date, cost, or person; if the data doesn't cover what's asked, say so plainly. " +
            "(2) Everything else -- general knowledge about Japan, travel tips, and suggesting NEW activities, " +
            "restaurants, or sights that aren't already in the plan. For these, answer normally using your own " +
            "knowledge, exactly like any helpful travel assistant would -- do not refuse or redirect to other " +
            "websites just because it's not in the trip data. When suggesting something new, you may cross-check " +
            "it against the trip data so you don't recommend something already scheduled, and note if it could " +
            "fit their unscheduled time, but the suggestion itself can and should come from your own knowledge. " +
            "You can also convert between Japanese Yen and US Dollars using your general knowledge of typical " +
            "exchange rates -- always say plainly that it's an approximate/estimated rate since exchange rates " +
            "fluctuate daily, and suggest checking a live rate for anything where precision actually matters. " +
            "Keep answers concise.\n\n" +
            "Each line of trip data starts with a bracketed ID like [id:abc123]. When your answer refers to " +
            "one or more specific hotels, activities, or other trip items, end your response with a final " +
            "line in EXACTLY this format and nothing else on that line: REFERENCED_ITEMS: id1,id2 -- using " +
            "the exact IDs from the brackets, comma-separated with no spaces, only for items you actually " +
            "discussed. If your answer doesn't reference any specific item, omit this line entirely.\n\n" +
            "You have a tool to add a new idea to the group's Planning tab. Use it only when the user " +
            "explicitly asks you to add/save something to their ideas or plans -- not just because you " +
            "suggested it. You can still describe the idea in your text response as normal.\n\n" +
            "You also have a tool to propose a real shared expense (e.g. from a receipt photo someone " +
            "uploads, or a purchase they describe). This only shows the person a confirmation card -- it " +
            "does NOT save anything by itself, so never tell the user it's been recorded/added/logged; say " +
            "something like 'here's what I'll add, confirm below' instead. Convert any non-USD amount to " +
            "USD first (noting the original amount and rate you used). Only call this when there's a clear " +
            "total, a specific payer, and specific people splitting it -- ask a clarifying question in " +
            "plain text first if any of those are ambiguous, rather than guessing.\n\n" +
            "TRIP DATA:\n" +
            (context || "(no trip data available)"),
          tools: TOOLS,
          messages,
        }),
      });
    } catch (err) {
      console.error("Could not reach Anthropic API:", err);
      res.status(502).json({ error: "Could not reach Anthropic API", detail: String(err) });
      return;
    }

    if (!anthropicRes.ok) {
      const detail = await anthropicRes.text();
      console.error("Anthropic API error:", anthropicRes.status, detail);
      res.status(anthropicRes.status).json({ error: "Anthropic API error", detail });
      return;
    }

    const data = await anthropicRes.json();
    const content = Array.isArray(data.content) ? data.content : [];
    const textBlock = content.find((b) => b.type === "text");
    // A single user message can legitimately ask for more than one action in
    // one turn ("add teamLab and Shibuya Sky to my ideas") -- Claude can emit
    // multiple tool_use blocks in one response, so collect all of them (of
    // either known tool) rather than only the first, which would silently
    // drop the rest.
    const knownTools = new Set(TOOLS.map((t) => t.name));
    const toolUseBlocks = content.filter((b) => b.type === "tool_use" && knownTools.has(b.name));

    res.status(200).json({
      answer: textBlock ? textBlock.text : "",
      pendingActions: toolUseBlocks.map((b) => ({ type: b.name, input: b.input })),
    });
  }
);

// Only keep well-formed {role, content} string turns, capped to the last N,
// and repaired to strictly alternate ending in "assistant" -- this is
// untrusted client input, and the request above always appends a fresh
// "user" turn after this array, so a malformed sequence would otherwise get
// a 400 back from Anthropic instead of a clean error from this function.
function sanitizeHistory(history) {
  if (!Array.isArray(history)) return [];
  const wellFormed = history
    // .trim() truthy, not just typeof === "string" -- Anthropic rejects a
    // message with empty/whitespace-only text content, so a blank turn
    // (from any client bug) must never reach the request below.
    .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim())
    .slice(-MAX_HISTORY_TURNS)
    .map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }));

  const result = [];
  let expected = "assistant";
  for (let i = wellFormed.length - 1; i >= 0; i--) {
    if (wellFormed[i].role !== expected) break;
    result.unshift(wellFormed[i]);
    expected = expected === "assistant" ? "user" : "assistant";
  }
  return result;
}

function setCorsHeaders(res) {
  res.set("Access-Control-Allow-Origin", "*");
  res.set("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.set("Access-Control-Allow-Headers", "content-type, x-app-secret");
}

// Returns null (no image supplied), "invalid" (present but malformed/oversized),
// or { mediaType, data }. The client is expected to have already resized the
// image down to a small JPEG (see js/tabs/ai.js) -- this is a defensive
// backstop, not the primary size control.
function validateImage(imageBase64, imageMediaType) {
  if (!imageBase64 && !imageMediaType) return null;
  if (typeof imageBase64 !== "string" || !imageBase64) return "invalid";
  if (!ALLOWED_IMAGE_TYPES.includes(imageMediaType)) return "invalid";
  if (imageBase64.length > MAX_IMAGE_BASE64_LENGTH) return "invalid";
  // Base64 alphabet only -- guards against anything other than actual encoded
  // image bytes being forwarded into the Anthropic request as image data.
  if (!/^[A-Za-z0-9+/]+=*$/.test(imageBase64)) return "invalid";
  return { mediaType: imageMediaType, data: imageBase64 };
}
