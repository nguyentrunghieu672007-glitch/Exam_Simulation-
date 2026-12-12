import React, { useEffect, useRef, useState } from 'react';
import { Check, Crop, RotateCcw, X } from 'lucide-react';
import type { FigureBox, UploadedExamPage } from '../types/exam';
import { cropFigureFromPage } from '../utils/examParser';

interface FigureCropModalProps {
  pages: UploadedExamPage[];
  initialPageIndex?: number;
  initialBox?: FigureBox;
  onClose: () => void;
  onCropConfirm: (croppedDataUrl: string, pageIndex: number, box: FigureBox) => void;
}

export const FigureCropModal: React.FC<FigureCropModalProps> = ({
  pages,
  initialPageIndex = 0,
  initialBox,
  onClose,
  onCropConfirm,
}) => {
  const safeInitialPage = Math.max(0, Math.min(pages.length - 1, initialPageIndex));
  const [selectedPageIdx, setSelectedPageIdx] = useState(safeInitialPage);
  const [isDragging, setIsDragging] = useState(false);
  const [startPt, setStartPt] = useState<{ x: number; y: number } | null>(() =>
    initialBox ? { x: initialBox.xmin, y: initialBox.ymin } : null,
  );
  const [endPt, setEndPt] = useState<{ x: number; y: number } | null>(() =>
    initialBox ? { x: initialBox.xmax, y: initialBox.ymax } : null,
  );
  const [cropping, setCropping] = useState(false);
  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    if (initialBox) {
      setStartPt({ x: initialBox.xmin, y: initialBox.ymin });
      setEndPt({ x: initialBox.xmax, y: initialBox.ymax });
    }
  }, [initialBox]);

  const currentPage = pages[selectedPageIdx] || pages[0];

  const getNormalizedCoords = (clientX: number, clientY: number) => {
    const img = imgRef.current;
    if (!img) return { x: 0, y: 0 };
    const rect = img.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1000, ((clientX - rect.left) / rect.width) * 1000));
    const ny = Math.max(0, Math.min(1000, ((clientY - rect.top) / rect.height) * 1000));
    return { x: Math.round(nx), y: Math.round(ny) };
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    const pt = getNormalizedCoords(e.clientX, e.clientY);
    setStartPt(pt);
    setEndPt(pt);
    setIsDragging(true);
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    setEndPt(getNormalizedCoords(e.clientX, e.clientY));
  };

  const handleMouseUp = () => {
    setIsDragging(false);
  };

  const selectionBox: FigureBox | null =
    startPt && endPt
      ? {
          ymin: Math.min(startPt.y, endPt.y),
          xmin: Math.min(startPt.x, endPt.x),
          ymax: Math.max(startPt.y, endPt.y),
          xmax: Math.max(startPt.x, endPt.x),
        }
      : null;

  const hasValidBox =
    selectionBox !== null &&
    selectionBox.xmax - selectionBox.xmin >= 18 &&
    selectionBox.ymax - selectionBox.ymin >= 18;

  const handleConfirm = async () => {
    if (!currentPage || !selectionBox || !hasValidBox) return;
    setCropping(true);
    try {
      const cropped = await cropFigureFromPage(currentPage.dataUrl, selectionBox);
      onCropConfirm(cropped, selectedPageIdx, selectionBox);
    } finally {
      setCropping(false);
    }
  };

  if (!currentPage) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/75 p-4 flex items-center justify-center">
      <div className="bg-white rounded-xl border border-slate-200 max-w-5xl w-full max-h-[92vh] flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <Crop className="w-5 h-5 text-blue-700" />
            <div>
              <h3 className="text-base font-display font-bold text-slate-900">
                Khoanh vùng cắt hình minh họa từ trang đề thi
              </h3>
              <p className="text-xs text-slate-500">
                Kéo chuột trên trang đề bên dưới để khoanh lại đúng vùng hình vẽ, đồ thị hoặc bảng biến thiên.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-hidden grid grid-cols-1 md:grid-cols-12">
          {pages.length > 1 && (
            <div className="md:col-span-3 border-b md:border-b-0 md:border-r border-slate-200 p-3 overflow-y-auto bg-slate-50 space-y-2 max-h-40 md:max-h-full">
              {pages.map((p, idx) => (
                <button
                  key={p.pageIndex}
                  type="button"
                  onClick={() => {
                    setSelectedPageIdx(idx);
                    setStartPt(null);
                    setEndPt(null);
                  }}
                  className={`w-full text-left p-2 rounded-lg border text-xs transition-colors flex items-center gap-2 ${
                    idx === selectedPageIdx
                      ? 'border-blue-600 bg-blue-50 text-blue-900 font-semibold'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <img
                    src={p.dataUrl}
                    alt={p.label}
                    className="w-10 h-12 object-cover rounded border border-slate-200 shrink-0"
                  />
                  <span className="truncate">{p.label}</span>
                </button>
              ))}
            </div>
          )}

          <div
            className={`${
              pages.length > 1 ? 'md:col-span-9' : 'md:col-span-12'
            } p-4 overflow-auto bg-slate-100 flex items-start justify-center select-none`}
          >
            <div
              className="relative inline-block cursor-crosshair border border-slate-300 bg-white shadow-sm"
              onMouseDown={handleMouseDown}
              onMouseMove={handleMouseMove}
              onMouseUp={handleMouseUp}
              onMouseLeave={handleMouseUp}
            >
              <img
                ref={imgRef}
                src={currentPage.dataUrl}
                alt={currentPage.label}
                draggable={false}
                className="max-w-full max-h-[68vh] w-auto block pointer-events-none"
              />
              {selectionBox && (
                <div
                  className="absolute border-2 border-blue-600 bg-blue-600/15 pointer-events-none"
                  style={{
                    left: `${selectionBox.xmin / 10}%`,
                    top: `${selectionBox.ymin / 10}%`,
                    width: `${(selectionBox.xmax - selectionBox.xmin) / 10}%`,
                    height: `${(selectionBox.ymax - selectionBox.ymin) / 10}%`,
                  }}
                />
              )}
            </div>
          </div>
        </div>

        <div className="px-5 py-3.5 border-t border-slate-200 bg-white flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="text-xs text-slate-500">
              {hasValidBox
                ? 'Đã chọn vùng cắt. Bạn có thể kéo lại hoặc bấm "Cắt & Đính kèm".'
                : 'Nhấn giữ và kéo chuột trên trang đề để khoanh vùng hình ảnh.'}
            </span>
            {selectionBox && (
              <button
                type="button"
                onClick={() => {
                  setStartPt(null);
                  setEndPt(null);
                }}
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900"
              >
                <RotateCcw className="w-3 h-3" />
                Chọn lại
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Hủy
            </button>
            <button
              type="button"
              disabled={!hasValidBox || cropping}
              onClick={handleConfirm}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 text-white text-xs font-semibold hover:bg-blue-800 disabled:opacity-40"
            >
              <Check className="w-4 h-4" />
              {cropping ? 'Đang cắt...' : 'Cắt & Đính kèm hình'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
