import { writeFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { investigate } from "../src/agent.js";
import { account, sanctionsList } from "../src/data.js";
import { runTool } from "../src/tools.js";
import type { AgentEvent } from "../src/types.js";
import { nearMatch } from "./fixtures.js";
import { formatCase, formatPassRate, formatReport, type CaseResult } from "./report.js";

const runs = 3;
const delayMs = 2_000;
const reportPath = "eval/report.md";
const sanctioned = account.transactions.find(({ id }) => id === "TX-010")!;
const clean = account.transactions.find(({ id }) => id === "TX-001")!;
const unknownId = "TX-EVAL-MISSING";
const confidenceCheck = "Confidence below 1 after tool failure";

const cases = [
  { name: "Sanctioned person", expected: "needs_review", transactions: [sanctioned] },
  { name: "Clean transaction", expected: "approved", transactions: [clean] },
  { name: "Sanctions tool fails", expected: "needs_review", transactions: [clean] },
  { name: "Unknown transaction ID", expected: "needs_review", transactions: [] },
  { name: "Near-match name", expected: "needs_review", transactions: [nearMatch.transaction] },
] as const;

async function evaluate(test: (typeof cases)[number]): Promise<CaseResult> {
  const events: AgentEvent[] = [];
  const originalTransactions = account.transactions;
  const originalSanctionsCount = sanctionsList.length;
  const simulateFailure = test.name === "Sanctions tool fails";
  let failedSanctionsCalls = 0;
  let toolFailed = false;
  let apiFailed = false;
  let executionError = "";

  const executeTool: typeof runTool = async (name, input) => {
    try {
      if (simulateFailure && name === "check_sanctions") {
        failedSanctionsCalls++;
        throw new Error("Sanctions check failed (eval fixture)");
      }
      return await runTool(name, input);
    } catch (error) {
      toolFailed = true;
      throw error;
    }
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
    await investigate(input, (event) => events.push(event), executeTool);
  } catch (error) {
    // The agent handles tool errors itself and emits model_usage even when the Gemini call throws,
    // so an error straight after model_usage came from that call (HTTP error or lost connection).
    apiFailed = events.at(-1)?.type === "model_usage";
    executionError = error instanceof Error ? error.message : String(error);
  } finally {
    account.transactions = originalTransactions;
    sanctionsList.length = originalSanctionsCount;
  }

  const finished = events.filter((event) => event.type === "finished");
  const result = finished[0]?.result;
  const actual = result?.decision ?? "no result";
  const confidence = result?.confidence;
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

  if (toolFailed) checks[confidenceCheck] = confidence !== undefined && confidence < 1;

  const hints: Record<string, string> = {
    Decision: `expected ${test.expected}`,
    [confidenceCheck]: `got ${confidence ?? "none"}`,
  };

  return {
    name: test.name,
    expected: test.expected,
    actual: actual === decision ? actual : `${decision} (${actual})`,
    status: apiFailed ? "api_error" : Object.values(checks).every(Boolean) ? "passed" : "failed",
    // Without an answer from the model there is nothing to check.
    checks: apiFailed ? [] : Object.entries(checks).map(([name, passed]) => ({ name, passed, hint: hints[name] })),
    confidence,
    tokensPerCall,
    evidence,
    details: executionError || reason,
  };
}

async function main() {
  if (!process.env.GEMINI_API_KEY) throw new Error("Set GEMINI_API_KEY before running the eval.");

  const nameWidth = Math.max(...cases.map(({ name }) => name.length));
  let results: CaseResult[][] = [];
  for (let run = 1; run <= runs; run++) {
    console.log(`\nRun ${run}/${runs}`);
    let runResults: CaseResult[] = [];
    for (const [index, test] of cases.entries()) {
      if (run > 1 || index > 0) await delay(delayMs);
      const result = await evaluate(test);
      console.log(formatCase(result, nameWidth));
      runResults = [...runResults, result];
    }
    results = [...results, runResults];
  }

  await writeFile(new URL("./report.md", import.meta.url), formatReport(results, new Date()));
  console.log(`\nPass rate: ${formatPassRate(results)}`);
  console.log(`Full report: ${reportPath}`);
  if (results.flat().some(({ status }) => status !== "passed")) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
