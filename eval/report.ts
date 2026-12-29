export type Check = { name: string; passed: boolean; hint?: string };

export type CaseResult = {
  name: string;
  expected: string;
  actual: string;
  passed: boolean;
  checks: Check[];
  confidence?: number;
  tokensPerCall: string[];
  evidence: string[];
  details: string;
};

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
  const results = runs.flat();
  const passed = results.filter((result) => result.passed).length;
  const percent = results.length === 0 ? 0 : (passed / results.length) * 100;
  return `${passed}/${results.length} (${percent.toFixed(1)}%)`;
}

export function formatCase(result: CaseResult, nameWidth: number): string {
  const failures = result.checks.filter(({ passed }) => !passed);
  return [
    `  ${result.passed ? "PASS" : "FAIL"}  ${result.name.padEnd(nameWidth)}  ${result.actual}`,
    ...failures.map((check) => `        ✖ ${describe(check)}`),
    ...(failures.length > 0 && result.details ? [`        ${shorten(oneLine(result.details), 100)}`] : []),
  ].join("\n");
}

function formatRun(result: CaseResult, run: number): string {
  return [
    `### ${result.passed ? "✅" : "❌"} Run ${run}: ${result.actual}`,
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
      `| ${name} | ${expected} | ${runs.map((run) => (run[index]?.passed ? "✅" : "❌")).join(" | ")} |`),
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
    ...sections,
  ].join("\n\n") + "\n";
}
