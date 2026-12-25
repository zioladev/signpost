// providers/booking/calendar.js: which chairs are open. A demo rule, not a real diary:
// the same four slots every day, minus the ones that have already passed today.
//
// Both 10:00 and 10:30 are offered, so the drift case uses two real, bookable slots.
export const SLOTS = ['09:30', '10:00', '10:30', '11:00'];

const pad = (n) => String(n).padStart(2, '0');
const dayOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export function openTimes(date, now = new Date()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))) return [];
  const today = dayOf(now);
  if (date < today) return [];
  if (date > today) return [...SLOTS];
  const clock = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  return SLOTS.filter((t) => t > clock);
}

export function firstOpening(now = new Date()) {
  const today = dayOf(now);
  if (openTimes(today, now).length) return today;
  return dayOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1));
}
