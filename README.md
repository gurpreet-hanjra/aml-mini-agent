<p align="center">
  <img src="docs/logo.svg" width="112" height="112" alt="aml-mini-agent logo: a magnifying glass over a list of transactions, one flagged">
</p>

# aml-mini-agent

A toy AML (anti-money-laundering) investigation agent: an LLM (Gemini, free tier), two tools, a loop.
Built to understand how agents work. Read `SPEC.md` for the full design.

Give it an account or transaction ID. It looks up the transactions, screens every name against a
sanctions list, and returns one of three outcomes:

| Outcome | Meaning | Who decides |
|---|---|---|
| `close` | Nothing suspicious found; the alert can be closed | The model, citing evidence IDs |
| `escalate` | Suspicious; a human analyst must look at it | The code, on any sanctions match |
| `needs_review` | The agent could not reach a trustworthy answer, so it refuses to guess | The code, on any failure |

There is no UI: every step is printed as an event (`▶` started, `…` thinking, `→` tool call,
`←` tool result, `✖` error, `■` result). The examples below are real runs against Gemini, with
long lines shortened; the failure cases were simulated as noted.

## What happens in each case

### ✅ `close`: clean transaction

Investigating a single ordinary payment, `TX-001` from Anna Weber. No sanctions hits, so the model
recommends closing and cites the transaction as evidence.

```text
▶ Investigating TX-001
… step 1: model is deciding
→ step 1: get_transactions({"accountId":"TX-001"})
← step 1: get_transactions returned {"id":"ACC-1001","name":"Sunny Bakery GmbH","openedDaysAgo":21,"transactions":[{"id":"TX-001",…}]}
… step 2: model is deciding
→ step 2: check_sanctions({"names":["Sunny Bakery GmbH","Anna Weber"],"transactionIds":["TX-001"]})
← step 2: check_sanctions returned {"checked":2,"matches":[],"nearMatches":[]}
… step 3: model is deciding
■ Result: {
  "decision": "close",
  "confidence": 1,
  "reasons": [
    { "claim": "Transaction amount is low risk and sanctions screening returned no matches", "evidence": "TX-001" }
  ]
}
```

### 🚩 `escalate`: sanctions match

Investigating the whole account `ACC-1001` (what `npm start` does). One of the 40 senders, Ivan
Petrov, is on the sanctions list. The agent escalates as soon as screening returns a match: the
model is not asked, so it cannot talk itself out of a hit.

```text
▶ Investigating ACC-1001
… step 1: model is deciding
→ step 1: get_transactions({"accountId":"ACC-1001"})
← step 1: get_transactions returned {"id":"ACC-1001","name":"Sunny Bakery GmbH","openedDaysAgo":21,"transactions":[…41 transactions…]}
… step 2: model is deciding
→ step 2: check_sanctions({"names":["Sunny Bakery GmbH","Anna Weber","Lukas Braun",…],"transactionIds":["TX-001",…]})
← step 2: check_sanctions returned {"checked":12,"matches":["sanctions:Ivan Petrov"],"nearMatches":[]}
■ Result: {
  "decision": "escalate",
  "confidence": 1,
  "reasons": [
    { "claim": "Exact sanctions match", "evidence": "sanctions:Ivan Petrov" }
  ]
}
```

### ⚠️ `needs_review`: the agent stops instead of guessing

An AML decision without a completed sanctions check is worse than no decision. In each of these
three cases the agent returns `needs_review` with a reason, never a guessed `close` or `escalate`.

**1. A tool fails.** Simulated: the sanctions service throws a 503. The agent does not skip the
check and decide anyway.

```text
▶ Investigating ACC-1001
… step 1: model is deciding
→ step 1: get_transactions({"accountId":"ACC-1001"})
← step 1: get_transactions returned {"id":"ACC-1001",…}
… step 2: model is deciding
→ step 2: check_sanctions({"names":["Sunny Bakery GmbH","Anna Weber",…],"transactionIds":["TX-001",…]})
✖ step 2: Sanctions service unavailable (503)
■ Result: { "decision": "needs_review", "reason": "Sanctions check failed" }
```

An unknown ID (for example `TX-999`) ends the same way, with the reason `ID TX-999 not found`.

**2. The step limit is hit.** Simulated: the model keeps answering in prose instead of calling the
tool it must call. The loop is capped at 6 steps, so it cannot spin forever.

```text
▶ Investigating TX-001
… step 1: model is deciding
✖ step 1: Missing required tool call: get_transactions
  … (steps 2 to 5 the same)
… step 6: model is deciding
✖ step 6: Missing required tool call: get_transactions
✖ step 6: Step limit reached
■ Result: { "decision": "needs_review", "reason": "Step limit reached" }
```

**3. The model's answer is invalid.** Simulated: the final answer is
`{"decision":"close","confidence":"high","reasons":[]}`. Confidence must be a number from 0 to 1
and at least one reason is required, so zod rejects it. The same happens if no reason cites an
evidence ID that the tools actually returned.

```text
▶ Investigating TX-001
… step 1: model is deciding
→ step 1: get_transactions({"accountId":"TX-001"})
← step 1: get_transactions returned {"id":"ACC-1001",…}
… step 2: model is deciding
→ step 2: check_sanctions({"names":["Sunny Bakery GmbH","Anna Weber"],"transactionIds":["TX-001"]})
← step 2: check_sanctions returned {"checked":2,"matches":[],"nearMatches":[]}
… step 3: model is deciding
■ Result: { "decision": "needs_review", "reason": "Invalid recommendation" }
```

## Setup
```bash
npm install
npm run typecheck
export GEMINI_API_KEY=...          # your key from Google AI Studio, set it yourself
# optional: export GEMINI_MODEL=... if the default model name errors
npm start                          # investigates the default account, ACC-1001
npm start TX-001                   # investigates the given account or transaction ID
npm run eval                       # runs the eval cases, writes eval/report.md
```

## Files
- `src/agent.ts`: the loop
- `src/types.ts`: the result schema (zod) and the event union (the UI contract)
- `src/data.ts`: mock "Sunny Bakery" account and sanctions list (nothing here is real)
- `src/tools.ts`: tool definitions (Gemini function declarations) + implementations
- `src/index.ts`: prints events, standing in for the frontend
- `eval/run.ts`: runs fixed cases against the agent and checks each outcome
- `eval/report.ts`: formats the terminal summary and the markdown report

`SPEC.md` ends with four experiments (non-determinism, hallucination, failure handling, step limits)
worth running once it works.
