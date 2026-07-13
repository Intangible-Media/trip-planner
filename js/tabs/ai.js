// "Ask AI" tab: a small chat UI that sends the user's question, plus a plain-text
// digest of the current trip data, to the Firebase Cloud Function configured in
// js/ai-config.js. Chat history is kept in memory only (state.aiMessages) --
// it's per-device and resets on reload, not synced to Firestore.

// Plain-text digest of the trip for the model's system prompt. Not HTML-escaped
// on purpose -- this goes into a JSON request body as context, never into the DOM.
function buildTripContext() {
  const lines = [];

  // Without this, the model has no reliable way to know what "today"/"this
  // week" means -- it can't be trusted to infer the current date on its own.
  lines.push(`Today's date: ${todayDateString()}`);

  const peopleNames = state.people.map((p) => p.name).filter(Boolean).join(", ");
  if (peopleNames) lines.push(`Travelers: ${peopleNames}`);

  const relevantItems = state.items
    .filter((i) => !i.inPlanning)
    .slice()
    .sort((a, b) => (a.date || "").localeCompare(b.date || ""));

  const datedItems = relevantItems.filter((i) => i.date);
  if (datedItems.length) {
    const allDates = datedItems.map((i) => i.date).sort();
    lines.push(`Trip dates: ${allDates[0]} to ${allDates[allDates.length - 1]}`);
  }

  lines.push("", "Itinerary:");
  relevantItems.forEach((item) => lines.push(tripContextLine(item)));

  const ideas = state.items.filter((i) => i.inPlanning);
  if (ideas.length) {
    lines.push("", "Planning ideas (not yet confirmed plans):");
    ideas.forEach((item) => lines.push(tripContextLine(item)));
  }

  lines.push("", ...aiBalanceLines());

  return lines.join("\n");
}

// Reuses computeBalances() from js/tabs/payback.js (already handles even vs.
// custom splits, settled-status, and netting mutual debts between pairs) so
// the AI's answer always matches what the Payback tab itself shows -- rather
// than reimplementing that logic here and risking the two disagreeing.
function aiBalanceLines() {
  const { netDebts, outstanding, settled, tripTotal } = computeBalances();
  const lines = [
    "Balances (already netted across every shared expense -- matches the Payback tab exactly):",
    `Total trip cost: ${money(tripTotal)}`,
    `Already settled/paid back: ${money(settled)}`,
    `Still outstanding: ${money(outstanding)}`,
  ];

  const debtLines = Object.entries(netDebts)
    .sort((a, b) => b[1] - a[1])
    .map(([key, amount]) => {
      const [debtorId, creditorId] = key.split("->");
      const debtor = state.people.find((p) => p.id === debtorId);
      const creditor = state.people.find((p) => p.id === creditorId);
      return debtor && creditor ? `${debtor.name} owes ${creditor.name} ${money(amount)}` : null;
    })
    .filter(Boolean);

  lines.push(...(debtLines.length ? debtLines : ["Nobody currently owes anybody."]));
  return lines;
}

function tripContextLine(item) {
  const categoryLabel = (CATEGORIES[item.category] && CATEGORIES[item.category].label) || item.category;
  // The [id:...] tag lets the model cite exactly which item(s) it's answering
  // about (see the REFERENCED_ITEMS instruction in functions/index.js's system
  // prompt) so the client can render a real card from actual trip data instead
  // of trusting the model to reproduce an image URL or link itself.
  const parts = [`[id:${item.id}]`, item.date || "(no date)", `${categoryLabel}:`, item.name || "(unnamed)"];

  if (item.timePeriod) parts.push(item.timePeriod);

  if (item.category === "lodging" && item.checkoutDate) {
    parts.push(`check-in ${item.date} -> check-out ${item.checkoutDate}`);
  }
  if (item.category === "travel") {
    if (item.from && item.to) parts.push(`${item.from} -> ${item.to}${item.mode ? ` by ${item.mode}` : ""}`);
    // Guard on formatTime()'s actual output, not just the raw field's presence
    // -- a truthy-but-malformed time string still formats to "", which would
    // otherwise leave a dangling "departs " fragment in the context.
    const depTime = formatTime(item.departureTime);
    if (depTime) parts.push(`departs ${depTime}`);
    const arrTime = formatTime(item.arrivalTime);
    if (item.arrivalDate && item.arrivalDate !== item.date) {
      parts.push(`arrives ${item.arrivalDate}${arrTime ? " " + arrTime : ""}`);
    } else if (arrTime) {
      parts.push(`arrives ${arrTime}`);
    }
  }
  if (item.location) parts.push(`@ ${item.location}`);
  if (item.cost) parts.push(`cost ${money(item.cost)}${item.costIsPerPerson ? " total" : ""}`);
  if (item.paidBy) {
    const payer = state.people.find((p) => p.id === item.paidBy);
    if (payer) parts.push(`paid by ${payer.name}`);
  }
  // Booked/not-booked is a concept the real UI only shows for committed
  // itinerary items (see bookedIndicator() in itinerary.js) -- planning ideas
  // have no such toggle, so tagging them here would assert a status the app
  // itself never surfaces, and could get conflated with "still just an idea."
  if (!item.inPlanning) parts.push(item.booked ? "booked" : "not yet booked");
  if (item.website) parts.push("(has website link)");
  if (item.link) parts.push("(has reservation link)");
  if (item.attendees && item.attendees.length) {
    const names = item.attendees
      .map((id) => {
        const person = state.people.find((p) => p.id === id);
        return person ? person.name : null;
      })
      .filter(Boolean);
    if (names.length) parts.push(`with ${names.join(", ")}`);
  }
  if (item.notes) parts.push(`notes: ${item.notes}`);

  return parts.join(" | ");
}

