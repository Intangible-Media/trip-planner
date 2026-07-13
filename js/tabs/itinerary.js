// Itinerary panel: a day-by-day agenda -- full-width rows separated by hairlines,
// grouped under a calendar-style date heading. No cards, no shadows: the goal is
// something that reads like a clean printed schedule, not an app full of badges.
// Travel legs get a distinct "journey" row (mode icon, route, arrival badge);
// lodging spans get a "staying here" banner on every day of the stay.

function renderItinerary() {
  // Planning ideas aren't committed yet -- they live only on the Planning tab
  // until promoted (see js/tabs/planning.js).
  const committedItems = state.items.filter((i) => !i.inPlanning);

  const filtered =
    state.filterCategory === "all"
      ? committedItems
      : committedItems.filter((i) => i.category === state.filterCategory);

  const scheduled = filtered.filter((i) => i.date);
  const unscheduled = filtered.filter((i) => !i.date);

  const byDate = {};
  scheduled.forEach((item) => {
    (byDate[item.date] = byDate[item.date] || []).push(item);
  });

  // A day block only exists (below) for dates present in byDate -- but the
  // lodging duration bar needs to measure every night of a stay, including
  // "free" days with nothing else scheduled. Synthesize empty entries for
  // those so they still render (with just the day heading + stay banner).
  // Only done in the "All" view -- a category filter should still hide every
  // day unrelated to it, same as it always has; the duration bar is an
  // all-view feature and is skipped by renderLodgingBars() otherwise.
  if (state.filterCategory === "all") {
    committedItems
      .filter(
        (i) =>
          i.category === "lodging" &&
          i.date &&
          i.checkoutDate &&
          i.checkoutDate > i.date,
      )
      .forEach((stay) => {
        let d = stay.date;
        let guard = 0;
        while (d < stay.checkoutDate && guard < 730) {
          if (!byDate[d]) byDate[d] = [];
          d = addDays(d, 1);
          guard++;
        }
      });
  }

  const dates = Object.keys(byDate).sort();
  const hasAnyRealContent = scheduled.length > 0 || unscheduled.length > 0;
  const today = todayDateString();

  const chips = ["all", ...CATEGORY_ORDER]
    .map((cat) => {
      const active = state.filterCategory === cat;
      const label = cat === "all" ? "All" : CATEGORIES[cat].label;
      return `<button data-filter="${cat}" class="px-3 py-1 rounded-full text-xs font-medium tracking-wide uppercase border transition ${
        active
          ? "bg-slate-900 text-white border-slate-900"
          : "bg-white text-slate-500 border-slate-200 hover:border-slate-400"
      }">${label}</button>`;
    })
    .join("");

  let html = tripCountdownBanner(dates, today);
  html += `<div class="flex flex-wrap gap-2 mb-3">${chips}</div>`;

  const hasLodgingSpans = committedItems.some(
    (i) =>
      i.category === "lodging" &&
      i.date &&
      i.checkoutDate &&
      i.checkoutDate > i.date,
  );
  if (state.filterCategory === "all" && hasLodgingSpans) {
    html += `
      <div class="flex items-center gap-2 text-xs text-slate-400 mb-5">
        <span class="inline-flex items-center justify-center w-4 h-4 rounded-full bg-teal-500 text-white text-[9px]">🏨</span>
        <span>marks a hotel stay on the right &mdash; hover the bar for dates &amp; cost, tap it to edit</span>
      </div>`;
  } else {
    html += `<div class="mb-5"></div>`;
  }

  if (!hasAnyRealContent) {
    html += emptyState();
  }

  dates.forEach((date) => {
    // Secondary sort by effective clock time (item.time for regular items,
    // departureTime for travel legs) -- the timePeriod bucket alone can't
    // order same-period items, since it was never meant to.
    const dayItems = byDate[date]
      .slice()
      .sort((a, b) => timeOrder(a.timePeriod) - timeOrder(b.timePeriod) || effectiveTime(a).localeCompare(effectiveTime(b)));
    const dayCost = dayItems.reduce((sum, i) => sum + (Number(i.cost) || 0), 0);
    const dayContent = dayItems.length
      ? `<div class="divide-y divide-slate-100 border-t border-slate-100">${dayItems.map(itemRow).join("")}</div>`
      : `<div class="text-sm text-slate-300 border-t border-slate-100 py-4">No plans yet</div>`;
    const isPast = date < today;
    html += `
      <div class="mb-10 scroll-mt-6 ${isPast ? "opacity-50" : ""}" data-day="${date}">
        ${dayHeading(date, date === today, dayCost > 0 ? `<span class="text-sm font-medium text-slate-500 tabular-nums">${money(dayCost)}</span>` : "")}
        ${dayConflictWarning(dayItems)}
        ${lodgingBannerFor(date)}
        ${dayContent}
      </div>`;
  });

  if (unscheduled.length) {
    html += `
      <div class="mb-10">
        <div class="flex items-baseline justify-between mb-3 pb-2 border-b border-slate-200">
          <h2 class="text-sm font-semibold uppercase tracking-wide text-slate-400">Ideas &amp; unscheduled</h2>
        </div>
        <div class="divide-y divide-slate-100 border-t border-slate-100">
          ${unscheduled.map(itemRow).join("")}
        </div>
      </div>`;
  }

  els.itinerary.innerHTML = html;
  renderLodgingBars();
  renderHotelRail();
}

