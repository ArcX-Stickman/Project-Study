# 📚 Project Study

An AI-powered, game-like study app. Upload your class material (a test, review sheet, or notes as a PDF) and Claude turns it into a practice unit:

- **Classes → Units → Lessons**: e.g. `AP Precalculus` → `Unit 5 – Geometric Sequences`. Name them yourself or let the AI organize them.
- **Khan-Academy-style lessons**: intuition first, then the rule, then a worked example you reveal one step at a time.
- **MCQs and FRQs** that test the same skills as your material, with new numbers and contexts.
- **Feedback on wrong answers that explains the mistake**: instead of "try again", it works out what reasoning most likely produced *your* answer, shows a visual that targets that misconception, and then asks you again with a fresh problem on the same skill.
- **Interactive visuals**: traceable function graphs, number lines, force vectors with components, timelines, step-by-step reveals, flashcards, tables, bar charts, and cited Wikimedia Commons images for history and science.
- **⚔️ Boss Battle mode**: pick a hero (Knight, Mage or Ninja). Every correct answer is an attack, with combos, critical hits and an ultimate meter; every wrong answer lets the boss hit you and reveals its "weakness", which is the explanation of your mistake. Each lesson gets its own themed boss (e.g. *The Exponent Hydra*), and your hero's HP grows with your level. You can still study the explanation if you're knocked out, then revive and keep going.
- **👾 Pixel battle (beta toggle)**: a retro handheld-RPG look for Boss Battle. It has hand-drawn pixel sprites (each one is a text grid in `public/pixel.js`, so you can edit them), an animated parallax pixel background themed per subject, HP bars that drain and change color, a typewriter text box, a screen-wipe battle intro, and an original looping chiptune with its own toggle. All art and music are original and synthesized in the browser; nothing is copied from existing games.
- **🗝️ Dungeon mode**: a top-down, room-by-room crawler where every puzzle comes from the lesson. You push the block with the right answer onto the switch (multiple choice), inscribe answers at rune tablets (free response), and light torches in the order of the solution steps (worked example). The boss can only be hurt by re-answering the questions you missed, so it doubles as spaced repetition. It has hearts, gems to collect, a treasure chest, keyboard or on-screen D-pad controls, and room reset (R).
- **⭐ Custom characters**: turn any picture into a pixel-art hero in the Armory. The conversion (background removal, downscaling, palette reduction, outline) runs **entirely in your browser**. The image is never uploaded, and the character is saved only in that browser's storage.
- **🛡️ Rewards that unlock as you study**: earn 💎 gems for correct answers, stars and dungeon loot; spend them on hero skins in the Armory. Lessons unlock in order, each class has a rank (Novice → Grandmaster) that grows with your stars, and each unit has a **Mastery Trial** (mixed questions, 3 lives, no hints) that unlocks when every lesson has a star. Passing trials unlocks exclusive skins.
- **📖 Interactive lessons**: lessons reveal one section at a time and end with active-recall flip cards for the key points.
- **⚙️ AI setup in the app**: paste a free Gemini key (or a paid Claude key) in Settings, click Test & save, and you're done. No files to edit. Only the first account on a server can change it, and keys never leave the server.
- **🕹️ Title screen + ⚔️ Multiplayer brawler**: a 16-bit 1v1 fighting mode played *while studying*, Gimkit-style. **Every move costs energy, and energy comes from answering the room's study questions** (+25 per correct answer, +40 for a ⭐ hard one, −8 for a wrong one). Attack with an empty tank and you get **EXHAUSTED**: dizzy, your opponent gets an opening, and you're served a hard question. The combat includes punch→punch→kick chains, uppercut launchers with juggles, sweeps, rush punches, teleports, energy blasts, super beams with cut-ins, **beam struggles** (mash to win), hit-stop, wall bounces and knockdowns. Rooms use 6-letter codes (up to 8 people: two fight, everyone else studies and spectates), and friends are added by username with invites. There's also a CPU opponent. The server runs the fight at 30 ticks/second so nobody can cheat.
- **🪙 Tokens + 🥋 Fighter Locker**: win fights to earn 🪙 (10 vs players, capped at 100/day; 2 vs CPU). Make a fighter with the **Basic Maker** (🪙 20: hair, outfit, colors) or the **Sprite Editor** (🪙 100: draw every frame yourself with pencil, fill, eyedropper, palette, undo, frames, onion skin and a pose guide to trace). Custom sound effects cost 🪙 +10. Fighters start as editable drafts. **Publish** sets your price (🪙 10–500) and locks the skin forever, and you earn 25% of every sale.
- **🔊 Uploaded sound effects**: creators can upload their own fighter sounds (any audio file). The browser trims each one to a short clip (max 1.5 s) and converts it to a small WAV, and the server only accepts real, short WAV files. Every upload is tied to an account.
- **🛡️ Moderation (server owner only)**: players can **⚑ report** skins and players. The Admin panel (🛡️ in the top bar) has a reports queue; skin actions (**unlist** from the shop, **ban** everywhere, **delete**); player punishments (**warning**, **suspension** for 1 day to 3 months, or **permanent ban**, always with a reason the player sees, plus an option to pull all their skins from the shop); lifting punishments early; and a full moderation log. Suspended players are kicked from matches and blocked from logging in until it ends.
- **🔥 Best sellers**: the top 5 sellers are shown at the top of the marketplace, which can be sorted by best selling, newest or price.
- **👪 Kids' privacy (COPPA-style)**: a neutral age gate; under-13 "cabined" accounts (study + CPU fights work right away, while social, public and AI features stay off until a parent approves); an email notice to parents with a **Parent Dashboard** (choose features, download data, delete the account); anonymous nicknames in multiplayer; stronger verification required for AI and public publishing; automatic deletion of unapproved accounts after 14 days; "download/delete my data" for everyone; and a privacy policy page. **Read [COMPLIANCE.md](COMPLIANCE.md): code alone doesn't make a site compliant.**
- **Game feel**: XP, levels, combos, daily streaks, 1–3 star mastery per lesson, a lesson map, confetti, and synthesized sound effects (mutable).
- **Any subject**: math, physics, chemistry, history, Spanish, English, engineering, and more.