function renderAI() {
  const root = document.getElementById("ai-content");
  if (!root) return;

  if (typeof AI_CONFIG_IS_PLACEHOLDER !== "undefined" && AI_CONFIG_IS_PLACEHOLDER) {
    root.innerHTML = aiSetupHint();
    return;
  }

  // Build the chat shell once; later calls only refresh the message list so the
  // input field doesn't lose focus or its in-progress value on every re-render.
  if (!root.dataset.built) {
    ensureActiveAiConversation();
    root.innerHTML = `
      <div class="flex flex-col h-[70vh] max-h-[70vh]">
        <div id="ai-messages" class="flex-1 overflow-y-auto space-y-3 pr-1 mb-3"></div>
        <div id="ai-image-preview"></div>
        <form id="ai-form" class="flex gap-2 border-t border-slate-200 pt-3">
          <input id="ai-image-input" type="file" accept="image/*" class="hidden" />
          <button
            type="button"
            id="ai-image-btn"
            title="Attach a photo (e.g. a receipt)"
            class="shrink-0 border border-slate-300 rounded-lg px-3 py-2 text-sm text-slate-500 hover:border-slate-400 hover:text-slate-700 transition"
          >📷</button>
          <input
            id="ai-input"
            type="text"
            placeholder="Ask about the trip..."
            autocomplete="off"
            class="flex-1 border border-slate-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-slate-300"
          />
          <button type="submit" class="bg-slate-900 text-white rounded-lg px-4 py-2 text-sm hover:bg-slate-700 transition">
            Ask
          </button>
        </form>
      </div>`;
    root.dataset.built = "true";
    document.getElementById("ai-form").addEventListener("submit", handleAiSubmit);
    document.getElementById("ai-image-btn").addEventListener("click", () => document.getElementById("ai-image-input").click());
    document.getElementById("ai-image-input").addEventListener("change", handleAiImageSelected);
  }

  renderAiMessages(); // also persists + refreshes the rail, see renderAiMessages()
  renderAiImagePreview();
}

// ---------- saved conversations (this device only, via localStorage) ----------
// Each saved conversation is its own isolated message list -- switching or
// deleting one never touches another. Nothing here is synced to Firestore or
// visible to the rest of the group; see the right-column UI (renderAiRail()).

const AI_CONVERSATIONS_KEY = "japanTripAiConversations";
const AI_ACTIVE_CONVERSATION_KEY = "japanTripAiActiveConversationId";
let aiStorageWarningShown = false;

