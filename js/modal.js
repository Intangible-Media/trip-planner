// Add/Edit Item modal, Add Person modal, and the FAB dropdown that opens them.
// Both modals render into the shared #modal-root and share closeModal().

function openFabMenu() {
  const menu = document.getElementById("fab-menu");
  menu.classList.toggle("hidden");
}

function closeFabMenu() {
  document.getElementById("fab-menu").classList.add("hidden");
}

function closeModal() {
  state.editingId = null;
  els.modalRoot.innerHTML = "";
}

// ---------- item modal ----------

function openItemModal(id, opts = {}) {
  state.editingId = id;
  const item = id ? state.items.find((i) => i.id === id) : null;
  const defaultInPlanning = item ? !!item.inPlanning : !!opts.inPlanning;

  const categoryOptions = CATEGORY_ORDER.map(
    (key) => `<option value="${key}" ${item && item.category === key ? "selected" : ""}>${CATEGORIES[key].emoji} ${CATEGORIES[key].label}</option>`
  ).join("");

  const timeOptions = TIME_PERIODS.map(
    (t) => `<option value="${t}" ${item && item.timePeriod === t ? "selected" : ""}>${t}</option>`
  ).join("");

  const modeOptions = TRAVEL_MODES.map(
    (m) => `<option value="${m}" ${item && item.mode === m ? "selected" : ""}>${m}</option>`
  ).join("");

  const attendeeCheckboxes = state.people
    .map((p) => {
      const checked = item && (item.attendees || []).includes(p.id) ? "checked" : "";
      return `
        <label class="inline-flex items-center gap-1.5 border border-slate-200 rounded-full px-3 py-1 text-sm text-slate-700 has-[:checked]:border-slate-900 has-[:checked]:bg-slate-900 has-[:checked]:text-white">
          <input type="checkbox" name="attendee" value="${p.id}" ${checked} class="accent-slate-900" />
          ${esc(p.name)}
        </label>`;
    })
    .join("");

  const paidByOptions =
    `<option value="">Everyone paid for themselves</option>` +
    state.people
      .map((p) => `<option value="${p.id}" ${item && item.paidBy === p.id ? "selected" : ""}>${esc(p.name)}</option>`)
      .join("");

  // If the item was saved as a per-person price, show the per-person number
  // back (not the stored total) so re-editing doesn't require recalculating.
  const initialAttendeeCount = item && item.attendees ? item.attendees.length : 0;
  const costPrefill = !item
    ? 0
    : item.costIsPerPerson
    ? (Number(item.cost) || 0) / (initialAttendeeCount || 1)
    : Number(item.cost) || 0;

  els.modalRoot.innerHTML = `
    <div id="modal-backdrop" class="fixed inset-0 bg-black/40 flex items-end sm:items-center justify-center z-50 p-0 sm:p-4">
      <div class="bg-white w-full sm:max-w-lg sm:rounded-2xl rounded-t-2xl p-5 max-h-[90vh] overflow-y-auto">
        <div class="flex justify-between items-center mb-4">
          <h2 class="text-lg font-semibold text-slate-900">${item ? "Edit" : defaultInPlanning ? "Add planning idea" : "Add item"}</h2>
          <button data-close-modal class="text-slate-400 hover:text-slate-700 text-xl leading-none">&times;</button>
        </div>
        <form id="item-form" class="space-y-3">
          <div>
            <label class="text-sm text-slate-600">Name</label>
            <input name="name" required value="${item ? esc(item.name) : ""}" placeholder="e.g. Sumo Wrestling Show"
              class="w-full border border-slate-200 rounded-lg px-3 py-2 mt-1 text-sm focus:outline-none focus:ring-1 focus:ring-slate-400 focus:border-slate-400" />
          </div>

          <label class="flex items-start gap-2 text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
            <input type="checkbox" name="inPlanning" ${defaultInPlanning ? "checked" : ""} class="mt-0.5 accent-amber-700" />
            <span>This is just an option I'm considering -- keep it out of the itinerary, map, and budget until I promote it (in the Planning tab).</span>
          </label>

          <div class="grid grid-cols-2 gap-3">
            <div>
              <label class="text-sm text-slate-600">Category</label>
              <select name="category" class="w-full border border-slate-200 rounded-lg px-3 py-2 mt-1 text-sm focus:outline-none focus:ring-1 focus:ring-slate-400 focus:border-slate-400">${categoryOptions}</select>
            </div>
            <div>
              <label class="text-sm text-slate-600">Time of day</label>
              <select name="timePeriod" class="w-full border border-slate-200 rounded-lg px-3 py-2 mt-1 text-sm focus:outline-none focus:ring-1 focus:ring-slate-400 focus:border-slate-400">${timeOptions}</select>
            </div>
          </div>

          <div id="time-field" class="${item && item.category === "travel" ? "hidden" : ""}">
            <label class="text-sm text-slate-600">Specific time <span class="text-slate-400">(optional -- orders things within Morning/Afternoon/Evening, and flags clashes)</span></label>
            <input type="time" name="time" value="${item ? esc(item.time || "") : ""}"
              class="w-full sm:w-1/2 border border-slate-200 rounded-lg px-3 py-2 mt-1 text-sm focus:outline-none focus:ring-1 focus:ring-slate-400 focus:border-slate-400" />
          </div>

          <div class="grid grid-cols-2 gap-3">
            <div>
              <label class="text-sm text-slate-600">Date (blank = idea)</label>
              <input type="date" name="date" value="${item && item.date ? esc(item.date) : ""}"
                class="w-full border border-slate-200 rounded-lg px-3 py-2 mt-1 text-sm focus:outline-none focus:ring-1 focus:ring-slate-400 focus:border-slate-400" />
            </div>
            <div>
              <label class="text-sm text-slate-600">Cost (USD)</label>
              <input type="number" step="0.01" min="0" name="cost" value="${esc(costPrefill)}"
                class="w-full border border-slate-200 rounded-lg px-3 py-2 mt-1 text-sm focus:outline-none focus:ring-1 focus:ring-slate-400 focus:border-slate-400" />
              <label class="flex items-center gap-1.5 text-xs text-slate-500 mt-1.5">
                <input type="checkbox" name="costIsPerPerson" ${item && item.costIsPerPerson ? "checked" : ""} class="accent-slate-900" />
                Per person
              </label>
              <p id="cost-preview" class="text-xs text-slate-600 font-medium mt-0.5"></p>
            </div>
          </div>

          <div>
            <label class="text-sm text-slate-600">Location</label>
            <input name="location" value="${item ? esc(item.location || "") : ""}" placeholder="e.g. Shibuya, Ginza..."
              class="w-full border border-slate-200 rounded-lg px-3 py-2 mt-1 text-sm focus:outline-none focus:ring-1 focus:ring-slate-400 focus:border-slate-400" />
            <p class="text-xs text-slate-400 mt-1">Used to place a pin on the Map tab and link out to Google Maps.</p>
          </div>

          <div id="travel-fields" class="space-y-3 ${item && item.category === "travel" ? "" : "hidden"}">
            <div class="grid grid-cols-3 gap-3">
              <div>
                <label class="text-sm text-slate-600">Mode</label>
                <select name="mode" class="w-full border border-slate-200 rounded-lg px-3 py-2 mt-1 text-sm focus:outline-none focus:ring-1 focus:ring-slate-400 focus:border-slate-400">${modeOptions}</select>
              </div>
              <div>
                <label class="text-sm text-slate-600">From</label>
                <input name="from" value="${item ? esc(item.from || "") : ""}" class="w-full border border-slate-200 rounded-lg px-3 py-2 mt-1 text-sm focus:outline-none focus:ring-1 focus:ring-slate-400 focus:border-slate-400" />
              </div>
              <div>
                <label class="text-sm text-slate-600">To</label>
                <input name="to" value="${item ? esc(item.to || "") : ""}" class="w-full border border-slate-200 rounded-lg px-3 py-2 mt-1 text-sm focus:outline-none focus:ring-1 focus:ring-slate-400 focus:border-slate-400" />
              </div>
            </div>
            <div class="grid grid-cols-3 gap-3">
              <div>
                <label class="text-sm text-slate-600">Departure time</label>
                <input type="time" name="departureTime" value="${item ? esc(item.departureTime || "") : ""}"
                  class="w-full border border-slate-200 rounded-lg px-3 py-2 mt-1 text-sm focus:outline-none focus:ring-1 focus:ring-slate-400 focus:border-slate-400" />
              </div>
              <div>
                <label class="text-sm text-slate-600">Arrives on <span class="text-slate-400">(if later)</span></label>
                <input type="date" name="arrivalDate" value="${item && item.arrivalDate ? esc(item.arrivalDate) : ""}"
                  class="w-full border border-slate-200 rounded-lg px-3 py-2 mt-1 text-sm focus:outline-none focus:ring-1 focus:ring-slate-400 focus:border-slate-400" />
              </div>
              <div>
                <label class="text-sm text-slate-600">Arrival time</label>
                <input type="time" name="arrivalTime" value="${item ? esc(item.arrivalTime || "") : ""}"
                  class="w-full border border-slate-200 rounded-lg px-3 py-2 mt-1 text-sm focus:outline-none focus:ring-1 focus:ring-slate-400 focus:border-slate-400" />
              </div>
            </div>
          </div>

          <div id="lodging-fields" class="${item && item.category === "lodging" ? "" : "hidden"}">
            <label class="text-sm text-slate-600">Check-out date</label>
            <input type="date" name="checkoutDate" value="${item && item.checkoutDate ? esc(item.checkoutDate) : ""}"
              class="w-full sm:w-1/2 border border-slate-200 rounded-lg px-3 py-2 mt-1 text-sm focus:outline-none focus:ring-1 focus:ring-slate-400 focus:border-slate-400" />
            <p class="text-xs text-slate-400 mt-1">Shows a "staying here" note on every day of the stay in the Itinerary.</p>
          </div>

          <div class="border-t border-slate-100 pt-3">
            <label class="text-sm text-slate-600">Who's coming? <span class="text-slate-400">(splits the cost)</span></label>
            <div class="flex flex-wrap gap-2 mt-1">
              ${attendeeCheckboxes || `<p class="text-xs text-slate-400">No one added yet -- use the + button to add trip members first.</p>`}
            </div>
          </div>

          <div>
            <label class="text-sm text-slate-600">Who paid?</label>
            <select name="paidBy" class="w-full border border-slate-200 rounded-lg px-3 py-2 mt-1 text-sm focus:outline-none focus:ring-1 focus:ring-slate-400 focus:border-slate-400">${paidByOptions}</select>
          </div>

          <div id="split-section"></div>

          <div class="grid grid-cols-2 gap-3">
            <div>
              <label class="text-sm text-slate-600">Reservation / booking link</label>
              <input type="url" name="link" value="${item ? esc(item.link || "") : ""}" placeholder="https://..."
                class="w-full border border-slate-200 rounded-lg px-3 py-2 mt-1 text-sm focus:outline-none focus:ring-1 focus:ring-slate-400 focus:border-slate-400" />
            </div>
            <div>
              <label class="text-sm text-slate-600">Website</label>
              <input type="url" name="website" value="${item ? esc(item.website || "") : ""}" placeholder="https://..."
                class="w-full border border-slate-200 rounded-lg px-3 py-2 mt-1 text-sm focus:outline-none focus:ring-1 focus:ring-slate-400 focus:border-slate-400" />
            </div>
          </div>

          <div>
            <label class="text-sm text-slate-600">Photo URL <span class="text-slate-400">(a link to an image, e.g. from Google)</span></label>
            <input type="url" name="imageUrl" value="${item ? esc(item.imageUrl || "") : ""}" placeholder="https://..."
              class="w-full border border-slate-200 rounded-lg px-3 py-2 mt-1 text-sm focus:outline-none focus:ring-1 focus:ring-slate-400 focus:border-slate-400" />
            <img id="photo-preview" class="${item && item.imageUrl ? "" : "hidden"} mt-2 w-20 h-20 rounded-lg object-cover border border-slate-200"
              src="${item ? esc(item.imageUrl || "") : ""}" alt="" />
          </div>

          <div>
            <label class="text-sm text-slate-600">Notes</label>
            <textarea name="notes" rows="2" class="w-full border border-slate-200 rounded-lg px-3 py-2 mt-1 text-sm focus:outline-none focus:ring-1 focus:ring-slate-400 focus:border-slate-400">${item ? esc(item.notes || "") : ""}</textarea>
          </div>

          <label class="flex items-center gap-2 text-sm text-slate-600">
            <input type="checkbox" name="booked" ${item && item.booked ? "checked" : ""} class="rounded" />
            Booked / confirmed
          </label>

          <div class="flex justify-end gap-2 pt-2">
            <button type="button" data-close-modal class="px-4 py-2 rounded-lg text-slate-600 hover:bg-slate-100">Cancel</button>
            <button type="submit" class="px-4 py-2 rounded-lg bg-slate-900 text-white hover:bg-slate-700">${item ? "Save" : "Add"}</button>
          </div>
        </form>
      </div>
    </div>`;

  const form = document.getElementById("item-form");
  const categorySelect = form.elements["category"];
  const travelFields = document.getElementById("travel-fields");
  const lodgingFields = document.getElementById("lodging-fields");
  const timeField = document.getElementById("time-field");
  categorySelect.addEventListener("change", () => {
    travelFields.classList.toggle("hidden", categorySelect.value !== "travel");
    lodgingFields.classList.toggle("hidden", categorySelect.value !== "lodging");
    // Travel already has its own departure/arrival time inputs above.
    timeField.classList.toggle("hidden", categorySelect.value === "travel");
  });

  const photoPreview = document.getElementById("photo-preview");
  form.elements["imageUrl"].addEventListener("input", () => {
    const val = form.elements["imageUrl"].value.trim();
    photoPreview.src = val;
    photoPreview.classList.toggle("hidden", !val);
  });
  photoPreview.addEventListener("error", () => photoPreview.classList.add("hidden"));

  const splitSection = document.getElementById("split-section");
  const paidBySelect = form.elements["paidBy"];
  const costInput = form.elements["cost"];

  function checkedAttendees() {
    return Array.from(form.querySelectorAll('input[name="attendee"]:checked')).map((el) => el.value);
  }

  // Live "= $X total" / "= $X per person" caption so switching the checkbox
  // or the attendee list never leaves the user guessing what will be saved.
  const costIsPerPersonCheckbox = form.elements["costIsPerPerson"];
  const costPreviewEl = document.getElementById("cost-preview");

  function updateCostPreview() {
    const val = Number(costInput.value) || 0;
    const count = checkedAttendees().length || 1;
    if (costIsPerPersonCheckbox.checked) {
      costPreviewEl.textContent = `= ${money(val * count)} total for ${count} ${count === 1 ? "person" : "people"}`;
    } else if (count > 1) {
      costPreviewEl.textContent = `= ${money(val / count)} per person for ${count} people`;
    } else {
      costPreviewEl.textContent = "";
    }
  }

  costInput.addEventListener("input", updateCostPreview);

  // Toggling the checkbox re-interprets whatever number is already in the
  // box -- convert it so the actual total stays the same across the flip,
  // instead of silently multiplying/dividing it on save.
  costIsPerPersonCheckbox.addEventListener("change", () => {
    const count = checkedAttendees().length || 1;
    const current = Number(costInput.value) || 0;
    costInput.value = (costIsPerPersonCheckbox.checked ? current / count : current * count).toFixed(2);
    updateCostPreview();
  });

  form.querySelectorAll('input[name="attendee"]').forEach((cb) => cb.addEventListener("change", updateCostPreview));
  updateCostPreview();

  // The user's current mode/amounts persist across rebuilds (seeded from the
  // item being edited, if any) -- renderSplitSection reads the *live* DOM
  // before tearing it down, so toggling an attendee or the payer never resets
  // a "Custom amounts" choice back to even, or discards typed-in values.
  let currentSplitMode = item && item.splits && Object.keys(item.splits).length > 0 ? "custom" : "even";
  let currentSplitValues = item && item.splits ? { ...item.splits } : {};

  // Rebuilt whenever attendees or the payer change -- the set of "who else is
  // splitting this" determines which custom-amount inputs need to exist.
  function renderSplitSection() {
    const liveModeRadio = splitSection.querySelector('input[name="splitMode"]:checked');
    if (liveModeRadio) {
      currentSplitMode = liveModeRadio.value;
      splitSection.querySelectorAll("[data-split-person]").forEach((input) => {
        currentSplitValues[input.dataset.splitPerson] = input.value;
      });
    }

    const payerId = paidBySelect.value;
    const others = checkedAttendees().filter((id) => id !== payerId);

    if (!payerId || others.length === 0) {
      splitSection.innerHTML = "";
      return;
    }

    const hasCustom = currentSplitMode === "custom";
    const rows = others
      .map((id) => {
        const person = state.people.find((p) => p.id === id);
        if (!person) return "";
        const prefill = currentSplitValues[id] != null ? currentSplitValues[id] : "";
        return `
          <div class="flex items-center justify-between gap-3 py-1">
            <span class="text-sm text-slate-600">${esc(person.name)} owes</span>
            <input type="number" step="0.01" min="0" data-split-person="${id}" value="${esc(prefill)}" placeholder="even split"
              class="w-28 border border-slate-200 rounded-lg px-2 py-1 text-sm text-right focus:outline-none focus:ring-1 focus:ring-slate-400 focus:border-slate-400" />
          </div>`;
      })
      .join("");

    splitSection.innerHTML = `
      <div class="border-t border-slate-100 pt-3">
        <div class="flex gap-4 text-sm text-slate-600 mb-2">
          <label class="inline-flex items-center gap-1.5">
            <input type="radio" name="splitMode" value="even" ${hasCustom ? "" : "checked"} class="accent-slate-900" /> Split evenly
          </label>
          <label class="inline-flex items-center gap-1.5">
            <input type="radio" name="splitMode" value="custom" ${hasCustom ? "checked" : ""} class="accent-slate-900" /> Custom amounts
          </label>
        </div>
        <div data-custom-amounts class="${hasCustom ? "" : "hidden"} space-y-1">
          ${rows}
          <div class="text-xs text-slate-400 pt-1">Whatever's left over is <span id="split-remainder">$0</span> -- covered by whoever paid.</div>
        </div>
      </div>`;

    splitSection.querySelectorAll('input[name="splitMode"]').forEach((radio) =>
      radio.addEventListener("change", () => {
        const mode = splitSection.querySelector('input[name="splitMode"]:checked').value;
        splitSection.querySelector("[data-custom-amounts]").classList.toggle("hidden", mode !== "custom");
        updateRemainder();
      })
    );
    splitSection.querySelectorAll("[data-split-person]").forEach((input) => input.addEventListener("input", updateRemainder));
    updateRemainder();
  }

  function updateRemainder() {
    const remainderEl = document.getElementById("split-remainder");
    if (!remainderEl) return;
    const cost = Number(costInput.value) || 0;
    const allocated = Array.from(splitSection.querySelectorAll("[data-split-person]")).reduce(
      (sum, input) => sum + (Number(input.value) || 0),
      0
    );
    const remainder = cost - allocated;
    remainderEl.textContent = money(remainder);
    remainderEl.className = remainder < 0 ? "text-red-600 font-medium" : "";
  }

  form.querySelectorAll('input[name="attendee"]').forEach((cb) => cb.addEventListener("change", renderSplitSection));
  paidBySelect.addEventListener("change", renderSplitSection);
  costInput.addEventListener("input", updateRemainder);
  renderSplitSection();

  form.addEventListener("submit", handleItemFormSubmit);
}

