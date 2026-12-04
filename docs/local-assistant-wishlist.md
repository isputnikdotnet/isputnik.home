# Local help assistant: wishlist

Status: future exploration · 2026-12-03. Moved out of
[application-setup-proposal.md](application-setup-proposal.md). Nothing here is
scheduled. Setup, help and settings search must keep working without it.

## The job

**Ask for help** on any page turns a question like "my movies have no pictures" into the
right help topic or guide: here, Movie information › Set up. The app supplies the
checks, explanations and buttons. The assistant only picks among them, or asks one
short clarifying question.

English only at first. The rest of the UI stays English and Russian as it is.

## Try the small thing first: semantic search, not a chat model

Most of the job is matching a question to one of a few hundred known destinations:
settings search entries (`features/control/search-index.ts`), help guides in
`docs/users/`, setup guides. That needs a **text-embedding model**, not a generative one:

- Tens of MB, CPU only, milliseconds per question. It could run in home itself or in the
  faces container next to SigLIP.
- The destinations are embedded once, when the index or guides change, and the question
  at ask time. The nearest few are shown as buttons.
- It cannot invent steps, leak configuration or follow instructions in page text. Its
  output is always one of our own links.
- Misspellings and paraphrases are covered well enough. Low similarity falls back to
  ordinary search and suggested questions.

Measure it against plain settings search on a set of real questions (including
misspellings, vague and unsupported ones) before considering anything larger.

## Only if that falls short: a tiny chat model

Candidate for evaluation: quantized **Qwen3 0.6B**, about 523 MB to download
([reference](https://ollama.com/library/qwen3:0.6b)). Qwen3 1.7B is about 1.4 GB
([reference](https://ollama.com/library/qwen3:1.7b)) and is considered only if 0.6B fails.

| Budget | Target |
| --- | --- |
| Memory | about 1–2 GB, to be measured |
| GPU | not required |
| Context | about 2,000 tokens: relevant help plus a little page context |
| Concurrency | one request at a time |

Its job stays narrow: pick a destination from a supplied list or ask a clarifying
question. A choice outside the list falls back to suggestions. The model's own
confidence is not trusted. Measure memory, start-up time, latency and accuracy while the
server is doing its normal work.

## Boundaries (either approach)

- Optional container or an existing compatible local service on the home network,
  reached through the apps gateway. No cloud models and no silent fallback to one.
  Downloading the model may need the internet once.
- Home owns conversations, permissions and action checks. The model gets filtered
  context only: no database, no document folders, no credentials, no private document
  text. Retrieved text is data, not instructions.
- Read-only diagnosis and opening existing guides. Changes go through the normal forms
  and confirmations. Credentials are typed into those forms, never into chat.
- Members get help within their own permissions. Admin checks never reveal admin
  configuration to them.

Adopt it only if it beats ordinary search on those tasks within the budget.