// The crew photo, rendered into #itinerary-hero (a full-width sibling above
// the sidebar/content/rail grid -- see index.html) rather than inside the
// content column, so it stays out of the hotel rail's leading-gap alignment
// math and reads as a page-width intro banner instead of a cropped-in photo.
function introHeroBanner() {
  return `
    <div class="mb-6 rounded-xl overflow-hidden shadow-sm relative">
      <img src="images/trip-crew.png" width="2048" height="768" alt="Steven, Keiko, Frankie, and Jack in Kabukicho, Tokyo" class="w-full h-auto block" onload="measureSidebarNav()" />
      <div class="absolute inset-0 z-0 bg-gradient-to-t from-black/70 via-black/5 to-transparent pointer-events-none"></div>
      <div class="absolute z-10 bottom-4 left-5 sm:bottom-6 sm:right-8 text-left pointer-events-none">
        <span class="text-white text-xl sm:text-3xl font-semibold tracking-wide drop-shadow-[0_2px_6px_rgba(0,0,0,0.6)]">The Gangs Epic Japan Trip</span>
      </div>
    </div>`;
}

// Only shown in the "All" view alongside everything else at the top of the
// panel -- counts down to the first scheduled day, then flips to "Day N of M"
// once the trip is underway, then disappears once the last day has passed.
// Includes the "Scroll to today" button -- there's no automatic scrolling
// (the user didn't like it jumping to day 1 before the trip's even started),
// this is the opt-in replacement.
function tripCountdownBanner(dates, today) {
  if (!dates.length) return "";
  const first = dates[0];
  const last = dates[dates.length - 1];
  const scrollBtn = `<button data-scroll-today class="text-xs bg-white/15 hover:bg-white/25 rounded-full px-3 py-1 transition">Scroll to today</button>`;

  if (today < first) {
    const days = diffDays(first, today);
    return `
      <div class="mb-6 rounded-xl bg-slate-900 text-white px-5 py-4 flex items-center justify-between gap-3">
        <span class="text-sm text-slate-300">Countdown to the trip</span>
        <div class="flex items-center gap-3">
          <span class="text-2xl font-semibold tabular-nums">${days} day${days === 1 ? "" : "s"}</span>
        </div>
      </div>`;
  }
  if (today <= last) {
    const dayNum = diffDays(today, first) + 1;
    const totalDays = diffDays(last, first) + 1;
    return `
      <div class="mb-6 rounded-xl bg-emerald-700 text-white px-5 py-4 flex items-center justify-between gap-3">
        <span class="text-sm text-emerald-100">You're on the trip!</span>
        <div class="flex items-center gap-3">
          <span class="text-2xl font-semibold tabular-nums">Day ${dayNum} of ${totalDays}</span>
          ${scrollBtn}
        </div>
      </div>`;
  }
  return "";
}

// Manual only -- picks today itself, else the nearest upcoming day, else
// (whole trip already in the past) the last day.
function scrollToToday() {
  const today = todayDateString();
  const dayEls = Array.from(
    document.querySelectorAll("#itinerary-content [data-day]"),
  );
  if (!dayEls.length) return;

  const dates = dayEls.map((el) => el.dataset.day).sort();
  const targetDate =
    dates.find((d) => d === today) ||
    dates.find((d) => d > today) ||
    dates[dates.length - 1];
  const targetEl = dayEls.find((el) => el.dataset.day === targetDate);
  if (targetEl) targetEl.scrollIntoView({ behavior: "smooth", block: "start" });
}

