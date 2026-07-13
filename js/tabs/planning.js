// Planning panel: a holding area for options you're still weighing (hotels,
// activities, restaurants...) before they're real. Items here are just normal
// items with `inPlanning: true` -- reusing the same schema/CRUD as everything
// else -- so "promoting" one is just flipping that flag back off, not copying
// data between two different systems. Itinerary/Map/Payback all exclude
// anything with inPlanning set, so nothing here counts as committed yet.

function renderPlanning() {
  if (!els.planning) return;

  const ideas = state.items.filter((i) => i.inPlanning);

  if (!ideas.length) {
    els.planning.innerHTML = `
      <div class="text-center py-20 text-slate-400">
        <p class="text-sm">
          No ideas yet. Tap the + button and choose "Add Planning Idea" to start comparing hotels, activities, or
          restaurants before they're locked into the itinerary.
        </p>
      </div>`;
    return;
  }

  const byCategory = {};
  ideas.forEach((idea) => {
    // CATEGORY_ORDER.includes(...) (an explicit allowlist), not CATEGORIES[...]
    // (a bracket lookup) -- CATEGORIES is a plain object, so a category value
    // matching an inherited Object.prototype key (e.g. "constructor") would
    // make a bracket lookup truthy and pass validation it shouldn't,
    // silently orphaning the idea into a group nothing renders.
    const key = CATEGORY_ORDER.includes(idea.category) ? idea.category : "other";
    (byCategory[key] = byCategory[key] || []).push(idea);
  });

  const groups = CATEGORY_ORDER.filter((cat) => byCategory[cat])
    .map((cat) => {
      const group = byCategory[cat].slice().sort((a, b) => (Number(a.cost) || 0) - (Number(b.cost) || 0));
      return `
        <div class="mb-8">
          <h2 class="text-sm font-semibold uppercase tracking-wide text-slate-400 mb-3">${esc(CATEGORIES[cat].label)} options</h2>
          <div class="space-y-3">${group.map(ideaCard).join("")}</div>
        </div>`;
    })
    .join("");

  els.planning.innerHTML = `
    <div class="text-xs text-slate-400 mb-6">
      Compare options here -- nothing on this tab counts toward the itinerary, map, or budget until you promote it.
    </div>
    ${groups}`;
}

function ideaCard(item) {
  return `
    <div class="border border-slate-200 rounded-xl p-4">
      <div class="flex items-start justify-between gap-3">
        <div class="min-w-0">
          <div class="font-medium text-slate-900">${esc(item.name)}</div>
          ${item.location ? `<div class="text-sm text-slate-500 mt-0.5">${esc(item.location)}</div>` : ""}
        </div>
        ${thumbnail(item)}
      </div>
      ${notesLine(item)}
      ${linkLine(item)}
      ${websiteLine(item)}
      ${attendeesLine(item)}
      <div class="flex items-center justify-between mt-3 pt-3 border-t border-slate-100 flex-wrap gap-2">
        <div>
          <div class="font-semibold text-slate-900 tabular-nums">${money(item.cost)}</div>
          ${perPersonNote(item)}
        </div>
        <div class="flex gap-3 items-center">
          ${mapsLink(item)}
          <button data-edit-id="${item.id}" class="text-xs text-slate-400 hover:text-slate-700">Edit</button>
          <button data-delete-id="${item.id}" class="text-xs text-slate-400 hover:text-red-600">Delete</button>
          <button data-promote-id="${item.id}" class="text-xs font-medium px-3 py-1.5 rounded-lg bg-slate-900 text-white hover:bg-slate-700">
            Make this the plan
          </button>
        </div>
      </div>
    </div>`;
}
