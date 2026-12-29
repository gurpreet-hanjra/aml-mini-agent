export type Check = { name: string; passed: boolean; hint?: string };

// "api_error": the Gemini call itself failed, so the agent never got to answer.
export type CaseStatus = "passed" | "failed" | "api_error";

export type CaseResult = {
  name: string;
  expected: string;
  actual: string;
  status: CaseStatus;
  checks: Check[];
  confidence?: number;
  tokensPerCall: string[];
  evidence: string[];
  details: string;
};

const labels: Record<CaseStatus, string> = { passed: "PASS", failed: "FAIL", api_error: "API ERROR" };
const icons: Record<CaseStatus, string> = { passed: "✅", failed: "❌", api_error: "⚠️" };

function describe({ name, hint }: Check): string {
  return hint ? `${name}: ${hint}` : name;
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function shorten(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

// Backticks would end the code span early.
function code(text: string): string {
  return `\`${oneLine(text).replaceAll("`", "'")}\``;
}

export function formatPassRate(runs: CaseResult[][]): string {
  const count = (status: CaseStatus) => runs.flat().filter((result) => result.status === status).length;
  const passed = count("passed");
  const failed = count("failed");
  const answered = passed + failed;
  const percent = answered === 0 ? "n/a" : `${((passed / answered) * 100).toFixed(1)}%`;
  return `${passed}/${answered} (${percent}), failed: ${failed}, API errors: ${count("api_error")}`;
}

export function formatCase(result: CaseResult, nameWidth: number): string {
  const failures = result.checks.filter(({ passed }) => !passed);
  return [
    `  ${labels[result.status].padEnd(labels.api_error.length)}  ${result.name.padEnd(nameWidth)}  ${result.actual}`,
    ...failures.map((check) => `        ✖ ${describe(check)}`),
    ...(result.status !== "passed" && result.details ? [`        ${shorten(oneLine(result.details), 100)}`] : []),
  ].join("\n");
}

function formatRun(result: CaseResult, run: number): string {
  return [
    `### ${icons[result.status]} Run ${run}: ${result.status === "api_error" ? "API error" : result.actual}`,
    "",
    ...result.checks.map((check) => `- ${check.passed ? `✅ ${check.name}` : `❌ **${describe(check)}**`}`),
    `- Confidence: ${result.confidence ?? "—"}`,
    `- Evidence IDs: ${result.evidence.map(code).join(", ") || "—"}`,
    `- Gemini calls: ${result.tokensPerCall.length}`,
    ...result.tokensPerCall.map((tokens) => `  - ${tokens}`),
    `- Details: ${result.details ? code(result.details) : "—"}`,
  ].join("\n");
}

export function formatReport(runs: CaseResult[][], date: Date): string {
  const cases = runs[0] ?? [];
  const summary = [
    `| Case | Expected | ${runs.map((_, index) => `Run ${index + 1}`).join(" | ")} |`,
    `|---|---|${runs.map(() => ":-:|").join("")}`,
    ...cases.map(({ name, expected }, index) =>
      `| ${name} | ${expected} | ${runs.map((run) => {
        const result = run[index];
        return result ? icons[result.status] : "—";
      }).join(" | ")} |`),
  ].join("\n");
  const sections = cases.map(({ name, expected }, index) =>
    [
      `## ${name}`,
      `Expected: ${code(expected)}`,
      ...runs.flatMap((run, runIndex) => {
        const result = run[index];
        return result ? [formatRun(result, runIndex + 1)] : [];
      }),
    ].join("\n\n"));

  return [
    "# Eval report",
    `**Pass rate: ${formatPassRate(runs)}**  \n${date.toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}`,
    summary,
    "✅ passed · ❌ failed · ⚠️ API error (not counted in the pass rate)",
    ...sections,
  ].join("\n\n") + "\n";
}