function emptyState() {
  return `
    <div class="text-center py-20 text-slate-400">
      <p class="text-sm">Nothing here yet. Tap the + button to add your first activity, meal, or travel leg.</p>
    </div>`;
}

function formatDate(dateStr) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString("en-US", {
    weekday: "long",
    month: "short",
    day: "numeric",
  });
}

function formatDateShort(dateStr) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

// Whole-day difference, dateA - dateB, for two "YYYY-MM-DD" strings.
function diffDays(dateStrA, dateStrB) {
  const [ay, am, ad] = dateStrA.split("-").map(Number);
  const [by, bm, bd] = dateStrB.split("-").map(Number);
  const a = Date.UTC(ay, am - 1, ad);
  const b = Date.UTC(by, bm - 1, bd);
  return Math.round((a - b) / 86400000);
}

function addDays(dateStr, n) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + n);
  return dt.toISOString().slice(0, 10);
}

// Today, in the user's own local time zone, as "YYYY-MM-DD" -- matches the
// format every stored date/checkoutDate already uses (from <input type="date">).
function todayDateString() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function dayHeading(dateStr, isToday, rightSlot = "") {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  const weekday = dt.toLocaleDateString("en-US", { weekday: "long" });
  const monthYear = dt.toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
  });
  const todayBadge = isToday
    ? `<span class="text-[10px] font-semibold uppercase tracking-wide bg-slate-900 text-white rounded-full px-2 py-0.5">Today</span>`
    : "";
  return `
    <div class="flex items-baseline justify-between gap-3 mb-3 pb-2 border-b border-slate-200">
      <div class="flex items-baseline gap-3">
        <span class="text-2xl font-semibold text-slate-900 tabular-nums">${d}</span>
        <div class="leading-tight">
          <div class="text-sm font-medium text-slate-700">${esc(weekday)}</div>
          <div class="text-xs text-slate-400">${esc(monthYear)}</div>
        </div>
        ${todayBadge}
      </div>
      ${rightSlot}
    </div>`;
}

// item.time for regular items, departureTime for travel legs -- whichever
// clock time actually governs when this item happens that day.
function effectiveTime(item) {
  return item.time || item.departureTime || "";
}

// Flags two-or-more things given the exact same clock time on the same day --
// can't be two places at once, so this is an unambiguous signal (unlike the
// timePeriod buckets, where multiple items sharing "Evening" is completely
// normal). Items with no specific time set are never flagged.
function dayConflictWarning(dayItems) {
  const byTime = {};
  dayItems.forEach((item) => {
    const t = effectiveTime(item);
    if (!t) return;
    (byTime[t] = byTime[t] || []).push(item);
  });

  const conflicts = Object.entries(byTime).filter(([, items]) => items.length > 1);
  if (!conflicts.length) return "";

  const lines = conflicts
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([time, items]) => `${esc(formatTime(time))}: ${items.map((i) => esc(i.name)).join(" & ")}`)
    .join(" · ");

  return `
    <div class="flex items-start gap-2 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 mb-3">
      <span>⚠️</span>
      <span>Scheduling clash -- ${lines}</span>
    </div>`;
}

// A lodging item "covers" every night from its check-in date up to (but not
// including) its check-out date -- so on a transition day, the old hotel's
// banner naturally stops and the new one's naturally starts.
function activeLodgingFor(date) {
  return state.items.find(
    (i) =>
      !i.inPlanning &&
      i.category === "lodging" &&
      i.date &&
      i.checkoutDate &&
      date >= i.date &&
      date < i.checkoutDate,
  );
}

function lodgingBannerFor(date) {
  const stay = activeLodgingFor(date);
  if (!stay) return "";
  const night = diffDays(date, stay.date) + 1;
  const totalNights = diffDays(stay.checkoutDate, stay.date);
  const color = colorForLocation(stay.location);
  return `
    <button data-edit-id="${stay.id}"
      class="inline-flex items-center gap-1.5 text-xs ${color.text} ${color.chipBg} border ${color.chipBorder} rounded-full px-3 py-1 mb-3 -mt-1 hover:brightness-95 transition">
      🏨 ${esc(stay.name)} <span class="opacity-60">·</span> night ${night} of ${totalNights}
    </button>`;
}

