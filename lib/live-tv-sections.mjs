// Presentation-only organization of the existing, authorized catalogue.
// No requests, stream resolution, or playback logic belong here.
const knownSports = [
  ["football", "Football", /^(football|soccer)$/i],
  ["tennis", "Tennis", /^tennis$/i],
  ["basketball", "Basketball", /^basketball$/i],
  ["american-football", "American Football", /^(american football|nfl)$/i],
  ["hockey", "Hockey", /^(hockey|ice hockey)$/i],
  ["baseball", "Baseball", /^baseball$/i],
  ["motor-sports", "Motor Sports", /^(motor sports|motorsports|motor racing)$/i],
  ["fighting", "Fight / UFC / Boxing", /^(fight|fight \/ ufc \/ boxing|ufc|boxing|mma|combat sports|fighting)$/i],
  ["rugby", "Rugby", /^rugby$/i],
  ["golf", "Golf", /^golf$/i],
];
const other = { id: "other", label: "Other Sports" };
const normalize = sport => String(sport || "").trim().replace(/^sports[_ -]+/i, "").replace(/[_-]+/g, " ").replace(/\s+/g, " ");
function sportFor(event) {
  const sport = normalize(event.sport);
  if (!sport || /^(sports?|other sports?|other)$/i.test(sport)) return other;
  const known = knownSports.find(([, , pattern]) => pattern.test(sport));
  if (known) return { id: known[0], label: known[1] };
  return { id: "catalog-" + encodeURIComponent(sport.toLowerCase()), label: sport };
}

export function organizeLiveTv(groups = []) {
  const cricketGroups = groups.filter(group => group.id !== "other" && group.events.length);
  const buckets = new Map();
  for (const event of groups.find(group => group.id === "other")?.events || []) {
    const category = sportFor(event);
    if (!buckets.has(category.id)) buckets.set(category.id, { ...category, events: [] });
    const bucket = buckets.get(category.id);
    if (!bucket.events.some(existing => existing.id === event.id)) bucket.events.push(event);
  }
  const order = id => {
    const idx = knownSports.findIndex(([key]) => key === id);
    return id === "other" ? 1000 : idx < 0 ? 100 : idx;
  };
  const sportGroups = [...buckets.values()].sort((a, b) => order(a.id) - order(b.id) || a.label.localeCompare(b.label));
  const sections = [
    ...cricketGroups.map(group => ({ ...group, sportId: "cricket" })),
    ...sportGroups.map(group => ({ id: "sport-" + group.id, sportId: group.id, title: group.label, events: group.events })),
  ];
  const tabs = [
    { id: "all", label: "All Sports" },
    ...(cricketGroups.length ? [{ id: "cricket", label: "Cricket" }] : []),
    ...sportGroups.map(({ id, label }) => ({ id, label })),
  ];
  return { sections, tabs };
}
