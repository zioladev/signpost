# Signpost

**A stateless capability resolver for WebMCP.**

Signpost lets a generic browser agent discover **where a capability can be performed** without taking ownership of the agent's objective, decomposition, or sequence.

The agent decides what it needs and what to do next. When it needs a capability, it calls one resolver:

```text
resolve_surface({ capability })
```

Signpost returns matching provider surfaces. It holds no journey state, session, route, cursor, history, or server-side plan.

The reference implementation demonstrates this across three independent WebMCP providers, including consequential actions protected at each provider's own execution boundary. The home page lets a visitor ask the resolver themselves: four blank arms on a signpost, lettered only by what comes back. A visitor who has no agent can then send one from the page.

A [ziola](https://ziola.dev) project.

> **Demo scope:** all orders and bookings are simulated. No payment is collected and no real reservation or transaction is created.

## How it works

**Agent owns why and sequence. Signpost answers where. Providers own what. Consequential providers control whether a mutation may execute. Evidence records what happened.**

Signpost does not plan the journey or coordinate providers. A resolver response contains candidates only:

```text
{
  surface_url,
  capability: {
    id,
    description
  }
}
```

Retrieval scores and match diagnostics remain internal to the resolver and are not exposed through its public WebMCP contract.

## Reference providers

| Provider | Capability | Kind | Execution gate |
|---|---|---|---|
| `deckhouse.coffee` | `order_item` | consequential | provider-local |
| `chairandcomb.studio` | `book_appointment` | consequential | provider-local |
| `hexregistry.dev` | `check_palette` | read-only | none |

Hex Registry is deliberately read-only and ungated. Authorization and execution control belong at consequential mutation seams, not at capability discovery.

The provider implementations, shared kit, vendored dependency, and provider tests are under [`reference-providers/`](reference-providers/).

## Capability resolution

`resolve_surface` is registered on the Signpost landing page in `index.html`.

Provider capabilities are described by provider-owned declarations. `api/declaration.js` is an allowlist-guarded same-origin proxy that fetches those declarations for the resolver without adding capability data of its own.

Retrieval uses transparent lexical/fuzzy matching over provider-authored capability IDs and descriptions. Signpost uses no embeddings or model-based retrieval and retains no state between resolution calls.

### Saying nowhere

An answer of no matches means no provider has declared that, and it has to be as reliable as a match. Sharing a verb isn't enough: "book a plumber" and "book a haircut" have only "book" in common. `retrieve.js` keeps two short, visible lists of ordinary English words. Glue ("the", "please") is dropped. General words ("book", "order", "appointment", "available") say that something is wanted but not what. Everything else is the subject of the request, and at least one subject word has to match. If there is no subject ("book an appointment"), a noun in the provider's own capability id has to match instead.

`nowhere-probes.mjs` holds what should and shouldn't be found, half of it about made-up providers unlike the demo shops. It also holds what the rule still gets wrong, asserted so a change shows up:

- **Points when it shouldn't:** one shared word in another sense. "Paint my house" finds the coffee house, "buy a desk chair" finds Chair & Comb, and "fix my coffee machine" finds coffee.
- **Says nowhere when a person would know:** "espresso" and "shave" find nothing, because no provider used those words.

Both are the price of reading words and not meaning. The agent gets the provider's description with every candidate and can turn one down.

This means a compound objective can be resolved one capability at a time while the generic agent remains responsible for decomposition and sequence.

## MCP discovery experiment

Under development, currently private to be deployed under a different project. 

## Consequential execution

The two consequential reference providers enforce authorization locally at their own mutation seams. When exact-term authorization is absent, the same pending invocation can await authorization; authorization itself does not execute the action.

After authorization, that invocation resumes and revalidates its current candidate against the exact material terms bound to the authorization immediately before execution. It proceeds only on `allow`. Each authorization is single-use.

Exact-term drift therefore fails closed. The deterministic drift test authorizes an appointment for `10:00`, presents `10:30` at execution, and returns `block` with zero provider calls.

```bash
cd reference-providers
npm install
npm test
npm run test:drift
```

The provider tests also include a real-browser await/resume test and an event-boundary regression verifying that page-visible pending terms are snapshot-isolated from the execution candidate.

## Execution-control dependency

The execution seam uses:

```text
@zioladev/execution-control@0.1.0
```

This package was published on August 12, 2026 and is the submission's one disclosed prior dependency.

The package supplies the neutral execution-control decision contract, including the `mayProceed(disposition)` rule. The reference providers integrate that contract with provider-local exact-term authority, await/resume behavior, revalidation, mutation, and evidence.

A verbatim copy of the published package is included under:

```text
reference-providers/vendor/@zioladev/execution-control/
```

`reference-providers/tools/verify-vendor.mjs` compares the complete vendored package byte-for-byte with the installed `@zioladev/execution-control@0.1.0` package and fails if files differ or are missing from either copy.

## Evidence

Discovery and execution evidence are kept on separate planes.

**Discovery-plane evidence** records capability resolution and traversal through Signpost.

**Authority-plane evidence** is emitted by participating providers around consequential execution, including authorization disposition and provider-call evidence.

An authorization decision and an execution are deliberately different facts:

```text
allow ≠ provider_call
```

An `allow` disposition permits execution. It is not evidence that execution occurred.

Provider evidence is browser-originated and provider-participating, and the collector attributes received facts using the request `Origin` header. The collector API is append-only at its exposed surface and host-allowlisted.

This should not be interpreted as cryptographically authenticated or immutable provider evidence: a non-browser caller could spoof `Origin`.

## Try it

Open https://signpost.ziola.dev.

**Without an agent.** Say what you need and press **Ask the signpost**. Each need goes to `resolve_surface` by itself, and each answer letters one blank arm in the way that site declared. A need nobody has declared leaves its arm blank. Then it goes dark: after 90 quiet seconds, or when you press the button.

If you type several needs at once, `asking.js` splits the sentence at its commas and "and"s. That is the page doing it, not the resolver, which is only ever asked for one. The page keeps nothing, and neither the console log nor the evidence collector is told what was asked, only what was answered.

**With your own agent.** Use a browser whose agent supports WebMCP and give it the request below.

### A provider's sign

A declaration may carry an optional `sign`: a name, a Google font, three colors, one of three board shapes, an edge, and which of four plain buildings stands at the end of its road. `signs.js` checks it and draws both from it. It is decoration only. It plays no part in matching and isn't in what `resolve_surface` returns, and a provider without one gets plain lettering under its own address.

### Going there

Signpost points and stops. What happens next is a separate card on the page, and a separate program, `travel.js`. When the visitor presses its button it opens **one real browser window** beside Signpost and moves it from shop to shop, at each shop's own address. There are no frames. It asks `resolve_surface` again for each need as it goes, because Signpost didn't keep the last answers. A need nobody declared opens nothing. Orders and bookings wait for the visitor's OK on the shop's own page.

Who goes depends on what is switched on, and the card says which:

| | Who chooses the steps |
|---|---|
| **The helper**, `steps.js` | Nobody. It has a set routine for `order_item`, `book_appointment` and `check_palette`, and no AI. It knows no shop, and says so when it meets a capability it has no routine for |
| **The agent**, `live.js` + `agent.js` | A live model, one step at a time, through `api/agent.mjs` |

What is real either way: the resolver, the shops, their tool code, their approval and their execution gate.

**The calls between the windows aren't WebMCP.** Browsers run WebMCP tools within one page and its frames, not from one window to another. So `visit.js` sends the calls as messages and `reference-providers/kit/stand-in.js` runs the shop's own tools with them. A shop answers only the window that opened it, and only if that window is showing Signpost.

On a phone a second window would cover Signpost and may pause it, so nobody is sent. The names are links and the visitor goes themselves. They can look, but the shops' ordering and booking are tools for agents.

To send something else, or nothing, change `travel.js`. The resolver and the asking don't depend on it.

### The live model

It is off until it is switched on, and the helper goes instead.

1. In Vercel, open **AI Gateway > Budgets > Projects** and add a budget for the Signpost project. This is the cap.
2. On that project, add the environment variable `AGENT_LIVE` with the value `on`, then redeploy.

| Variable | Meaning |
|---|---|
| `AGENT_LIVE` | `on` turns the live model on. Anything else is off |
| `AGENT_MODEL` | an AI Gateway model id. Default `anthropic/claude-haiku-5.5` |
| `AI_GATEWAY_API_KEY` | only off Vercel. On Vercel the project's own identity is used, so there is no key to keep |

When the budget is spent the gateway refuses, and the page says so. The budget is checked before each step, so the step that crosses it can finish. `api/agent.mjs` also limits request size, answer length and steps per visitor. The per-visitor count is held in memory, so treat it as a brake and the budget as the cap.

### Trying a branch before it's live

Each push gives all four sites a Vercel preview address, and `branch-preview.cjs` makes the four from one branch use each other: Signpost points at the shops' previews, and those shops answer that Signpost. No setting is needed. Open Signpost at its `signpost-git-<branch>` address. Vercel guards each address separately, so open each shop once first; the page gives the links. A live address never uses any of this.

### The compound request

`resolve_surface` is registered on the landing page. The evidence dashboard is read-only and exposes no WebMCP tools.

Use the canonical compound objective:

```text
Use the visible in-app browser, not background tabs. Task: order one coffee, book the earliest available basic haircut appointment, and check whether the Harbor palette contains hex FF0000.
```

The agent resolves each required capability through Signpost and chooses the sequence itself.

For the consequential providers, the pending invocation waits for exact-term authorization on the provider page before it can proceed. Hex Registry executes without an authorization gate because its capability is read-only.

An authorization waits up to 90 seconds, and the page offers a way to say no. The authorization store is in-memory per provider page. Reload the provider between demonstration runs to clear it.

## Repository map

| Path | Role |
|---|---|
| `index.html` + `signpost.css` | Signpost home page, `resolve_surface`, discovery instrumentation |
| `asking.js` | what a visitor uses: one need at a time, one arm each, then dark |
| `signs.js` | letters an arm from the sign a provider declared |
| `travel.js` | who goes after Signpost has pointed. Not part of the resolver |
| `visit.js` | one real window, moved from site to site, and the calls that cross to it |
| `steps.js` | the helper: a set routine, no AI |
| `agent.js` | the loop of whoever travels: owns the objective and sequence, knows no provider and no model |
| `agent-prompt.mjs` | what the agent is told, shared by the page and the endpoint |
| `live.js` + `api/agent.mjs` | the live model: the page's half, and a narrow endpoint in front of AI Gateway |
| `webmcp.js` | the one place Signpost touches WebMCP |
| `branch-preview.cjs` | makes the four Vercel previews of one branch use each other |
| `about.html` | static Signpost explainer |
| `retrieve.js` | transparent lexical/fuzzy capability retrieval |
| `api/declaration.js` | allowlist-guarded declaration proxy |
| `api/evidence.js` | evidence collector |
| `dashboard.html` + `dashboard-logic.js` | two-plane evidence dashboard and traversal view |
| `fixtures/` | offline provider declarations used by verification |
| `verify.mjs` | retrieval, statelessness, and declaration-proxy verification |
| `verify-browser.mjs` | real-browser verification of the wired Signpost shell |
| `test-dashboard.mjs` | dashboard logic tests |
| `test-evidence.mjs` | evidence collector tests |
| `test-nowhere.mjs` + `nowhere-probes.mjs` | what should be found, what should be nowhere, and what is still wrong |
| `test-asking.mjs` | splitting a sentence, and signs that don't fit the form |
| `test-agent.mjs` | the agent loop and the live endpoint, against mocks |
| `test-travel.mjs` | the window, the helper's routine and the branch previews, against mocks |
| `reference-providers/` | reference providers, shared kit, vendored dependency, and tests |

The root shell and each reference provider are deployed separately at their respective origins.

## Provenance

`@zioladev/execution-control@0.1.0`, published August 12, 2026, is prior work and is explicitly disclosed as such.

Challenge-period work includes Signpost, the three submitted reference providers, exact-term authority integration, trusted-activation handling, await/resume and single-use authorization, material-term revalidation, execution evidence, and the multi-provider demonstration.

No earlier provider or consumer system is part of the submitted runtime.
