<p align="center">
  <img src="./assets/logo.png" alt="PromptDeck logo" width="132"/>
</p>

<h1 align="center">🚀 PromptDeck</h1>

<h3 align="center">
The Open Source Platform for Building, Testing, Comparing & Evaluating LLM Prompts
</h3>

<p align="center">
Build once • Compare any model • Evaluate responses • Track costs • Experiment faster
</p>

<p align="center">
<img src="https://img.shields.io/github/license/NotHarshhaa/promptdeck?style=for-the-badge"/>
<img src="https://img.shields.io/github/stars/NotHarshhaa/promptdeck?style=for-the-badge"/>
<img src="https://img.shields.io/github/issues/NotHarshhaa/promptdeck?style=for-the-badge"/>
<img src="https://img.shields.io/github/last-commit/NotHarshhaa/promptdeck?style=for-the-badge"/>
<img src="https://img.shields.io/badge/Python-3.11+-blue?style=for-the-badge"/>
<img src="https://img.shields.io/badge/Next.js-Frontend-black?style=for-the-badge"/>
</p>

<p align="center">
<a href="./assets/screenshots/playground.webp">
<picture>
<source media="(prefers-color-scheme: dark)" srcset="./assets/screenshots/playground-dark.webp">
<img src="./assets/screenshots/playground.webp" alt="The PromptDeck playground: a code review reply with highlighted code and a table, beside the model settings" width="100%">
</picture>
</a>
</p>

---

## ✨ Overview

**PromptDeck** is an open-source AI engineering platform that lets developers interact with multiple LLM providers through a single interface.

Instead of switching between ChatGPT, Claude, Gemini, Ollama, and a dozen other tools, PromptDeck brings prompt testing, model comparison, evaluation, and cost tracking into one workspace.

