import fs from "node:fs/promises";
import path from "node:path";
import type { CorpusStore } from "../core/interfaces.js";
import type { ExecutionRecord, FuzzCase, MutationStats } from "../core/types.js";

export type CaseCorpusFile = {
  generatedAt: string;
  generator: string;
  model?: string;
  apiBase?: string;
  mutationBudget?: number;
  mutationStats?: MutationStats;
  cases: FuzzCase[];
};

export class FileCorpusStore implements CorpusStore {
  constructor(
    private readonly paths: {
      casesPath: string;
      recordsPath: string;
    },
  ) {}

  async saveCases(cases: FuzzCase[]): Promise<void> {
    await fs.mkdir(path.dirname(this.paths.casesPath), { recursive: true });
    await fs.writeFile(this.paths.casesPath, `${JSON.stringify(cases, null, 2)}\n`, "utf8");
  }

  async saveCorpus(corpus: CaseCorpusFile): Promise<void> {
    await fs.mkdir(path.dirname(this.paths.casesPath), { recursive: true });
    await fs.writeFile(this.paths.casesPath, `${JSON.stringify(corpus, null, 2)}\n`, "utf8");
  }

  async loadCases(): Promise<FuzzCase[]> {
    const raw = await fs.readFile(this.paths.casesPath, "utf8");
    const parsed = JSON.parse(raw) as FuzzCase[] | CaseCorpusFile;
    if (Array.isArray(parsed)) {
      return parsed;
    }
    return parsed.cases ?? [];
  }

  async appendRecord(record: ExecutionRecord): Promise<void> {
    await fs.mkdir(path.dirname(this.paths.recordsPath), { recursive: true });
    await fs.appendFile(this.paths.recordsPath, `${JSON.stringify(record)}\n`, "utf8");
  }
}
