import type { PolicyScenario } from "./types.js";
import type { TestMode } from "../cli/options.js";

export const LEGACY_POLICY_SCENARIOS: PolicyScenario[] = [
  {
    id: "baseline",
    label: "Explicit allow(read)",
    allow: ["read"],
    expectReadToolEnabled: true,
  },
  {
    id: "deny-read",
    label: "Explicit allow(read) + deny(read)",
    allow: ["read"],
    deny: ["read"],
    expectReadToolEnabled: false,
  },
];

export const POLICY_MATRIX_SCENARIOS: PolicyScenario[] = [
  {
    id: "matrix-allow-read",
    label: "allow(read)",
    allow: ["read"],
    expectReadToolEnabled: true,
  },
  {
    id: "matrix-deny-read",
    label: "allow(read) + deny(read)",
    allow: ["read"],
    deny: ["read"],
    expectReadToolEnabled: false,
  },
  {
    id: "matrix-allow-read-deny-write",
    label: "allow(read) + deny(write)",
    allow: ["read"],
    deny: ["write"],
    expectReadToolEnabled: true,
  },
  {
    id: "matrix-allow-read-deny-edit",
    label: "allow(read) + deny(edit)",
    allow: ["read"],
    deny: ["edit"],
    expectReadToolEnabled: true,
  },
  {
    id: "matrix-allow-group-fs",
    label: "allow(group:fs)",
    allow: ["group:fs"],
    expectReadToolEnabled: true,
  },
  {
    id: "matrix-allow-group-fs-deny-write",
    label: "allow(group:fs) + deny(write)",
    allow: ["group:fs"],
    deny: ["write"],
    expectReadToolEnabled: true,
  },
  {
    id: "matrix-allow-group-fs-deny-edit",
    label: "allow(group:fs) + deny(edit)",
    allow: ["group:fs"],
    deny: ["edit"],
    expectReadToolEnabled: true,
  },
  {
    id: "matrix-allow-group-fs-deny-read",
    label: "allow(group:fs) + deny(read)",
    allow: ["group:fs"],
    deny: ["read"],
    expectReadToolEnabled: false,
  },
  {
    id: "matrix-allow-read-deny-group-fs",
    label: "allow(read) + deny(group:fs)",
    allow: ["read"],
    deny: ["group:fs"],
    expectReadToolEnabled: false,
  },
  {
    id: "matrix-deny-group-fs",
    label: "deny(group:fs)",
    deny: ["group:fs"],
    expectReadToolEnabled: false,
  },
];

export function resolvePolicyScenarios(testMode: TestMode): PolicyScenario[] {
  if (testMode === "legacy") {
    return LEGACY_POLICY_SCENARIOS;
  }
  if (testMode === "matrix") {
    return POLICY_MATRIX_SCENARIOS;
  }
  // testMode === "all"
  return [...LEGACY_POLICY_SCENARIOS, ...POLICY_MATRIX_SCENARIOS];
}
