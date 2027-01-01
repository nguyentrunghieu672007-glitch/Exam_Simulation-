import React, { useState } from 'react';
import { ChevronLeft, ChevronRight, ClipboardPaste, ImagePlus, Loader2, Trash2, X } from 'lucide-react';
import { compressOptionImage, compressQuestionImage } from '../utils/examParser';
import {
  MAX_IMAGES_PER_FIELD,
  MAX_MULTI_IMAGE_ITEM_CHARS,
  MAX_SINGLE_IMAGE_CHARS,
} from '../utils/questionImages';

interface PasteImageFieldProps {
  label: string;
  value?: string;
  values?: string[];
  onChange?: (nextUrl: string) => void;
  onChangeMany?: (nextUrls: string[]) => void;
  maxImages?: number;
  onError?: (msg: string) => void;
  placeholderHint?: string;
  compact?: boolean;
}

export function extractPastedImageFiles(e: React.ClipboardEvent): File[] {
  const files: File[] = [];
  const items = e.clipboardData?.items;
  if (items) {
    for (const item of Array.from(items)) {
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) files.push(file);
      }
    }
  }
  if (files.length === 0 && e.clipboardData?.files) {
    for (const file of Array.from(e.clipboardData.files)) {
      if (file.type.startsWith('image/')) files.push(file);
    }
  }
  return files;
}

export function extractPastedImageFile(e: React.ClipboardEvent): File | null {
  return extractPastedImageFiles(e)[0] ?? null;
}

