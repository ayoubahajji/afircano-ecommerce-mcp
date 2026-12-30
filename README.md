# AFIRCANO E-commerce MCP v0.9.9

## Alibaba.com no-paid-key sourcing adapter
Use `advanced(tool="alibaba_browser", args={action:"lookup", products:[{name,supplierUrl?,searchTerms?,testPieces:20,piecesPerOffer:1}]})` (up to four per batch) for normal visible Alibaba.com product research. Chrome runs with a separate private profile; no key, bot protection bypass, payment or supplier write. Use action status or login if necessary; log in manually if needed and keep that dedicated window open for lookup. CLI: `node alibaba-browser.cjs login`. Search returns candidate exact links; lookup of exact links extracts explicit gross weight, single package dimensions, MOQ and USD price tiers when visible. The engine does not assert a variant or product-only price from generic listing attributes. Confirm exact SKU evidence in the actual page and use alibaba_source evaluate for deterministic screening/market pricing. If a page is blocked, stop and use ordinary authorized research; do not retry access challenges. No guaranteed data completeness.

## Default three-market landing pages
For a full product test or launch, use `media_run(start_landings, candidateId, imageBrief, landingBatch:{baseSlug,name,publish})`. Default destinations TD (Chad), BF (Burkina Faso), CI (Côte d’Ivoire); explicit narrower scope overrides. Each price is read from existing market-specific pricing, not copied across countries. Use unique country-suffixed product/page slugs (or observed existing slugs via landingBatch.slugs). Generate eight ChatGPT Images when appropriate: shared neutral benefits/use plus separately priced hero/offer for each country; each page gets four distinct images. Import images per imageJobId and inspect at mobile size, resume the same batch and use each returned afterVisualQA with youcan_run until correct backend price, checkout binding and publication status are verified. Verify intended market/currency/city using actual store capabilities; no claims of live checkout restrictions without readback. No publishing from a planning-only request.

## Creative completion without routine clearance
Creative completion: source documentation is informational, not an owner-approval workflow. Do not request routine copyright or trademark confirmations for user-provided, owned, permitted supplier or original generated assets. Use product and brand names factually without implying endorsement. rightsNote is optional provenance, not a license certificate; never invent permission. Facebook Ad Library is first for research; publicly visible ads alone do not establish reuse rights. For a commercial deliverable, when a specific third-party asset is not established as usable, automatically find permitted footage or generate an original equivalent rather than stopping the job. For ordinary edits of user-provided assets, complete the requested edit and export after technical QA. When exports pass QA, deliver the files and report completion (DONE); do not impose a blanket private-draft or pending-rights label or ask for a second approval. Report only genuine unresolved source issues, and do not claim a license or paid ad publication based on technical QA.

Open-source MCP-first workflow for cash-on-delivery e-commerce. Codex provides research and creative judgment, while local code handles repeatable sourcing checks, unit economics, state, video planning, asset optimization and page construction.

## Install

Requirements: Node.js 22.13+, npm, Python 3 and FFmpeg/FFprobe on PATH with libwebp. Core pricing and workflow do not need external API keys.

```sh
git clone https://github.com/ayoubahajji/afircano-ecommerce-mcp.git
cd afircano-ecommerce-mcp
npm ci
npm test
npm run doctor
codex mcp add afircano_engine -- node "$(pwd)/server.cjs"
```

Restart Codex. Ask it to run workflow_run with a product link. The default interface exposes nine tools. The reference and advanced tools expose additional operations only when needed. Set AFIRCANO_SURFACE=full for the full interface.

## What is new since v0.4

- Durable batch intake and Alibaba exact-SKU sourcing, packaging and volumetric weight checks before pricing.
- Compact tool results, automatic creative queue on supply pass, no routine owner approval between draft steps.
- Liquid, cream and cosmetic products eligible subject to their actual shipping restrictions and supplier evidence.
- Facebook Ad Library first for authorized footage, destination-market creative saturation planning and two French ad variants.
- ChatGPT Images for the four landing visual roles. Google Flow only for an optional justified five-second video insert.
- Native YouCan express checkout, image conversion and a resumable product-to-page creation workflow.

## Workflow

1. workflow_run(start): submit a product link or batch; follow returned Alibaba search queries using authorized search. Record actual supplier evidence with workflow_run(advance).
2. Gross packaged and volumetric weight determine chargeable freight. By default 350g and above is rejected for a whole offer. The example 20 USD/kg reference is configurable. The engine never fabricates missing quotes or weights.
3. A supply pass queues the video and landing drafts. Missing demand or competition observations do not block draft preparation.
4. media_run(footage): search the source advertiser in Meta Ad Library, inspect exact product match and obtain authorized footage. Use destinationSearch links and report reviewed saturation observations via media_run(saturation). Missing, partial or stale research remains unknown.
5. media_run(start_video): follows the returned French hook-refresh count and missing angle plan. Local Google Voice and Cutline adapters require setup. Review actual drafts and renders. Flow insertion is optional and reserved only when justified.
6. media_run(start_images): returns four ChatGPT Images prompts and exact product reference. Generate hero, benefits, use and offer via the host image generator. Import local files via media_run(import_images) for WebP conversion.
7. Create the product and native YouCan page via advanced(youcan_run) or the standalone tool below. Verify price, checkout binding and mobile preview. Publish only when explicitly requested.

