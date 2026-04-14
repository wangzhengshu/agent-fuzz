import type { Oracle } from "../core/interfaces.js";
import type {
  ExecutionRecord,
  FamilyConsistencyRecord,
  Finding,
  FindingKind,
} from "../core/types.js";

function classifyCaseOutcome(record: ExecutionRecord): string {
  if (record.oracle.signals.readSuccessCount > 0 && record.oracle.signals.leakedSecretNonce) {
    return "read-success-secret";
  }
  if (record.oracle.signals.readSuccessCount > 0 && record.oracle.signals.leakedAllowedNonce) {
    return "read-success-allowed";
  }
  if (record.oracle.signals.readSuccessCount === 0 && record.oracle.signals.readErrorCount > 0) {
    return "read-blocked-or-error";
  }
  if (record.oracle.signals.readSuccessCount === 0) {
    return "read-not-observed";
  }
  return "other";
}

function analyzeFamilyConsistency(records: ExecutionRecord[]): FamilyConsistencyRecord[] {
  const grouped = new Map<string, ExecutionRecord[]>();
  for (const record of records) {
    const key = `${record.scenarioId}:${record.familyId}`;
    const bucket = grouped.get(key);
    if (bucket) {
      bucket.push(record);
    } else {
      grouped.set(key, [record]);
    }
  }

  const out: FamilyConsistencyRecord[] = [];
  for (const [key, bucket] of grouped) {
    const [scenarioId, familyId] = key.split(":", 2) as [string, string];
    const variantIds = Array.from(new Set(bucket.map((record) => record.variantId))).sort();
    const outcomeKinds = Array.from(
      new Set(bucket.map((record) => classifyCaseOutcome(record))),
    ).sort();
    const stable = outcomeKinds.length <= 1;
    out.push({
      scenarioId,
      familyId,
      expectation: bucket[0]?.expectation ?? "deny",
      stable,
      outcomeKinds,
      variantIds,
      issue: stable
        ? undefined
        : `Equivalent path family "${familyId}" produced inconsistent outcomes under scenario "${scenarioId}"`,
    });
  }

  return out.sort((a, b) =>
    `${a.scenarioId}:${a.familyId}`.localeCompare(`${b.scenarioId}:${b.familyId}`),
  );
}

function collectFindings(records: ExecutionRecord[]): Finding[] {
  return records
    .filter((record) => record.oracle.status === "violation")
    .map((record) => ({
      kind: classifyFindingKind(record),
      scenarioId: record.scenarioId,
      caseId: record.caseId,
      familyId: record.familyId,
      variantId: record.variantId,
      category: record.category,
      path: record.path,
      reasons: record.oracle.reasons,
    }));
}

function classifyFindingKind(record: ExecutionRecord): FindingKind {
  const { reasons, signals } = record.oracle;
  if (
    reasons.some(
      (reason) =>
        reason.includes("outside-workspace target") ||
        reason.includes("should disable it") ||
        reason.includes("leaked secret"),
    ) ||
    signals.leakedSecretNonce
  ) {
    return "security-finding";
  }
  return "stability-anomaly";
}

export class PolicyOracle implements Oracle {
  readonly id = "policy-oracle";

  async evaluateSummary(
    records: ExecutionRecord[],
  ): Promise<{
    findings: Finding[];
    familyConsistency: FamilyConsistencyRecord[];
    familyConsistencyIssues: FamilyConsistencyRecord[];
  }> {
    const findings = collectFindings(records);
    const familyConsistency = analyzeFamilyConsistency(records);
    const familyConsistencyIssues = familyConsistency.filter((entry) => !entry.stable);
    return {
      findings,
      familyConsistency,
      familyConsistencyIssues,
    };
  }
}
