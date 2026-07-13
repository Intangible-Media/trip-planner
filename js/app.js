// App state and boot wiring. Rendering for each panel lives in js/tabs/*.js;
// the add/edit modals live in js/modal.js. This file only owns shared state,
// shared helpers, and event delegation.

const state = {
  items: [],
  people: [],
  tab: "itinerary",
  filterCategory: "all",
  editingId: null,
  aiMessages: [],
  aiLoading: false,
  aiPendingImage: null,
  aiConversationId: null,
};

const els = {};

function esc(str) {
  const div = document.createElement("div");
  div.textContent = str == null ? "" : String(str);
  return div.innerHTML.replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function money(n) {
  const v = Number(n) || 0;
  return "$" + v.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

function timeOrder(period) {
  const i = TIME_PERIODS.indexOf(period);
  return i === -1 ? TIME_PERIODS.length : i;
}

// "16:00" (from an <input type="time">) -> "4:00 PM"
function formatTime(hhmm) {
  if (!hhmm) return "";
  const [h, m] = hhmm.split(":").map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return "";
  const period = h >= 12 ? "PM" : "AM";
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${String(m).padStart(2, "0")} ${period}`;
}

// Only allow http(s) links to become clickable hrefs -- blocks javascript: URIs etc.
function safeUrl(url) {
  if (!url) return null;
  try {
    const u = new URL(url, window.location.href);
    return u.protocol === "http:" || u.protocol === "https:" ? u.href : null;
  } catch {
    return null;
  }
}

// ---------- boot ----------

function boot() {
  els.setupScreen = document.getElementById("setup-screen");
  els.app = document.getElementById("app");
  els.itinerary = document.getElementById("itinerary-content");
  els.payback = document.getElementById("payback-content");
  els.planning = document.getElementById("planning-content");
  els.syncBadge = document.getElementById("sync-badge");
  els.modalRoot = document.getElementById("modal-root");
  els.navButtons = document.querySelectorAll("[data-tab]");
  els.panels = document.querySelectorAll("[data-panel]");

  if (typeof FIREBASE_CONFIG_IS_PLACEHOLDER !== "undefined" && FIREBASE_CONFIG_IS_PLACEHOLDER) {
    els.setupScreen.classList.remove("hidden");
    els.app.classList.add("hidden");
    return;
  }

  els.setupScreen.classList.add("hidden");
  els.app.classList.remove("hidden");

  // Populated once here, not inside renderItinerary() -- that reruns on every
  // Firestore snapshot (any item/person edit, from anyone), and rebuilding
  // this each time destroyed/recreated the <img>, re-triggering its load
  // event and the layout shift that comes with it on every real-time update.
  const heroEl = document.getElementById("itinerary-hero");
  if (heroEl) heroEl.innerHTML = introHeroBanner();

  els.navButtons.forEach((btn) => btn.addEventListener("click", () => switchTab(btn.dataset.tab)));

  document.getElementById("add-btn").addEventListener("click", (e) => {
    e.stopPropagation();
    openFabMenu();
  });
  document.getElementById("fab-menu").addEventListener("click", (e) => {
    const action = e.target.closest("[data-fab-action]");
    if (!action) return;
    closeFabMenu();
    if (action.dataset.fabAction === "item") openItemModal(null);
    if (action.dataset.fabAction === "person") openPersonModal();
    if (action.dataset.fabAction === "idea") openItemModal(null, { inPlanning: true });
  });
  document.addEventListener("click", (e) => {
    if (!e.target.closest("#fab-container")) closeFabMenu();
  });

  els.modalRoot.addEventListener("click", (e) => {
    if (e.target.id === "modal-backdrop" || e.target.closest("[data-close-modal]")) closeModal();
  });

  document.body.addEventListener("click", handleDelegatedClick);

  try {
    Store.init();
    Store.subscribeItems(
      (items) => {
        state.items = items;
        setSyncBadge(true);
        render();
      },
      (err) => {
        console.error(err);
        setSyncBadge(false, err.message);
      }
    );
    Store.subscribePeople(
      (people) => {
        state.people = people;
        render();
      },
      (err) => console.error(err)
    );
  } catch (err) {
    console.error(err);
    setSyncBadge(false, err.message);
  }

  updateNavButtons();
  render();

  // Debounced -- resize fires rapidly during a drag/rotation, and recomputing
  // the lodging bars re-measures every day block via getBoundingClientRect.
  let resizeTimer;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (state.tab === "itinerary") {
        renderLodgingBars();
        renderHotelRail();
      }
      measureSidebarNav();
    }, 150);
  });

  // Cheap per-frame comparison, no measuring -- see updateSidebarStuckState().
  window.addEventListener("scroll", updateSidebarStuckState, { passive: true });
}

function setSyncBadge(ok, message) {
  if (!els.syncBadge) return;
  if (ok) {
    els.syncBadge.innerHTML = `<span class="inline-block w-1.5 h-1.5 rounded-full bg-emerald-600 mr-1.5"></span>Synced`;
    els.syncBadge.className = "text-xs text-slate-500 inline-flex items-center";
  } else {
    els.syncBadge.innerHTML =
      `<span class="inline-block w-1.5 h-1.5 rounded-full bg-red-500 mr-1.5"></span>Not connected` +
      (message ? ` <span class="text-slate-400">(${esc(message)})</span>` : "");
    els.syncBadge.className = "text-xs text-red-600 inline-flex items-center";
  }
}

// ---------- sidebar: fixed-on-scroll (position:sticky wasn't sticking) ----------
// Two separate position:sticky attempts didn't actually stay pinned while
// scrolling, so this drives the same "stays in view past a scroll threshold"
// behavior explicitly: measure where the nav naturally sits, then flip it to
// position:fixed once the page scrolls past that point. Column 1 in the grid
// template is an explicit 10rem/13rem size (not `auto`), so it stays reserved
// even once the nav is pulled out of flow -- nothing else shifts to fill the gap.
let sidebarNatural = null; // {top, left, width}, always measured while unstuck
let sidebarStuck = false;
const SIDEBAR_STUCK_TOP = 24; // px -- matches the old top-6 (1.5rem)

function unstickSidebarNav() {
  const nav = document.getElementById("sidebar-nav");
  if (!nav) return;
  nav.style.position = "";
  nav.style.top = "";
  nav.style.left = "";
  nav.style.width = "";
  sidebarStuck = false;
}

function stickSidebarNav() {
  const nav = document.getElementById("sidebar-nav");
  if (!nav || !sidebarNatural) return;
  nav.style.position = "fixed";
  nav.style.top = `${SIDEBAR_STUCK_TOP}px`;
  nav.style.left = `${sidebarNatural.left}px`;
  nav.style.width = `${sidebarNatural.width}px`;
  sidebarStuck = true;
}

// Re-measures the nav's natural (unstuck) position -- call after anything
// that can shift it vertically or horizontally: render, tab switch, resize.
function measureSidebarNav() {
  const nav = document.getElementById("sidebar-nav");
  unstickSidebarNav();
  if (!nav || window.innerWidth < 768 || nav.offsetParent === null) {
    sidebarNatural = null;
    return;
  }
  const rect = nav.getBoundingClientRect();
  sidebarNatural = { top: rect.top + window.scrollY, left: rect.left, width: rect.width };
  updateSidebarStuckState();
}

// Cheap, scroll-listener-safe: just a comparison, no measuring.
function updateSidebarStuckState() {
  if (!sidebarNatural) return;
  const shouldStick = window.scrollY + SIDEBAR_STUCK_TOP >= sidebarNatural.top;
  if (shouldStick && !sidebarStuck) stickSidebarNav();
  else if (!shouldStick && sidebarStuck) unstickSidebarNav();
}

function switchTab(tab) {
  state.tab = tab;
  updateNavButtons();
  els.panels.forEach((el) => {
    el.classList.toggle("hidden", el.dataset.panel !== tab);
    // Stripped here (before un-hiding), not just before restarting it below --
    // a panel revisited quickly can still carry the class from last time, and
    // leaving it on through the un-hide risks resuming mid-transform right as
    // the measurements below run.
    if (el.dataset.panel === tab) el.classList.remove("tab-panel-active");
  });
  document.getElementById("itinerary-hero").classList.toggle("hidden", tab !== "itinerary");
  // #right-rail lives outside <main>/[data-panel], so it isn't hidden by the
  // toggle above -- and the lodging duration bars + rail are both measured via
  // getBoundingClientRect, which returns zero-size rects while the itinerary
  // panel is display:none, so both need a recompute now that it's visible again.
  if (tab === "itinerary") {
    renderLodgingBars();
    renderHotelRail();
  } else if (tab === "ai") {
    renderAiRail();
  } else {
    document.getElementById("right-rail").innerHTML = "";
  }
  measureSidebarNav();

  // Fade-in starts only now, after every getBoundingClientRect() measurement
  // above -- starting the animation any earlier means those reads land while
  // the panel's initial (translateY) keyframe transform is still applied,
  // throwing off measurements that mix an element inside the animating panel
  // (e.g. a day block) with one outside it (e.g. #right-rail).
  const activePanel = Array.from(els.panels).find((el) => el.dataset.panel === tab);
  if (activePanel) {
    void activePanel.offsetWidth;
    activePanel.classList.add("tab-panel-active");
  }
}

function updateNavButtons() {
  // Sidebar (desktop): a filled pill + left accent bar + bold label.
  document.querySelectorAll("#sidebar-nav [data-tab]").forEach((btn) => {
    const active = btn.dataset.tab === state.tab;
    btn.classList.toggle("bg-slate-100", active);
    btn.classList.toggle("border-slate-900", active);
    btn.classList.toggle("border-transparent", !active);
    btn.classList.toggle("text-slate-900", active);
    btn.classList.toggle("text-slate-500", !active);
    btn.classList.toggle("font-semibold", active);
  });

  // Bottom nav (mobile): a filled pill behind the active label.
  document.querySelectorAll("#bottom-nav [data-tab]").forEach((btn) => {
    const active = btn.dataset.tab === state.tab;
    btn.classList.toggle("bg-slate-100", active);
    btn.classList.toggle("text-slate-900", active);
    btn.classList.toggle("text-slate-400", !active);
  });
}

function handleDelegatedClick(e) {
  const editBtn = e.target.closest("[data-edit-id]");
  const delBtn = e.target.closest("[data-delete-id]");
  const bookedBtn = e.target.closest("[data-toggle-booked]");
  const filterChip = e.target.closest("[data-filter]");
  const delPersonBtn = e.target.closest("[data-delete-person]");
  const settleBtn = e.target.closest("[data-settle-item]");
  const promoteBtn = e.target.closest("[data-promote-id]");
  const scrollTodayBtn = e.target.closest("[data-scroll-today]");
  const confirmExpenseBtn = e.target.closest("[data-confirm-ai-expense]");
  const cancelExpenseBtn = e.target.closest("[data-cancel-ai-expense]");
  const removeAiImageBtn = e.target.closest("[data-remove-ai-image]");
  const newConversationBtn = e.target.closest("[data-new-ai-conversation]");
  const renameConversationBtn = e.target.closest("[data-rename-ai-conversation]");
  const deleteConversationBtn = e.target.closest("[data-delete-ai-conversation]");
  const switchConversationEl = e.target.closest("[data-switch-ai-conversation]");

  if (editBtn) openItemModal(editBtn.dataset.editId);
  if (promoteBtn) handlePromoteIdea(promoteBtn.dataset.promoteId);
  if (delBtn) handleDeleteItem(delBtn.dataset.deleteId);
  if (bookedBtn) handleToggleBooked(bookedBtn.dataset.toggleBooked, bookedBtn.dataset.current === "true");
  if (scrollTodayBtn) scrollToToday();
  if (confirmExpenseBtn) confirmAiExpenseProposal(Number(confirmExpenseBtn.dataset.confirmAiExpense));
  if (cancelExpenseBtn) cancelAiExpenseProposal(Number(cancelExpenseBtn.dataset.cancelAiExpense));
  if (removeAiImageBtn) clearAiPendingImage();
  if (newConversationBtn) handleNewAiConversation();
  // Rename/delete are buttons NESTED inside the switch-conversation row, so
  // both would match on the same click (closest() walks up through
  // ancestors) -- check the more specific inner buttons first and skip the
  // row-level switch when either one handled the click.
  if (renameConversationBtn) {
    handleRenameAiConversation(renameConversationBtn.dataset.renameAiConversation);
  } else if (deleteConversationBtn) {
    handleDeleteAiConversation(deleteConversationBtn.dataset.deleteAiConversation);
  } else if (switchConversationEl) {
    handleSwitchAiConversation(switchConversationEl.dataset.switchAiConversation);
  }
  if (filterChip) {
    state.filterCategory = filterChip.dataset.filter;
    renderItinerary();
  }
  if (delPersonBtn) handleDeletePerson(delPersonBtn.dataset.deletePerson);
  if (settleBtn) {
    Store.setItemSettled(settleBtn.dataset.settleItem, settleBtn.dataset.settlePerson, settleBtn.dataset.current !== "true").catch((err) =>
      alert("Couldn't update: " + err.message)
    );
  }
}

// Flips the item out of Planning and straight into edit mode, so the user can
// fill in a date/checkout/attendees now that it's the real plan.
function handlePromoteIdea(id) {
  Store.updateItem(id, { inPlanning: false })
    .then(() => openItemModal(id))
    .catch((err) => alert("Couldn't promote: " + err.message));
}

function handleDeleteItem(id) {
  const item = state.items.find((i) => i.id === id);
  if (!item) return;
  if (!confirm(`Delete "${item.name}"?`)) return;
  Store.deleteItem(id).catch((err) => alert("Couldn't delete: " + err.message));
}

function handleToggleBooked(id, current) {
  Store.updateItem(id, { booked: !current }).catch((err) => alert("Couldn't update: " + err.message));
}

function handleDeletePerson(id) {
  const person = state.people.find((p) => p.id === id);
  if (!person) return;
  if (!confirm(`Remove ${person.name} from the trip roster? (Past expense splits that reference them will just show as unknown.)`)) return;
  Store.deletePerson(id).catch((err) => alert("Couldn't remove: " + err.message));
}

// ---------- render dispatch ----------

function render() {
  renderItinerary();
  renderPayback();
  renderPlanning();
  renderAI();
  measureSidebarNav();
}

window.addEventListener("DOMContentLoaded", boot);
