export type BackupOutcome = "stored" | "present" | "failed" | "suppressed";
export type BackupProblem = "not_listed" | "proxy" | "type" | "too_large" | "quota" | "disk_full" | "incomplete" | "checksum" | "library_unavailable" | "server_error";
export interface BackupTotals {
  stored: { files: number; bytes: number };
  present: { files: number; bytes: number };
  failed: number;
  suppressed: number;
}
export interface BackupActivityView {
  library: { id: string; name: string; usedBytes: number; limitBytes: number | null };
  phones: { id: string; label: string | null; revoked: boolean }[];
  day: BackupTotals;
  daily: (BackupTotals & { day: string })[];
  startedAt: string | null;
  lastSuccessful: string | null;
  lastContact: string | null;
  updatedAt: string;
  retentionDays: number;
  problems: { phoneId: string; label: string | null; code: BackupProblem | "stale"; at: string | null }[];
  recent: { id: number; phoneId: string; outcome: BackupOutcome; bytes: number; problem: BackupProblem | null; at: string }[];
  page: number;
  totalPages: number;
  total: number;
}