// A single reusable tooltip, repositioned/repopulated on hover rather than
// created fresh per bar -- shows the details a bar can't fit on its own
// (exact date range, total + per-night cost) since the day banner already
// covers the name and running night count.
let lodgingTooltipEl = null;

function ensureLodgingTooltip() {
  if (lodgingTooltipEl) return lodgingTooltipEl;
  lodgingTooltipEl = document.createElement("div");
  lodgingTooltipEl.id = "lodging-tooltip";
  lodgingTooltipEl.className =
    "hidden fixed z-50 bg-slate-900 text-white text-xs rounded-lg shadow-lg px-3 py-2 pointer-events-none max-w-[220px] leading-relaxed";
  document.body.appendChild(lodgingTooltipEl);
  return lodgingTooltipEl;
}

function showLodgingTooltip(stay, targetEl) {
  const tip = ensureLodgingTooltip();
  const nights = diffDays(stay.checkoutDate, stay.date);
  const perNight = nights ? (Number(stay.cost) || 0) / nights : 0;

  tip.innerHTML = `
    <div class="font-semibold">${esc(stay.name)}</div>
    <div class="text-slate-300 mt-0.5">${esc(formatDateShort(stay.date))} → ${esc(formatDateShort(stay.checkoutDate))} · ${nights} night${nights === 1 ? "" : "s"}</div>
    <div class="text-slate-300 mt-0.5">${money(stay.cost)} total · ${money(perNight)}/night</div>
    <div class="text-slate-400 mt-1 italic">Click to edit</div>`;

  const rect = targetEl.getBoundingClientRect();
  tip.classList.remove("hidden");
  const tipRect = tip.getBoundingClientRect();
  tip.style.top = `${Math.max(8, Math.min(rect.top, window.innerHeight - tipRect.height - 8))}px`;
  tip.style.left = `${Math.max(8, rect.left - tipRect.width - 10)}px`;
}

function hideLodgingTooltip() {
  if (lodgingTooltipEl) lodgingTooltipEl.classList.add("hidden");
}

// Draws a continuous vertical bar in the right-hand gutter (#lodging-bars)
// spanning every day of a lodging stay, like a calendar's multi-day event
// marker -- measured from the actual rendered day blocks rather than
// hard-coded, so it stays correct regardless of how many items are in each day.
// Hovering shows a details tooltip; clicking jumps straight to editing the stay.
function renderLodgingBars() {
  const overlay = document.getElementById("lodging-bars");
  const wrapper = document.getElementById("itinerary-wrapper");
  if (!overlay || !wrapper) return;
  overlay.innerHTML = "";
  hideLodgingTooltip();

  // The empty-night day blocks this relies on are only synthesized in the
  // "All" view (see renderItinerary) -- a category filter hides unrelated
  // days same as it always has, so skip the bar rather than draw a
  // partial/misleading one.
  if (state.filterCategory !== "all") return;

  const stays = state.items
    .filter(
      (i) =>
        !i.inPlanning &&
        i.category === "lodging" &&
        i.date &&
        i.checkoutDate &&
        i.checkoutDate > i.date,
    )
    .sort((a, b) => a.date.localeCompare(b.date));

  if (!stays.length) return;

  const wrapperTop = wrapper.getBoundingClientRect().top;

  stays.forEach((stay) => {
    const dayEls = Array.from(wrapper.querySelectorAll("[data-day]")).filter(
      (el) => el.dataset.day >= stay.date && el.dataset.day < stay.checkoutDate,
    );
    if (!dayEls.length) return; // stay's dates aren't in the currently-filtered view

    const firstRect = dayEls[0].getBoundingClientRect();
    const lastRect = dayEls[dayEls.length - 1].getBoundingClientRect();
    const top = firstRect.top - wrapperTop;
    const height = lastRect.bottom - firstRect.top;
    if (height <= 0) return;

    const color = colorForLocation(stay.location);

    const bar = document.createElement("div");
    bar.className = `absolute top-0 bottom-0 left-1/2 -translate-x-1/2 w-3 rounded-full ${color.bar} opacity-70 hover:opacity-100 hover:w-4 transition-all cursor-pointer pointer-events-auto`;
    bar.dataset.editId = stay.id; // reuses the app-wide delegated click handler

    // A small always-visible "pin" cap at the top of the bar, since a plain
    // thin line reads as decoration, not information, until you already know
    // what it means. This is the part that says "hotel" without a hover.
    // Centered over the bar (both track-width, so their centers line up).
    const badge = document.createElement("div");
    badge.className = `absolute left-1/2 -translate-x-1/2 -top-3 w-5 h-5 rounded-full flex items-center justify-center text-[10px] leading-none shadow-sm cursor-pointer pointer-events-auto ${color.bar}`;
    badge.dataset.editId = stay.id;
    badge.textContent = "🏨";

    // Both hand off to the badge's own position so the tooltip doesn't jump
    // when the cursor crosses from one to the other.
    bar.addEventListener("mouseenter", () => showLodgingTooltip(stay, badge));
    bar.addEventListener("mouseleave", hideLodgingTooltip);
    badge.addEventListener("mouseenter", () => showLodgingTooltip(stay, badge));
    badge.addEventListener("mouseleave", hideLodgingTooltip);

    const track = document.createElement("div");
    track.className = "absolute right-0 w-5";
    track.style.top = `${top}px`;
    track.style.height = `${height}px`;
    track.appendChild(bar);
    track.appendChild(badge);

    overlay.appendChild(track);
  });
}

