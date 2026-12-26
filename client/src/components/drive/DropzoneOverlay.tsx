import { CloudUpload } from 'lucide-react';
import { useI18n } from '../../i18n';

interface DropzoneOverlayProps {
  visible: boolean;
}

export function DropzoneOverlay({ visible }: DropzoneOverlayProps) {
  const { t } = useI18n();

  if (!visible) return null;

  return (
    <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-canvas/80 p-6 backdrop-blur-md transition-opacity">
      <div className="flex max-w-md flex-col items-center rounded-3xl border-2 border-dashed border-accent bg-surface/95 px-10 py-12 text-center shadow-2xl">
        <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-accent/15 text-accent ring-1 ring-accent/30">
          <CloudUpload className="h-8 w-8 animate-bounce" />
        </div>
        <h2 className="text-lg font-semibold text-ink">{t('drive.dropTitle')}</h2>
        <p className="mt-2 text-xs leading-relaxed text-muted">
          {t('drive.dropSubtitle')}
        </p>
      </div>
    </div>
  );
}