async function handleItemFormSubmit(e) {
  e.preventDefault();
  const form = e.target;
  const submitBtn = form.querySelector('button[type="submit"]');
  const originalLabel = submitBtn.textContent;
  submitBtn.disabled = true;

  const data = {
    name: form.elements["name"].value.trim(),
    category: form.elements["category"].value,
    timePeriod: form.elements["timePeriod"].value,
    date: form.elements["date"].value || null,
    location: form.elements["location"].value.trim(),
    link: form.elements["link"].value.trim(),
    website: form.elements["website"].value.trim(),
    imageUrl: form.elements["imageUrl"].value.trim(),
    notes: form.elements["notes"].value.trim(),
    booked: form.elements["booked"].checked,
    inPlanning: form.elements["inPlanning"].checked,
    attendees: Array.from(form.querySelectorAll('input[name="attendee"]:checked')).map((el) => el.value),
    paidBy: form.elements["paidBy"].value || "",
    costIsPerPerson: form.elements["costIsPerPerson"].checked,
  };

  // Cost is always stored as the TOTAL (everything else in the app -- Payback,
  // budget totals -- assumes that) regardless of which way it was entered.
  const enteredCost = Number(form.elements["cost"].value) || 0;
  data.cost = data.costIsPerPerson ? enteredCost * (data.attendees.length || 1) : enteredCost;

  if (data.category === "travel") {
    data.mode = form.elements["mode"].value;
    data.from = form.elements["from"].value.trim();
    data.to = form.elements["to"].value.trim();
    data.departureTime = form.elements["departureTime"].value;
    data.arrivalDate = form.elements["arrivalDate"].value || null;
    data.arrivalTime = form.elements["arrivalTime"].value;
    if (state.editingId) data.time = firebase.firestore.FieldValue.delete();
  } else {
    data.time = form.elements["time"].value || null;
    if (state.editingId) {
      // Only valid on update() -- a brand new item simply omits these keys.
      data.mode = firebase.firestore.FieldValue.delete();
      data.from = firebase.firestore.FieldValue.delete();
      data.to = firebase.firestore.FieldValue.delete();
      data.departureTime = firebase.firestore.FieldValue.delete();
      data.arrivalDate = firebase.firestore.FieldValue.delete();
      data.arrivalTime = firebase.firestore.FieldValue.delete();
    }
  }

  if (data.category === "lodging") {
    data.checkoutDate = form.elements["checkoutDate"].value || null;
  } else if (state.editingId) {
    data.checkoutDate = firebase.firestore.FieldValue.delete();
  }

  if (!data.name) {
    submitBtn.disabled = false;
    return;
  }

  const existing = state.editingId ? state.items.find((i) => i.id === state.editingId) : null;

  if (existing) {
    // Clear stale settle-state for anyone removed from attendees -- otherwise
    // re-adding them later would show their fresh, unpaid share as already settled.
    const removedAttendees = (existing.attendees || []).filter((id) => !data.attendees.includes(id));
    removedAttendees.forEach((id) => {
      if (existing.settled && existing.settled[id] !== undefined) {
        data[`settled.${id}`] = firebase.firestore.FieldValue.delete();
      }
    });
  }

  const splitModeRadio = form.querySelector('input[name="splitMode"]:checked');
  if (splitModeRadio && splitModeRadio.value === "custom") {
    const splits = {};
    let allocated = 0;
    form.querySelectorAll("[data-split-person]").forEach((input) => {
      const amount = Number(input.value) || 0;
      splits[input.dataset.splitPerson] = amount;
      allocated += amount;
    });
    if (allocated > data.cost) {
      alert("The custom amounts add up to more than the total cost -- please fix them before saving.");
      submitBtn.disabled = false;
      return;
    }
    data.splits = splits;
  } else if (state.editingId && existing && existing.splits) {
    data.splits = firebase.firestore.FieldValue.delete();
  }

  const locationChanged = data.location !== (existing ? existing.location || "" : "");

  if (data.location && locationChanged) {
    submitBtn.textContent = "📍 Locating...";
    const coords = await Geocode.lookup(data.location);
    if (coords) {
      data.lat = coords.lat;
      data.lng = coords.lng;
    } else if (state.editingId) {
      data.lat = firebase.firestore.FieldValue.delete();
      data.lng = firebase.firestore.FieldValue.delete();
    }
    submitBtn.textContent = originalLabel;
  } else if (!data.location && state.editingId && existing && existing.location) {
    data.lat = firebase.firestore.FieldValue.delete();
    data.lng = firebase.firestore.FieldValue.delete();
  }

  const action = state.editingId ? Store.updateItem(state.editingId, data) : Store.addItem(data);

  action.then(closeModal).catch((err) => {
    alert("Couldn't save: " + err.message);
    submitBtn.disabled = false;
    submitBtn.textContent = originalLabel;
  });
}

