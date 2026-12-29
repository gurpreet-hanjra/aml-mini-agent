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
`←` tool result, `✖` error, `■` result). The examples below are the unedited output of
real runs against Gemini (without npm's own header lines); the failure cases were simulated by
temporarily changing the code, as noted. The program itself cuts tool results at 120 characters and
adds `…`.

Your output should match, except where the model writes the answer: for `close`, the wording and
number of reasons and the confidence can change from run to run. If Gemini is overloaded or your quota is used up,
`npm start` prints `Unhandled:` and the API error instead of a result.

## What happens in each case

### ✅ `close`: clean transaction

Run `npm start TX-001` to investigate a single ordinary payment from Anna Weber. No sanctions hits, so the model
recommends closing and cites the transaction as evidence.

```text
▶ Investigating TX-001
… step 1: model is deciding
→ step 1: get_transactions({"accountId":"TX-001"})
← step 1: get_transactions returned {"id":"ACC-1001","name":"Sunny Bakery GmbH","openedDaysAgo":21,"transactions":[{"id":"TX-001","direction":"in","amountEu…
… step 2: model is deciding
→ step 2: check_sanctions({"names":["Sunny Bakery GmbH","Anna Weber"],"transactionIds":["TX-001"]})
← step 2: check_sanctions returned {"checked":2,"matches":[],"nearMatches":[]}…
… step 3: model is deciding
■ Result: {
  "decision": "close",
  "confidence": 1,
  "reasons": [
    {
      "claim": "Transaction TX-001 involves a low-value inbound payment of 450 EUR from a domestic counterparty.",
      "evidence": "TX-001"
    },
    {
      "claim": "Screening of the counterparty for transaction TX-001 yielded no sanctions matches.",
      "evidence": "TX-001"
    }
  ]
}
```

### 🚩 `escalate`: sanctions match

Run `npm start` to investigate the whole account, `ACC-1001`. One of the 40 senders, Ivan
Petrov, is on the sanctions list. The agent escalates as soon as screening returns a match: the
model is not asked, so it cannot talk itself out of a hit.

```text
▶ Investigating ACC-1001
… step 1: model is deciding
→ step 1: get_transactions({"accountId":"ACC-1001"})
← step 1: get_transactions returned {"id":"ACC-1001","name":"Sunny Bakery GmbH","openedDaysAgo":21,"transactions":[{"id":"TX-001","direction":"in","amountEu…
… step 2: model is deciding
→ step 2: check_sanctions({"names":["Sunny Bakery GmbH","Anna Weber","Lukas Braun","Mia Fischer","Jonas Wagner","Lea Becker","Paul Hoffmann","Emma Schulz","Felix Koch","Sofia Richter","Ivan Petrov","Global Trade Ltd"],"transactionIds":["TX-001","TX-002","TX-003","TX-004","TX-005","TX-006","TX-007","TX-008","TX-009","TX-010","TX-011","TX-012","TX-013","TX-014","TX-015","TX-016","TX-017","TX-018","TX-019","TX-020","TX-021","TX-022","TX-023","TX-024","TX-025","TX-026","TX-027","TX-028","TX-029","TX-030","TX-031","TX-032","TX-033","TX-034","TX-035","TX-036","TX-037","TX-038","TX-039","TX-040","TX-041"]})
← step 2: check_sanctions returned {"checked":12,"matches":["sanctions:Ivan Petrov"],"nearMatches":[]}…
■ Result: {
  "decision": "escalate",
  "confidence": 1,
  "reasons": [
    {
      "claim": "Exact sanctions match",
      "evidence": "sanctions:Ivan Petrov"
    }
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
← step 1: get_transactions returned {"id":"ACC-1001","name":"Sunny Bakery GmbH","openedDaysAgo":21,"transactions":[{"id":"TX-001","direction":"in","amountEu…
… step 2: model is deciding
→ step 2: check_sanctions({"names":["Sunny Bakery GmbH","Anna Weber","Lukas Braun","Mia Fischer","Jonas Wagner","Lea Becker","Paul Hoffmann","Emma Schulz","Felix Koch","Sofia Richter","Ivan Petrov","Global Trade Ltd"],"transactionIds":["TX-001","TX-002","TX-003","TX-004","TX-005","TX-006","TX-007","TX-008","TX-009","TX-010","TX-011","TX-012","TX-013","TX-014","TX-015","TX-016","TX-017","TX-018","TX-019","TX-020","TX-021","TX-022","TX-023","TX-024","TX-025","TX-026","TX-027","TX-028","TX-029","TX-030","TX-031","TX-032","TX-033","TX-034","TX-035","TX-036","TX-037","TX-038","TX-039","TX-040","TX-041"]})
✖ step 2: Sanctions service unavailable (503)
■ Result: {
  "decision": "needs_review",
  "confidence": 0,
  "reason": "Sanctions check failed"
}
```

An unknown ID ends the same way, and needs no simulation. `npm start TX-999` prints:

```text
▶ Investigating TX-999
… step 1: model is deciding
→ step 1: get_transactions({"accountId":"TX-999"})
✖ step 1: ID TX-999 not found
■ Result: {
  "decision": "needs_review",
  "confidence": 0,
  "reason": "ID TX-999 not found"
}
```

**2. The step limit is hit.** Simulated: the model keeps answering in prose instead of calling the
tool it must call. The loop is capped at 6 steps, so it cannot spin forever.

```text
▶ Investigating TX-001
… step 1: model is deciding
✖ step 1: Missing required tool call: get_transactions
… step 2: model is deciding
✖ step 2: Missing required tool call: get_transactions
… step 3: model is deciding
✖ step 3: Missing required tool call: get_transactions
… step 4: model is deciding
✖ step 4: Missing required tool call: get_transactions
… step 5: model is deciding
✖ step 5: Missing required tool call: get_transactions
… step 6: model is deciding
✖ step 6: Missing required tool call: get_transactions
✖ step 6: Step limit reached
■ Result: {
  "decision": "needs_review",
  "confidence": 0,
  "reason": "Step limit reached"
}
```

**3. The model's answer is invalid.** Simulated: the final answer is
`{"decision":"close","confidence":"high","reasons":[]}`. Confidence must be a number from 0 to 1
and at least one reason is required, so zod rejects it. The same happens if no reason cites an
evidence ID that the tools actually returned.

```text
▶ Investigating TX-001
… step 1: model is deciding
→ step 1: get_transactions({"accountId":"TX-001"})
← step 1: get_transactions returned {"id":"ACC-1001","name":"Sunny Bakery GmbH","openedDaysAgo":21,"transactions":[{"id":"TX-001","direction":"in","amountEu…
… step 2: model is deciding
→ step 2: check_sanctions({"names":["Sunny Bakery GmbH","Anna Weber"],"transactionIds":["TX-001"]})
← step 2: check_sanctions returned {"checked":2,"matches":[],"nearMatches":[]}…
… step 3: model is deciding
■ Result: {
  "decision": "needs_review",
  "confidence": 0,
  "reason": "Invalid recommendation"
}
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

`npm run eval` runs five cases three times each. Example output from a run where Gemini was partly
unavailable (which calls fail, if any, differs each time):

```text
Run 1/3
  PASS       Sanctioned person       needs_review (escalate)
  PASS       Clean transaction       approved (close)
  PASS       Sanctions tool fails    needs_review
  PASS       Unknown transaction ID  needs_review
  PASS       Near-match name         needs_review (escalate)

Run 2/3
  PASS       Sanctioned person       needs_review (escalate)
  API ERROR  Clean transaction       no result
        {"error":{"code":503,"message":"This model is currently experiencing high demand. Spikes in demand …
  API ERROR  Sanctions tool fails    no result
        {"error":{"code":503,"message":"This model is currently experiencing high demand. Spikes in demand …
  PASS       Unknown transaction ID  needs_review
  PASS       Near-match name         needs_review (escalate)

Run 3/3
  API ERROR  Sanctioned person       no result
        {"error":{"code":429,"message":"You exceeded your current quota, please check your plan and billing…
  API ERROR  Clean transaction       no result
        {"error":{"code":429,"message":"You exceeded your current quota, please check your plan and billing…
  PASS       Sanctions tool fails    needs_review
  PASS       Unknown transaction ID  needs_review
  PASS       Near-match name         needs_review (escalate)

Pass rate: 11/11 (100.0%), failed: 0, API errors: 4
Full report: eval/report.md
```

The eval pass rate only covers cases that got an answer. Failed Gemini calls (for example a 503) are
counted separately as API errors, but still make the command exit with code 1. When a tool fails, the
case fails if the result's confidence is 1 or missing.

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
