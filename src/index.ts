import { investigate } from "./agent.js";
import { account } from "./data.js";
import type { AgentEvent } from "./types.js";

// Stands in for the frontend: in a real product these events would stream to the UI.
function render(event: AgentEvent) {
  switch (event.type) {
    case "started":
      console.log(`▶ Investigating ${event.accountId}`);
      break;
    case "thinking":
      console.log(`… step ${event.step}: model is deciding`);
      break;
    case "tool_call":
      console.log(`→ step ${event.step}: ${event.tool}(${JSON.stringify(event.input)})`);
      break;
    case "tool_result":
      console.log(`← step ${event.step}: ${event.tool} returned ${JSON.stringify(event.output).slice(0, 120)}…`);
      break;
    case "error":
      console.log(`✖ step ${event.step}: ${event.message}`);
      break;
    case "finished":
      console.log("■ Result:", JSON.stringify(event.result, null, 2));
      break;
  }
}

// Usage: npm start [account or transaction ID]
const id = process.argv[2]?.trim() || account.id;

investigate(id, render).catch((err) => {
  console.error("Unhandled:", err);
  process.exit(1);
});
