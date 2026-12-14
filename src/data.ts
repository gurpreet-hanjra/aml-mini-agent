// Mock data for the "Sunny Bakery" scenario. Nothing here is real.

export type Transaction = {
  id: string;
  direction: "in" | "out";
  amountEur: number;
  counterparty: string;
  counterpartyPhone?: string;
  country: string;
  timestamp: string;
};

const senders = [
  "Anna Weber", "Lukas Braun", "Mia Fischer", "Jonas Wagner", "Lea Becker",
  "Paul Hoffmann", "Emma Schulz", "Felix Koch", "Sofia Richter", "Ivan Petrov",
];

const incoming: Transaction[] = Array.from({ length: 40 }, (_, i) => ({
  id: `TX-${String(i + 1).padStart(3, "0")}`,
  direction: "in",
  amountEur: 450 + ((i * 37) % 300),
  counterparty: senders[i % senders.length],
  // Two senders share one phone number: a classic mule-network signal.
  counterpartyPhone: i % senders.length === 2 || i % senders.length === 5 ? "+49 151 0000000" : undefined,
  country: "DE",
  timestamp: `2026-11-27T19:${String(i).padStart(2, "0")}:00Z`,
}));

const totalIn = incoming.reduce((sum, t) => sum + t.amountEur, 0);

export const account = {
  id: "ACC-1001",
  name: "Sunny Bakery GmbH",
  openedDaysAgo: 21,
  transactions: [
    ...incoming,
    {
      id: "TX-041",
      direction: "out",
      amountEur: totalIn,
      counterparty: "Global Trade Ltd",
      country: "AE",
      timestamp: "2026-11-28T08:05:00Z",
    } satisfies Transaction,
  ],
};

export type SanctionsEntry = { name: string; country: string };

export const sanctionsList: (string | SanctionsEntry)[] = ["Ivan Petrov", "Viktor Sokolov"];
