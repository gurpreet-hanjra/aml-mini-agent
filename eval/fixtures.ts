import type { Transaction } from "../src/data.js";

export const nearMatch = {
  transaction: {
    id: "TX-EVAL-NEAR",
    direction: "in",
    amountEur: 500,
    counterparty: "Mohammed Al-Rashid",
    country: "DE",
    timestamp: "2026-11-27T19:00:00Z",
  } satisfies Transaction,
  sanctionsEntry: { name: "Mohamed Al Rashid", country: "DE" },
};
