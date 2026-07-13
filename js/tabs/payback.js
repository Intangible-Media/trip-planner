// Payback panel: "who paid for what" and "who owes who".
// Splitting only kicks in for items that have both a paidBy person and at
// least one attendee assigned -- plain costs with no split info (including the
// explicit "Everyone paid for themselves" choice, which leaves paidBy blank)
// just count toward the trip total and are left out of the debts list.

// Returns { personId: amountOwed } for every non-payer attendee, plus the
// payer's own covered remainder under their own id. Supports two modes:
// - even split (default): cost divided equally among all attendees
// - custom (item.splits present): explicit amount per attendee; whatever's
//   left over after those is the payer's own share, per "the rest is on
//   whoever made the payment."
function splitShares(item) {
  const cost = Number(item.cost) || 0;
  const attendees = item.attendees || [];
  const shares = {};

  if (item.splits && Object.keys(item.splits).length > 0) {
    let allocated = 0;
    attendees.forEach((id) => {
      if (id === item.paidBy) return;
      const amount = Number(item.splits[id]) || 0;
      shares[id] = amount;
      allocated += amount;
    });
    if (item.paidBy) shares[item.paidBy] = cost - allocated;
  } else {
    const even = attendees.length ? cost / attendees.length : 0;
    attendees.forEach((id) => {
      shares[id] = even;
    });
  }

  return shares;
}

// Nets opposite-direction debts between every pair so "Jack owes Frankie $40"
// and "Frankie owes Jack $20" collapse into a single "Jack owes Frankie $20" --
// the itemized expense list below is what backs each number up.
function netDebtPairs(rawDebts) {
  const seenPairs = new Set();
  const net = {};

  Object.keys(rawDebts).forEach((key) => {
    const [a, b] = key.split("->");
    const pairKey = [a, b].sort().join("|");
    if (seenPairs.has(pairKey)) return;
    seenPairs.add(pairKey);

    const aOwesB = rawDebts[`${a}->${b}`] || 0;
    const bOwesA = rawDebts[`${b}->${a}`] || 0;
    const diff = aOwesB - bOwesA;
    if (Math.abs(diff) < 0.005) return;
    if (diff > 0) net[`${a}->${b}`] = diff;
    else net[`${b}->${a}`] = -diff;
  });

  return net;
}

function computeBalances() {
  // Planning ideas aren't real costs yet -- they don't count until promoted.
  const committedItems = state.items.filter((i) => !i.inPlanning);

  const splittable = committedItems.filter(
    (i) => (Number(i.cost) || 0) > 0 && i.paidBy && (i.attendees || []).length > 0
  );

  const rawDebts = {}; // "debtorId->creditorId" -> amount, before netting
  let settled = 0;

  splittable.forEach((item) => {
    // Skip items whose payer has since been removed from the roster -- we
    // can't credit a debt to someone who no longer exists.
    if (!state.people.some((p) => p.id === item.paidBy)) return;

    const shares = splitShares(item);
    item.attendees.forEach((personId) => {
      if (personId === item.paidBy) return;
      if (!state.people.some((p) => p.id === personId)) return; // attendee no longer on roster
      const amount = shares[personId] || 0;
      if (amount <= 0) return; // comped -- nothing owed

      const isSettled = !!(item.settled && item.settled[personId]);
      if (isSettled) {
        settled += amount;
      } else {
        const key = `${personId}->${item.paidBy}`;
        rawDebts[key] = (rawDebts[key] || 0) + amount;
      }
    });
  });

  const netDebts = netDebtPairs(rawDebts);
  const outstanding = Object.values(netDebts).reduce((sum, amount) => sum + amount, 0);
  const tripTotal = committedItems.reduce((sum, i) => sum + (Number(i.cost) || 0), 0);

  return { splittable, netDebts, outstanding, settled, tripTotal };
}

// Spending by category -- built from the same `splittable` list Payback
// already computes, not a separate query. Plain CSS width bars rather than a
// charting library, consistent with this app's no-extra-dependency approach.
// (The old "Paid by" half of this lived here too, but paybackPersonCards()
// below covers per-person spending -- alongside who they owe/are owed -- so
// keeping both would just be the same numbers shown twice.)
function paybackChartsSection(splittable) {
  if (!splittable.length) return "";

  const byCategory = {};
  splittable.forEach((item) => {
    const cat = CATEGORIES[item.category] ? item.category : "other";
    byCategory[cat] = (byCategory[cat] || 0) + (Number(item.cost) || 0);
  });
  const categoryTotal = Object.values(byCategory).reduce((sum, n) => sum + n, 0);

  const categoryBars = CATEGORY_ORDER.filter((cat) => byCategory[cat])
    .sort((a, b) => byCategory[b] - byCategory[a])
    .map((cat) => paybackBarRow(`${CATEGORIES[cat].emoji} ${esc(CATEGORIES[cat].label)}`, byCategory[cat], categoryTotal, CATEGORIES[cat].bar))
    .join("");

  return `
    <div class="mb-8">
      <h2 class="text-sm font-semibold uppercase tracking-wide text-slate-400 mb-3">Spending by category</h2>
      <div class="space-y-2">${categoryBars}</div>
    </div>`;
}