## Quick start

Requires **Node.js 22.13+** (uses the built-in SQLite).

```bash
npm install
cp .env.example .env      # optional: add a free GEMINI_API_KEY (or a paid ANTHROPIC_API_KEY)
npm start                 # http://localhost:3000
```

`npm start` loads `.env` automatically. `.env` is in `.gitignore`, so your key is never committed.

**No API key?** Uploading creates a sample unit so you can try the app, and you can build real units for free with the chatbot import. See **Using it for free** below.

Get an API key at <https://console.anthropic.com>. You pay per use.

## Using it for free

There are three ways to run Project Study, and two of them cost nothing.

| Option | Cost | Unit quality | Feedback on wrong answers | Tutor chat |
|---|---|---|---|---|
| **A. Free chatbot import** (no key) | Free | Good (uses whatever chatbot you pick) | Explanations and visuals written in advance for each wrong choice / common mistake | ✗ |
| **B. Free Gemini API key** | Free, with daily limits | Decent; weaker at multi-step math than paid models | Written about *your* exact answer | ✓ |
| **C. Claude API key** | Paid per use | Best | Written about *your* exact answer | ✓ |

### A. Free chatbot import (no key at all)
1. In the app, click **🆓 Free: build it with any chatbot** and copy the prompt.
2. Open a free chatbot (claude.ai, gemini.google.com, or chatgpt.com), **attach your PDF**, paste the prompt, and send.
3. Paste its whole reply back into the app and click **Import**.

Free chatbots have message limits too, but one unit is one message. If a long unit gets cut off, type `continue` and paste both parts.

### B. Free Gemini API key
1. Get a key at <https://aistudio.google.com/apikey>. Sign in with a Google account; no credit card needed.
2. Create a file named `.env` in the project folder (in Codespaces too) containing `GEMINI_API_KEY=your-key`, or add a Codespaces secret named `GEMINI_API_KEY` instead.
3. Restart the app. It checks which free Gemini models your key can use and picks the newest one automatically. The startup log shows which models it picked.

