# Signpost

**A stateless capability resolver for WebMCP.**

Signpost lets a generic browser agent discover **where a capability can be performed** without taking ownership of the agent's objective, decomposition, or sequence.

The agent decides what it needs and what to do next. When it needs a capability, it calls one resolver:

```text
resolve_surface({ capability })
```

Signpost returns matching provider surfaces. It holds no journey state, session, route, cursor, history, or server-side plan.

The reference implementation demonstrates this across three independent WebMCP providers, including consequential actions protected at each provider's own execution boundary. The home page has an agent panel built in, so a visitor can run one compound request across all three without bringing an agent.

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

**Without an agent.** Press **Ask the signpost**. The panel takes the compound request, asks Signpost for one capability at a time, opens each site it names in a frame, and uses that site's own tools. Two of the sites ask for your OK on their own page.

**With your own agent.** Use a browser whose agent supports WebMCP and give it the request below.

### What is real in the panel

| Part | What runs |
|---|---|
| Resolver, sites, tools, approval, execution gate, evidence | The same code a visiting agent uses |
| Transport, in a browser with WebMCP | Native cross-origin tool use: `allow="tools"` on the frame, `exposedTo` at the provider, `getTools({ fromOrigins })` and `executeTool` in the panel |
| Transport, anywhere else | A postMessage stand-in. It is **not** WebMCP, and the panel labels it `stand-in` |
| Choosing the steps, with a live model | `agent.js`, a model-neutral loop, asking `api/agent.mjs` for one step at a time |
| Choosing the steps, with no model | `scripted.js`, for the one demo request. The steps are fixed; every call and result is live |

### The live model

It is off until it is switched on, and the script runs instead.

1. In Vercel, open **AI Gateway > Budgets > Projects** and add a budget for the Signpost project. This is the cap.
2. On that project, add the environment variable `AGENT_LIVE` with the value `on` for Production, then redeploy.

| Variable | Meaning |
|---|---|
| `AGENT_LIVE` | `on` turns the live model on. Anything else is off |
| `AGENT_MODEL` | an AI Gateway model id. Default `anthropic/claude-haiku-5.5` |
| `AI_GATEWAY_API_KEY` | only off Vercel. On Vercel the project's own identity is used, so there is no key to keep |

When the budget is spent the gateway refuses, and the panel says so and goes back to the script. The budget is checked before each step, so the step that crosses it can finish. `api/agent.mjs` also limits request size, answer length and steps per visitor. The per-visitor count is held in memory, so treat it as a brake and the budget as the cap.

The panel shows each site's own evidence beside the agent's steps. That evidence is display only and never reaches the agent.

A site can be framed by Signpost only: `reference-providers/vercel.json` sets `frame-ancestors`, `kit/stand-in.js` answers only origins in `kit/consumers.js`, and the approval panel refuses to take an OK while framed by any other site where the browser reports who is framing it.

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
| `panel.js` | the built-in agent panel: frames, steps, approvals waiting, provider evidence |
| `agent.js` | the agent loop: owns the objective and sequence, knows no provider and no model |
| `agent-prompt.mjs` | what the agent is told, shared by the page and the endpoint |
| `live.js` + `api/agent.mjs` | the live model: the page's half, and a narrow endpoint in front of AI Gateway |
| `scripted.js` | the demo request and a scripted stand-in for the model |
| `webmcp.js` | the one place Signpost touches WebMCP, and the consumer half of the stand-in |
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
| `test-agent.mjs` | agent loop, both transports and the live endpoint, against mocks |
| `reference-providers/` | reference providers, shared kit, vendored dependency, and tests |

The root shell and each reference provider are deployed separately at their respective origins.

## Provenance

`@zioladev/execution-control@0.1.0`, published August 12, 2026, is prior work and is explicitly disclosed as such.

Challenge-period work includes Signpost, the three submitted reference providers, exact-term authority integration, trusted-activation handling, await/resume and single-use authorization, material-term revalidation, execution evidence, and the multi-provider demonstration.

No earlier provider or consumer system is part of the submitted runtime.