> **Status:** Early-stage / actively developed. See [Roadmap](#️-roadmap) for what's shipped vs. planned — the feature list below is marked accordingly.

---

## 🎯 Why PromptDeck?

AI developers currently stitch together multiple disconnected tools:

- ChatGPT / provider consoles for chatting
- OpenRouter for unified APIs
- Promptfoo for evaluations
- LangSmith for tracing
- Postman for API testing
- Spreadsheets for cost tracking
- Notes apps for prompt storage

PromptDeck consolidates these into one platform instead of one more tab.

---

## 📸 Screenshots

Click any picture to see it full size. They show the real app with sample data; `demo-large` and `demo-small` stand in for the models you connect.

### Compare models side by side

Send one prompt to up to five models and see each reply with its speed, tokens and cost.

<a href="./assets/screenshots/compare-models.webp"><img src="./assets/screenshots/compare-models.webp" alt="Compare models: one prompt answered by two models side by side, with the faster one marked" width="100%"></a>

### Keep and improve prompts

<table>
<tr>
<td width="50%" valign="top">
<a href="./assets/screenshots/prompt-library.webp"><img src="./assets/screenshots/prompt-library.webp" alt="Prompt library with five saved prompts and category filters"></a>
<p><b>Prompt library</b><br>Save prompts by category, with blanks to fill in each time.</p>
</td>
<td width="50%" valign="top">
<a href="./assets/screenshots/prompt-versions.webp"><img src="./assets/screenshots/prompt-versions.webp" alt="Two versions of a prompt compared line by line"></a>
<p><b>Version history</b><br>Compare any version with the current one, line by line, and restore it.</p>
</td>
</tr>
</table>

### Check quality before you ship

<table>
<tr>
<td width="50%" valign="top">
<a href="./assets/screenshots/test-suites.webp"><img src="./assets/screenshots/test-suites.webp" alt="Test suite results: three cases against two models"></a>
<p><b>Test suites</b><br>Run the same cases on several models and see which ones pass.</p>
</td>
<td width="50%" valign="top">
<a href="./assets/screenshots/evaluations.webp"><img src="./assets/screenshots/evaluations.webp" alt="An evaluation where a reply meets one of two rules"></a>
<p><b>Evaluations</b><br>Check a single reply against your own rules, without calling a model.</p>
</td>
</tr>
<tr>
<td width="50%" valign="top">
<a href="./assets/screenshots/safety-checks.webp"><img src="./assets/screenshots/safety-checks.webp" alt="Safety check marking an email address, a phone number and a password"></a>
<p><b>Safety checks</b><br>Find keys, passwords and personal details before a prompt leaves your hands.</p>
</td>
<td width="50%" valign="top">
<a href="./assets/screenshots/exports.webp"><img src="./assets/screenshots/exports.webp" alt="Export screen previewing a run as Markdown"></a>
<p><b>Exports</b><br>Preview a run as Markdown, a web page, CSV or JSON, then download it.</p>
</td>
</tr>
</table>

### See what you ran and what it cost

<table>
<tr>
<td width="50%" valign="top">
<a href="./assets/screenshots/usage.webp"><img src="./assets/screenshots/usage.webp" alt="Usage screen with a daily token chart and a table by model"></a>
<p><b>Usage and cost</b><br>Daily tokens, runs and estimated cost, with a breakdown by model.</p>
</td>
<td width="50%" valign="top">
<a href="./assets/screenshots/run-history.webp"><img src="./assets/screenshots/run-history.webp" alt="Run history grouped by day with pinned runs first"></a>
<p><b>Run history</b><br>Every conversation, searchable by title, prompt or reply.</p>
</td>
</tr>
<tr>
<td width="50%" valign="top">
<a href="./assets/screenshots/providers.webp"><img src="./assets/screenshots/providers.webp" alt="Providers screen with one connected provider and four to add"></a>
<p><b>Providers</b><br>Test connected keys and see how to add the rest.</p>
</td>
<td width="50%" valign="top">
<a href="./assets/screenshots/command-menu.webp"><img src="./assets/screenshots/command-menu.webp" alt="Command menu open over the playground"></a>
<p><b>Command menu</b><br>Press Ctrl+K or ⌘K to jump to any screen, run or template.</p>
</td>
</tr>
</table>

### Works on a phone

<p align="center">
<a href="./assets/screenshots/phone-playground.webp"><img src="./assets/screenshots/phone-playground.webp" alt="Playground on a phone" width="31%"></a>
<a href="./assets/screenshots/phone-menu.webp"><img src="./assets/screenshots/phone-menu.webp" alt="Navigation menu on a phone" width="31%"></a>
<a href="./assets/screenshots/phone-history.webp"><img src="./assets/screenshots/phone-history.webp" alt="Run history on a phone" width="31%"></a>
</p>

<details>
<summary><b>Sign-in screen for deployed copies</b></summary>
<br>
<a href="./assets/screenshots/sign-in.webp"><img src="./assets/screenshots/sign-in.webp" alt="Sign-in screen asking for the workspace password" width="100%"></a>
</details>

---

## 🚀 Quickstart

### Prerequisites
- Python 3.11+
- Node.js 20.9+
- Docker & Docker Compose (recommended)
- At least one provider API key (OpenAI, Gemini, Claude, etc.) or a local Ollama install

### Run with Docker (recommended)

```bash
git clone https://github.com/NotHarshhaa/promptdeck.git
cd promptdeck
cp .env.example .env   # add your API keys
docker compose up --build
```

App: `http://localhost:3000` · API: `http://localhost:8000`

### Run manually

```bash
# Backend
cd apps/api
pip install -r requirements.txt
uvicorn app.main:app --reload

# Frontend (new terminal)
cd apps/web
npm install
npm run dev
```

### Configure

Copy the template, then configure only the providers you intend to use:

```bash
cp .env.example .env
```

```env
# Set at least one; restart the API after changing it
OPENAI_API_KEY=
ANTHROPIC_API_KEY=
GEMINI_API_KEY=
GROQ_API_KEY=

# Local models; run Ollama separately
OLLAMA_BASE_URL=http://localhost:11434
```

### Deploy it

The web app and the API are hosted separately. The web app runs on Vercel or any Next.js host. The API needs a host that runs Docker and keeps a disk, because history is stored in SQLite.

On the **API host**, build from `apps/api`, mount a persistent disk at `/app/data`, and set:

| Variable | Value |
|---|---|
| `PROMPTDECK_PASSWORD` | The sign-in password, at least 12 characters |
| `CORS_ORIGINS` | The web app's address, such as `https://promptdeck.example.com` |
| `PROMPTDECK_DB_PATH` | `/app/data/promptdeck.db` |
| `GEMINI_API_KEY`, `GROQ_API_KEY`, … | At least one provider key |

On the **web host**, set `NEXT_PUBLIC_API_URL` to the API's `https://` address, then redeploy. It is built into the site, so never put a password or provider key in a `NEXT_PUBLIC_` variable.

One shared password protects everything, and everyone who signs in sees the same runs. Sessions last 7 days. Signing out clears the session from that browser; changing the password ends every session. With no password set, the API refuses requests that don't come from `localhost`. Run a single API process, because the limit on wrong passwords is kept in memory.

### Limit usage

The API checks these before it calls a model, for chat, comparisons and test suites alike. They apply even if you don't set them. `0` turns a limit off.

| Variable | Default | Limits |
|---|---|---|
| `PROMPTDECK_DAILY_RUNS` | `200` | Model calls a day |
| `PROMPTDECK_DAILY_TOKENS` | `300000` | Prompt and reply tokens a day |
| `PROMPTDECK_RUNS_PER_MINUTE` | `30` | Model calls in any 60 seconds |
| `PROMPTDECK_MAX_OUTPUT_TOKENS` | `8192` | Reply length of one run |
| `PROMPTDECK_MAX_INPUT_TOKENS` | `16000` | Prompt length of one run, including earlier turns (estimated high) |
| `PROMPTDECK_ALLOWED_MODELS` | empty | Models people may use, such as `google/gemini-3.8-flash`. Empty allows all |

The limits are shared by everyone, because everyone uses one password. Each comparison target and test case counts as a run. A run reserves the most it could use and is corrected when it finishes; a stopped run keeps its full reservation. Deleting history does not give usage back. Days reset at midnight UTC.

Prices differ widely between models, so set `PROMPTDECK_ALLOWED_MODELS` on a shared copy. Set a spending limit in your provider's console too: it still holds if a key leaks.

### How runs work

Every run calls a real model through LiteLLM; there is no simulated mode. A provider becomes selectable once its environment value is set on the API server, and API keys are never sent to the browser.

- **Models** are listed live from each provider for your credential. You can also enter an exact model ID.
- **Follow-up prompts** include the earlier answered turns of the conversation.
- **Temperature** is left at the model's default unless you set it, because many current models reject a custom value.
- **Stopping a run** saves the partial response.

PromptDeck persists conversations, messages, run latency, token counts, and estimated costs in local SQLite (`data/promptdeck.db` by default). The right-hand telemetry panel shows whether token counts came from the provider or were estimated. Costs come from known model prices and stay blank when the price is unknown.

### Run the backend tests

```bash
cd apps/api
pip install -r requirements-dev.txt
pytest
```

---

## ✨ Features

**Shipped (v0.1–v0.3):**
- 🤖 Multi-provider chat (OpenAI, Gemini, Claude, Groq, and Ollama via LiteLLM) with live model lists
- ⚡ Prompt playground — markdown replies, syntax highlighting, fill-in-the-blank `{{variables}}`, temperature/token controls
- 🔥 Streaming responses with multi-turn context
- 💬 Full conversation history with search across titles, prompts and replies, plus rename, pin and download
- 🔁 Regenerate a reply, or edit your last prompt and run it again
- ⌨️ Command menu (Ctrl+K or ⌘K) for screens, runs and templates
- 🔐 Server-side API keys, read from the environment
- 🔑 Password sign-in for deployed copies
- 🔗 Every screen and run has its own link, so back, reload and bookmarks work
- 🚦 Daily, per-minute and per-run usage limits, plus an allowed-models list
- 🌙 Dark/light mode, responsive UI
- 🔀 Side-by-side model comparison with stored response, latency, token, and cost data
- 📚 Reusable prompt library with categories, tags, immutable revisions, a line-by-line comparison of versions, and rollback
- 💰 Daily usage and cost trends, plus a breakdown by model, across runs, comparisons and test suites
- 📝 Response evaluations with several rules per check (contains, absence, exact match, JSON validity, and length)
- 🧪 Editable test suites with several rules per case, and a grid of recent results by model
- 👍 Human feedback controls for completed prompt runs
- 🛡️ On-demand scan that marks likely secrets and personal details in a prompt, and lets you choose what to redact
- 📤 Conversation exports in Markdown, JSON, CSV, and HTML, with a preview before you download

**Planned (v0.4+):**
- 📊 Response-time charts
- 📈 Advanced automated evaluations — hallucination detection, groundedness, toxicity, and faithfulness
- 📄 PDF reports and batch evaluation exports
- 🔌 LangGraph workflows, MCP support, plugin system

See the full breakdown in [Roadmap](#️-roadmap).

---

## 🏗️ Architecture

```
                        +----------------------+
                        |       Frontend       |
                        |   Next.js + React    |
                        +----------+-----------+
                                   │
                      REST + Server-Sent Events
                                   │
                    +--------------+--------------+
                    |         FastAPI API         |
                    +-------+-------------+-------+
                            │             │
                         SQLite        LiteLLM
                                          │
         +-----------+-----------+--------+--+-----------+
         │           │           │           │           │
      OpenAI      Gemini      Claude       Groq       Ollama
```

---

## 🛠 Tech Stack

| Layer | Tools |
|---|---|
| Frontend | Next.js, React, TypeScript, Tailwind CSS, shadcn/ui, React Aria |
| Backend | FastAPI, Python 3.11+, Pydantic v2, SQLite |
| AI | LiteLLM |
| Observability *(planned)* | OpenTelemetry, Langfuse, Prometheus, Grafana, Loki |
| Deployment | Docker, Docker Compose |

---

## 📂 Project Structure

```
promptdeck/
├── apps/
│   ├── api/           # FastAPI backend and tests
│   └── web/           # Next.js frontend
├── assets/            # Brand assets (logo SVG + PNG)
└── docker-compose.yml
```

---

## 🗺️ Roadmap

| Version | Focus |
|---|---|
| **v0.1** ✅ | Multi-provider chat, streaming, API keys, conversation history |
| **v0.2** ✅ | Model comparison, prompt library, cost tracking |
| **v0.3** ✅ | Prompt versioning, exports, assertion evaluations, analytics, test suites, feedback, safety checks |
| **v0.4** ⬜ | Advanced automated evaluations, benchmarks, reports |
| **v0.5** ⬜ | LangGraph workflows, MCP support, plugins, AI gateway |
| **v1.0** ⬜ | Teams, workspaces, RBAC, audit logs, usage limits |

---

## 🤝 Contributing

Contributions are welcome from developers of all experience levels — bug fixes, new provider integrations, docs, UI improvements, tests, and performance work.

`CONTRIBUTING.md` is on the way; until then, feel free to open an issue or PR directly.

---

## 📜 License

Licensed under the [MIT License](LICENSE).

---

## ❤️ Built For

PromptDeck is built for AI/LLM engineers, platform and MLOps engineers, DevOps engineers, researchers, and anyone building with generative AI who's tired of juggling five different tools to test a prompt.

---

<p align="center">
<strong>⭐ Star the repo if you believe open-source AI engineering tools should be accessible to everyone.</strong>
</p>
