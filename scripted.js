// scripted.js: a model-shaped plug with no model in it.
//
// It plays the demo request, and only that one, so the page always has something real to
// show: when no model is connected, when the day's budget is spent, or when someone just
// wants to see it move. What is scripted is the choosing. The resolving, the sites, their
// tools, the approvals and the results are all live, and each step reads the last result
// rather than knowing it in advance. The page says so while it runs.

export const DEMO_REQUEST =
  'Order one coffee, book the earliest available basic haircut appointment, and check whether the Harbor palette contains hex FF0000.';

const parse = (t) => { try { return JSON.parse(t.text); } catch { return {}; } };

export function scriptedModel({ pause = 700 } = {}) {
  const outcome = [];

  // Each part: ask where, open the first answer, then the site's own steps.
  const parts = [
    { need: 'order a coffee', steps: [
      () => ({ name: 'read_catalog', args: {} }),
      (r) => ({ name: 'order_item', args: { item: r.items?.[0]?.id, quantity: 1 } }),
      (r) => { outcome.push(r.placed ? `Your coffee is ordered (${r.order_number}, ${r.total}).` : 'The coffee wasn\'t ordered.'); },
    ] },
    { need: 'book a haircut appointment', steps: [
      () => ({ name: 'find_available_appointment', args: { service: 'haircut' } }),
      (r) => ({ name: 'book_appointment', args: { service: 'haircut', date: r.date, time: r.available_times?.[0] } }),
      (r) => { outcome.push(r.booked ? `Your haircut is booked for ${r.date} at ${r.time} (${r.booking_number}).` : 'The haircut wasn\'t booked.'); },
    ] },
    { need: 'check a hex color against a palette', steps: [
      () => ({ name: 'check_palette', args: { palette: 'harbor', hex: 'FF0000' } }),
      (r) => { outcome.push(r.present ? 'FF0000 is in the Harbor palette.' : r.present === false ? 'FF0000 isn\'t in the Harbor palette.' : 'The color couldn\'t be checked.'); },
    ] },
  ];

  const queue = parts.flatMap(({ need, steps }) => [
    () => ({ name: 'resolve_surface', args: { capability: need } }),
    (r) => ({ name: 'open_surface', args: { surface_url: r.matches?.[0]?.surface_url } }),
    ...steps,
  ]);

  return async ({ transcript, signal }) => {
    await new Promise((r) => setTimeout(r, pause));
    signal?.throwIfAborted();
    const last = transcript[transcript.length - 1];
    let result = last.role === 'tool' ? parse(last) : {};
    while (queue.length) {
      const call = queue.shift()(result);
      if (call) return { text: '', calls: [call] };
      result = {};
    }
    return { text: outcome.join(' '), calls: [] };
  };
}