// ---------- hotel rail (desktop) ----------
// A real CSS `position: sticky` card per stay, each confined to a spacer sized
// to match that stay's exact date range -- so as you scroll, a card sticks
// while its days are on screen, then naturally gets pushed off by the next
// spacer as the next stay begins. That handoff (both briefly visible, or a
// clean swap) is what plain `position: sticky` gives you for free; days with
// no active stay just get an empty spacer so everything still lines up.
function renderHotelRail() {
  const rail = document.getElementById("right-rail");
  const wrapper = document.getElementById("itinerary-wrapper");
  if (!rail) return;
  rail.innerHTML = "";

  // Same "All view only" rule as the duration bar -- a category filter hides
  // days unrelated to it, so there's nothing coherent to line the rail up with.
  if (!wrapper || state.filterCategory !== "all") return;

  const dayEls = Array.from(wrapper.querySelectorAll("[data-day]")).sort(
    (a, b) => a.dataset.day.localeCompare(b.dataset.day),
  );
  if (!dayEls.length) return;

  // Run-length encode the day sequence by which stay (if any) covers each day,
  // so consecutive days under the same stay -- or with no stay -- merge into
  // one spacer instead of one per day.
  const segments = [];
  dayEls.forEach((el) => {
    const stay = activeLodgingFor(el.dataset.day) || null;
    const current = segments[segments.length - 1];
    if (current && current.stay === stay) current.els.push(el);
    else segments.push({ stay, els: [el] });
  });

  if (!segments.some((seg) => seg.stay)) return; // no stays with a checkout date at all

  // The rail and the content column start at the same row top (grid siblings
  // stretch to align by default), but the countdown banner/chips/hint above the first day
  // only exist in the content column -- without accounting for that gap, every
  // spacer below would be offset by its height and the whole rail would drift
  // out of alignment with the days it's supposed to track.
  const railTop = rail.getBoundingClientRect().top;
  const leadingGap = dayEls[0].getBoundingClientRect().top - railTop;
  if (leadingGap > 0) {
    const lead = document.createElement("div");
    lead.style.height = `${leadingGap}px`;
    rail.appendChild(lead);
  }

  // Segment height = gap between this segment's start and the next one's start
  // (or the last day's bottom edge for the final segment) -- this keeps the
  // rail's cumulative height exactly matching the main column regardless of
  // margins/padding specifics, rather than summing each day's own box height.
  const tops = segments.map((seg) => seg.els[0].getBoundingClientRect().top);
  const railBottom = dayEls[dayEls.length - 1].getBoundingClientRect().bottom;

  segments.forEach((seg, i) => {
    const height = Math.max(
      0,
      (i + 1 < segments.length ? tops[i + 1] : railBottom) - tops[i],
    );
    const spacer = document.createElement("div");
    spacer.style.height = `${height}px`;

    if (seg.stay) {
      // clip-path (NOT overflow-hidden) confines the sticky card to exactly
      // this stay's own range. overflow-hidden looks equivalent but silently
      // breaks position:sticky -- it turns this box into a CSS "scroll
      // container", and sticky computes its stuck position relative to its
      // nearest scroll container. Since this box never scrolls itself, the
      // card would freeze at its static position instead of tracking the
      // page scroll. clip-path clips the same overflow without that side effect.
      // Only the top/bottom edges matter here -- cards stack vertically, so a
      // tall one can only ever spill into the segment above/below it, never
      // sideways. Leaving left/right unclipped (inset()'s 2-value form: first
      // value = top & bottom, second = left & right) keeps the card's caret
      // pointer (see hotelRailCard()) from being clipped off.
      spacer.style.clipPath = "inset(0px -100px)";
      spacer.appendChild(hotelRailCard(seg.stay));
    }

    rail.appendChild(spacer);
  });
}

