# Narrowband — Site Design (3D scroll story)

A one-page marketing site in Astro, static output, deployed to Cloudflare Pages on narrowband.dev. The page explains how Narrowband works by following a single request through it in 3D as the visitor scrolls.

## Audience and job

Developers and technical leads at small AI teams, arriving from Discord, Reddit, or npm. The page has one job: make them understand, in one scroll, where their tokens go and how Narrowband cuts them, then get them to copy the install command. Secondary action: buy Pro or the audit.

## Concept: follow one request through the wire

The visitor scrolls, and the camera follows one MCP exchange through the system. Every scene is a real thing Narrowband does, shown as physical objects made of the actual JSON. Nothing in 3D is decorative: if an object is on screen, it is data.

The visual world is a measurement instrument, not outer space: a cool, lit, matte tabletop with a faint graticule grid on the floor, like an oscilloscope screen laid flat. No starfields, no neon glows, no floating glass orbs, no purple.

## The scroll story (pinned scenes, scrubbed)

Each scene is pinned with GSAP ScrollTrigger and scrubbed, so the visitor controls the pace and can scroll back. The token counter in the corner is always visible and updates continuously through the whole story.

**Scene A — The client asks.** Camera looks down at three objects on the grid: a client block (labeled with the generic word "Your agent"), a thin Narrowband gate in the middle, and five server blocks (GitHub, Postgres, Slack, Linear, Playwright, as plain labeled blocks, no brand logos). Copy: *Before you type anything, your agent asks every server for its tools.*

**Scene B — The flood.** Each server emits its tool definitions as a stack of flat, readable text tiles (real tool JSON rendered as textures, first lines legible). The stacks are tall and uneven. They slide toward the client. The counter climbs to 44,980 approx. tokens. Copy: *Five servers send about 45k tokens of tool definitions. Every turn.*

**Scene C — Through the gate: slimming.** The stacks pass through the Narrowband gate. Inside the gate, each tile visibly sheds parts: description lines peel off and drop to the floor in `--cut`, `$schema` and `examples` blocks fall away, the core (name, parameters, required) stays and passes through in `--band`. Stacks come out short and even. Counter drops to roughly 12k. Copy: *Narrowband keeps every parameter and drops the noise.*

**Scene D — Filtering.** Some tiles never pass the gate: tools on the deny list stop at the gate face and fade to outline. Counter drops to 6,110. Copy: *Tools you never use don't reach the model at all.*

**Scene E — The big response.** The client sends one call to Postgres. A long ribbon of rows (a 5,000-row result) unrolls out of the server toward the gate. At the gate it is cut: the first 25 rows pass, the rest coil up and stay behind, and a small tag attaches to what passes, reading "kept 25 of 5,000 rows". Copy: *One query can't flood the context. The model gets the first page and knows how to ask for more.*

**Scene F — The result.** Camera pulls up to a top view: the whole system in one frame, with the before and after numbers side by side. This hands off to normal, flat HTML for the rest of the page. Copy: *44,980 → 6,110 approx. tokens. One line per server in your config.*

Then the page continues in flat HTML: install, benchmark table, pricing, FAQ, footer.

## Color

| Token | Hex | Use |
|---|---|---|
| `--paper` | `#E6EBEE` | Page and 3D floor base, cool instrument gray-blue |
| `--grid` | `#CDD5DB` | Graticule lines on the floor, borders |
| `--ink` | `#17202B` | Text, server and client blocks |
| `--graphite` | `#56616E` | Secondary text, unlit sides of blocks |
| `--band` | `#0F7A85` | What passes through: kept data, the gate's inner edge, buttons, links |
| `--cut` | `#B8461B` | What gets removed: shed description lines, coiled rows. Never used anywhere else |

3D lighting: one soft key light from upper left, one fill, matte materials (MeshStandardMaterial, roughness 0.8+). No bloom, no emissive glow, no chromatic aberration.

Dark mode: `--paper #121A21`, `--grid #26323C`, `--ink #E3E9ED`, `--graphite #93A0AB`, `--band #3FB8C2`, `--cut #E07A4E`.

## Type

One family: **Archivo** (Google Fonts, variable, width axis 62–125). Code inside tiles and code blocks: **JetBrains Mono**, only for actual code.

- Scene copy: Archivo 600, 33px desktop / 24px mobile, width 88%, max 40 characters per line, placed in a fixed left column over the canvas.
- Body: Archivo 400, 17px / 1.55, max 68 characters per line.
- Sentence case. No eyebrow labels, no all-caps, no single accented word in a headline, no numbered scene markers (the scenes are a story, the counter already shows progress).

## Layout

Desktop: the canvas is fixed full-viewport while the story runs; scene copy sits in a left column (max 420px) that changes per scene; the counter sits bottom right in tabular figures. After Scene F the canvas unpins and normal sections scroll in.

Mobile (under 768px): same story, camera framed tighter, copy below the canvas area at 24px. If the device reports low memory or reduced motion, replace the 3D story with six static rendered images (exported from the same scene) and the same copy.

## Tech

- Three.js (vanilla, no React) for the scene, loaded only on the home page.
- GSAP + ScrollTrigger for pinning and scrubbing; one master timeline, one ScrollTrigger per scene.
- Lenis for smooth scrolling, synced to ScrollTrigger.
- Text tiles: render real JSON snippets to canvas textures once at load, reuse.
- Instanced meshes for tiles and rows (target under 150 draw calls).
- Lazy-load the 3D bundle after first paint; the first screen shows Scene A's copy instantly with a static poster image behind it.

## Performance and quality floor

- 3D bundle under 250KB gzipped. Page interactive in under 2.5s on a mid-range phone.
- Cap device pixel ratio at 1.75. Pause rendering when the canvas is offscreen.
- `prefers-reduced-motion`: no scrubbed 3D; show the six static images with crossfades only on scroll position change.
- Every scene's copy is real HTML text (readable by screen readers and search engines), never baked into the canvas.
- Keyboard: the story can be skipped with a "Skip to install" link at the top.
- No horizontal scroll at 320px wide.

## Below the story (flat HTML)

- **Install:** `mcp.json` before and after, plus `npx @narrowband/proxy wrap mcp.json`. Copy buttons change to "Copied" for 1.5s.
- **Benchmark:** table from `bench/results.md`, right-aligned tabular numbers, saved percentage in `--band`.
- **Pricing:** Free / Pro / Audit as three text columns divided by 1px `--grid` rules, not boxed cards.
- **FAQ:** native `<details>`.
- **Footer:** GitHub, npm, Discord, email.

No animation in this part of the page except the copy button and `<details>` open/close.

## Things the agent must not add

Purple or blue-violet gradients, glows or bloom, glassmorphism, particle starfields, floating random geometry, three-card feature grids, emoji, fade-up entrances on every section, stock "AI brain" imagery, brand logos of other companies, fake testimonials or fake customer logos.
