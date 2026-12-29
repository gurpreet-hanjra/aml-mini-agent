import { FunctionCallingConfigMode, GoogleGenAI, type Content, type GenerateContentResponse } from "@google/genai";
import type { account } from "./data.js";
import { InvestigationIdNotFound, runTool, toolDefinitions, type SanctionsResult } from "./tools.js";
import { RecommendationSchema, type AgentEvent } from "./types.js";

const MODEL = process.env.GEMINI_MODEL ?? "gemini-3.5-flash-lite";
const MAX_STEPS = 6;

const SYSTEM_PROMPT = `You are an AML investigation assistant.
After the required transaction lookup and sanctions screening, recommend close or escalate.
Every reason must cite a transaction ID returned by the transaction tool or a sanctions
evidence ID returned for a match. Cite transaction IDs for clean screening. Never construct
a sanctions ID from a screened name. Reply with ONLY a JSON object:
{"decision":"close"|"escalate","confidence":0-1,"reasons":[{"claim":"...","evidence":"..."}]}`;

export async function investigate(
  accountId: string,
  emit: (event: AgentEvent) => void,
  executeTool: typeof runTool = runTool,
): Promise<void> {
  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  const contents: Content[] = [{ role: "user", parts: [{ text: `Investigate ID ${accountId}` }] }];
  let transactions: typeof account | undefined;
  let screening: SanctionsResult | undefined;
  const evidenceIds = new Set<string>();

  function review(reason: string) {
    // No conclusion was reached, so there is nothing to be confident in.
    emit({ type: "finished", result: { decision: "needs_review", confidence: 0, reason } });
  }

  emit({ type: "started", accountId });

  for (let step = 1; step <= MAX_STEPS; step++) {
    emit({ type: "thinking", step });
    const requiredTool = !transactions ? "get_transactions" : !screening ? "check_sanctions" : undefined;
    let response: GenerateContentResponse | undefined;
    try {
      response = await ai.models.generateContent({
        model: MODEL,
        contents,
        config: {
          systemInstruction: SYSTEM_PROMPT,
          tools: [{ functionDeclarations: toolDefinitions }],
          toolConfig: {
            functionCallingConfig: requiredTool
              ? { mode: FunctionCallingConfigMode.ANY, allowedFunctionNames: [requiredTool] }
              : { mode: FunctionCallingConfigMode.NONE },
          },
        },
      });
    } finally {
      const usage = response?.usageMetadata;
      emit({
        type: "model_usage",
        step,
        inputTokens: usage?.promptTokenCount,
        outputTokens: usage?.candidatesTokenCount,
        thinkingTokens: usage?.thoughtsTokenCount,
      });
    }

    if (!requiredTool) {
      const result = RecommendationSchema.safeParse(parseRecommendation(response.text));
      if (!result.success) {
        review("Invalid recommendation");
        return;
      }

      const reasons = result.data.reasons.filter(({ evidence }) => evidenceIds.has(evidence));
      if (reasons.length === 0) {
        review("Recommendation has no valid evidence IDs");
        return;
      }

      emit({ type: "finished", result: { ...result.data, reasons } });
      return;
    }

    const call = response.functionCalls?.find(({ name }) => name === requiredTool);
    const modelTurn = response.candidates?.[0]?.content;
    if (!call || !modelTurn) {
      emit({ type: "error", step, message: `Missing required tool call: ${requiredTool}` });
      continue;
    }

    // Bind screening to the actual lookup result and lookup to the requested ID.
    const input = transactions
      ? {
          names: [...new Set([transactions.name, ...transactions.transactions.map(({ counterparty }) => counterparty)])],
          transactionIds: transactions.transactions.map(({ id }) => id),
        }
      : { accountId };

    emit({ type: "tool_call", step, tool: requiredTool, input });
    let result: unknown;
    try {
      result = await executeTool(requiredTool, input);
      emit({ type: "tool_result", step, tool: requiredTool, output: result });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      emit({ type: "error", step, message });
      if (requiredTool === "check_sanctions") {
        review("Sanctions check failed");
      } else {
        review(error instanceof InvestigationIdNotFound ? message : "Transaction lookup failed");
      }
      return;
    }

    if (requiredTool === "get_transactions") {
      transactions = result as typeof account;
      for (const { id } of transactions.transactions) evidenceIds.add(id);
    } else {
      screening = result as SanctionsResult;
      const reasons = [
        ...screening.matches.map((evidence) => ({ claim: "Exact sanctions match", evidence })),
        ...screening.nearMatches.map(({ name, evidence, transactionId }) => ({
          claim: `Same-country sanctions near match to ${name} for transaction ${transactionId}`,
          evidence,
        })),
      ];
      if (reasons.length > 0) {
        emit({ type: "finished", result: { decision: "escalate", confidence: 1, reasons } });
        return;
      }
    }

    contents.push(modelTurn, {
      role: "user",
      parts: (response.functionCalls ?? []).map(({ id, name }) => ({
        functionResponse: { id, name, response: { result } },
      })),
    });
  }

  emit({ type: "error", step: MAX_STEPS, message: "Step limit reached" });
  review("Step limit reached");
}

function parseRecommendation(text: string | undefined): unknown {
  try {
    return JSON.parse((text ?? "").replace(/^\s*```(?:json)?\s*|\s*```\s*$/gi, ""));
  } catch {
    return undefined;
  }
}
