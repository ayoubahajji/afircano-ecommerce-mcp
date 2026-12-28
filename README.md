# AFIRCANO E-commerce MCP

**An open-source, MCP-first operating system for small e-commerce teams.** One agent makes decisions; deterministic code performs unit economics, evidence checks, research scheduling, creative planning, page construction and review gates. Built for cash-on-delivery (COD) sellers and adaptable to other markets.

The goal is to reduce repeated prompts and unnecessary browser interaction, not to promise a fixed token or monetary saving. No ad spend, store publishing, messages, purchasing or fulfillment are automatic.

## Architecture

```mermaid
flowchart TD
    A[Codex / MCP client] --> E[AFIRCANO Engine]
    E --> R[Research evidence and 8-gate QA]
    E --> P[Pricing and campaign economics]
    R --> O[Human approval and task queue]
    O --> L[Landing module]
    O --> V[Video module]
    L --> F[Optional Google Flow images]
    L --> Y[Optional YouCan connector]
    V --> G[Optional Google AI Studio voice]
    V --> C[Optional Cutline editor]
    Y --> Q[Human preview and publication approval]
    C --> Q
```

## Install the core MCP

Requirements: Node.js 22.13+ (Node 26 tested), npm, Python 3 (template builder), FFmpeg and FFprobe on PATH with the libwebp encoder (image optimization and tests). The core does **not** require Cutline, Google Flow, an API key, or a paid API account.

```sh
git clone https://github.com/ayoubahajji/afircano-ecommerce-mcp.git
cd afircano-ecommerce-mcp
npm install
npm test
npm run doctor
```

Edit policy.json and operating-policy.json to set your verified provider rates, costs, markets, acceptable weight, pricing bands, call-confirmation/fulfillment rules, country cities and test budget. Defaults are **synthetic examples**, not financial advice, actual supplier quotes, or live currency rates. Pricing assumes integer local currency units; the bundled landing template is French with COD wording. Adapt the template and copy for other languages and fulfillment methods.

Register with Codex CLI from the root of the clone (use absolute paths in other clients):

```sh
codex mcp add afircano_engine -- node "$(pwd)/server.cjs"
```

Or add to ~/.codex/config.toml (replace the absolute path and executable if needed):

```toml
[mcp_servers.afircano_engine]
command = "node"
args = ["/absolute/path/to/afircano-ecommerce-mcp/server.cjs"]
```

Restart Codex if needed, and ask it to call integrations, then pricing. Use the same local directory in the owner CLI. No network calls are needed for core pricing and QA. FFMPEG_PATH, FFPROBE_PATH, PYTHON, AFIRCANO_DB, AFIRCANO_ARTIFACTS, AFIRCANO_POLICY, AFIRCANO_OPERATIONS, AFIRCANO_TIMEZONE and AFIRCANO_BRAND can be set in the process environment or the MCP config. Keep the same policy/timezone across owner and MCP processes. The example four destination markets are not a guarantee of worldwide shipping or legal coverage; adjust both policy files consistently and test before using a new market.

### Mechanics

For quantity n, unit USD cost p, packed grams w, local currency per USD rate fx, freight per kg f:

- Landed offer cost = n × (p × fx + w/1000 × f).
- Cost per delivered-paid order = landed offer + service fee + CPD × fx.
- Target price = cost + target contribution in USD × fx, rounded up by the configured increment.
- Upfront stock + freight uses the shipment's individual piece count, not customer bundles.
- Actual contribution needs actual collected revenue and all costs, including failed shipping and refunds. Lead count and ad longevity are not proof of delivered sales.

Eight deterministic product gates evaluate pain, supplier identity, restrictions, demonstrability, pricing/sourcing, evidence freshness, local competition and upsell potential. An 8/8 result means **eligible for human review**, not verified demand or guaranteed success. Evidence is caller-attested; the engine does not independently verify market facts. Research stops on provider limits; no scraping evasion.

```sh
node owner.cjs list
node owner.cjs inspect CANDIDATE_UUID
node owner.cjs approve CANDIDATE_UUID REVISION "Reviewed actual evidence"
```

Approval requires an interactive terminal and a current eligible candidate. A new revision invalidates prior approval. Never ask an agent to impersonate the owner.

## 18 core tools