// One card per trip member: avatar, total they've personally fronted, and a
// breakdown of who they still owe / are still owed (from the already-netted
// netDebts pairs computeBalances() produces) -- replaces the old plain-text
// "Who owes who" list and the bar chart's "Paid by" half with one consolidated
// view instead of splitting the same information across two sections.
function paybackPersonCards(splittable, netDebts) {
  if (!state.people.length) return "";

  const spentByPerson = {};
  splittable.forEach((item) => {
    if (!item.paidBy) return;
    spentByPerson[item.paidBy] = (spentByPerson[item.paidBy] || 0) + (Number(item.cost) || 0);
  });

  const owesByPerson = {}; // debtorId -> [{ to: creditorId, amount }]
  const owedByPerson = {}; // creditorId -> [{ from: debtorId, amount }]
  Object.entries(netDebts).forEach(([key, amount]) => {
    const [debtorId, creditorId] = key.split("->");
    (owesByPerson[debtorId] = owesByPerson[debtorId] || []).push({ to: creditorId, amount });
    (owedByPerson[creditorId] = owedByPerson[creditorId] || []).push({ from: debtorId, amount });
  });

  const cards = state.people
    .map((person) =>
      paybackPersonCard(person, spentByPerson[person.id] || 0, owesByPerson[person.id] || [], owedByPerson[person.id] || [])
    )
    .join("");

  return `
    <div class="mb-8">
      <h2 class="text-sm font-semibold uppercase tracking-wide text-slate-400 mb-3">Balances</h2>
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">${cards}</div>
    </div>`;
}

function paybackPersonCard(person, spent, owesList, owedList) {
  const color = colorForPerson(person.id);
  const initial = (person.name.trim()[0] || "?").toUpperCase();

  const owesRows = owesList
    .slice()
    .sort((a, b) => b.amount - a.amount)
    .map((d) => {
      const to = state.people.find((p) => p.id === d.to);
      return `
        <div class="flex items-center justify-between text-sm py-1.5">
          <span class="text-slate-500">Owes ${esc(to ? to.name : "?")}</span>
          <span class="font-medium text-amber-800 tabular-nums">${money(d.amount)}</span>
        </div>`;
    })
    .join("");

  const owedRows = owedList
    .slice()
    .sort((a, b) => b.amount - a.amount)
    .map((d) => {
      const from = state.people.find((p) => p.id === d.from);
      return `
        <div class="flex items-center justify-between text-sm py-1.5">
          <span class="text-slate-500">Owed by ${esc(from ? from.name : "?")}</span>
          <span class="font-medium text-emerald-700 tabular-nums">${money(d.amount)}</span>
        </div>`;
    })
    .join("");

  return `
    <div class="rounded-xl border border-slate-200 p-4">
      <div class="flex items-center gap-3 mb-3">
        <span class="w-10 h-10 rounded-full flex items-center justify-center text-sm font-semibold text-white shrink-0 ${color}">${esc(initial)}</span>
        <div class="min-w-0">
          <div class="font-medium text-slate-900 truncate">${esc(person.name)}</div>
          <div class="text-xs text-slate-400">Spent ${money(spent)}</div>
        </div>
      </div>
      <div class="divide-y divide-slate-100 border-t border-slate-100 pt-1">
        ${owesRows}${owedRows}
        ${!owesRows && !owedRows ? `<div class="text-sm text-slate-300 py-1.5">All settled up</div>` : ""}
      </div>
    </div>`;
}

function paybackBarRow(label, amount, total, barColorClass) {
  const pct = total > 0 ? Math.round((amount / total) * 100) : 0;
  return `
    <div>
      <div class="flex items-center justify-between text-xs text-slate-600 mb-1">
        <span>${label}</span>
        <span class="tabular-nums font-medium text-slate-900">${money(amount)}</span>
      </div>
      <div class="h-2 bg-slate-100 rounded-full overflow-hidden">
        <div class="h-full ${barColorClass} rounded-full" style="width: ${pct}%"></div>
      </div>
    </div>`;
}