function hotelRailCard(stay) {
  const nights = diffDays(stay.checkoutDate, stay.date);
  const safeImg = safeUrl(stay.imageUrl);
  const color = colorForLocation(stay.location);

  const card = document.createElement("div");
  // The bottom margin reserves a gap at the end of this stay's own segment,
  // so consecutive cards never touch edge-to-edge during the handoff -- the
  // card is a positioned element (sticky), so the caret pointer below can be
  // absolutely positioned against it directly, no extra "relative" needed.
  card.className = "sticky top-24 mb-4";
  card.innerHTML = `
    <div class="absolute -left-2 top-6 w-0 h-0 border-y-8 border-y-transparent border-r-8 ${color.caret}"></div>
    <div data-edit-id="${stay.id}" class="cursor-pointer bg-white rounded-xl shadow-sm overflow-hidden hover:shadow-md transition">
      ${safeImg ? `<img src="${esc(safeImg)}" alt="" class="w-full h-28 object-cover" onerror="this.remove()" />` : ""}
      <div class="p-3">
        <div class="text-xs uppercase tracking-wide ${color.text} font-medium mb-1">Staying here</div>
        <div class="font-semibold text-slate-900 leading-snug">${esc(stay.name)}</div>
        <div class="text-xs text-slate-500 mt-1">${esc(formatDateShort(stay.date))} → ${esc(formatDateShort(stay.checkoutDate))} · ${nights} night${nights === 1 ? "" : "s"}</div>
        <div class="text-xs text-slate-900 font-medium mt-1">${money(stay.cost)}</div>
        <div class="text-xs text-slate-400 underline mt-2">View / edit</div>
      </div>
    </div>`;
  return card;
}

function personAvatar(personId) {
  const person = state.people.find((p) => p.id === personId);
  if (!person) return "";
  const color = colorForPerson(person.id);
  const initial = person.name.trim()[0] || "?";
  return `<span title="${esc(person.name)}" class="inline-flex items-center justify-center w-5 h-5 rounded-full text-[10px] font-semibold text-white ${color}">${esc(initial.toUpperCase())}</span>`;
}

// Prefers the geocoded pin (precise) and falls back to a plain text search
// (works even for places our own map couldn't geocode, e.g. airports abroad).
function googleMapsUrl(item) {
  if (typeof item.lat === "number" && typeof item.lng === "number") {
    return `https://www.google.com/maps/search/?api=1&query=${item.lat},${item.lng}`;
  }
  if (item.location) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(item.location)}`;
  }
  return null;
}

const MAP_PIN_ICON =
  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0Z"></path><circle cx="12" cy="10" r="3"></circle></svg>';

// ---------- pieces shared by both row styles ----------

function notesLine(item) {
  return item.notes
    ? `<div class="text-sm text-slate-400 mt-1">${esc(item.notes)}</div>`
    : "";
}

function linkLine(item) {
  const safeLink = safeUrl(item.link);
  return safeLink
    ? `<a href="${esc(safeLink)}" target="_blank" rel="noopener noreferrer" class="text-sm text-slate-500 underline decoration-slate-300 underline-offset-2 hover:text-slate-800 mt-1 inline-block mr-3">Reservation details</a>`
    : "";
}

function websiteLine(item) {
  const safeSite = safeUrl(item.website);
  return safeSite
    ? `<a href="${esc(safeSite)}" target="_blank" rel="noopener noreferrer" class="text-sm text-slate-500 underline decoration-slate-300 underline-offset-2 hover:text-slate-800 mt-1 inline-block">Website</a>`
    : "";
}

// A broken/unreachable image just removes itself rather than showing the
// browser's broken-image icon.
function thumbnail(item) {
  const safeImg = safeUrl(item.imageUrl);
  return safeImg
    ? `<img src="${esc(safeImg)}" alt="" onerror="this.remove()" class="w-14 h-14 rounded-lg object-cover border border-slate-200 shrink-0" />`
    : "";
}

function attendeesLine(item) {
  const attendees = item.attendees || [];
  return attendees.length
    ? `<div class="flex items-center gap-1 mt-2">${attendees.map(personAvatar).join("")}</div>`
    : "";
}

function bookedIndicator(item) {
  const booked = !!item.booked;
  return `
    <button data-toggle-booked="${item.id}" data-current="${booked}"
      class="text-xs ${booked ? "text-emerald-700" : "text-slate-400"} hover:underline">
      ${booked ? "Booked" : "Idea"}
    </button>`;
}

// The per-person breakdown is always derived from the stored total (which is
// the canonical value everywhere else in the app) divided by however many
// people are currently attending -- shown whenever there's more than one, so
// it's useful even for costs that were entered as a total, not per-person.
function perPersonNote(item) {
  const count = (item.attendees || []).length;
  if (count < 2) return "";
  const each = (Number(item.cost) || 0) / count;
  return `<div class="text-xs text-slate-400">(pp. ${money(each)})</div>`;
}

function mapsLink(item) {
  const url = googleMapsUrl(item);
  return url
    ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer" title="Open in Google Maps" class="text-slate-400 hover:text-slate-700">${MAP_PIN_ICON}</a>`
    : "";
}