function loadAiConversations() {
  try {
    const raw = localStorage.getItem(AI_CONVERSATIONS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveAiConversations(conversations) {
  try {
    localStorage.setItem(AI_CONVERSATIONS_KEY, JSON.stringify(conversations));
  } catch (err) {
    // Only warn once per session -- this can be called on every message, and
    // repeatedly alerting on a full/unavailable localStorage would be worse
    // than the original problem.
    if (!aiStorageWarningShown) {
      aiStorageWarningShown = true;
      alert("Couldn't save this chat to your device's local storage (it may be full). Your conversation will still work, but won't be saved for later: " + err.message);
    }
  }
}

function newAiConversationId() {
  return `conv_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

// Guarded the same way loadAiConversations()/saveAiConversations() are --
// without this, a throw here (disabled storage, some private-browsing
// configurations) would happen INSIDE renderAI()'s one-time shell-build guard
// before root.dataset.built gets set, so the guard would never engage and
// every subsequent render() (fired on every Firestore update) would retry and
// re-throw, permanently blanking the Ask AI tab instead of degrading gracefully.
function getActiveAiConversationId() {
  try {
    return localStorage.getItem(AI_ACTIVE_CONVERSATION_KEY);
  } catch {
    return null;
  }
}

function setActiveAiConversationId(id) {
  try {
    localStorage.setItem(AI_ACTIVE_CONVERSATION_KEY, id);
  } catch {
    // Best-effort -- saveAiConversations() already surfaces a warning for
    // storage failures; no need to duplicate it here.
  }
}

function clearActiveAiConversationId() {
  try {
    localStorage.removeItem(AI_ACTIVE_CONVERSATION_KEY);
  } catch {
    // Best-effort, same reasoning as setActiveAiConversationId().
  }
}

// Auto-titles a conversation from its first user message, unless it's already
// been given a real (non-default) title by hand via the rename button.
function deriveAiConversationTitle(messages, existingTitle) {
  if (existingTitle && existingTitle !== "New conversation") return existingTitle;
  const firstUser = messages.find((m) => m.role === "user" && m.content);
  if (!firstUser) return existingTitle || "New conversation";
  return firstUser.content.length > 40 ? firstUser.content.slice(0, 40) + "…" : firstUser.content;
}

// Makes sure state.aiConversationId/state.aiMessages point at a real, loaded
// conversation -- creating one if this is the very first visit on this
// device. state.aiMessages is assigned the conversation's OWN messages array
// (not a copy), so every existing push()/status mutation elsewhere in this
// file lands on the same object persistActiveAiConversation() saves.
function ensureActiveAiConversation() {
  const conversations = loadAiConversations();
  const activeId = getActiveAiConversationId();
  let active = conversations.find((c) => c.id === activeId);

  if (!active) {
    active =
      conversations.slice().sort((a, b) => b.updatedAt - a.updatedAt)[0] ||
      { id: newAiConversationId(), title: "New conversation", messages: [], updatedAt: Date.now() };
    if (!conversations.some((c) => c.id === active.id)) {
      conversations.push(active);
      saveAiConversations(conversations);
    }
    setActiveAiConversationId(active.id);
  }

  state.aiConversationId = active.id;
  state.aiMessages = active.messages;
}

// Called after every render of the message list -- saves the active
// conversation's current messages/title/timestamp back to localStorage.
function persistActiveAiConversation() {
  if (!state.aiConversationId) return;
  const conversations = loadAiConversations();
  const index = conversations.findIndex((c) => c.id === state.aiConversationId);
  const title = deriveAiConversationTitle(state.aiMessages, index >= 0 ? conversations[index].title : null);
  const record = { id: state.aiConversationId, title, messages: state.aiMessages, updatedAt: Date.now() };
  if (index >= 0) conversations[index] = record;
  else conversations.push(record);
  saveAiConversations(conversations);
}

function handleNewAiConversation() {
  const conversations = loadAiConversations();
  const conversation = { id: newAiConversationId(), title: "New conversation", messages: [], updatedAt: Date.now() };
  conversations.push(conversation);
  saveAiConversations(conversations);
  setActiveAiConversationId(conversation.id);
  state.aiConversationId = conversation.id;
  state.aiMessages = conversation.messages;
  renderAiMessages(); // also persists + refreshes the rail, see renderAiMessages()
}

function handleSwitchAiConversation(id) {
  if (id === state.aiConversationId) return;
  const conversation = loadAiConversations().find((c) => c.id === id);
  if (!conversation) return;
  setActiveAiConversationId(conversation.id);
  state.aiConversationId = conversation.id;
  state.aiMessages = conversation.messages;
  renderAiMessages(); // also persists + refreshes the rail, see renderAiMessages()
}

function handleRenameAiConversation(id) {
  const conversations = loadAiConversations();
  const conversation = conversations.find((c) => c.id === id);
  if (!conversation) return;
  const nextTitle = prompt("Rename this chat:", conversation.title);
  if (!nextTitle || !nextTitle.trim()) return;
  conversation.title = nextTitle.trim().slice(0, 60);
  saveAiConversations(conversations);
  renderAiRail();
}

function handleDeleteAiConversation(id) {
  const conversations = loadAiConversations();
  const conversation = conversations.find((c) => c.id === id);
  if (!conversation) return;
  if (!confirm(`Delete the chat "${conversation.title}"? This can't be undone.`)) return;

  saveAiConversations(conversations.filter((c) => c.id !== id));
  if (id === state.aiConversationId) {
    clearActiveAiConversationId();
    ensureActiveAiConversation(); // picks the next-most-recent, or creates a fresh one
    renderAiMessages(); // also persists + refreshes the rail, see renderAiMessages()
  } else {
    renderAiRail();
  }
}

function renderAiRail() {
  const rail = document.getElementById("right-rail");
  if (!rail || state.tab !== "ai") return;

  const conversations = loadAiConversations().slice().sort((a, b) => b.updatedAt - a.updatedAt);
  const rows = conversations.map((c) => aiConversationRow(c, c.id === state.aiConversationId)).join("");

  rail.innerHTML = `
    <div class="bg-white border border-slate-200 rounded-xl p-3">
      <div class="flex items-center justify-between mb-2">
        <h2 class="text-xs uppercase tracking-wide text-slate-400 font-medium">Saved chats</h2>
        <button type="button" data-new-ai-conversation class="text-xs text-slate-500 hover:text-slate-900 transition">+ New</button>
      </div>
      <div class="space-y-1">${rows || `<div class="text-xs text-slate-400 py-2">No saved chats yet.</div>`}</div>
      <p class="text-[11px] text-slate-400 mt-3">Saved only on this device/browser.</p>
    </div>`;
}

function aiConversationRow(conversation, isActive) {
  return `
    <div
      data-switch-ai-conversation="${esc(conversation.id)}"
      class="group flex items-center gap-1 rounded-lg px-2 py-1.5 cursor-pointer transition ${isActive ? "bg-slate-100" : "hover:bg-slate-50"}"
    >
      <span class="flex-1 min-w-0 truncate text-sm ${isActive ? "text-slate-900 font-medium" : "text-slate-600"}">${esc(conversation.title)}</span>
      <button type="button" data-rename-ai-conversation="${esc(conversation.id)}" title="Rename" class="opacity-0 group-hover:opacity-100 text-slate-300 hover:text-slate-600 text-xs px-1 transition">✎</button>
      <button type="button" data-delete-ai-conversation="${esc(conversation.id)}" title="Delete" class="opacity-0 group-hover:opacity-100 text-slate-300 hover:text-red-500 text-xs px-1 transition">&times;</button>
    </div>`;
}

// Undocumented/unverified platform body-size limits mean the client is
// responsible for keeping the upload small (see functions/index.js's own
// defensive backstop) -- resizing to Claude's own effective max resolution
// costs nothing (larger wouldn't help vision accuracy anyway) and keeps
// every upload safely small regardless of the exact limit in effect.
const AI_IMAGE_MAX_DIMENSION = 1568;
const AI_IMAGE_JPEG_QUALITY = 0.75;

async function handleAiImageSelected(e) {
  const file = e.target.files && e.target.files[0];
  e.target.value = ""; // allow re-selecting the same file later
  if (!file) return;
  if (!file.type.startsWith("image/")) {
    alert("Please choose an image file.");
    return;
  }

  try {
    state.aiPendingImage = await resizeImageForUpload(file);
  } catch (err) {
    alert("Couldn't read that image: " + err.message);
    return;
  }
  renderAiImagePreview();
}

// Downscales via a canvas (long edge capped, re-encoded as JPEG) and returns
// { mediaType, base64, previewUrl } -- base64 has no "data:...;base64," prefix,
// matching what the Anthropic API / functions/index.js's validateImage() expect.
function resizeImageForUpload(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("could not read file"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("not a valid image"));
      img.onload = () => {
        const scale = Math.min(1, AI_IMAGE_MAX_DIMENSION / Math.max(img.width, img.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL("image/jpeg", AI_IMAGE_JPEG_QUALITY);
        resolve({ mediaType: "image/jpeg", base64: dataUrl.split(",")[1], previewUrl: dataUrl });
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

function clearAiPendingImage() {
  state.aiPendingImage = null;
  renderAiImagePreview();
}

function renderAiImagePreview() {
  const el = document.getElementById("ai-image-preview");
  if (!el) return;
  if (!state.aiPendingImage) {
    el.innerHTML = "";
    return;
  }
  el.innerHTML = `
    <div class="flex items-center gap-2 mb-2 bg-slate-50 border border-slate-200 rounded-lg px-2 py-1.5">
      <img src="${esc(state.aiPendingImage.previewUrl)}" alt="" class="w-10 h-10 object-cover rounded" />
      <span class="text-xs text-slate-500 flex-1">Photo attached -- ask your question and send</span>
      <button type="button" data-remove-ai-image class="text-slate-400 hover:text-red-600 text-xs px-1">&times;</button>
    </div>`;
}

function renderAiMessages() {
  const list = document.getElementById("ai-messages");
  if (!list) return;

  // Persisting here (rather than at every individual push/status-change call
  // site) guarantees every render reflects what's actually saved -- this also
  // covers a brand-new empty conversation and title/timestamp updates, so the
  // rail's title and ordering are refreshed alongside it.
  persistActiveAiConversation();
  renderAiRail();

  if (!state.aiMessages.length) {
    list.innerHTML = `
      <div class="text-center text-slate-400 text-sm py-10 px-4">
        Ask things like "what hotel are we at on the 20th?" or "how much do I owe Keiko?"
      </div>`;
    return;
  }

  // .map's callback always receives the index as its 2nd arg regardless of
  // how many params aiBubble declares -- used to address confirm/cancel
  // clicks back to the exact message they belong to (see data-confirm-ai-expense).
  list.innerHTML = state.aiMessages.map(aiBubble).join("");
  list.scrollTop = list.scrollHeight;
}

function aiBubble(m, index) {
  const isUser = m.role === "user";
  const cards =
    !isUser && m.itemIds && m.itemIds.length
      ? `<div class="flex flex-wrap gap-2 mt-2">${m.itemIds.map(aiReferencedItemCardById).filter(Boolean).join("")}</div>`
      : "";
  const imagePreview =
    isUser && m.imagePreviewUrl
      ? `<img src="${esc(m.imagePreviewUrl)}" alt="" class="max-w-[200px] max-h-[200px] rounded-lg mb-1 object-contain border border-slate-200" />`
      : "";
  // Only the assistant's own text gets markdown treatment -- a user's typed
  // question is shown exactly as they typed it, no reinterpretation.
  const bodyHtml = isUser ? esc(m.content) : renderMarkdownSafe(m.content);
  // A propose_expense action carries no text of its own (see handleAiSubmit) --
  // skip the empty bubble and show only the confirm/cancel card in that case.
  const textBubble = m.content
    ? `<div class="rounded-xl px-3 py-2 text-sm whitespace-pre-wrap ${
        isUser ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-800"
      }">${bodyHtml}</div>`
    : "";
  const expenseCard = !isUser && m.expenseProposal ? aiExpenseProposalCard(m.expenseProposal, index) : "";
  return `
    <div class="flex ${isUser ? "justify-end" : "justify-start"}">
      <div class="flex flex-col ${isUser ? "items-end" : "items-start"} max-w-[85%]">
        ${imagePreview}
        ${textBubble}
        ${cards}
        ${expenseCard}
      </div>
    </div>`;
}

// Renders a proposed shared expense as a confirm/cancel card -- nothing is
// written to Firestore until the person clicks Confirm (see
// confirmAiExpenseProposal()). Once resolved, shows a static status line
// instead of leaving stale buttons clickable.
function aiExpenseProposalCard(proposal, index) {
  if (proposal.status === "confirmed") {
    return `<div class="text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2 mt-1">✅ Added to shared expenses.</div>`;
  }
  if (proposal.status === "cancelled") {
    return `<div class="text-xs text-slate-400 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 mt-1">Cancelled -- nothing was saved.</div>`;
  }

  const cat = CATEGORIES[proposal.category] || CATEGORIES.other;
  // "confirming" is the brief window while Store.addItem() is in flight --
  // buttons render disabled (not just visually, via the `disabled` attribute)
  // so a second click can't fire a second write while the first is pending.
  const confirming = proposal.status === "confirming";
  return `
    <div class="bg-white border border-amber-200 rounded-xl shadow-sm p-3 mt-1 w-64 max-w-full">
      <div class="text-xs uppercase tracking-wide text-amber-700 font-medium mb-1">Confirm this expense?</div>
      <div class="text-xs uppercase tracking-wide ${cat.text} font-medium mb-1">${cat.emoji} ${esc(cat.label)}</div>
      <div class="font-semibold text-slate-900 leading-snug text-sm">${esc(proposal.name)}</div>
      <div class="text-sm text-slate-700 mt-1 font-medium">${money(proposal.costUsd)}</div>
      ${proposal.originalAmountNote ? `<div class="text-xs text-slate-400">${esc(proposal.originalAmountNote)}</div>` : ""}
      <div class="text-xs text-slate-500 mt-1">Paid by ${esc(proposal.paidByName)}</div>
      <div class="text-xs text-slate-500">Split: ${esc(proposal.attendeeNames.join(", "))}</div>
      ${proposal.date ? `<div class="text-xs text-slate-400 mt-1">${esc(proposal.date)}</div>` : ""}
      <div class="flex gap-2 mt-3">
        <button type="button" data-confirm-ai-expense="${index}" ${confirming ? "disabled" : ""} class="text-xs bg-slate-900 text-white rounded-lg px-3 py-1.5 hover:bg-slate-700 transition disabled:opacity-50 disabled:cursor-not-allowed">${confirming ? "Adding…" : "Confirm &amp; add"}</button>
        <button type="button" data-cancel-ai-expense="${index}" ${confirming ? "disabled" : ""} class="text-xs text-slate-400 hover:text-slate-700 transition px-2 py-1.5 disabled:opacity-50 disabled:cursor-not-allowed">Cancel</button>
      </div>
    </div>`;
}

// A small, safe subset of markdown -- **bold** and "- "/"* " bullet lists --
// so the model's formatting actually renders instead of showing literal
// asterisks/dashes. Escapes everything first, then only ever wraps the
// already-escaped text in fixed tags this code writes itself, so nothing the
// model outputs can inject real HTML even if it tried.
function renderMarkdownSafe(text) {
  const escaped = esc(text);
  const bolded = escaped.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");

  const lines = bolded.split("\n");
  const out = [];
  let inList = false;
  lines.forEach((line) => {
    const bulletMatch = line.match(/^[-*]\s+(.*)$/);
    if (bulletMatch) {
      if (!inList) {
        out.push('<ul class="list-disc pl-5 space-y-0.5 my-1">');
        inList = true;
      }
      out.push(`<li>${bulletMatch[1]}</li>`);
    } else {
      if (inList) {
        out.push("</ul>");
        inList = false;
      }
      out.push(line);
    }
  });
  if (inList) out.push("</ul>");

  return out.join("\n");
}

// A single item card for the chat, reusing the same row-building helpers as
// the itinerary tab (thumbnail/link/website/maps link, money formatting, category
// styling) so a referenced hotel or activity looks consistent with the rest of
// the app instead of a one-off style. data-edit-id is enough on its own -- the
// app-wide delegated click handler in app.js already opens the edit modal for
// any element with that attribute, from any tab.
function aiReferencedItemCardById(id) {
  const item = state.items.find((i) => i.id === id);
  return item ? aiReferencedItemCard(item) : "";
}

function aiReferencedItemCard(item) {
  const cat = CATEGORIES[item.category] || CATEGORIES.other;
  const safeImg = safeUrl(item.imageUrl);
  const nights =
    item.category === "lodging" && item.date && item.checkoutDate ? diffDays(item.checkoutDate, item.date) : null;

  const dateLine =
    nights !== null
      ? `${esc(formatDateShort(item.date))} → ${esc(formatDateShort(item.checkoutDate))} · ${nights} night${nights === 1 ? "" : "s"}`
      : item.date
      ? esc(formatDateShort(item.date))
      : "";

  return `
    <div data-edit-id="${item.id}" class="cursor-pointer bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden hover:shadow-md transition w-56 max-w-full">
      ${safeImg ? `<img src="${esc(safeImg)}" alt="" class="w-full h-24 object-cover" onerror="this.remove()" />` : ""}
      <div class="p-3">
        <div class="text-xs uppercase tracking-wide ${cat.text} font-medium mb-1">${cat.emoji} ${esc(cat.label)}</div>
        <div class="font-semibold text-slate-900 leading-snug text-sm">${esc(item.name)}</div>
        ${dateLine ? `<div class="text-xs text-slate-500 mt-1">${dateLine}</div>` : ""}
        ${item.location ? `<div class="text-xs text-slate-400 mt-0.5">${esc(item.location)}</div>` : ""}
        ${item.cost ? `<div class="text-xs text-slate-900 font-medium mt-1">${money(item.cost)}</div>` : ""}
        <div class="flex items-center gap-2 mt-1.5">
          ${linkLine(item)}
          ${websiteLine(item)}
          ${mapsLink(item)}
        </div>
        <div class="text-xs text-slate-400 underline mt-2">View / edit</div>
      </div>
    </div>`;
}

function renderAiTypingIndicator() {
  const list = document.getElementById("ai-messages");
  if (!list) return;
  list.insertAdjacentHTML(
    "beforeend",
    `<div class="flex justify-start"><div class="bg-slate-100 text-slate-400 rounded-xl px-3 py-2 text-sm">Thinking…</div></div>`
  );
  list.scrollTop = list.scrollHeight;
}

async function handleAiSubmit(e) {
  e.preventDefault();
  const input = document.getElementById("ai-input");
  const question = input.value.trim();
  const image = state.aiPendingImage;
  if ((!question && !image) || state.aiLoading) return;

  // Filter out empty-content turns (e.g. a propose_expense action, which has
  // no text of its own -- see below) before slicing to the last 10 -- the
  // Anthropic API rejects a message with empty text content, and re-sending
  // one as history would break every subsequent request until it aged out.
  const historyForRequest = state.aiMessages
    .filter((m) => m.content)
    .slice(-10)
    .map((m) => ({ role: m.role, content: m.content }));

  state.aiMessages.push({
    role: "user",
    content: question || "(photo attached)",
    imagePreviewUrl: image ? image.previewUrl : null,
  });
  input.value = "";
  clearAiPendingImage();
  state.aiLoading = true;
  renderAiMessages();
  renderAiTypingIndicator();

  try {
    const res = await fetch(AI_WORKER_URL, {
      method: "POST",
      headers: { "content-type": "application/json", "x-app-secret": AI_APP_SECRET },
      body: JSON.stringify({
        question,
        history: historyForRequest,
        context: buildTripContext(),
        ...(image ? { imageBase64: image.base64, imageMediaType: image.mediaType } : {}),
      }),
    });

    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      const label = errBody.error || `Server returned ${res.status}`;
      const detail = extractAnthropicErrorMessage(errBody.detail);
      throw new Error(detail ? `${label}: ${detail}` : label);
    }

    const data = await res.json();
    // Don't fall back to a placeholder string before checking for the
    // tool-only case -- the model often calls a tool with NO accompanying
    // text at all, and falling back too early would turn that into a fake
    // "(empty response)" bubble right before the real confirmation/card.
    const { text, itemIds } = parseAiAnswer(data.answer || "");
    const pendingActions = Array.isArray(data.pendingActions) ? data.pendingActions : [];

    if (text) {
      state.aiMessages.push({ role: "assistant", content: text, itemIds });
    } else if (!pendingActions.length) {
      state.aiMessages.push({ role: "assistant", content: "(empty response)" });
    }

    for (const action of pendingActions) {
      if (!action) continue;
      if (action.type === "add_planning_idea") {
        await handleAiAddPlanningIdea(action.input);
      } else if (action.type === "propose_expense") {
        const { proposal, error } = buildAiExpenseProposal(action.input);
        state.aiMessages.push(
          proposal
            ? { role: "assistant", content: "", expenseProposal: proposal }
            : { role: "assistant", content: error }
        );
      }
    }
  } catch (err) {
    state.aiMessages.push({ role: "assistant", content: `Sorry, something went wrong: ${err.message}` });
  } finally {
    state.aiLoading = false;
    renderAiMessages();
  }
}

// Executes the model's "add_planning_idea" tool call. The Cloud Function only
// decides whether/what to add -- the actual Firestore write happens here,
// client-side, via the exact same Store.addItem() every other "add" flow in
// this app already uses (the FAB's "Add Planning Idea", promoting an idea,
// etc.), so this never duplicates or diverges from the established write path.
async function handleAiAddPlanningIdea(input) {
  const name = input && typeof input.name === "string" ? input.name.trim().slice(0, 200) : "";
  if (!name) return;
  // CATEGORY_ORDER.includes(...) (an explicit allowlist), not CATEGORIES[...]
  // (a bracket lookup) -- CATEGORIES is a plain object, so a bracket lookup
  // against an inherited Object.prototype key like "constructor" or
  // "__proto__" would return a truthy value and pass validation it shouldn't.
  const category = input && CATEGORY_ORDER.includes(input.category) ? input.category : "other";
  const item = { name, category, inPlanning: true };
  if (input && typeof input.location === "string" && input.location.trim()) item.location = input.location.trim().slice(0, 200);
  if (input && typeof input.notes === "string" && input.notes.trim()) item.notes = input.notes.trim().slice(0, 1000);

  try {
    await Store.addItem(item);
    state.aiMessages.push({
      role: "assistant",
      content: `✅ Added **${name}** to your Planning ideas -- check the Planning tab to review or promote it.`,
    });
  } catch (err) {
    state.aiMessages.push({
      role: "assistant",
      content: `I tried to add "${name}" to Planning ideas but the save failed: ${err.message}`,
    });
  }
}

// Validates + resolves a "propose_expense" tool call's raw input into a
// ready-to-render proposal (people matched to real IDs, category checked
// against the allowlist, cost a real positive number) -- or a plain-text
// error explaining what's missing/unmatched, so a resolution failure (e.g. a
// name that doesn't match anyone on the trip) surfaces as a clear chat
// message instead of a broken or silently-wrong confirm card. This never
// touches Firestore itself -- see confirmAiExpenseProposal() for the actual
// write, which only runs after the person clicks Confirm.
function buildAiExpenseProposal(input) {
  const name = input && typeof input.name === "string" ? input.name.trim().slice(0, 200) : "";
  if (!name) return { error: "I didn't get a clear name for that expense, so I didn't propose adding it." };

  const category = input && CATEGORY_ORDER.includes(input.category) ? input.category : "other";

  const costUsd = input && typeof input.cost_usd === "number" && isFinite(input.cost_usd) ? input.cost_usd : null;
  if (!costUsd || costUsd <= 0) {
    return { error: `I didn't get a clear total for "${name}" in USD, so I didn't propose adding it.` };
  }
  // A sanity ceiling, not a real limit -- this expense's cost comes from the
  // model doing its own currency conversion, so an order-of-magnitude slip
  // (e.g. ¥12,000 misread as $12,000) should surface as a message to check
  // by hand rather than sail through as a clickable confirm card.
  if (costUsd > 10000) {
    return {
      error: `"${name}" would be ${money(costUsd)}, which seems unusually high for a single expense -- please double check the amount/currency and try again.`,
    };
  }

  const paidByPerson = input ? resolvePersonByName(input.paid_by) : null;
  if (!paidByPerson) {
    return {
      error: `I couldn't match "${(input && input.paid_by) || "?"}" to anyone on the trip roster, so I didn't propose adding "${name}". Who paid for this?`,
    };
  }

  const attendeeNamesRaw = input && Array.isArray(input.attendees) ? input.attendees : [];
  const resolvedAttendees = attendeeNamesRaw.map(resolvePersonByName).filter(Boolean);
  // Dedupe by person ID -- a repeated name (e.g. the model listing the payer
  // once as "paid_by" and again inside "attendees") would otherwise double
  // that person's charge in splitShares()'s even-split math once confirmed.
  const attendees = [...new Map(resolvedAttendees.map((p) => [p.id, p])).values()];
  if (!attendees.length) {
    return { error: `I couldn't match anyone to split "${name}" with, so I didn't propose adding it. Who's sharing this cost?` };
  }

  const date = input && typeof input.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(input.date) ? input.date : null;
  const originalAmountNote =
    input && typeof input.original_amount_note === "string" ? input.original_amount_note.trim().slice(0, 200) : "";

  return {
    proposal: {
      name,
      category,
      costUsd,
      originalAmountNote,
      paidById: paidByPerson.id,
      paidByName: paidByPerson.name,
      attendeeIds: attendees.map((p) => p.id),
      attendeeNames: attendees.map((p) => p.name),
      date,
      status: "pending",
    },
  };
}

// Exact, case-insensitive match against the trip's actual roster -- no fuzzy
// matching, since guessing the wrong person for a financial split is worse
// than just asking the model/user to use the exact name.
function resolvePersonByName(name) {
  if (!name || typeof name !== "string") return null;
  const trimmed = name.trim().toLowerCase();
  if (!trimmed) return null;
  return state.people.find((p) => p.name.trim().toLowerCase() === trimmed) || null;
}

// The actual Firestore write for a confirmed expense proposal -- via the same
// Store.addItem() every other "add" flow in this app uses. Deliberately omits
// `inPlanning` (so it's a real committed expense, immediately counted in
// Payback's balances) rather than routing through the Planning-ideas flow,
// since the whole point of a confirmed receipt is that it already happened.
async function confirmAiExpenseProposal(index) {
  const message = state.aiMessages[index];
  const proposal = message && message.expenseProposal;
  if (!proposal || proposal.status !== "pending") return;

  // Flip status synchronously, before the first await -- a rapid double-click
  // (or a duplicate click event) re-enters this function while the first
  // call's Store.addItem() is still in flight; without this, both calls would
  // pass the "pending" guard above and both would write the expense.
  proposal.status = "confirming";
  renderAiMessages();

  const item = {
    name: proposal.name,
    category: proposal.category,
    cost: proposal.costUsd,
    paidBy: proposal.paidById,
    attendees: proposal.attendeeIds,
  };
  if (proposal.date) item.date = proposal.date;

  try {
    await Store.addItem(item);
    proposal.status = "confirmed";
  } catch (err) {
    proposal.status = "pending"; // allow retry
    alert("Couldn't save that expense: " + err.message);
  }
  renderAiMessages();
}

function cancelAiExpenseProposal(index) {
  const message = state.aiMessages[index];
  const proposal = message && message.expenseProposal;
  if (!proposal || proposal.status !== "pending") return;
  proposal.status = "cancelled";
  renderAiMessages();
}

// The Cloud Function passes through Anthropic's raw error body as `detail` --
// it's a JSON string like {"error":{"message":"..."}}. Pull out just the
// human-readable message so the chat bubble shows something actionable
// ("invalid API key", "credit balance too low") instead of a dead-end label.
function extractAnthropicErrorMessage(detail) {
  if (typeof detail !== "string") return null;
  try {
    return JSON.parse(detail).error?.message || null;
  } catch {
    return null;
  }
}

// Pulls the model's trailing "REFERENCED_ITEMS: id1,id2" line (see the system
// prompt in functions/index.js) off the end of its answer, if present, so it
// never shows up as literal text in the chat -- returning the cleaned answer
// text plus the item IDs to render as cards.
function parseAiAnswer(rawAnswer) {
  // Capture the whole rest of the line rather than an exact character class --
  // the model won't always follow the "no spaces" instruction to the letter
  // (e.g. "id1, id2"), and a too-strict pattern would fail to match at all,
  // leaking the raw label into the visible chat instead of stripping it.
  // IDs are sanitized against a strict allowlist below instead.
  const match = rawAnswer.match(/\n?REFERENCED_ITEMS:\s*([^\n]*)\s*$/i);
  if (!match) return { text: rawAnswer, itemIds: [] };
  const text = rawAnswer.slice(0, match.index).trim();
  const itemIds = match[1]
    .split(",")
    .map((s) => s.trim())
    .filter((id) => /^[a-zA-Z0-9_-]+$/.test(id));
  return { text, itemIds };
}

function aiSetupHint() {
  return `
    <div class="text-sm text-slate-600 bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2">
      <p><strong class="text-slate-800">Ask AI isn't set up yet.</strong></p>
      <p>
        One person in the group needs to do a ~20 minute one-time setup: deploy the small
        Firebase Cloud Function in the <span class="font-mono">functions/</span> folder (see
        <span class="font-mono">functions/README.md</span> for step-by-step instructions), then
        paste its URL and shared secret into <span class="font-mono">js/ai-config.js</span>.
      </p>
      <p class="text-slate-400">Once that's done, everyone in the group can use this tab -- no individual setup needed.</p>
    </div>`;
}