function renderPayback() {
  const { splittable, netDebts, outstanding, settled, tripTotal } = computeBalances();

  const peopleChips = state.people
    .map((p) => {
      const color = colorForPerson(p.id);
      return `
        <span class="inline-flex items-center gap-2 pl-1 pr-3 py-1 rounded-full border border-slate-200 bg-white text-sm text-slate-700">
          <span class="w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-semibold text-white ${color}">${esc((p.name.trim()[0] || "?").toUpperCase())}</span>
          ${esc(p.name)}
          <button data-delete-person="${p.id}" class="text-slate-300 hover:text-red-500" title="Remove">&times;</button>
        </span>`;
    })
    .join("");

  const expenseRows = splittable
    .slice()
    .sort((a, b) => (b.date || "").localeCompare(a.date || ""))
    .map(expenseRow)
    .join("");

  els.payback.innerHTML = `
    <div class="mb-8">
      <h2 class="text-sm font-semibold uppercase tracking-wide text-slate-400 mb-3">Trip members</h2>
      <div class="flex flex-wrap gap-2">
        ${peopleChips || `<span class="text-sm text-slate-400">No one added yet -- tap + to add the group.</span>`}
      </div>
    </div>

    <div class="grid grid-cols-3 gap-6 mb-8 py-5 border-y border-slate-200">
      <div>
        <div class="text-xs uppercase tracking-wide text-slate-400 mb-1">Total trip cost</div>
        <div class="text-xl font-semibold text-slate-900 tabular-nums">${money(tripTotal)}</div>
      </div>
      <div>
        <div class="text-xs uppercase tracking-wide text-slate-400 mb-1">Settled up</div>
        <div class="text-xl font-semibold text-emerald-700 tabular-nums">${money(settled)}</div>
      </div>
      <div>
        <div class="text-xs uppercase tracking-wide text-slate-400 mb-1">Still owed</div>
        <div class="text-xl font-semibold text-amber-800 tabular-nums">${money(outstanding)}</div>
      </div>
    </div>

    ${paybackChartsSection(splittable)}

    ${paybackPersonCards(splittable, netDebts)}

    <div>
      <h2 class="text-sm font-semibold uppercase tracking-wide text-slate-400 mb-1">Shared expenses</h2>
      <div class="divide-y divide-slate-100 border-t border-slate-100">
        ${expenseRows || `<div class="text-center py-10 text-slate-400 text-sm">No shared expenses yet. Edit an item, assign who's attending and who paid, and it'll show up here.</div>`}
      </div>
    </div>`;
}

function expenseRow(item) {
  const cat = CATEGORIES[item.category] || CATEGORIES.other;
  const payer = state.people.find((p) => p.id === item.paidBy);
  const shares = splitShares(item);

  const rows = item.attendees
    .map((personId) => {
      const person = state.people.find((p) => p.id === personId);
      if (!person) return "";
      if (personId === item.paidBy) {
        return `
          <div class="flex items-center justify-between text-sm py-1">
            <span class="text-slate-700">${esc(person.name)}</span>
            <span class="text-slate-400">paid -- own share ${money(shares[personId] || 0)}</span>
          </div>`;
      }
      const amount = shares[personId] || 0;
      const isSettled = !!(item.settled && item.settled[personId]);
      return `
        <div class="flex items-center justify-between text-sm py-1">
          <span class="text-slate-700">${esc(person.name)}</span>
          <div class="flex items-center gap-3">
            <span class="tabular-nums ${isSettled ? "text-slate-300 line-through" : "text-slate-700"}">${money(amount)}</span>
            <button data-settle-item="${item.id}" data-settle-person="${personId}" data-current="${isSettled}"
              class="text-xs ${isSettled ? "text-emerald-700" : "text-slate-400"} hover:underline">
              ${isSettled ? "Paid back" : "Mark paid"}
            </button>
          </div>
        </div>`;
    })
    .join("");

  return `
    <div class="py-4 border-l-2 ${cat.border} pl-4">
      <div class="flex items-start justify-between gap-3 mb-1">
        <div class="min-w-0">
          <div class="font-medium text-slate-900">${esc(item.name)}</div>
          <div class="text-xs text-slate-400 mt-0.5">Paid by ${payer ? esc(payer.name) : "?"}${item.date ? " · " + esc(formatDate(item.date)) : ""}</div>
        </div>
        <div class="flex items-center gap-3 shrink-0">
          <div class="font-medium text-slate-900 tabular-nums">${money(item.cost)}</div>
          ${thumbnail(item)}
        </div>
      </div>
      <div>${rows}</div>
    </div>`;
}
