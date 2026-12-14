import { Type, type FunctionDeclaration } from "@google/genai";
import { account, sanctionsList } from "./data.js";

export type SanctionsResult = {
  checked: number;
  matches: string[];
  nearMatches: { name: string; evidence: string; transactionId: string }[];
};

export const toolDefinitions: FunctionDeclaration[] = [
  {
    name: "get_transactions",
    description: "Get transactions for an account ID or a single transaction ID.",
    parameters: {
      type: Type.OBJECT,
      properties: { accountId: { type: Type.STRING } },
      required: ["accountId"],
    },
  },
  {
    name: "check_sanctions",
    description: "Check names for exact sanctions hits and transactions for same-country near matches.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        names: { type: Type.ARRAY, items: { type: Type.STRING } },
        transactionIds: { type: Type.ARRAY, items: { type: Type.STRING } },
      },
      required: ["names"],
    },
  },
];

export class InvestigationIdNotFound extends Error {}

function normalizeName(name: string): string {
  return name.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{M}]/gu, "");
}

function isNearName(first: string, second: string): boolean {
  const a = Array.from(normalizeName(first));
  const b = Array.from(normalizeName(second));
  if (Math.min(a.length, b.length) < 5 || Math.abs(a.length - b.length) > 1) return false;

  const mismatch = a.findIndex((letter, index) => letter !== b[index]);
  if (mismatch === -1) return true;
  return a.slice(mismatch + Number(a.length >= b.length)).join("") ===
    b.slice(mismatch + Number(b.length >= a.length)).join("");
}

export async function runTool(name: string, input: unknown): Promise<unknown> {
  const args = input as { accountId?: string; names?: string[]; transactionIds?: string[] };
  switch (name) {
    case "get_transactions": {
      if (args.accountId === account.id) return account;
      const transaction = account.transactions.find(({ id }) => id === args.accountId);
      if (transaction) return { ...account, transactions: [transaction] };
      throw new InvestigationIdNotFound(`ID ${args.accountId} not found`);
    }
    case "check_sanctions": {
      const names = args.names ?? [];
      const matches: string[] = [];
      const nearMatches: SanctionsResult["nearMatches"] = [];
      const transactionIds = new Set(args.transactionIds ?? []);
      for (const entry of sanctionsList) {
        const name = typeof entry === "string" ? entry : entry.name;
        const evidence = `sanctions:${name}`;
        if (names.includes(name)) {
          matches.push(evidence);
        } else if (typeof entry !== "string") {
          for (const transaction of account.transactions) {
            if (transactionIds.has(transaction.id) &&
                transaction.country.toUpperCase() === entry.country.toUpperCase() &&
                isNearName(transaction.counterparty, name)) {
              nearMatches.push({ name, evidence, transactionId: transaction.id });
            }
          }
        }
      }
      return { checked: names.length, matches, nearMatches } satisfies SanctionsResult;
    }
    default:
      throw new Error(`Unknown tool ${name}`);
  }
}
