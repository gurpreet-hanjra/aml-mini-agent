# aml-mini-agent

A toy AML investigation agent: an LLM (Gemini, free tier), two tools, a loop. Built to
understand how agents work. Read `SPEC.md` first.

## Setup
```bash
npm install
npm run typecheck
export GEMINI_API_KEY=...          # your key from Google AI Studio, set it yourself
# optional: export GEMINI_MODEL=... if the default model name errors
npm start
```

## Your task
Implement the loop in `src/agent.ts` (marked TODO). Everything else is done:
- `src/types.ts` — the result schema (zod) and the event union (the UI contract)
- `src/data.ts` — mock "Sunny Bakery" account and sanctions list
- `src/tools.ts` — tool definitions (Gemini function declarations) + implementations
- `src/index.ts` — prints events, standing in for the frontend

When it runs, do the four experiments at the end of `SPEC.md` and note one surprise from each.