Things to know about the free tier:
- **Daily limits are small and change often.** The bigger "Flash" model may allow only a few dozen requests per day. The app builds units with Flash, does grading and tutoring with "Flash-Lite" (higher limits), and switches models when one runs out. If both run out, wait until the next day. See your real limits in Google AI Studio.
- **Google may use free-tier data to improve its products.** Don't upload anything personal.
- **The free model makes more mistakes.** Double-check answer keys that look wrong.

## Put it online for free

See **[DEPLOY.md](DEPLOY.md)**: Render (free web service) + Neon (free Postgres that keeps your data safe across restarts).

## Run it in GitHub Codespaces (no install needed)

1. On the repo page, click **Code → Codespaces → Create codespace on main**. It installs everything automatically (Node 22 is pinned in `.devcontainer/`).
2. In the terminal, run `npm start`.
3. Click **Open in Browser** on the popup for port 3000 (or use the **Ports** tab).

**To use AI in Codespaces:** add your key as a Codespaces secret, not in a file. Go to GitHub **Settings → Codespaces → Secrets → New secret**, name it `GEMINI_API_KEY` (free) or `ANTHROPIC_API_KEY` (paid), and give this repo access. Then restart the codespace. The server reads the key from the environment automatically.

Notes:
- The forwarded port is **private** by default (only you can open it). Don't make it public unless you mean to share your API bill.
- Codespaces stop after ~30 minutes idle. Your accounts and units in `data/` persist in that codespace until you delete it, but not across different codespaces.
- Free GitHub accounts get a monthly allowance of Codespaces hours; check your usage under Settings → Billing.

## How it works

| Piece | What it does |
|---|---|
| `server.js` | Express API: accounts, classes and units, uploads, grading, XP |
| `lib/ai.js` | Every AI call (Claude or Gemini). PDFs go straight to the model, which reads text, tables, and diagrams |
| `lib/gemini.js` | Free Gemini provider: auto-picks models and switches when the free quota runs out |
| `lib/normalize.js` | Repairs incomplete AI or chatbot JSON so it still imports |
| `lib/importPrompt.js` | The copy-paste prompt for the free chatbot import |
| `lib/schemas.js` | Strict JSON schemas for lessons, questions, grades, and visuals |
| `lib/check.js` | Free instant checks (equivalent numbers, fractions, algebraic expressions) that run before any AI call |
| `lib/images.js` | Wikimedia Commons image search with author and license attribution |
| `public/visuals.js` | Turns visual specs into interactive graphs, vectors, timelines, and more |
| `public/sound.js` | Web Audio sound effects; no audio files needed |

**Safety design:** the AI never writes HTML, CSS, or JavaScript that runs in your browser. It returns structured data (for example, "graph `2*3^(x-1)` from x=0 to 4"), and the app draws it. All AI text is sanitized, a strict Content-Security-Policy is set, and only images from `upload.wikimedia.org` are allowed.

## Cost control

- Correct answers that the local checker can verify cost **$0**. Only wrong or ambiguous answers call the AI.
- Multiple-choice feedback is generated up front with the unit, so a wrong MCQ costs nothing except the optional "similar question".
- Each user is limited to `AI_CALLS_PER_HOUR` AI calls per hour (default 80).
- Generating a unit from a multi-page test is the most expensive call. Expect a few cents to a few tens of cents per unit, depending on length.

## Before you publish this for other students

Read this first:

1. **API bill.** Every user spends *your* API credits. Add per-user daily caps, bring-your-own-key, or a payment plan before you open it up.
2. **Hosting.** Use a host with a persistent disk for `data/` (SQLite and uploads), and set `NODE_ENV=production` behind HTTPS so cookies are `Secure`.
3. **Accounts.** There is no password reset, email verification, or CAPTCHA yet.
4. **Privacy and minors.** If users are under 13 (US), COPPA applies. Write a privacy policy that says uploads are sent to Anthropic for processing.
5. **Academic integrity and copyright.** Teachers' tests are their property. Encourage uploading study guides and notes, not live exams.
6. **AI answer keys can be wrong.** The prompt asks Claude to double-check its answers, but add a "report this question" button before trusting it at scale.

## License

MIT
