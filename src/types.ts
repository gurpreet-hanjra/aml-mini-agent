import { z } from "zod";

// What the agent must return. Validated at runtime: model output is untrusted.
export const RecommendationSchema = z.object({
  decision: z.enum(["close", "escalate"]),
  confidence: z.number().min(0).max(1),
  reasons: z
    .array(
      z.object({
        claim: z.string(),
        evidence: z.string(), // e.g. "TX-017" or "sanctions:Ivan Petrov"
      })
    )
    .min(1),
});

export type Recommendation = z.infer<typeof RecommendationSchema>;

// The UI contract: one event per step. A discriminated union on `type`,
// so a frontend can `switch (event.type)` and TypeScript narrows each case.
export type AgentEvent =
  | { type: "started"; accountId: string }
  | { type: "thinking"; step: number }
  | {
      type: "model_usage";
      step: number;
      inputTokens?: number;
      outputTokens?: number;
      thinkingTokens?: number;
    }
  | { type: "tool_call"; step: number; tool: string; input: unknown }
  | { type: "tool_result"; step: number; tool: string; output: unknown }
  | { type: "error"; step: number; message: string }
  | { type: "finished"; result: Recommendation | { decision: "needs_review"; confidence: number; reason: string } };