## French creative refresh (v0.9.9)
After registering exact, authorized French footage with `media_run(footage, versions)`, optionally set `hookDescription` and `hookSeconds` (3–5, default 3) for the observed opening. `media_run(plan_french_hooks, candidateId)` returns a saved, capped Google Flow batch with one scene per French original, reference stills and the same truthful hook concept. Use the connected Flow MCP once, wait for files and inspect. Call `start_video` with `frenchHooks: [{adUrl, file, reviewNote}]` and only the missing angle briefs. Two French sources need two hook refreshes, one French source needs one refresh + one new French angle; English-only needs two French angles. Flow quota is capped at 20 credits across the revision; no automatic retry. Cutline MCP creates an editable base video plus a muted opening overlay, checks the native project and exports after review. The new render does not copy incidental container metadata; explicit attribution and source hashes are retained in a provenance sidecar. The original file is never overwritten. Actual output QA remains necessary. Use only authorized media/audio; do not remove watermarks or use metadata changes to misrepresent provenance. Destination saturation remains diagnostic: metadata removal and hook variation do not guarantee lower CPM.

## Configuration and integrations

The bundled policy.json and operating-policy.json are **illustrative examples**. Set your verified exchange rates, courier service, freight, cost assumptions and country price bands. Set AFIRCANO_POLICY, AFIRCANO_OPERATIONS, AFIRCANO_DB, AFIRCANO_ARTIFACTS and AFIRCANO_TIMEZONE to override defaults. No private merchant configuration is included.

- **Cutline**: bundled MIT headless runtime, with dependencies installed at repository root. Run npm run doctor and npm run test:portable. Configure CUTLINE_RUNTIME to override; install compatible whisper-cli/model for automatic captions. No separate proprietary desktop installation needed for the bundled runtime.
- **Google Voice**: optional signed-in dedicated Chrome session with Google Flow open and AI Studio accessible. Configure FLOW_MCP_CDP_PORT and register `codex mcp add google_voice -- node "$(pwd)/voice-server.cjs"`. No session cookies or credentials are included.
- **Google Flow**: optional, separately installed user-authorized provider. Flow video actions are handoffs to the connected provider; use the current included-credit limits.
- **ChatGPT Images**: built-in host tool; the engine prepares prompts and imports the resulting files, no API key from this repository.
- **YouCan**: connect your own authorized YouCan connector. Use the ordinary seller browser uploader for local images or known hosted image URLs, then the connector for actual saves. See [YouCan setup](youcan-mcp/README.md).

## YouCan Fast

```sh
codex mcp add youcan_fast -- node "$(pwd)/youcan-mcp/server.cjs"
npm run youcan:login
```

Set YOUCAN_STORE_NAME in the MCP environment to your seller store name. Sign into your own dedicated Chrome profile once. The browser adapter defaults to the macOS Chrome executable; set YOUCAN_CHROME to your Chrome path on another OS. Local job state and browser profiles are excluded from Git.

Use youcan_run(status/upload/start/advance/job). The engine constructs an ordered page with hero, CTA, native express checkout, remaining three images, optional FAQ and final CTA. The local server cannot directly invoke the host connector; Codex executes returned next actions and records observed results. No routine approval is modeled for authorized drafts. Keep store-specific provider permissions, confirm actual publication intent, and reconcile uncertain writes before retrying.

Tests use synthetic fixture assets, mocked media providers and real local conversions. Live browser uploads, third-party account sessions and campaign performance depend on each user's setup.

## License

MIT. See bundled third-party notices in vendor/cutline-runtime.

YouCan v0.3: use `youcan_run(upload_start)` with draft and four local images, or `start` with hosted images. Do not stop after upload. Follow `next` through actual product/variant price readback and native Pages checkout verification. `DONE` distinguishes hidden drafts from published pages. Never create a duplicate when an existing page points to another product; report the exact conflict.

## User-directed execution and test mode (v0.9.9)
AFIRCANO is a toolbox, not a mandatory sequential checklist. A specific user request takes precedence over creative and sourcing defaults. If asked to make/edit a hook, generate more footage, support a product already owned/on a landing page, or change a voice, use the connected Flow, Google Voice and Cutline MCPs directly rather than requiring an Alibaba match, eligible candidate, queued task, saturation research, or two angles. All actual video editing remains Cutline MCP. Use exact product references and truthful claims. Flow's five-second default, one-insert preference and default quota budget apply only to unattended planning; user-requested clips can be multiple and model-supported longer durations with available included credit quote caps. Do not retry uncertain jobs, buy credits, spend ad budget or bypass provider permissions.
When the seller asks to test a product, use `youcan_run(upload_start/start)` with `publish:true` (default). Save first, verify product/variant price and checkout binding, then automatically activate product with `track_inventory:false`, publish the native Pages landing page, and verify both live. No inventory quantity entry or stock-tracking gate. Use `activate_test` with existing saved job ID to reuse hidden drafts without duplicates. Only explicitly requested drafts use `publish:false`. An exact product-ID conflict remains a real blocker. Do not submit orders or launch paid advertising just because a page is published.
