import React, { useState } from 'react';
import { ClipboardPaste, ImagePlus, Loader2, Trash2 } from 'lucide-react';
import { compressOptionImage, compressQuestionImage } from '../utils/examParser';

interface PasteImageFieldProps {
  label: string;
  value?: string;
  onChange: (nextUrl: string) => void;
  onError?: (msg: string) => void;
  placeholderHint?: string;
  compact?: boolean;
}

export function extractPastedImageFile(e: React.ClipboardEvent): File | null {
  const items = e.clipboardData?.items;
  if (!items) return null;
  for (const item of Array.from(items)) {
    if (item.type.startsWith('image/')) {
      const file = item.getAsFile();
      if (file) return file;
    }
  }
  return null;
}

export const PasteImageField: React.FC<PasteImageFieldProps> = ({
  label,
  value,
  onChange,
  onError,
  placeholderHint = 'Bấm vào khung này và nhấn Ctrl+V (hoặc Cmd+V) để dán ảnh, kéo thả ảnh, hoặc chọn tệp ảnh',
  compact = false,
}) => {
  const [processing, setProcessing] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [localHint, setLocalHint] = useState<string | null>(null);

  const processFile = async (file: File) => {
    if (!file.type.startsWith('image/')) {
      const msg = 'Vui lòng chọn hoặc dán tệp hình ảnh hợp lệ (PNG, JPG, WEBP...).';
      setLocalHint(msg);
      onError?.(msg);
      return;
    }
    setProcessing(true);
    setLocalHint(null);
    try {
      const compressed = await compressQuestionImage(file);
      onChange(compressed);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Không thể xử lý hình ảnh đã dán.';
      setLocalHint(msg);
      onError?.(msg);
    } finally {
      setProcessing(false);
    }
  };

  const handlePaste = (e: React.ClipboardEvent) => {
    const file = extractPastedImageFile(e);
    if (!file) return;
    e.preventDefault();
    e.stopPropagation();
    void processFile(file);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
    const file = e.dataTransfer?.files?.[0];
    if (file) {
      void processFile(file);
    }
  };

  const handleClipboardButtonClick = async () => {
    setLocalHint(null);
    if (!navigator.clipboard || typeof navigator.clipboard.read !== 'function') {
      setLocalHint('Trình duyệt không hỗ trợ nút đọc Clipboard — hãy bấm vào khung và nhấn Ctrl+V.');
      return;
    }
    try {
      const clipboardItems = await navigator.clipboard.read();
      for (const item of clipboardItems) {
        const imageType = item.types.find((t) => t.startsWith('image/'));
        if (imageType) {
          const blob = await item.getType(imageType);
          const ext = imageType.split('/')[1] || 'png';
          const file = new File([blob], `pasted.${ext}`, { type: imageType });
          await processFile(file);
          return;
        }
      }
      setLocalHint('Clipboard hiện chưa có hình ảnh. Hãy chụp/copy ảnh rồi nhấn Ctrl+V vào khung.');
    } catch {
      setLocalHint('Hãy bấm vào khung này rồi nhấn Ctrl+V (hoặc Cmd+V) để dán ảnh trực tiếp.');
    }
  };

  return (
    <div
      tabIndex={0}
      onPaste={handlePaste}
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragOver(true);
      }}
      onDragLeave={() => setIsDragOver(false)}
      onDrop={handleDrop}
      className={`rounded-lg border transition-colors focus:outline-none focus:ring-2 focus:ring-blue-600 ${
        isDragOver
          ? 'border-blue-500 bg-blue-50/70'
          : 'border-dashed border-slate-300 bg-slate-50/50 hover:border-slate-400'
      } ${compact ? 'p-2.5 space-y-2' : 'p-3 space-y-2.5'}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5">
          <ImagePlus className="w-3.5 h-3.5 text-blue-700 shrink-0" />
          <span>{label}</span>
        </span>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={processing}
            onClick={() => void handleClipboardButtonClick()}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-blue-200 bg-blue-50 text-xs font-medium text-blue-800 hover:bg-blue-100 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            <ClipboardPaste className="w-3.5 h-3.5" />
            <span>Dán ảnh (Ctrl+V)</span>
          </button>

          <label className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer transition-colors whitespace-nowrap shrink-0">
            <ImagePlus className="w-3.5 h-3.5 text-blue-700" />
            <span>{value ? 'Đổi ảnh' : 'Chọn ảnh'}</span>
            <input
              type="file"
              accept="image/*"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void processFile(f);
                e.target.value = '';
              }}
              className="hidden"
            />
          </label>

          {value && (
            <button
              type="button"
              onClick={() => onChange('')}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-red-200 bg-white text-xs font-medium text-red-600 hover:bg-red-50 transition-colors whitespace-nowrap shrink-0"
              title="Xóa ảnh này"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Xóa ảnh</span>
            </button>
          )}
        </div>
      </div>

      {processing ? (
        <div className="flex items-center gap-2 text-xs text-blue-700 py-2">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>Đang nén và đính kèm hình ảnh...</span>
        </div>
      ) : value ? (
        <div className="bg-white border border-slate-200 rounded-md p-2 inline-block max-w-full">
          <img
            src={value}
            alt={label}
            className={`${compact ? 'max-h-36' : 'max-h-48'} w-auto max-w-full object-contain rounded`}
          />
        </div>
      ) : (
        <p className="text-[11px] text-slate-500 leading-relaxed">{placeholderHint}</p>
      )}

      {localHint && <p className="text-[11px] text-amber-800 font-medium">{localHint}</p>}
    </div>
  );
};

interface OptionImageControlProps {
  optionKey: 'A' | 'B' | 'C' | 'D';
  value?: string;
  onChange: (nextUrl: string) => void;
  onError?: (msg: string) => void;
  readOnly?: boolean;
}

export const OptionImageControl: React.FC<OptionImageControlProps> = ({
  optionKey,
  value,
  onChange,
  onError,
  readOnly = false,
}) => {
  const [processing, setProcessing] = useState(false);
  const [localHint, setLocalHint] = useState<string | null>(null);

  const processOptionFile = async (file: File) => {
    if (!file.type.startsWith('image/')) {
      const msg = `Vui lòng chọn hoặc dán tệp hình ảnh hợp lệ cho đáp án ${optionKey}.`;
      setLocalHint(msg);
      onError?.(msg);
      return;
    }
    setProcessing(true);
    setLocalHint(null);
    try {
      const compressed = await compressOptionImage(file);
      onChange(compressed);
    } catch (err) {
      const msg = err instanceof Error ? err.message : `Không thể xử lý ảnh đáp án ${optionKey}.`;
      setLocalHint(msg);
      onError?.(msg);
    } finally {
      setProcessing(false);
    }
  };

  const handleClipboardClick = async () => {
    setLocalHint(null);
    if (!navigator.clipboard || typeof navigator.clipboard.read !== 'function') {
      setLocalHint(`Hãy bấm vào ô đáp án ${optionKey} rồi nhấn Ctrl+V để dán ảnh.`);
      return;
    }
    try {
      const clipboardItems = await navigator.clipboard.read();
      for (const item of clipboardItems) {
        const imageType = item.types.find((t) => t.startsWith('image/'));
        if (imageType) {
          const blob = await item.getType(imageType);
          const ext = imageType.split('/')[1] || 'png';
          const file = new File([blob], `opt_${optionKey}.${ext}`, { type: imageType });
          await processOptionFile(file);
          return;
        }
      }
      setLocalHint('Clipboard chưa có ảnh. Hãy copy ảnh rồi nhấn Ctrl+V vào ô đáp án.');
    } catch {
      setLocalHint(`Hãy bấm vào ô đáp án ${optionKey} rồi nhấn Ctrl+V để dán ảnh trực tiếp.`);
    }
  };

  return (
    <div className="space-y-1.5 pl-9">
      {!readOnly && (
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={processing}
            onClick={() => void handleClipboardClick()}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-blue-200 bg-blue-50 text-[11px] font-medium text-blue-800 hover:bg-blue-100 disabled:opacity-50 transition-colors whitespace-nowrap"
            title={`Dán ảnh từ Clipboard vào đáp án ${optionKey}`}
          >
            <ClipboardPaste className="w-3 h-3" />
            <span>Dán ảnh</span>
          </button>

          <label className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-200 bg-white text-[11px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer transition-colors whitespace-nowrap">
            <ImagePlus className="w-3 h-3 text-blue-700" />
            <span>{value ? 'Đổi ảnh' : 'Chọn ảnh'}</span>
            <input
              type="file"
              accept="image/*"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void processOptionFile(f);
                e.target.value = '';
              }}
              className="hidden"
            />
          </label>

          {value && (
            <button
              type="button"
              onClick={() => onChange('')}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-red-200 bg-white text-[11px] font-medium text-red-600 hover:bg-red-50 transition-colors whitespace-nowrap"
              title={`Xóa ảnh đáp án ${optionKey}`}
            >
              <Trash2 className="w-3 h-3" />
              <span>Xóa ảnh</span>
            </button>
          )}
        </div>
      )}

      {processing ? (
        <div className="flex items-center gap-1.5 text-[11px] text-blue-700 py-1">
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
          <span>Đang nén ảnh đáp án {optionKey}...</span>
        </div>
      ) : value ? (
        <div className="bg-white border border-slate-200 rounded-md p-1.5 inline-block max-w-full">
          <img
            src={value}
            alt={`Ảnh đáp án ${optionKey}`}
            referrerPolicy="no-referrer"
            className="max-h-32 w-auto max-w-full object-contain rounded"
          />
        </div>
      ) : null}

      {localHint && <p className="text-[11px] text-amber-800 font-medium">{localHint}</p>}
    </div>
  );
};
