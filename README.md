# AFIRCANO E-commerce MCP v0.9.9

**New installation?** Start with the [complete setup guide](#complete-setup-connect-every-mcp-to-codex), including Google Flow, Google Voice, Cutline, YouCan, Alibaba and the Codex preflight.

## Alibaba.com no-paid-key sourcing adapter
Use `advanced(tool="alibaba_browser", args={action:"lookup", products:[{name,supplierUrl?,searchTerms?,testPieces:20,piecesPerOffer:1}]})` (up to four per batch) for normal visible Alibaba.com product research. Chrome runs with a separate private profile; no key, bot protection bypass, payment or supplier write. Use action status or login if necessary; log in manually if needed and keep that dedicated window open for lookup. CLI: `node alibaba-browser.cjs login`. Search returns candidate exact links; lookup of exact links extracts explicit gross weight, single package dimensions, MOQ and USD price tiers when visible. The engine does not assert a variant or product-only price from generic listing attributes. Confirm exact SKU evidence in the actual page and use alibaba_source evaluate for deterministic screening/market pricing. If a page is blocked, stop and use ordinary authorized research; do not retry access challenges. No guaranteed data completeness.

## Default three-market landing pages
For a full product test or launch, use `media_run(start_landings, candidateId, imageBrief, landingBatch:{baseSlug,name,publish})`. Default destinations TD (Chad), BF (Burkina Faso), CI (Côte d’Ivoire); explicit narrower scope overrides. Each price is read from existing market-specific pricing, not copied across countries. Use unique country-suffixed product/page slugs (or observed existing slugs via landingBatch.slugs). Generate eight ChatGPT Images when appropriate: shared neutral benefits/use plus separately priced hero/offer for each country; each page gets four distinct images. Import images per imageJobId and inspect at mobile size, resume the same batch and use each returned afterVisualQA with youcan_run until correct backend price, checkout binding and publication status are verified. Verify intended market/currency/city using actual store capabilities; no claims of live checkout restrictions without readback. No publishing from a planning-only request.

## Creative completion without routine clearance
Creative completion: source documentation is informational, not an owner-approval workflow. Do not request routine copyright or trademark confirmations for user-provided, owned, permitted supplier or original generated assets. Use product and brand names factually without implying endorsement. rightsNote is optional provenance, not a license certificate; never invent permission. Facebook Ad Library is first for research; publicly visible ads alone do not establish reuse rights. For a commercial deliverable, when a specific third-party asset is not established as usable, automatically find permitted footage or generate an original equivalent rather than stopping the job. For ordinary edits of user-provided assets, complete the requested edit and export after technical QA. When exports pass QA, deliver the files and report completion (DONE); do not impose a blanket private-draft or pending-rights label or ask for a second approval. Report only genuine unresolved source issues, and do not claim a license or paid ad publication based on technical QA.

Open-source MCP-first workflow for cash-on-delivery e-commerce. Codex provides research and creative judgment, while local code handles repeatable sourcing checks, unit economics, state, video planning, asset optimization and page construction.

## Complete setup: connect every MCP to Codex

These instructions use macOS/Linux shell syntax; the complete browser-based workflow is primarily developed on macOS. On Windows, use absolute Windows paths in Codex's MCP configuration and configure Chrome/Python/FFmpeg executables as needed. The public repository does not contain any merchant credentials, session cookies, API keys or private store pricing.

### 1. Prerequisites and AFIRCANO engine

Install [Codex](https://developers.openai.com/codex/), Node.js 22.13 or newer, npm, Git, Google Chrome, Python 3 and FFmpeg/FFprobe with libwebp support. On macOS, if you already use Homebrew, install missing dependencies with `brew install node python ffmpeg`. Keep the projects outside macOS protected Desktop/Documents/Downloads directories. On Linux, browser adapters also need a visible desktop/session; Chrome paths may need adjustment.

```sh
node --version
npm --version
git --version
python3 --version
ffmpeg -version
ffprobe -version
codex --version

cd "$HOME"
git clone https://github.com/ayoubahajji/afircano-ecommerce-mcp.git
cd afircano-ecommerce-mcp
npm ci
npm test
npm run doctor
npm run test:portable

# Save absolute paths for registration in this Terminal session.
AFIRCANO_DIR="$PWD"
NODE_BIN="$(command -v node)"
```

Replace the example store name below with the name shown in your own YouCan seller area. Enter it once in the Terminal before registering. Keep the quotation marks if your name contains spaces.

```sh
STORE_NAME="YOUR_STORE_NAME"
codex mcp add afircano_engine \
  --env "YOUCAN_STORE_NAME=$STORE_NAME" \
  --env FLOW_MCP_CDP_PORT=9333 \
  -- "$NODE_BIN" "$AFIRCANO_DIR/server.cjs"
```

The default compact surface exposes nine tools. `reference` retrieves a specific advanced tool schema and `advanced` invokes it on demand. Set `AFIRCANO_SURFACE=full` only if you want all tools exposed. This reduces unnecessary tool-schema context. If a server name is already registered, review `codex mcp list` and update the existing entry instead of creating duplicates.

### 2. Google Flow: generate video clips (browser session, no video API key)

AFIRCANO uses the independently maintained open-source [GTAI-1/flow-mcp](https://github.com/GTAI-1/flow-mcp) project. The local agent submits a capped generation via the connected MCP, not a paid Gemini/Veo API. Google account access, model availability and credits are controlled by Flow; they can change. There is no promise of unlimited free generations.

```sh
cd "$HOME"
git clone https://github.com/GTAI-1/flow-mcp.git
cd flow-mcp
npm ci
npm run build
FLOW_DIR="$PWD"
npm run login
```

1. The login command opens a separate Chrome profile (normally `~/.flow-mcp/chrome-profile`).
2. Sign into your own Google account manually. Open or create a project on [Google Flow](https://flow.google.com/).
3. Leave this Chrome window open and keep the computer awake. Never put passwords or cookies in Codex.
4. Register the already-built server in the same Terminal:

```sh
codex mcp add google_flow --env FLOW_MCP_CDP_PORT=9333 \
  -- "$NODE_BIN" "$FLOW_DIR/dist/index.js"
```

Restart Codex, or open a fresh session, and ask it to call `google_flow.flow_status`. Check sign-in, the open project, current model, credits and queue before generating anything. If you changed the dedicated Flow port, use the same port in both Flow and Google Voice registrations and when running `npm run login`.

**Use in Codex:** ask for a specific original product demonstration or an opening hook with a reference image, duration, aspect ratio and maximum included credits. Use `flow_generate` with its current scene schema (or the exact scene plan returned by `media_run(plan_french_hooks/plan_insert)`), then pass the returned job IDs to `flow_wait` until the job is finished. `flow_assets` and `flow_download` recover actual project assets. Default local outputs are under `~/flow-mcp-out`; use the paths reported by the MCP. Use actual provider quotes, not fixed assumed credit prices. Do not launch duplicate jobs if a call is slow or its outcome is uncertain.

Google Flow generates the shot; Cutline handles the final edit. For landing-page images use ChatGPT Images, not Flow. For full product automation AFIRCANO defaults to a short hook/insert only when justified; a specific request for a different duration or more clips overrides the advisory default within the available quota.

### 3. Google Voice: French narration with the same Google session

The bundled `voice-server.cjs` uses the standard [Google AI Studio speech page](https://aistudio.google.com/generate-speech) in the dedicated Flow Chrome session. It is **not** the upstream Flow narration API integration. It does not select an API key, create billing, or export credentials. Google may impose usage limits or change the UI; a no-key speech session is required.

```sh
codex mcp add google_voice --env FLOW_MCP_CDP_PORT=9333 \
  -- "$NODE_BIN" "$AFIRCANO_DIR/voice-server.cjs"
```

Keep the Flow project open. In the dedicated Chrome window, go to AI Studio speech, sign in with the same Google account if prompted, choose **Create new dialog**, and ensure the interface shows **No API key selected**. Restart Codex and ask it to run `google_voice.voice_status`. A suitable session reports `ready:true`, `signedIn:true`, `noApiKeySelected:true` and `dialogOpen:true`.

For an authorized narration job, the current tool arguments are:

```json
{
  "script": "Découvrez ce produit et son utilisation en quelques secondes.",
  "name": "angle-francais-1",
  "allowGeneration": true
}
```

Call `google_voice.voice_generate` with the exact desired French script. The tool returns a local WAV path and actual audio duration. Its default output folder is `~/flow-mcp-out/voice` (override with `GOOGLE_VOICE_OUTPUT`). Pass the WAV path to Cutline. If you are only replacing narration, keep the original timing and requested text where possible, check intelligibility and volume against the visuals, and export through Cutline. The adapter uses the UI's current default voice; available models/voice choices depend on Google. If a key is required or generation is unavailable, report the blocker instead of selecting billing or claiming success.

### 4. Cutline: local video editing, captions and export

A portable MIT-licensed headless Cutline runtime is bundled in this repository. There is no separate proprietary desktop installation required. `npm run doctor` checks it; `npm run test:portable` tests the portable runtime. Register the compact editor for direct user-requested edits:

```sh
codex mcp add cutline_fast -- "$NODE_BIN" "$AFIRCANO_DIR/cutline-server.cjs"
```

AFIRCANO also starts the bundled Cutline MCP internally during automated video work. Cutline uses FFmpeg and Python. For automatic captions, install a compatible local `whisper-cli` and compatible model and set `CUTLINE_WHISPER_BINARY` and `CUTLINE_WHISPER_MODEL` to their absolute paths in **both** `afircano_engine` and `cutline_fast` environments. On macOS, `brew install whisper-cpp` is one possible way to install the CLI; obtain the model from the [whisper.cpp project](https://github.com/ggml-org/whisper.cpp). Alternatively provide a synchronized SRT/VTT. Configure `CUTLINE_FFMPEG_BINARY`, `CUTLINE_PYTHON` or `CUTLINE_RUNTIME` only when defaults are unsuitable. If setting `CUTLINE_MCP_HOME` for the project/job directory, use the same location in both servers.

**Use in Codex:** supply absolute paths to inspected product footage and narration. `draft_ad` creates an editable project/ref, `inspect` checks the timeline, media and contact sheet, `batch` applies native edits and `deliver` exports after technical review; `job` follows background completion. `draft_hook_refresh` is for refreshing a suitable existing voice/body opening. Use real project IDs and revisions returned by the tool, not invented placeholders. Do not confuse project creation or a queued render with an exported file. Retain intended sound effects and narration; use original or authorized music only. No GPT token charge for FFmpeg/Whisper local computation itself; Codex planning and tool results still consume its allowance.

### 5. YouCan: connect the official remote store API (OAuth)

This is essential for product prices and real Pages creation. The official [YouCan MCP](https://docs.youcan.shop/mcp/) endpoint is `https://mcp.youcan.shop`, with Streamable HTTP and OAuth. This is separate from our local YouCan Fast helper. A YouCan owner approves access to one selected store, and that connection has broad store access. The server can perform real store writes; review the consent screen carefully.

```sh
codex mcp add youcan --url https://mcp.youcan.shop
# If authentication did not already open during registration:
codex mcp login youcan
```

Sign into YouCan in the OAuth window, select the intended store and approve. In Codex, ask it to call the read-only `youcan.get_store_info` and verify the returned store identity (never use an unintended store). If your Codex client needs manual configuration, see [Codex MCP setup](https://developers.openai.com/codex/mcp). YouCan's official documentation also describes connecting from ChatGPT with an OAuth custom MCP; web/desktop OAuth or plugin connections are not assumed to authenticate an independent CLI automatically. Revoke a connection from YouCan Seller Area → Settings → Connected apps if needed.

### 6. YouCan Fast: local images, product workflow and native landing pages

The local `youcan_fast` adapter uploads four local images by the normal seller UI, then builds a resumable job for the authorized remote `youcan` MCP to save, verify, and publish the product and page. Register it for independent use (the engine also exposes `advanced(youcan_run)`, so separate registration is optional).

```sh
cd "$AFIRCANO_DIR"
codex mcp add youcan_fast --env "YOUCAN_STORE_NAME=$STORE_NAME" \
  -- "$NODE_BIN" "$AFIRCANO_DIR/youcan-mcp/server.cjs"
npm run youcan:login
```

Sign into the same seller store in the dedicated YouCan Chrome window and keep it open. The uploader checks the page title against `YOUCAN_STORE_NAME`; set it to the actual store name in both AFIRCANO and YouCan Fast server settings. Default port 9344 is separate from Flow 9333. On other platforms set `YOUCAN_CHROME` to your executable path; `YOUCAN_CDP_PORT` and `YOUCAN_PROFILE` must match between the login process and both MCPs if overridden. The browser profile and job state are private and gitignored.

Ask Codex for `youcan_fast.youcan_run({action:"status"})` (or `advanced(tool="youcan_run",args={action:"status"})` through AFIRCANO). The browser being signed in does **not** authenticate the official remote connector; verify both connections.

Use `upload_start` with draft information (name, unique slug, country, calculated FCFA price, offer label, hook, FAQ and publish flag) and four distinct local paths keyed `hero`, `benefits`, `use`, `offer`. If images are already hosted, use `start` with the known HTTPS image URLs. The local helper returns `next` actions for the remote YouCan MCP; Codex executes them, then passes real observed events to `advance` with the existing job ID. Continue to verified `DONE` or a genuine `CONFLICT`; uploading alone does not create a product or landing page. For an authorized test, default `publish:true` saves, reads back price/binding, activates without stock tracking, publishes and re-verifies. For a draft, explicitly set `publish:false`. `activate_test` resumes a saved hidden job rather than duplicating it. Publication does not launch paid ads or submit an order.

The landing layout is mobile-first: hero + CTA → native express checkout → benefits → how to use → offer + CTA (optional FAQ). The default three-market workflow creates distinct country-priced product/page pairs for Chad, Burkina Faso and Côte d’Ivoire, not one shared global price. Validate backend price, checkout product ID, country/city availability, actual mobile preview and visibility. See [YouCan job details](youcan-mcp/README.md).

### 7. Alibaba.com: local supplier lookup, weight and pricing

No Alibaba Cloud access key is needed. The built-in `alibaba_browser` is a local **Alibaba.com wholesale** reader, not the Alibaba Cloud infrastructure MCP. Open its dedicated Chrome profile once:

```sh
cd "$AFIRCANO_DIR"
"$NODE_BIN" alibaba-browser.cjs login
"$NODE_BIN" alibaba-browser.cjs status
```

Sign into Alibaba if required and keep this window open (default port 9351). Ask Codex to call `advanced(tool="alibaba_browser",args={action:"status"})`. Then ask it to look up a supplier link or a product name; up to four per call. Example arguments for the advanced tool (replace the example name with your product):

```json
{
  "tool": "alibaba_browser",
  "args": {
    "action": "lookup",
    "products": [{
      "name": "Voltage tester pen",
      "searchTerms": "voltage tester pen compact",
      "testPieces": 20,
      "piecesPerOffer": 1
    }]
  }
}
```

Search returns candidate links; inspect exact supplier URLs for visible packaged weight, dimensions, MOQ, and explicit USD unit-price tiers. Confirm exact variant/product-only quote using observed evidence, then use `advanced(alibaba_source)` action `evaluate` or the core workflow. The engine computes actual/volumetric chargeable weight, rejects offers at 350 g or more under the default policy and calculates destination prices. Missing/ambiguous evidence stays HOLD; a blocked page is not a reason to bypass protection. This adapter's parser has fixture tests; live browser access depends on the local setup and supplier pages.

### 8. ChatGPT Images and final readiness checklist

AFIRCANO prepares image prompts and imports actual generated files with `media_run(import_images)`. Use your Codex/ChatGPT host's built-in ChatGPT Images capability when available, not Google Flow for landing visuals. If the current host cannot generate images, provide four suitable existing images or generate them in a supported host and import the files. The repository isn't an image generation API and does not include an image-model key.

```sh
codex mcp list
cd "$AFIRCANO_DIR"
npm run doctor
```

Restart Codex and run the following read-only preflight prompt:

> Check AFIRCANO policy and pipeline, Google Flow status and its credit balance, Google Voice readiness, the local Cutline tool list, my YouCan store identity and YouCan Fast uploader status, and the Alibaba browser status. Report each as ready or blocked with its actual reason. Do not generate anything, publish pages, buy credits or submit orders.

Expected connections:

| Registration | Purpose | Authentication |
|---|---|---|
| `afircano_engine` | product research state, pricing, landing batches and media jobs | local stdio |
| `google_flow` | reference-based clips | dedicated signed-in Chrome, Flow account credits |
| `google_voice` | AI Studio speech WAV | same Google session, no-key UI |
| `cutline_fast` | editable video projects and export | local stdio |
| `youcan` | official product/page API | OAuth store-owner consent |
| `youcan_fast` | image uploads and product/page job orchestration | dedicated seller Chrome + official connector |
| `alibaba_browser` | wholesale lookup | bundled AFIRCANO advanced tool; dedicated Chrome |
| ChatGPT Images | landing-page visuals | host capability |

No separate registration for Alibaba is required; it is part of AFIRCANO.

### 9. Example Codex commands in plain English

**Research only:** “Research this Alibaba product link; check the exact variant, gross packaged weight, dimensions, MOQ and 20-piece price. Calculate Chad, Burkina Faso and Côte d’Ivoire prices with AFIRCANO. Do not generate assets or publish.”

**Full product test:** “Run AFIRCANO on this supplier link. Verify sourcing; make two French video angles using available authorized footage, refresh the hook with Flow only if useful, and finish in Cutline. Generate landing visuals using ChatGPT Images. Create and verify the three country-specific YouCan pages and publish for this product test. Do not launch ads or buy inventory.”

**Targeted edit:** “Use the provided 9:16 video and product reference. Generate a fresh 5-second opening with Google Flow within my included-credit limit, keep the authorized original body, edit the hook in Cutline and deliver the verified MP4. Do not redo product research or the landing page.”

**Landing only:** “Use these product photos and the verified supplier quote. Prepare the four-image French page with correctly calculated local price. Publish only if I asked for a live product test.”

### 10. Troubleshooting and privacy

| Problem | Action |
|---|---|
| Codex cannot find a server | Check `codex mcp list`, absolute executable/script paths and dependencies; restart the client. Do not register duplicate names. |
| Flow or Voice disconnected | Open the dedicated Flow project using `npm run login` in the Flow directory. Keep Chrome open. Match `FLOW_MCP_CDP_PORT` across servers. Check current quota and AI Studio status. |
| AI Studio requires a key or changes UI | The no-key voice adapter must stop; check session and actual Google availability, do not enable billing automatically. |
| Cutline runtime/captions unavailable | Run `npm run doctor`; install FFmpeg/Python and supply Whisper binary/model or synchronized captions. Keep the shared runtime/project config consistent. |
| YouCan upload works but price/page is missing | Confirm official `youcan` OAuth store identity. Resume the exact `youcan_run` job and execute returned next actions until read-back verification, not just upload. |
| YouCan page points to another product | Report the exact ID conflict; inspect existing slug and do not overwrite another product. |
| Alibaba missing weight or quote | Verify the selected supplier listing and explicit packaging/price tier. Leave unknown evidence unconfirmed; stop on access challenge. |
| A job appears stuck | Check the existing job ID and actual provider state before retrying. Do not regenerate/republish an uncertain job. |

Keep OAuth records, Chrome profiles, local databases, customer data, private policy and credentials out of Git. Browser-related ports bind locally; do not expose them publicly. Keep the signed-in machine awake for browser tasks. Core/post-processing are local; any provider credit, subscription, quota and client confirmation requirements still apply. The installation tests exercise fixtures and local MCP calls; they do not prove independent live account authentication or UI behavior for every user.

Reference documentation: [Codex MCP configuration](https://developers.openai.com/codex/mcp) · [Google Flow MCP upstream installation](https://github.com/GTAI-1/flow-mcp#install) · [YouCan official MCP documentation](https://docs.youcan.shop/mcp/) · [whisper.cpp](https://github.com/ggml-org/whisper.cpp).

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
6. media_run(start_landings): returns the three-country price/image batch by default; use start_images for explicitly single-market requests. Generate hero, benefits, use and offer using ChatGPT Images. Import local files via media_run(import_images) for WebP conversion.
7. Create the product and native YouCan page via advanced(youcan_run) or the standalone tool below. Verify price, checkout binding and mobile preview. Publish only when explicitly requested.

## French creative refresh (v0.9.9)
After registering exact, authorized French footage with `media_run(footage, versions)`, optionally set `hookDescription` and `hookSeconds` (3–5, default 3) for the observed opening. `media_run(plan_french_hooks, candidateId)` returns a saved, capped Google Flow batch with one scene per French original, reference stills and the same truthful hook concept. Use the connected Flow MCP once, wait for files and inspect. Call `start_video` with `frenchHooks: [{adUrl, file, reviewNote}]` and only the missing angle briefs. Two French sources need two hook refreshes, one French source needs one refresh + one new French angle; English-only needs two French angles. Flow quota is capped at 20 credits across the revision; no automatic retry. Cutline MCP creates an editable base video plus a muted opening overlay, checks the native project and exports after review. The new render does not copy incidental container metadata; explicit attribution and source hashes are retained in a provenance sidecar. The original file is never overwritten. Actual output QA remains necessary. Use only authorized media/audio; do not remove watermarks or use metadata changes to misrepresent provenance. Destination saturation remains diagnostic: metadata removal and hook variation do not guarantee lower CPM.

## Configuration and integrations

The bundled policy.json and operating-policy.json are **illustrative examples**. Set your verified exchange rates, courier service, freight, cost assumptions and country price bands. Set AFIRCANO_POLICY, AFIRCANO_OPERATIONS, AFIRCANO_DB, AFIRCANO_ARTIFACTS and AFIRCANO_TIMEZONE to override defaults. No private merchant configuration is included. See the [complete setup](#complete-setup-connect-every-mcp-to-codex) above for the exact integration commands.

## License

MIT. See bundled third-party notices in vendor/cutline-runtime.

YouCan v0.3: use `youcan_run(upload_start)` with draft and four local images, or `start` with hosted images. Do not stop after upload. Follow `next` through actual product/variant price readback and native Pages checkout verification. `DONE` distinguishes hidden drafts from published pages. Never create a duplicate when an existing page points to another product; report the exact conflict.

## User-directed execution and test mode (v0.9.9)
AFIRCANO is a toolbox, not a mandatory sequential checklist. A specific user request takes precedence over creative and sourcing defaults. If asked to make/edit a hook, generate more footage, support a product already owned/on a landing page, or change a voice, use the connected Flow, Google Voice and Cutline MCPs directly rather than requiring an Alibaba match, eligible candidate, queued task, saturation research, or two angles. All actual video editing remains Cutline MCP. Use exact product references and truthful claims. Flow's five-second default, one-insert preference and default quota budget apply only to unattended planning; user-requested clips can be multiple and model-supported longer durations with available included credit quote caps. Do not retry uncertain jobs, buy credits, spend ad budget or bypass provider permissions.
When the seller asks to test a product, use `youcan_run(upload_start/start)` with `publish:true` (default). Save first, verify product/variant price and checkout binding, then automatically activate product with `track_inventory:false`, publish the native Pages landing page, and verify both live. No inventory quantity entry or stock-tracking gate. Use `activate_test` with existing saved job ID to reuse hidden drafts without duplicates. Only explicitly requested drafts use `publish:false`. An exact product-ID conflict remains a real blocker. Do not submit orders or launch paid advertising just because a page is published.
