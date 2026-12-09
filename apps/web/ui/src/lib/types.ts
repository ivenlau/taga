// 与 apps/web/src/server.ts 的响应契约对齐（只声明 UI 用到的字段）。

export interface Memory {
  id: string;
  type: string;
  scope: { kind: string; id?: string };
  projectId?: string | null;
  status: string;
  title: string;
  summary: string;
  confidence: number;
  sourceTrust: string;
  visibility: string;
  created: string;
  updated: string;
  contentHash: string;
  sources: { kind: string; locator: string; label?: string }[];
  tags: string[];
  supersedes?: string | null;
  usefulCount: number;
  notUsefulCount: number;
  reviewCount: number;
}

export interface EvidenceItem {
  id: string;
  source: string;
  occurredAt: string;
  sensitivity: string;
}

export interface MemoryDetail {
  memory: Memory;
  path?: string;
  body?: string;
  evidence: EvidenceItem[];
}

export interface RelatedItem {
  id: string;
  score: number;
  reason: string[];
  source: string;
}

export interface CompactAudit {
  eventType: string;
  actor: string;
  subjectType: string;
  subjectId: string;
  occurredAt: string;
  reason?: string;
  eventHash: string;
}

export interface BacklogItem {
  id: string;
  title: string;
  status: string;
  type: string;
  updated: string;
}

export interface Candidate {
  id: string;
  observationId: string;
  createdAt: string;
  decision: string;
  title: string;
  summary: string;
  body: string;
  memoryType: string;
  confidence: number;
  scopeSuggestion?: { kind: string; id?: string };
  projectId?: string | null;
  worthLearning?: boolean;
  evidenceIds?: string[];
  [key: string]: unknown;
}

export interface GardenMemoryPanel {
  id: string;
  missing?: boolean;
  role?: string;
  title?: string;
  summary?: string;
  excerpt?: string;
  status?: string;
  type?: string;
  updated?: string;
  usefulCount?: number;
  notUsefulCount?: number;
  contentHash?: string;
}

export interface GardenProposal {
  id: string;
  status: string;
  affectedIds: string[];
  action?: string;
  targetId?: string;
  createdAt?: string;
  memories?: GardenMemoryPanel[];
  llm?: Record<string, unknown> | null;
  adjudication?: Record<string, unknown> | null;
  [key: string]: unknown;
}