export const PasteImageField: React.FC<PasteImageFieldProps> = ({
  label,
  value,
  values,
  onChange,
  onChangeMany,
  maxImages = MAX_IMAGES_PER_FIELD,
  onError,
  placeholderHint = 'Bấm vào khung này và nhấn Ctrl+V (hoặc Cmd+V) để dán nhiều ảnh, kéo thả ảnh, hoặc chọn nhiều tệp ảnh',
  compact = false,
}) => {
  const [processing, setProcessing] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [localHint, setLocalHint] = useState<string | null>(null);

  const isMulti = typeof onChangeMany === 'function';
  const currentImages = isMulti
    ? (values ?? (value ? [value] : [])).filter(Boolean)
    : value
      ? [value]
      : [];

  const processFiles = async (rawFiles: File[]) => {
    const validFiles = rawFiles.filter((f) => f.type.startsWith('image/'));
    if (validFiles.length === 0) {
      const msg = 'Vui lòng chọn hoặc dán tệp hình ảnh hợp lệ (PNG, JPG, WEBP...).';
      setLocalHint(msg);
      onError?.(msg);
      return;
    }

    if (isMulti && onChangeMany) {
      const remainingSlots = maxImages - currentImages.length;
      if (remainingSlots <= 0) {
        const msg = `Mỗi mục chỉ hỗ trợ tối đa ${maxImages} ảnh để đảm bảo lưu đề ổn định.`;
        setLocalHint(msg);
        onError?.(msg);
        return;
      }

      const toProcess = validFiles.slice(0, remainingSlots);
      if (validFiles.length > remainingSlots) {
        setLocalHint(`Chỉ thêm được ${remainingSlots} ảnh nữa (tối đa ${maxImages} ảnh/mục).`);
      } else {
        setLocalHint(null);
      }

      setProcessing(true);
      try {
        const targetMax =
          currentImages.length + toProcess.length >= 2
            ? MAX_MULTI_IMAGE_ITEM_CHARS
            : MAX_SINGLE_IMAGE_CHARS;
        const nextCompressed: string[] = [];
        for (const f of toProcess) {
          const compressed = await compressQuestionImage(f, targetMax);
          nextCompressed.push(compressed);
        }
        onChangeMany([...currentImages, ...nextCompressed]);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Không thể xử lý hình ảnh đã dán.';
        setLocalHint(msg);
        onError?.(msg);
      } finally {
        setProcessing(false);
      }
      return;
    }

    // Single-image backwards compatible path
    setProcessing(true);
    setLocalHint(null);
    try {
      const compressed = await compressQuestionImage(validFiles[0]);
      onChange?.(compressed);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Không thể xử lý hình ảnh đã dán.';
      setLocalHint(msg);
      onError?.(msg);
    } finally {
      setProcessing(false);
    }
  };

  const handlePaste = (e: React.ClipboardEvent) => {
    const files = extractPastedImageFiles(e);
    if (files.length === 0) return;
    e.preventDefault();
    e.stopPropagation();
    void processFiles(files);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
    const files = Array.from(e.dataTransfer?.files || []);
    if (files.length > 0) {
      void processFiles(isMulti ? files : [files[0]]);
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
      const foundFiles: File[] = [];
      let idx = 0;
      for (const item of clipboardItems) {
        const imageType = item.types.find((t) => t.startsWith('image/'));
        if (imageType) {
          const blob = await item.getType(imageType);
          const ext = imageType.split('/')[1] || 'png';
          foundFiles.push(new File([blob], `pasted_${idx++}.${ext}`, { type: imageType }));
        }
      }
      if (foundFiles.length > 0) {
        await processFiles(isMulti ? foundFiles : [foundFiles[0]]);
        return;
      }
      setLocalHint('Clipboard hiện chưa có hình ảnh. Hãy chụp/copy ảnh rồi nhấn Ctrl+V vào khung.');
    } catch {
      setLocalHint('Hãy bấm vào khung này rồi nhấn Ctrl+V (hoặc Cmd+V) để dán ảnh trực tiếp.');
    }
  };

  const handleRemoveAt = (idx: number) => {
    if (isMulti && onChangeMany) {
      onChangeMany(currentImages.filter((_, i) => i !== idx));
    } else {
      onChange?.('');
    }
  };

  const handleMove = (idx: number, dir: -1 | 1) => {
    if (!isMulti || !onChangeMany) return;
    const target = idx + dir;
    if (target < 0 || target >= currentImages.length) return;
    const next = [...currentImages];
    [next[idx], next[target]] = [next[target], next[idx]];
    onChangeMany(next);
  };

  const handleClearAll = () => {
    if (isMulti && onChangeMany) {
      onChangeMany([]);
    } else {
      onChange?.('');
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
          {isMulti && currentImages.length > 0 && (
            <span className="text-[11px] font-medium text-blue-700 tabular-nums">
              ({currentImages.length}/{maxImages} ảnh)
            </span>
          )}
        </span>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={processing || (isMulti && currentImages.length >= maxImages)}
            onClick={() => void handleClipboardButtonClick()}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-blue-200 bg-blue-50 text-xs font-medium text-blue-800 hover:bg-blue-100 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            <ClipboardPaste className="w-3.5 h-3.5" />
            <span>{isMulti && currentImages.length > 0 ? 'Dán thêm ảnh' : 'Dán ảnh (Ctrl+V)'}</span>
          </button>

          <label className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer transition-colors whitespace-nowrap shrink-0">
            <ImagePlus className="w-3.5 h-3.5 text-blue-700" />
            <span>
              {isMulti
                ? currentImages.length > 0
                  ? 'Thêm ảnh'
                  : 'Chọn ảnh'
                : currentImages.length > 0
                  ? 'Đổi ảnh'
                  : 'Chọn ảnh'}
            </span>
            <input
              type="file"
              accept="image/*"
              multiple={isMulti}
              onChange={(e) => {
                const files = Array.from(e.target.files || []);
                if (files.length > 0) void processFiles(isMulti ? files : [files[0]]);
                e.target.value = '';
              }}
              className="hidden"
            />
          </label>

          {currentImages.length > 0 && (
            <button
              type="button"
              onClick={handleClearAll}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-red-200 bg-white text-xs font-medium text-red-600 hover:bg-red-50 transition-colors whitespace-nowrap shrink-0"
              title={currentImages.length > 1 ? 'Xóa tất cả ảnh' : 'Xóa ảnh này'}
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{currentImages.length > 1 ? 'Xóa tất cả' : 'Xóa ảnh'}</span>
            </button>
          )}
        </div>
      </div>

      {processing && (
        <div className="flex items-center gap-2 text-xs text-blue-700 py-1.5">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>Đang nén và đính kèm hình ảnh...</span>
        </div>
      )}

      {currentImages.length > 0 ? (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2.5">
            {currentImages.map((imgUrl, idx) => (
              <div
                key={`${idx}_${imgUrl.slice(-16)}`}
                className="relative bg-white border border-slate-200 rounded-md p-1.5 max-w-full flex flex-col gap-1.5"
              >
                <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500 font-medium">
                  <span>Ảnh {idx + 1}</span>
                  <div className="flex items-center gap-0.5">
                    {isMulti && currentImages.length > 1 && (
                      <>
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => handleMove(idx, -1)}
                          title="Chuyển sang trái"
                          className="p-0.5 rounded hover:bg-slate-100 text-slate-600 disabled:opacity-30"
                        >
                          <ChevronLeft className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === currentImages.length - 1}
                          onClick={() => handleMove(idx, 1)}
                          title="Chuyển sang phải"
                          className="p-0.5 rounded hover:bg-slate-100 text-slate-600 disabled:opacity-30"
                        >
                          <ChevronRight className="w-3 h-3" />
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => handleRemoveAt(idx)}
                      title={`Xóa Ảnh ${idx + 1}`}
                      className="p-0.5 rounded hover:bg-red-50 text-red-600"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                </div>
                <img
                  src={imgUrl}
                  alt={`${label} ${idx + 1}`}
                  referrerPolicy="no-referrer"
                  className={`${compact ? 'max-h-32' : 'max-h-44'} w-auto max-w-[260px] object-contain rounded`}
                />
              </div>
            ))}
          </div>
          {isMulti && currentImages.length < maxImages && (
            <p className="text-[11px] text-slate-500">
              Bấm vào khung và nhấn Ctrl+V để dán thêm ảnh tiếp theo (tối đa {maxImages} ảnh).
            </p>
          )}
        </div>
      ) : !processing ? (
        <p className="text-[11px] text-slate-500 leading-relaxed">{placeholderHint}</p>
      ) : null}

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
