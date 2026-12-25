// live.js: plugs the endpoint in api/agent.mjs into agent.js as its model. Resolves to null
// where no live model is switched on, and the helper in steps.js goes instead.
export async function liveModel({ endpoint = '/api/agent', get = fetch } = {}) {
  try {
    const res = await get(endpoint);
    if (!res.ok || (await res.json()).live !== true) return null;
  } catch { return null; }

  return {
    name: 'agent',
    about: 'An AI agent can go for you, in one window beside this one. It splits the request itself, asks Signpost for one thing at a time and chooses every step. Anything it wants to order or book waits for your OK on the shop\'s own page. What you typed goes to the model.',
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
          ? 'That\'s a lot of runs in a short time, so the agent is resting. The helper can still go.'
          : 'The agent has stopped for now. The helper can still go.'), { unavailable: true });
      }
      return reply;
    },
  };
}