| Tool | Purpose |
|---|---|
| integrations | Compact provider and workflow routing |
| pricing | Deterministic offer costing |
| qa_check / submit_batch | Validate, deduplicate and save evidence |
| candidate / pipeline | Retrieve current decisions and state |
| research | Reserve and record research runs |
| creative_queue | Claim or finish approved creative tasks |
| landing_design | Four product-specific prompt briefs and price |
| landing_assets | Convert four distinct images to optimized WebP |
| landing_draft / landing_validate | Build the saved template and statically check price, checkout, CTA and schema |
| youcan_handoff | Hidden page payload, not sent or published |
| media_handoff | Flow image or capped video batch arguments |
| voice_batch | Two approved voice scripts using an optional Google Voice session |
| video_plan | Two distinct 9:16 edit plans for Cutline |
| campaign | Same-cohort performance and contribution |
| policy | Inspect current business assumptions |

### Optional integrations

**YouCan:** Connect an authorized Store Admin MCP account in your client separately. This repo has no YouCan credentials or direct store API implementation. Use actual HTTPS image URLs and current schema. Local validation cannot verify a rendered checkout, real product price, image text or city restrictions. Obtain seller approval even for hidden store writes and separate approval to publish.

**Google Flow:** The external community project [GTAI-1/flow-mcp](https://github.com/GTAI-1/flow-mcp) is not included here. Review its source, license, terms and installation instructions independently. Use your own authorized account and dedicated Chrome profile, not your everyday browser. Flow credits and usage limits apply. The engine prepares capped batches; your client calls the separate MCP. No claims of free unlimited generation.

**Google AI Studio voice:** Optional voice-server.cjs uses a separately launched dedicated Flow Chrome with localhost CDP (default port 9333), signed in manually. It only operates the public speech UI, refuses an active API key and never changes billing or extracts credentials. It can produce a WAV when the no-key playground is available in your account. Google can change UI, availability, pricing and usage limits; review service terms. Keep the dedicated debugging endpoint local and closed when not in use. In the clone root:

```sh
codex mcp add google_voice -- node "$(pwd)/voice-server.cjs"
```

The core voice_batch reuses the same module. Do not use concurrent browser jobs from different agents. No silent substitute provider.

**Cutline Fast (portable, v0.4.1):** the repo now bundles the original MIT-licensed Cutline Studio 2.3 headless runtime under `vendor/cutline-runtime`, including its license and notices. No desktop app, native executable or private data is included. `npm install` installs the platform-appropriate Canvas dependency. Install Python 3 and FFmpeg separately; for automatic captions you also need a compatible local Whisper executable/model or supply SRT/VTT instead. No paid API is required for basic editing.

```sh
# From the repository root (after installing Node, Python and FFmpeg):
npm install
npm run doctor
npm run test:portable  # optional local render smoke test
codex mcp add cutline_fast -- node "$(pwd)/cutline-server.cjs"
```

If the previous clone showed a missing runtime error, update to this version, run `npm install`, and restart Codex. Remove any old invalid CUTLINE_RUNTIME environment override; the bundled runtime is the default. For a separately installed compatible desktop runtime, set CUTLINE_RUNTIME to its actual runtime folder only if you want that override. The Windows/Linux headless setup uses local equivalents of Python and FFmpeg, not a Mac-only path; the portable smoke test is currently verified on macOS.

The core's video plans can also be adapted to another editor.

## Quality and safety

- Use owned or licensed products, imagery and footage. AI-generated visuals are illustrations, not proof of product performance.
- Verify the product identity, copy, price, quantity, mobile checkout, delivery terms and actual features. No fabricated reviews, guarantees, certifications, scarcity or sales claims.
- Review every video/voice/caption and final export; no automatic ads or real test orders.
- Keep databases, local configuration, credentials and source media private. The example repo ships no business history, store/customer IDs, private quotes, API keys or session files.
- Local tests exercise all 18 MCP tools' registration plus fixture-based unit economics, QA, approvals, research, pages, WebP conversion and mocked voice batching. Optional provider integrations require live testing in your own environment. No measured token savings yet.

## Contributing

Issues and pull requests welcome. Include synthetic test fixtures, no real customer records or account credentials. Useful contributions: additional currency/language policies, independent source-verification adapters, more storefronts, editors, and benchmark results comparing token usage with an equivalent manual workflow.

## License

MIT for this project's original code and documentation. Third-party services, SDKs, installed software and external repos retain their own terms and licenses.
