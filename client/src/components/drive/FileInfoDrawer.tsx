import { useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Eye,
  History,
  Lock,
  Plus,
  RotateCcw,
  Send,
  ShieldCheck,
  Tag,
  Upload,
  X,
} from 'lucide-react';
import {
  restoreFileVersion,
  setFileTags,
  toggleStarFiles,
} from '../../core/db/manifestSync';
import { enqueueVersionDownload } from '../../core/telegram/downloader';
import { sendFileToBotHandoff } from '../../core/telegram/miniApp';
import { enqueueNewFileVersion } from '../../core/telegram/uploader';
import { useI18n } from '../../i18n';
import { useSettingsStore } from '../../store/useSettingsStore';
import type { FileNode } from '../../types/drive';
import { formatBytes, formatDate } from '../../utils/format';
import { FileCategoryIcon, LazyThumbnail } from './FileGrid';

interface FileInfoDrawerProps {
  file: FileNode | null;
  onClose: () => void;
  onPreview: (file: FileNode) => void;
  onDownload: (file: FileNode) => void;
}

export function FileInfoDrawer({
  file,
  onClose,
  onPreview,
  onDownload,
}: FileInfoDrawerProps) {
  const { t, language } = useI18n();
  const botUsername = useSettingsStore((s) => s.botUsername);

  const [copied, setCopied] = useState(false);
  const [tagInput, setTagInput] = useState('');
  const [botHint, setBotHint] = useState<string | null>(null);
  const versionInputRef = useRef<HTMLInputElement | null>(null);

  if (!file) return null;

  const copyHash = async () => {
    if (!file.sha256) return;
    try {
      await navigator.clipboard.writeText(file.sha256);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  const handleAddTag = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = tagInput.trim().replace(/^#+/, '');
    if (!clean) return;
    await setFileTags(file.id, [...(file.tags ?? []), clean]);
    setTagInput('');
  };

  const handleRemoveTag = async (tag: string) => {
    await setFileTags(
      file.id,
      (file.tags ?? []).filter((x) => x !== tag)
    );
  };

  const handleSendToBot = async () => {
    setBotHint(null);
    await toggleStarFiles([file.id], true);
    const res = sendFileToBotHandoff(file, botUsername);
    if (!res.opened) {
      setBotHint(t('modals.botUsernameNeeded'));
    }
  };

  return (
    <aside className="fixed inset-y-0 end-0 z-40 flex w-full max-w-sm flex-col border-s border-subtle bg-surface/95 shadow-2xl backdrop-blur-xl">
      <div className="flex items-center justify-between border-b border-subtle px-5 py-4">
        <h3 className="text-sm font-semibold text-ink">{t('modals.infoTitle')}</h3>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg p-1 text-muted hover:bg-card hover:text-ink"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 space-y-5 overflow-y-auto p-5">
        <div className="group relative aspect-video w-full overflow-hidden rounded-xl border border-subtle bg-card/50">
          <LazyThumbnail file={file} />
        </div>

        <div>
          <div className="flex items-start gap-2.5">
            <FileCategoryIcon
              mimeType={file.mimeType}
              fileName={file.name}
              className="mt-0.5 h-5 w-5 shrink-0"
            />
            <div className="min-w-0 flex-1">
              <p className="break-words text-sm font-semibold text-ink">
                {file.name}
              </p>
              <p className="mt-0.5 font-mono text-xs text-muted tabular-nums">
                {formatBytes(file.size, language)}
              </p>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onPreview(file)}
              className="flex items-center justify-center gap-1.5 rounded-xl border border-subtle bg-card px-3 py-2 text-xs font-medium text-ink hover:border-accent/50"
            >
              <Eye className="h-3.5 w-3.5 text-accent" />
              <span>{t('context.preview')}</span>
            </button>
            <button
              type="button"
              onClick={() => onDownload(file)}
              className="flex items-center justify-center gap-1.5 rounded-xl bg-accent px-3 py-2 text-xs font-medium text-white hover:opacity-95"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{t('context.download')}</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => void handleSendToBot()}
            className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-xl border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-xs font-medium text-sky-400 hover:bg-sky-500/20"
          >
            <Send className="h-3.5 w-3.5" />
            <span>{t('modals.sendToBot')}</span>
          </button>

          {botHint && (
            <p className="mt-1.5 text-[11px] text-amber-400">{botHint}</p>
          )}
        </div>

        {/* Tags Editor */}
        <div className="rounded-xl border border-subtle bg-card/40 p-3.5">
          <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-muted">
            <Tag className="h-3.5 w-3.5 text-accent" />
            <span>{t('filters.tagsLabel')}</span>
          </div>
          <div className="mb-2 flex flex-wrap gap-1.5">
            {(file.tags ?? []).map((tag) => (
              <span
                key={tag}
                className="inline-flex items-center gap-1 rounded-full bg-accent/15 px-2 py-0.5 text-[11px] font-medium text-accent"
              >
                <span>#{tag}</span>
                <button
                  type="button"
                  onClick={() => void handleRemoveTag(tag)}
                  className="hover:text-ink"
                >
                  <X className="h-2.5 w-2.5" />
                </button>
              </span>
            ))}
          </div>
          <form onSubmit={handleAddTag} className="flex gap-1.5">
            <input
              type="text"
              value={tagInput}
              onChange={(e) => setTagInput(e.target.value)}
              placeholder={t('modals.addTagPlaceholder')}
              className="flex-1 rounded-lg border border-subtle bg-surface px-2.5 py-1 text-xs text-ink outline-none focus:border-accent"
            />
            <button
              type="submit"
              className="rounded-lg border border-subtle bg-surface px-2 py-1 text-ink hover:border-accent/50"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </form>
        </div>

        {/* Encryption Status */}
        <div
          className={`flex items-center gap-2.5 rounded-xl border p-3 text-xs ${
            file.isEncrypted
              ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-400'
              : 'border-subtle bg-card/60 text-muted'
          }`}
        >
          {file.isEncrypted ? (
            <Lock className="h-4 w-4 shrink-0" />
          ) : (
            <ShieldCheck className="h-4 w-4 shrink-0 text-accent" />
          )}
          <div>
            <div className="font-medium text-ink">{t('modals.encryption')}</div>
            <div className="mt-0.5 text-[11px]">
              {file.isEncrypted ? t('modals.e2eeActive') : t('modals.e2eeOff')}
            </div>
          </div>
        </div>

        {/* Version History */}
        <div className="rounded-xl border border-subtle bg-card/40 p-3.5">
          <div className="mb-2.5 flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-xs font-medium text-muted">
              <History className="h-3.5 w-3.5 text-accent" />
              <span>{t('modals.versionsTitle')}</span>
            </span>
            <button
              type="button"
              onClick={() => versionInputRef.current?.click()}
              className="inline-flex items-center gap-1 rounded-lg border border-subtle bg-surface px-2 py-1 text-[11px] font-medium text-ink hover:border-accent/50"
            >
              <Upload className="h-3 w-3 text-accent" />
              <span>{t('modals.uploadNewVersion')}</span>
            </button>
            <input
              ref={versionInputRef}
              type="file"
              className="hidden"
              onChange={(e) => {
                const picked = e.target.files?.[0];
                if (picked) enqueueNewFileVersion(file, picked);
                e.target.value = '';
              }}
            />
          </div>

          {!file.versions || file.versions.length === 0 ? (
            <p className="text-[11px] text-muted">{t('modals.noVersions')}</p>
          ) : (
            <div className="space-y-1.5">
              {file.versions.map((ver, idx) => (
                <div
                  key={ver.versionId}
                  className="flex items-center justify-between gap-2 rounded-lg border border-subtle bg-surface px-2.5 py-2 text-[11px]"
                >
                  <div className="min-w-0">
                    <div className="font-mono text-ink">
                      v{file.versions!.length - idx} ·{' '}
                      {formatBytes(ver.size, language)}
                    </div>
                    <div className="text-[10px] text-muted">
                      {formatDate(ver.createdAt, language)}
                    </div>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => void enqueueVersionDownload(file, ver)}
                      title={t('modals.downloadVersion')}
                      className="rounded p-1 text-transfer hover:bg-card"
                    >
                      <Download className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void restoreFileVersion(file.id, ver.versionId)}
                      title={t('modals.restoreVersion')}
                      className="rounded p-1 text-emerald-400 hover:bg-card"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Technical Metadata Grid */}
        <dl className="space-y-3 rounded-xl border border-subtle bg-card/40 p-3.5 text-xs">
          <div className="flex items-center justify-between gap-3">
            <dt className="text-muted">{t('modals.telegramMsgId')}</dt>
            <dd className="font-mono text-ink tabular-nums">#{file.messageId}</dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-muted">{t('modals.vaultChatId')}</dt>
            <dd className="truncate font-mono text-ink" dir="ltr">
              {file.chatId}
            </dd>
          </div>
          {file.dcId && (
            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted">{t('modals.dcId')}</dt>
              <dd className="font-mono text-ink">DC {file.dcId}</dd>
            </div>
          )}
          <div className="flex items-center justify-between gap-3">
            <dt className="text-muted">{t('modals.mimeType')}</dt>
            <dd className="truncate font-mono text-ink" dir="ltr">
              {file.mimeType}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-muted">{t('modals.created')}</dt>
            <dd className="text-ink">{formatDate(file.createdAt, language)}</dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-muted">{t('modals.updated')}</dt>
            <dd className="text-ink">{formatDate(file.updatedAt, language)}</dd>
          </div>
        </dl>

        {file.sha256 && (
          <div className="rounded-xl border border-subtle bg-card/40 p-3.5">
            <div className="mb-1.5 flex items-center justify-between text-xs">
              <span className="font-medium text-muted">{t('modals.sha256')}</span>
              <button
                type="button"
                onClick={() => void copyHash()}
                className="inline-flex items-center gap-1 text-[11px] text-accent hover:underline"
              >
                {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                <span>{copied ? t('modals.copied') : t('modals.copyHash')}</span>
              </button>
            </div>
            <p
              dir="ltr"
              className="break-all font-mono text-[11px] leading-relaxed text-ink/90"
            >
              {file.sha256}
            </p>
          </div>
        )}
      </div>
    </aside>
  );
}
