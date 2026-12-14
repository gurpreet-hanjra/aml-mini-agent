# Mini AML investigation agent — spec

## Goal
Build a small agent that investigates one flagged account and returns a recommendation
(`close` or `escalate`) with evidence and confidence. It is a toy-scale version of an
AML investigation agent, built to learn first-hand how an agent works and where it fails.

## What an agent is (in one sentence)
An LLM in a loop: it decides which tool to call, the program runs the tool and feeds the
result back, and this repeats until the model gives a final answer or a step limit is hit.

## Scenario (mock data in `src/data.ts`)
- Account `ACC-1001`, "Sunny Bakery GmbH", opened 21 days ago.
- 40 incoming transfers from different people in one evening, then one outgoing wire abroad
  for the total the next morning.
- Two senders share the same phone number.
- One sender name is on the mock sanctions list.

## Tools (already implemented in `src/tools.ts`)
| Tool | Input | Returns |
|---|---|---|
| `get_transactions` | `{ accountId }` | account info + list of transactions |
| `check_sanctions` | `{ names: string[] }` | which names matched the list |

## The loop (YOU write this in `src/agent.ts`)
1. Send the system prompt, the task and the tool definitions to the model.
2. If the response asks for tools (`response.functionCalls` is non-empty):
   run each requested tool, emit a `tool_call` and `tool_result` event, send the results back
   as `functionResponse` parts (with the same `id`), and loop.
3. If the model answers with text, parse it as JSON and validate with `RecommendationSchema` (zod).
4. Stop after `MAX_STEPS` (6). If the limit is hit or validation fails, emit an `error` event
   and return `needs_review` — never a guessed recommendation.

## Events (the UI contract — see `src/types.ts`)
Every step emits an `AgentEvent` (a discriminated union). In a real product these would be
streamed to the frontend over SSE and rendered as a live timeline. Here you just log them.

## Acceptance criteria
- [ ] Running `npm start` prints each event as it happens, then the final recommendation.
- [ ] The recommendation contains: `decision`, `confidence` (0–1), `reasons[]`, and each reason
      has an `evidence` field pointing to a transaction id or sanctions match.
- [ ] A tool that throws produces an `error` event, and the agent continues or ends in `needs_review`.
- [ ] Hitting `MAX_STEPS` ends in `needs_review`.
- [ ] Invalid model output (not matching the schema) ends in `needs_review`.

## Experiments to run after it works (what each one teaches)
1. Run it 5 times. Does the decision or confidence change? Note how much. (Non-determinism.)
2. Remove the `check_sanctions` tool. Does the model still claim a sanctions hit? (Hallucination.)
3. Make `get_transactions` throw once. What does the model do? (Failure handling.)
4. Set `MAX_STEPS` to 1. What happens? (Why step limits matter.)

Write down one surprising thing from each.
