export type DocumentFormat = "PDF" | "DOCX" | "TXT" | "MD";
export type KnowledgeJob = {
  organizationId: string;
  sourceId: string;
  generation: number;
  action: "ingest" | "delete";
};
export type TextChunk = {
  content: string;
  tokenCount: number;
  heading: string | null;
  position: number;
};
export type KnowledgeSourceView = {
  id: string;
  title: string;
  type: "UPLOAD" | "TEXT";
  fileName: string | null;
  format: DocumentFormat;
  byteSize: number;
  status: "PENDING" | "PROCESSING" | "READY" | "FAILED" | "DELETING";
  attempts: number;
  error: string | null;
  chunkCount: number;
  tokenCount: number;
  uploaded: boolean;
  deleting: boolean;
  updatedAt: string;
};