function actionsLine(item) {
  return `
    <div class="flex gap-2 mt-1">
      <button data-edit-id="${item.id}" class="text-xs text-slate-400 hover:text-slate-700">Edit</button>
      <button data-delete-id="${item.id}" class="text-xs text-slate-400 hover:text-red-600">Delete</button>
    </div>`;
}

// ---------- row dispatch ----------

// Same city on both ends (or missing one side) reads as a local hop, not a
// trip between cities -- only a real from/to mismatch gets the bold
// "we're relocating" treatment.
function isCityChange(item) {
  return !!(
    item.from &&
    item.to &&
    item.from.trim().toLowerCase() !== item.to.trim().toLowerCase()
  );
}

function itemRow(item) {
  if (item.category !== "travel") return standardRow(item);
  return isCityChange(item) ? transitionRow(item) : journeyRow(item);
}

// Shared by journeyRow and transitionRow: the mode icon, a compact
// "time period · departure time" label, and the arrival badge/tag used when
// the leg lands on (or names) a different date/time than it departs.
function travelMeta(item) {
  const cat = CATEGORIES.travel;
  const icon = TRAVEL_MODE_ICONS[item.mode] || cat.emoji;
  const depTime = formatTime(item.departureTime);
  const arrTime = formatTime(item.arrivalTime);
  const arrivesLater = !!(item.arrivalDate && item.arrivalDate !== item.date);
  const timeLabel = [item.timePeriod, depTime].filter(Boolean).join(" · ");

  const arrivalBadge = arrivesLater
    ? `<div class="inline-flex items-center gap-1 mt-1.5 text-xs text-sky-700 bg-sky-50 border border-sky-200 rounded px-2 py-0.5">Arrives ${esc(
        formatDateShort(item.arrivalDate),
      )}${arrTime ? " · " + esc(arrTime) : ""}</div>`
    : arrTime
      ? `<div class="text-xs text-slate-400 mt-1">Arrives ${esc(arrTime)}</div>`
      : "";

  return { icon, timeLabel, arrivalBadge };
}

