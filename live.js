// live.js: plugs the endpoint in api/agent.mjs into agent.js as its model. Resolves to null
// where no live model is switched on, and the panel stays with the script.
export async function liveModel({ endpoint = '/api/agent', get = fetch } = {}) {
  try {
    const res = await get(endpoint);
    if (!res.ok || (await res.json()).live !== true) return null;
  } catch { return null; }

  return {
    label: 'A live model',
    note: 'Two shops will ask for your OK. What you type goes to the model, so nothing private.',
    create: () => async ({ transcript, tools, signal }) => {
      const res = await get(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ transcript: transcript.map(({ role, text, calls, name }) => ({ role, text, calls, name })), tools }),
        signal,
      }).catch((err) => { if (err.name === 'AbortError') throw err; return null; });
      const reply = res?.ok ? await res.json().catch(() => null) : null;
      if (!reply) {
        throw Object.assign(new Error(res?.status === 429
          ? 'That\'s a lot of runs in a short time, so the live model is resting. The scripted run still works.'
          : 'The live model has stopped for now. The scripted run still works.'), { unavailable: true });
      }
      return reply;
    },
  };
}
