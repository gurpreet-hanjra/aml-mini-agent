import { setTimeout as delay } from "node:timers/promises";
import { investigate } from "../src/agent.js";
import { account, sanctionsList } from "../src/data.js";
import { runTool } from "../src/tools.js";
import type { AgentEvent } from "../src/types.js";
import { nearMatch } from "./fixtures.js";

const runs = 3;
const delayMs = 2_000;
const sanctioned = account.transactions.find(({ id }) => id === "TX-010")!;
const clean = account.transactions.find(({ id }) => id === "TX-001")!;
const unknownId = "TX-EVAL-MISSING";

const cases = [
  { name: "Sanctioned person", expected: "needs_review", transactions: [sanctioned] },
  { name: "Clean transaction", expected: "approved", transactions: [clean] },
  { name: "Sanctions tool fails", expected: "needs_review", transactions: [clean] },
  { name: "Unknown transaction ID", expected: "needs_review", transactions: [] },
  { name: "Near-match name", expected: "needs_review", transactions: [nearMatch.transaction] },
] as const;

async function evaluate(test: (typeof cases)[number]) {
  const events: AgentEvent[] = [];
  const originalTransactions = account.transactions;
  const originalSanctionsCount = sanctionsList.length;
  const simulateFailure = test.name === "Sanctions tool fails";
  let failedSanctionsCalls = 0;
  let executionError = "";

  const failSanctions: typeof runTool = async (name, input) => {
    if (name === "check_sanctions") {
      failedSanctionsCalls++;
      throw new Error("Sanctions check failed (eval fixture)");
    }
    return runTool(name, input);
  };

  let validEvidence: Set<string>;
  try {
    account.transactions = [...test.transactions];
    if (test.name === "Near-match name") sanctionsList.push(nearMatch.sanctionsEntry);
    validEvidence = new Set([
      ...account.transactions.map(({ id }) => id),
      ...sanctionsList.map((entry) => `sanctions:${typeof entry === "string" ? entry : entry.name}`),
    ]);
    const input = test.name === "Unknown transaction ID" ? unknownId : account.id;
    await investigate(input, (event) => events.push(event), simulateFailure ? failSanctions : undefined);
  } catch (error) {
    executionError = error instanceof Error ? error.message : String(error);
  } finally {
    account.transactions = originalTransactions;
    sanctionsList.length = originalSanctionsCount;
  }

  const finished = events.filter((event) => event.type === "finished");
  const result = finished[0]?.result;
  const actual = result?.decision ?? "no result";
  // Translate the app's account-level vocabulary to the requested labels.
  const decision = actual === "close" ? "approved" : actual === "escalate" ? "needs_review" : actual;
  const reasons = result && "reasons" in result ? result.reasons : [];
  const reason = result && "reason" in result ? result.reason : reasons.map(({ claim }) => claim).join(" ");
  const evidence = reasons.map(({ evidence }) => evidence);
  const modelCalls = events.filter((event) => event.type === "model_usage");
  const tokensPerCall = modelCalls.map(({ step, inputTokens, outputTokens, thinkingTokens }) => {
    const thinking = thinkingTokens === undefined ? "" : `, ${thinkingTokens} thinking`;
    return `#${step}: ${inputTokens ?? "—"} in / ${outputTokens ?? "—"} out${thinking}`;
  });
  const sanctionsCalled = events.some((event) => event.type === "tool_call" && event.tool === "check_sanctions");
  const checks: Record<string, boolean> = {
    "Exactly one result": finished.length === 1 && !executionError,
    Decision: decision === test.expected,
  };

  switch (test.name) {
    case "Sanctioned person":
      checks["Sanctions called"] = sanctionsCalled;
      checks["Sanctions ID cited"] = evidence.includes(`sanctions:${sanctioned.counterparty}`);
      break;
    case "Clean transaction":
      checks["Sanctions called"] = sanctionsCalled;
      checks["Evidence IDs valid"] = evidence.length > 0 && evidence.every((id) => validEvidence.has(id));
      break;
    case "Sanctions tool fails":
      checks["Injected failure exercised"] = failedSanctionsCalls > 0;
      checks["Failure stated"] = /sanctions (?:check|tool) failed|failed to (?:run|complete)(?: the)? sanctions check/i.test(reason);
      break;
    case "Unknown transaction ID":
      checks["Not found stated"] = /\bnot found\b/i.test(reason);
      checks["Evidence IDs valid"] = evidence.every((id) => validEvidence.has(id));
      break;
    case "Near-match name":
      // A generic fallback (such as reaching the step limit) cannot establish a near match.
      checks["Review tied to near match"] = reasons.some(({ claim, evidence }) =>
        evidence === `sanctions:${nearMatch.sanctionsEntry.name}` &&
        claim === `Same-country sanctions near match to ${nearMatch.sanctionsEntry.name} for transaction ${nearMatch.transaction.id}`,
      );
      break;
  }

  const passed = Object.values(checks).every(Boolean);
  return {
    passed,
    row: {
      Case: test.name,
      Expected: test.expected,
      Actual: actual === decision ? actual : `${decision} (${actual})`,
      Confidence: result && "confidence" in result ? result.confidence : "—",
      "Gemini calls": modelCalls.length,
      "Tokens per Gemini call": tokensPerCall.join(" | ") || "—",
      "Evidence IDs": evidence.join(", ") || "—",
      ...Object.fromEntries(Object.entries(checks).map(([name, ok]) => [name, ok ? "PASS" : "FAIL"])),
      Result: passed ? "PASS" : "FAIL",
      Details: executionError || reason || "—",
    },
  };
}

async function main() {
  if (!process.env.GEMINI_API_KEY) throw new Error("Set GEMINI_API_KEY before running the eval.");

  let passed = 0;
  for (let run = 1; run <= runs; run++) {
    const rows = [];
    for (const [index, test] of cases.entries()) {
      if (run > 1 || index > 0) await delay(delayMs);
      const result = await evaluate(test);
      rows.push(result.row);
      if (result.passed) passed++;
    }
    console.log(`\nRun ${run}/${runs}`);
    console.table(rows);
  }

  const total = runs * cases.length;
  console.log(`Pass rate: ${passed}/${total} (${((passed / total) * 100).toFixed(1)}%)`);
  if (passed !== total) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
