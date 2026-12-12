# Idea map

Throw in two ideas. Get a new one.

Idea map is a free, playful mind map. Drag one idea onto another, and the app
suggests ideas that connect them. mymind users can import their saves as a
starting pile of ideas.

## What's in the first version

- **Canvas:** a 2D map with pan, zoom, drag, and pin. A 3D galaxy view is a toggle.
- **Add ideas:** type one, paste a list (one idea per line), or start from a seed pair.
  With an idea selected, a new idea links to it.
- **Collide:** drag one idea onto another, shift-click two, or use **Collide with...**.
  A writing model drafts 8 bridge ideas, Jev ranks them, and the best 3 appear as drafts.
- **Expand:** select one idea and get 5 branch ideas, ranked the same way.
- **Shuffle:** Jev scores random pairs and picks one that is far apart but still bridgeable.
- **Steer:** an optional goal, such as "for a kids' book", shapes collide and expand.
- **Link strength:** Jev scores how strongly ideas link. Thicker lines mean stronger links.
  Each idea shows only its 5 strongest links unless it's selected or hovered.
- **Focus mode:** dims everything except the selected idea and its neighbors.
- **List view:** a plain list of every idea and its strongest links, for keyboard and
  screen reader use.
- **Share:** export a PNG, or create a read-only link (stored in Vercel Blob) that others
  can open and remix.
- **mymind import:** bring your own access key. The secret stays in the browser and signs
  a fresh five-minute token for each request. Manual tags are used by default, and Jev
  can score how strongly each save is about each tag.
- **Saved in the browser:** no account. The map lives in local storage.

## Stack

| Layer | Product |
| --- | --- |
| App | Next.js 16 (App Router, Cache Components), configured with `vercel.ts` |
| UI | shadcn/ui components, lucide icons, react-force-graph (2D and 3D) |
| Compute | Vercel Functions on Fluid compute (Node.js runtime) |
| AI writing | AI SDK `generateText` with structured output through AI Gateway |
| Jev | AI SDK `experimental_decide` with `typesafe-ai/jev` through AI Gateway |
| Cache and rate limit | Vercel Runtime Cache (`getCache`) |
| Bot protection | Vercel BotID on every AI route |
| Shared maps | Vercel Blob (private) |
| Share preview image | `next/og` |

All Jev calls live in `src/lib/server/jev.ts`, so a change to the experimental
decide API touches one file.

## Run it on your computer

You need Node.js 22 or later.

1. Install the packages:

   ```bash
   npm install
   ```

2. Link the folder to the Vercel project and pull its settings. This gives the
   app a short-lived token for AI Gateway and Blob:

   ```bash
   npx vercel link
   npx vercel env pull .env.local
   ```

3. Start the app, then open http://localhost:3000:

   ```bash
   npm run dev
   ```

Without step 2, the map still works, but collide, expand, shuffle, link
strength, and share links return an error.

## Settings

These environment variables are optional.

| Variable | Default | What it does |
| --- | --- | --- |
| `WRITER_MODEL` | `google/gemini-2.5-flash-lite` | The model that drafts ideas |
| `WRITER_FALLBACKS` | `openai/gpt-4.1-nano` | Comma-separated backup models |
| `JEV_MODEL` | `typesafe-ai/jev` | The decision model |
| `AI_FEATURES` | on | Set to `off` to switch off every AI route |
| `AI_REQUESTS_PER_MINUTE` | `30` | AI requests allowed per visitor per minute |
| `BOT_CHECK` | on | Set to `off` to skip BotID. Use only on deployments that Vercel Authentication keeps private, such as previews. |

## Staying private

The Vercel project uses Vercel Authentication on every deployment, production
included. Only people signed in to Vercel with access to the team can open it.
Making the app public means changing Deployment Protection in the project
settings, or adding a custom domain.

## mymind terms

The mymind API is for personal, non-commercial use only. Each person uses
their own key, and shared maps never include mymind thumbnails or links.
Ask mymind support before you promote the import to other people.