function standardRow(item) {
  const cat = CATEGORIES[item.category] || CATEGORIES.other;

  const metaParts = [
    `<span class="${cat.text} font-medium">${cat.label}</span>`,
  ];
  if (item.location) metaParts.push(esc(item.location));

  return `
    <div class="flex items-start gap-4 py-4 border-l-2 ${cat.border} pl-4">
      <div class="w-20 shrink-0 pt-0.5">
        <span class="text-[11px] font-medium uppercase tracking-wide text-slate-400">${esc(item.timePeriod || "")}</span>
        ${item.time ? `<div class="text-xs text-slate-500 mt-0.5 tabular-nums">${esc(formatTime(item.time))}</div>` : ""}
      </div>
      <div class="flex-1 min-w-0">
        <div class="flex items-start justify-between gap-3">
          <div class="min-w-0">
            <div class="font-medium text-slate-900">${esc(item.name)}</div>
            <div class="text-sm text-slate-500 mt-0.5 flex flex-wrap gap-x-2 gap-y-0.5">
              ${metaParts.map((p, i) => (i === 0 ? p : `<span class="text-slate-300">·</span> ${p}`)).join(" ")}
            </div>
          </div>
          ${thumbnail(item)}
        </div>
        ${notesLine(item)}
        ${linkLine(item)}
        ${websiteLine(item)}
        ${attendeesLine(item)}
      </div>
      <div class="flex flex-col items-end gap-1 shrink-0 text-right">
        ${mapsLink(item)}
        <div class="font-medium text-slate-900 tabular-nums">${money(item.cost)}</div>
        ${perPersonNote(item)}
        ${bookedIndicator(item)}
        ${actionsLine(item)}
      </div>
    </div>`;
}

// Travel's distinct "journey" treatment for a local hop (no city change --
// same place on both ends, or one side left blank): mode icon on the left
// instead of a plain time-of-day label, the From -> To spelled out, and --
// when the arrival lands on a different day than departure -- a small badge
// naming that day, standing in for a full cross-day connector line.
function journeyRow(item) {
  const cat = CATEGORIES.travel;
  const { icon, timeLabel, arrivalBadge } = travelMeta(item);

  const routeLine =
    item.from || item.to
      ? `<div class="text-sm text-slate-700 mt-0.5">${esc(item.from || "?")} <span class="text-slate-300">→</span> ${esc(item.to || "?")}</div>`
      : "";

  return `
    <div class="flex items-start gap-4 py-4 border-l-2 ${cat.border} pl-4 bg-sky-50/40">
      <div class="w-20 shrink-0 pt-0.5 text-center">
        <div class="text-xl leading-none">${icon}</div>
        <div class="text-[10px] font-medium uppercase tracking-wide text-slate-400 mt-1">${esc(timeLabel)}</div>
      </div>
      <div class="flex-1 min-w-0">
        <div class="flex items-start justify-between gap-3">
          <div class="min-w-0">
            <div class="font-medium text-slate-900">${esc(item.name)}</div>
            ${routeLine}
            ${arrivalBadge}
          </div>
          ${thumbnail(item)}
        </div>
        ${notesLine(item)}
        ${linkLine(item)}
        ${websiteLine(item)}
        ${attendeesLine(item)}
      </div>
      <div class="flex flex-col items-end gap-1 shrink-0 text-right">
        ${mapsLink(item)}
        <div class="font-medium text-slate-900 tabular-nums">${money(item.cost)}</div>
        ${perPersonNote(item)}
        ${bookedIndicator(item)}
        ${actionsLine(item)}
      </div>
    </div>`;
}

// The big one: a real move between cities. This deliberately does NOT look
// like a normal agenda row -- a rounded, dashed-border "ticket" card with the
// route as the headline, so it reads as "we are relocating today," not
// "here's one more thing on the list."
function transitionRow(item) {
  const { icon, timeLabel, arrivalBadge } = travelMeta(item);

  return `
    <div class="my-3 rounded-xl border-2 border-dashed border-sky-300 bg-sky-50 px-5 py-4">
      <div class="flex items-start gap-3">
        <span class="text-3xl leading-none shrink-0">${icon}</span>
        <div class="flex-1 min-w-0">
          <div class="text-xs uppercase tracking-wide text-sky-600 font-semibold">Travel day${
            timeLabel ? " · " + esc(timeLabel) : ""
          }</div>
          <div class="text-lg font-semibold text-slate-900 mt-0.5 flex items-center gap-2 flex-wrap">
            ${esc(item.from)} <span class="text-sky-400">→</span> ${esc(item.to)}
          </div>
          <div class="text-sm text-slate-500 mt-0.5">${esc(item.name)}</div>
          ${arrivalBadge}
          ${notesLine(item)}
          ${linkLine(item)}
          ${websiteLine(item)}
          ${attendeesLine(item)}
        </div>
        ${thumbnail(item)}
        <div class="flex flex-col items-end gap-1 shrink-0 text-right">
          ${mapsLink(item)}
          <div class="font-medium text-slate-900 tabular-nums">${money(item.cost)}</div>
          ${bookedIndicator(item)}
          ${actionsLine(item)}
        </div>
      </div>
    </div>`;
}
