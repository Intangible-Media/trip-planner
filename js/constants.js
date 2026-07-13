// Shared lookup data used across the app (categories, time periods, travel modes).
// Category "accent" is used sparingly -- a thin left-border stripe and a small
// uppercase label, never a filled badge -- to keep the agenda view calm and legible.

// "bar" is a solid background color used by Payback's spending-by-category
// chart -- parallel to LODGING_BAR_COLORS' own "bar" field below, always the
// same hue family as this category's "text"/"border".
const CATEGORIES = {
  activity: { label: "Activity", emoji: "🎢", border: "border-l-indigo-400", text: "text-indigo-700", bar: "bg-indigo-500" },
  food:     { label: "Food",     emoji: "🍜", border: "border-l-amber-400", text: "text-amber-700", bar: "bg-amber-500" },
  travel:   { label: "Travel",   emoji: "🚄", border: "border-l-sky-400",   text: "text-sky-700", bar: "bg-sky-500" },
  lodging:  { label: "Lodging",  emoji: "🏨", border: "border-l-teal-400", text: "text-teal-700", bar: "bg-teal-500" },
  other:    { label: "Other",    emoji: "✨", border: "border-l-stone-400", text: "text-stone-600", bar: "bg-stone-400" },
};

const TIME_PERIODS = ["Morning", "Afternoon", "Evening", "Anytime"];

const TRAVEL_MODES = ["Bullet Train", "Flight", "Train", "Bus", "Car", "Other"];

const TRAVEL_MODE_ICONS = {
  "Bullet Train": "🚄",
  Flight: "✈️",
  Train: "🚆",
  Bus: "🚌",
  Car: "🚗",
  Other: "🧭",
};

// Hashed by location (not cycled by stay order) so two stays in the SAME
// city always share a color, and a genuinely new city always gets a
// different one -- the color is what tells you "we changed cities" apart
// from "we just switched hotels."
// "caret" is the CSS-triangle border-right color used by the hotel rail card's
// small pointer (see hotelRailCard() in js/tabs/itinerary.js) -- it always
// matches "bar" so the pointer reads as "this card belongs to that colored bar."
const LODGING_BAR_COLORS = [
  { bar: "bg-teal-500", text: "text-teal-700", chipBg: "bg-teal-50", chipBorder: "border-teal-200", caret: "border-r-teal-500" },
  { bar: "bg-sky-500", text: "text-sky-700", chipBg: "bg-sky-50", chipBorder: "border-sky-200", caret: "border-r-sky-500" },
  { bar: "bg-violet-500", text: "text-violet-700", chipBg: "bg-violet-50", chipBorder: "border-violet-200", caret: "border-r-violet-500" },
  { bar: "bg-amber-500", text: "text-amber-700", chipBg: "bg-amber-50", chipBorder: "border-amber-200", caret: "border-r-amber-500" },
  { bar: "bg-rose-500", text: "text-rose-700", chipBg: "bg-rose-50", chipBorder: "border-rose-200", caret: "border-r-rose-500" },
  { bar: "bg-emerald-500", text: "text-emerald-700", chipBg: "bg-emerald-50", chipBorder: "border-emerald-200", caret: "border-r-emerald-500" },
];

// Assigns colors by first-appearance order among this trip's actual lodging
// stays (sorted by check-in date), not by hashing -- a hash over only 6
// palette buckets easily collides for two unrelated cities (e.g. "Kyoto" and
// "Tokyo" landing on the same one), which would defeat the entire point.
// First-come assignment guarantees no collision as long as a trip visits 6 or
// fewer distinct cities, which covers virtually every real itinerary.
function colorForLocation(location) {
  const map = new Map();
  state.items
    .filter((i) => !i.inPlanning && i.category === "lodging" && i.date && i.checkoutDate && i.checkoutDate > i.date)
    .sort((a, b) => a.date.localeCompare(b.date))
    .forEach((stay) => {
      const key = (stay.location || "").trim().toLowerCase();
      if (!map.has(key)) map.set(key, LODGING_BAR_COLORS[map.size % LODGING_BAR_COLORS.length]);
    });

  return map.get((location || "").trim().toLowerCase()) || LODGING_BAR_COLORS[0];
}

const CATEGORY_ORDER = ["activity", "food", "travel", "lodging", "other"];

// Stable per-person color, chosen by hashing the person's id (not list position,
// so colors don't shift around as people are added/removed). Deeper, muted
// tones rather than bright saturated fills -- reads as a label, not a toy.
const PERSON_COLORS = [
  "bg-rose-800",
  "bg-amber-800",
  "bg-emerald-800",
  "bg-sky-800",
  "bg-violet-800",
  "bg-fuchsia-900",
  "bg-teal-800",
  "bg-stone-700",
];

function colorForPerson(id) {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  return PERSON_COLORS[hash % PERSON_COLORS.length];
}
