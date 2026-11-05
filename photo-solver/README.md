# photo-solver

Snap a photo of a problem on your iPhone → a Cloudflare Worker sends it to **two vision LLMs
from different providers** → they solve it independently → if their final answers differ, they
**debate** for up to 2 rounds (each sees the other's reasoning and defends or concedes) → you get
a notification with the answer.

```
iPhone Shortcut ──POST JPEG──▶ Worker ──┬─▶ Model A: Gemini Flash ─┐
                                        └─▶ Model B: OpenAI / Groq ┴─▶ compare ─▶ debate ≤2 ─▶ JSON
```

## Response

```json
{
  "answer": "3/4",
  "agreed": true,
  "rounds": 1,
  "model_a": "gemini:gemini-2.5-flash",
  "model_b": "openai:gpt-4.1-mini",
  "reasoning_summary": "openai:gpt-4.1-mini conceded in round 1. Total area is ...",
  "answers": { "a": "3/4", "b": "0.75" }
}
```

| field | meaning |
|---|---|
| `answer` | Final answer. If the models never agree it is `"<A> (A) vs <B> (B)"`. |
| `agreed` | `true` when the normalized answers match. |
| `rounds` | Debate rounds run: `0` = agreed on the first try, max `2`. |
| `model_a` / `model_b` | `provider:model` of each solver. |
| `reasoning_summary` | Short reasoning of the winning model (or both, if no consensus). |
| `answers` | Each model's last final answer (extra field, handy when `agreed=false`). |

If one provider errors, you still get the other model's answer with `agreed: false` and the
error noted in `reasoning_summary`.

## How it works

- **Strict JSON answers.** Each model must reply with
  `{"problem","reasoning","final_answer"}` (debate rounds add `"decision": "defend"|"concede"`).
  Gemini uses `responseSchema`; OpenAI/Groq use `response_format: json_object`. The parser also
  tolerates ```` ```json ```` fences and stray prose.
- **Answer normalization** (`src/normalize.ts`) before comparing: fractions, mixed numbers,
  decimals, percentages, scientific notation, currency, thousands separators, trailing units
  (`12 cm` = `12`), `x = …` prefixes, LaTeX `\frac` / `\boxed`, multiple-choice letters
  (`B` = `(b)`), and multi-value answers compared as sets (`x = 2 or x = -3` = `-3, 2`).
  Rounded decimals match exact values at the decimal's precision when it has ≥2 places
  (`1/3` = `0.333`, but `3/4` ≠ `0.7`).
- **Rate limits.** Every provider call retries on 429 / 408 / 5xx / network errors with
  exponential backoff + jitter (4 retries, 0.5 s → 8 s), honoring `Retry-After`.
- **Low token use.** Terse prompts; Gemini `mediaResolution: LOW` and a capped thinking budget;
  OpenAI `detail: "low"` (~85 image tokens); the Shortcut resizes the photo to 1024 px before
  upload; debate rounds send only text (the one-line problem restatement + both reasonings),
  not the image again (set `DEBATE_INCLUDE_IMAGE=true` to change that for diagram-heavy problems).
  Optional server-side resize via a Cloudflare Images binding (see `wrangler.toml`).

## Deploy (Cloudflare Workers free tier)

Prereqs: Node 20+, a free Cloudflare account, a
[Gemini API key](https://aistudio.google.com/apikey), and an
[OpenAI key](https://platform.openai.com/api-keys) **or** a [Groq key](https://console.groq.com/keys).

```bash
cd photo-solver
npm install
npx wrangler login
```

Set secrets (they're stored encrypted in Cloudflare — never put keys in `wrangler.toml` or git):

```bash
npx wrangler secret put GEMINI_API_KEY
```

```bash
npx wrangler secret put OPENAI_API_KEY
```

Or, to use Groq as model B instead, set `SECOND_PROVIDER = "groq"` in `wrangler.toml` and:

```bash
npx wrangler secret put GROQ_API_KEY
```

Protect your endpoint so strangers can't spend your quota (recommended). Generate a token and
paste it when prompted:

```bash
openssl rand -hex 24
```

```bash
npx wrangler secret put AUTH_TOKEN
```

Deploy:

```bash
npx wrangler deploy
```

Wrangler prints your URL, e.g. `https://photo-solver.<your-subdomain>.workers.dev`. Test it:

```bash
curl -X POST "https://photo-solver.<your-subdomain>.workers.dev/solve" -H "Authorization: Bearer <AUTH_TOKEN>" -H "Content-Type: image/jpeg" --data-binary @problem.jpg
```

### Configuration (`[vars]` in `wrangler.toml`)

| var | default | |
|---|---|---|
| `SECOND_PROVIDER` | `openai` | `openai` or `groq` |
| `GEMINI_MODEL` | `gemini-2.5-flash` | any Gemini vision model |
| `OPENAI_MODEL` | `gpt-4.1-mini` | any OpenAI vision chat model |
| `GROQ_MODEL` | `meta-llama/llama-4-scout-17b-16e-instruct` | any Groq vision model |
| `OPENAI_IMAGE_DETAIL` | `low` | `low` / `auto` / `high` |
| `MAX_DEBATE_ROUNDS` | `2` | 0–2 |
| `DEBATE_INCLUDE_IMAGE` | `false` | re-send image in debate rounds |

### Local development

```bash
cp .dev.vars.example .dev.vars   # fill in real keys; .dev.vars is git-ignored
npm run dev
```

### Tests (no API keys needed)

Both providers are mocked, so the whole suite runs offline:

```bash
npm test
```

Covers: agree on first try, disagree then converge, never converge (`agreed=false`), answer
normalization, 429 retry/backoff, provider request shapes, and the HTTP handler (raw / multipart /
JSON uploads, auth, bad input).

## iOS Shortcut setup

1. Open **Shortcuts** → **+** (new shortcut). Name it **Solve Photo**.
2. Add **Take Photo**. (Turn off *Show Camera Preview* only if you want instant capture.)
   - Tip: use **Select Photos** instead to pick from your library.
3. Add **Resize Image** → set *Width* to `1024` (leave height auto). Keeps uploads small and
   tokens low.
4. Add **Convert Image** → *Convert* **Resized Image** *to* **JPEG**; tap the arrow and set
   *Quality* to ~`0.7` and turn **Preserve Metadata** off. (iPhone photos are HEIC by default,
   which the worker rejects.)
5. Add **Get Contents of URL**:
   - URL: `https://photo-solver.<your-subdomain>.workers.dev/solve`
   - Tap **Show More**:
     - *Method*: **POST**
     - *Headers*: add `Authorization` = `Bearer <your AUTH_TOKEN>`
       (and optionally `Content-Type` = `image/jpeg`)
     - *Request Body*: **File** → choose the **Converted Image** variable.
6. Add **Get Dictionary Value** → *Get* **Value** *for* `answer` *in* **Contents of URL**.
   (Optional: add another for `agreed`.)
7. Add **Show Notification** → body: the **Dictionary Value** (e.g. `Answer: [Dictionary Value]`).
   Use a **Text** action first if you want to combine `answer`, `agreed` and `rounds`.
8. Run it. Optionally add it to your Home Screen, Action Button, or Back Tap
   (Settings → Accessibility → Touch → Back Tap).

The worker also accepts `multipart/form-data` (Request Body: **Form**, any field name, type
*File*) and JSON `{"image": "<base64>"}` if you prefer those.

**Troubleshooting**: `401` → token/header mismatch; `415` → add the Convert to JPEG step;
`413` → add Resize Image; `502` → a provider failed (detail in the response; check
`npx wrangler tail`).
