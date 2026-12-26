export type TransferDirection = 'upload' | 'download';

export type TransferStatus =
  | 'queued'
  | 'active'
  | 'paused'
  | 'completed'
  | 'error'
  | 'cancelled';

export interface TransferTask {
  id: string;
  fileName: string;
  mimeType: string;
  size: number;
  transferredBytes: number;
  speedBytesPerSec: number;
  etaSeconds: number | null;
  progress: number;
  direction: TransferDirection;
  status: TransferStatus;
  folderId: string | null;
  targetFileId?: string; // Drive FileNode ID (after upload or during download)
  error?: string;
  isEncrypted?: boolean;
  createdAt: number;
  updatedAt: number;
}
