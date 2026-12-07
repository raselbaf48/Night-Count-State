import React, { useCallback, useEffect, useState } from 'react';
import { Download, Share2, Trash2, X } from 'lucide-react';
import {
  clearDownloads,
  deleteDownload,
  listDownloads,
  triggerFileDownload,
  type DownloadRecord,
} from '../utils/downloads';

interface DownloadsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function kindLabel(record: DownloadRecord): string {
  const ext = record.filename.split('.').pop()?.toUpperCase() || 'FILE';
  return ext;
}

// Safety net: every export keeps a copy here, so a file is never lost even
// if the device download fails (OfficeMate Downloads page pattern).
export const DownloadsModal: React.FC<DownloadsModalProps> = ({
  isOpen,
  onClose,
}) => {
  const [records, setRecords] = useState<DownloadRecord[]>([]);
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      setRecords(await listDownloads());
    } catch {
      setRecords([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isOpen) void refresh();
  }, [isOpen, refresh]);

  if (!isOpen) return null;

  const handleShare = async (record: DownloadRecord) => {
    try {
      const file = new File([record.blob], record.filename, {
        type: record.mimeType,
      });
      const nav = navigator as Navigator & {
        canShare?: (data: { files: File[] }) => boolean;
      };
      if (nav.canShare?.({ files: [file] })) {
        await nav.share({ files: [file], title: record.filename });
        return;
      }
    } catch {
      // fall through to download
    }
    triggerFileDownload(record.blob, record.filename, { skipRecord: true });
  };

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/70 p-4">
      <div className="w-full max-w-lg rounded-2xl border border-slate-700 bg-[#0b1424] shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <h2 className="text-sm font-bold tracking-wide text-white">
            Downloads
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
            aria-label="Close downloads"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="max-h-[60vh] overflow-y-auto px-5 py-4">
          {loading ? (
            <p className="py-8 text-center text-xs text-slate-400">Loading…</p>
          ) : records.length === 0 ? (
            <p className="py-8 text-center text-xs leading-relaxed text-slate-400">
              No exports yet. Files you export (DOCX, JPG, Excel, backup)
              will be kept here so you can download them again anytime.
            </p>
          ) : (
            <ul className="space-y-2">
              {records.map((record) => (
                <li
                  key={record.id}
                  className="flex items-center gap-3 rounded-xl border border-slate-800 bg-[#08101e] px-3.5 py-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-semibold text-white">
                      {record.filename}
                    </div>
                    <div className="mt-0.5 text-[10px] text-slate-400">
                      {kindLabel(record)} • {formatSize(record.size)} •{' '}
                      {new Date(record.createdAt).toLocaleString()}
                    </div>
                  </div>
                  <button
                    type="button"
                    title="Download again"
                    onClick={() =>
                      triggerFileDownload(record.blob, record.filename, {
                        skipRecord: true,
                      })
                    }
                    className="rounded-md p-2 text-emerald-300 hover:bg-emerald-500/10 cursor-pointer"
                  >
                    <Download className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    title="Share"
                    onClick={() => void handleShare(record)}
                    className="rounded-md p-2 text-slate-300 hover:bg-slate-800 cursor-pointer"
                  >
                    <Share2 className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    title="Delete"
                    onClick={() =>
                      void deleteDownload(record.id).then(refresh)
                    }
                    className="rounded-md p-2 text-rose-300 hover:bg-rose-500/10 cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        {records.length > 0 && (
          <div className="border-t border-slate-800 px-5 py-3 text-right">
            <button
              type="button"
              onClick={() => {
                if (window.confirm('Delete all saved downloads?')) {
                  void clearDownloads().then(refresh);
                }
              }}
              className="text-xs font-semibold text-rose-300 hover:text-rose-200 cursor-pointer"
            >
              Clear all
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