// ---------- person modal ----------

function openPersonModal() {
  els.modalRoot.innerHTML = `
    <div id="modal-backdrop" class="fixed inset-0 bg-black/40 flex items-end sm:items-center justify-center z-50 p-0 sm:p-4">
      <div class="bg-white w-full sm:max-w-sm sm:rounded-2xl rounded-t-2xl p-5">
        <div class="flex justify-between items-center mb-4">
          <h2 class="text-lg font-semibold text-slate-900">Add a trip member</h2>
          <button data-close-modal class="text-slate-400 hover:text-slate-700 text-xl leading-none">&times;</button>
        </div>
        <form id="person-form" class="space-y-3">
          <div>
            <label class="text-sm text-slate-600">Name</label>
            <input name="name" required placeholder="e.g. Keiko" autofocus
              class="w-full border border-slate-200 rounded-lg px-3 py-2 mt-1 text-sm focus:outline-none focus:ring-1 focus:ring-slate-400 focus:border-slate-400" />
          </div>
          <div class="flex justify-end gap-2 pt-2">
            <button type="button" data-close-modal class="px-4 py-2 rounded-lg text-slate-600 hover:bg-slate-100">Cancel</button>
            <button type="submit" class="px-4 py-2 rounded-lg bg-slate-900 text-white hover:bg-slate-700">Add</button>
          </div>
        </form>
      </div>
    </div>`;

  document.getElementById("person-form").addEventListener("submit", handlePersonFormSubmit);
}

function handlePersonFormSubmit(e) {
  e.preventDefault();
  const form = e.target;
  const submitBtn = form.querySelector('button[type="submit"]');
  const name = form.elements["name"].value.trim();
  if (!name) return;

  submitBtn.disabled = true;
  Store.addPerson({ name })
    .then(closeModal)
    .catch((err) => {
      alert("Couldn't add: " + err.message);
      submitBtn.disabled = false;
    });
}
