import React, { useMemo, useState } from 'react';
import { Check, CheckCircle2, Copy, KeyRound, Pencil, X } from 'lucide-react';
import type { Exam, ExamQuestion } from '../types/exam';
import { getGradeLabel } from '../utils/examParser';
import {
  getExplanationImages,
  getQuestionImages,
} from '../utils/questionImages';
import { MathText } from './MathText';

export function hasQuestionAnswerKey(q: ExamQuestion): boolean {
  if (q.type === 'mcq') return Boolean(q.correctOption);
  if (q.type === 'true_false') return q.statements.length === 4;
  if (q.type === 'essay' || q.part === 'TL') {
    return Boolean(q.explanation?.trim() || getExplanationImages(q).length > 0);
  }
  return Boolean(q.shortAnswer?.trim());
}

export function formatCompactAnswerKey(q: ExamQuestion, dense = false): string {
  if (q.type === 'mcq') {
    return q.correctOption || '—';
  }
  if (q.type === 'true_false') {
    if (q.statements.length === 0) return '—';
    return q.statements.map((s) => (s.isTrue ? 'Đ' : 'S')).join(dense ? '' : '-');
  }
  if (q.type === 'essay' || q.part === 'TL') {
    return dense ? 'TL' : 'Tự luận';
  }
  return q.shortAnswer?.trim() || '—';
}

export function buildClipboardAnswerText(examTitle: string, questions: ExamQuestion[]): string {
  const part1 = questions.filter((q) => q.part === 'I');
  const part2 = questions.filter((q) => q.part === 'II');
  const part3 = questions.filter((q) => q.part === 'III');
  const essayPart = questions.filter((q) => q.part === 'TL' || q.type === 'essay');

  const lines: string[] = [`BẢNG ĐÁP ÁN: ${examTitle}`];
  if (part1.length > 0) {
    lines.push('PHẦN I (Trắc nghiệm ABCD):');
    lines.push(part1.map((q) => `${q.order}.${formatCompactAnswerKey(q)}`).join('  '));
  }
  if (part2.length > 0) {
    lines.push('PHẦN II (Đúng/Sai):');
    lines.push(part2.map((q) => `${q.order}. ${formatCompactAnswerKey(q)}`).join(' | '));
  }
  if (part3.length > 0) {
    lines.push('PHẦN III (Trả lời ngắn):');
    lines.push(part3.map((q) => `${q.order}. ${formatCompactAnswerKey(q)}`).join(' | '));
  }
  if (essayPart.length > 0) {
    lines.push('PHẦN TỰ LUẬN:');
    lines.push(
      essayPart
        .map(
          (q) =>
            `Câu ${q.order}. Tự luận (${q.points}đ)${
              q.explanation?.trim() ? ' — Có hướng dẫn giải' : ''
            }`,
        )
        .join('\n'),
    );
  }
  return lines.join('\n');
}

interface ExamAnswerKeyGridProps {
  questions: ExamQuestion[];
  selectedQuestionId?: string | null;
  onSelectQuestion?: (q: ExamQuestion) => void;
  compact?: boolean;
}

export const ExamAnswerKeyGrid: React.FC<ExamAnswerKeyGridProps> = ({
  questions,
  selectedQuestionId,
  onSelectQuestion,
  compact = false,
}) => {
  const part1 = useMemo(() => questions.filter((q) => q.part === 'I'), [questions]);
  const part2 = useMemo(() => questions.filter((q) => q.part === 'II'), [questions]);
  const part3 = useMemo(() => questions.filter((q) => q.part === 'III'), [questions]);
  const essayPart = useMemo(
    () => questions.filter((q) => q.part === 'TL' || q.type === 'essay'),
    [questions],
  );

  const renderGroup = (
    title: string,
    items: ExamQuestion[],
    gridColsClass: string,
  ) => {
    if (items.length === 0) return null;

    return (
      <div className="space-y-2">
        <div className="text-xs font-semibold text-slate-600">{title}</div>
        <div className={`grid ${gridColsClass} gap-1.5`}>
          {items.map((q) => {
            const hasKey = hasQuestionAnswerKey(q);
            const answerLabel = formatCompactAnswerKey(q);
            const isSelected = selectedQuestionId === q.id;

            const boxClasses = hasKey
              ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900 hover:border-emerald-400 hover:bg-emerald-100/70'
              : 'border-amber-200 bg-amber-50/70 text-amber-800 hover:border-amber-400';

            const content = (
              <>
                <span className="text-[11px] font-medium text-slate-500 tabular-nums leading-none">
                  {q.order}
                </span>
                <span className="font-mono-code text-xs sm:text-sm font-bold tabular-nums leading-tight truncate max-w-full">
                  {answerLabel}
                </span>
              </>
            );

            if (onSelectQuestion) {
              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => onSelectQuestion(q)}
                  title={`Câu ${q.order}: ${hasKey ? answerLabel : 'Chưa có đáp án'}`}
                  className={`rounded-lg border px-2 ${
                    compact ? 'py-1.5' : 'py-2'
                  } flex flex-col items-center justify-center gap-0.5 transition-colors ${boxClasses} ${
                    isSelected ? 'ring-2 ring-blue-600 ring-offset-1' : ''
                  }`}
                >
                  {content}
                </button>
              );
            }

            return (
              <div
                key={q.id}
                title={`Câu ${q.order}: ${hasKey ? answerLabel : 'Chưa có đáp án'}`}
                className={`rounded-lg border px-2 ${
                  compact ? 'py-1.5' : 'py-2'
                } flex flex-col items-center justify-center gap-0.5 ${boxClasses}`}
              >
                {content}
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  if (questions.length === 0) {
    return (
      <div className="text-xs text-slate-500 py-3">
        Đề thi này chưa có câu hỏi nào.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {renderGroup(
        `Phần I · Trắc nghiệm ABCD (${part1.length} câu)`,
        part1,
        compact
          ? 'grid-cols-5 sm:grid-cols-8 md:grid-cols-10'
          : 'grid-cols-4 sm:grid-cols-6 md:grid-cols-8',
      )}
      {renderGroup(
        `Phần II · Đúng / Sai (${part2.length} câu)`,
        part2,
        compact
          ? 'grid-cols-2 sm:grid-cols-4 md:grid-cols-6'
          : 'grid-cols-2 sm:grid-cols-4 md:grid-cols-5',
      )}
      {renderGroup(
        `Phần III · Trả lời ngắn (${part3.length} câu)`,
        part3,
        compact
          ? 'grid-cols-3 sm:grid-cols-6 md:grid-cols-8'
          : 'grid-cols-3 sm:grid-cols-5 md:grid-cols-6',
      )}
      {renderGroup(
        `Phần Tự luận (${essayPart.length} câu)`,
        essayPart,
        compact
          ? 'grid-cols-3 sm:grid-cols-6 md:grid-cols-8'
          : 'grid-cols-3 sm:grid-cols-5 md:grid-cols-6',
      )}
    </div>
  );
};

interface ExamAnswerKeyModalProps {
  exam: Exam;
  questions: ExamQuestion[];
  onClose: () => void;
  onEditExam?: (exam: Exam) => void;
}

export const ExamAnswerKeyModal: React.FC<ExamAnswerKeyModalProps> = ({
  exam,
  questions,
  onClose,
  onEditExam,
}) => {
  const [selectedQuestion, setSelectedQuestion] = useState<ExamQuestion | null>(
    questions[0] || null,
  );
  const [copied, setCopied] = useState(false);

  const answeredCount = useMemo(
    () => questions.filter((q) => hasQuestionAnswerKey(q)).length,
    [questions],
  );

  const handleCopy = async () => {
    const text = buildClipboardAnswerText(exam.title, questions);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      // Fallback ignored if clipboard blocked
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-white border border-slate-200 rounded-xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 sm:px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span className="inline-flex items-center gap-1 font-semibold text-blue-700">
                <KeyRound className="w-3.5 h-3.5" />
                Bảng đáp án nhanh
              </span>
              <span aria-hidden="true">·</span>
              <span>{exam.subject}</span>
              <span aria-hidden="true">·</span>
              <span>{getGradeLabel(exam.grade)}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums font-medium text-emerald-700">
                Đã có đáp án {answeredCount}/{questions.length} câu
              </span>
            </div>
            <h3 className="text-base sm:text-lg font-display font-bold text-slate-900 truncate">
              {exam.title}
            </h3>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 shrink-0"
            aria-label="Đóng bảng đáp án"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 sm:p-6 overflow-y-auto space-y-6 flex-1">
          <ExamAnswerKeyGrid
            questions={questions}
            selectedQuestionId={selectedQuestion?.id}
            onSelectQuestion={(q) => setSelectedQuestion(q)}
          />

          {/* Selected question quick inspection */}
          {selectedQuestion && (
            <div className="pt-4 border-t border-slate-200 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs text-slate-500">
                  <span className="font-display font-bold text-sm text-slate-900 tabular-nums">
                    Chi tiết Câu {selectedQuestion.order}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {selectedQuestion.type === 'mcq'
                      ? 'Trắc nghiệm ABCD'
                      : selectedQuestion.type === 'true_false'
                        ? 'Đúng / Sai 4 ý'
                        : selectedQuestion.type === 'essay' || selectedQuestion.part === 'TL'
                          ? `Tự luận (${selectedQuestion.points} đ)`
                          : 'Trả lời ngắn'}
                  </span>
                </div>
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Đáp án chuẩn:{' '}
                  <span className="font-mono-code">
                    {formatCompactAnswerKey(selectedQuestion)}
                  </span>
                </span>
              </div>

              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-sm text-slate-800 space-y-2">
                <MathText text={selectedQuestion.stem || '(Chưa có nội dung đề bài)'} />
                {getQuestionImages(selectedQuestion).length > 0 && (
                  <div className="flex flex-col gap-2">
                    {getQuestionImages(selectedQuestion).map((imgSrc, imgIdx) => (
                      <img
                        key={`${selectedQuestion.id}_akq_${imgIdx}`}
                        src={imgSrc}
                        alt={`Hình minh họa Câu ${selectedQuestion.order} (${imgIdx + 1})`}
                        referrerPolicy="no-referrer"
                        className="max-h-48 w-auto max-w-full rounded border border-slate-200 bg-white object-contain"
                      />
                    ))}
                  </div>
                )}
                {selectedQuestion.type === 'mcq' && selectedQuestion.options.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-2 border-t border-slate-200/70 text-xs">
                    {selectedQuestion.options.map((opt) => {
                      const isCorrect = selectedQuestion.correctOption === opt.key;
                      return (
                        <div
                          key={opt.key}
                          className={`px-2.5 py-1.5 rounded border flex items-start gap-1.5 ${
                            isCorrect
                              ? 'border-emerald-300 bg-emerald-50 text-emerald-900 font-medium'
                              : 'border-slate-200 bg-white text-slate-700'
                          }`}
                        >
                          <span className="font-mono-code font-bold shrink-0">{opt.key}.</span>
                          <div className="flex-1 min-w-0 space-y-1">
                            {opt.text ? (
                              <MathText text={opt.text} />
                            ) : !opt.imageUrl ? (
                              <span>—</span>
                            ) : null}
                            {opt.imageUrl && (
                              <img
                                src={opt.imageUrl}
                                alt={`Đáp án ${opt.key}`}
                                referrerPolicy="no-referrer"
                                className="max-h-28 w-auto max-w-full rounded border border-slate-200 bg-white object-contain"
                              />
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
                {selectedQuestion.type === 'true_false' &&
                  selectedQuestion.statements.length > 0 && (
                    <div className="space-y-1.5 pt-2 border-t border-slate-200/70 text-xs">
                      {selectedQuestion.statements.map((st) => (
                        <div
                          key={st.id}
                          className="flex items-start justify-between gap-3 px-2.5 py-1.5 rounded border border-slate-200 bg-white"
                        >
                          <div className="text-slate-700">
                            <span className="font-mono-code font-bold mr-1.5">{st.id})</span>
                            <MathText text={st.text || '—'} />
                          </div>
                          <span
                            className={`font-mono-code font-bold shrink-0 ${
                              st.isTrue ? 'text-emerald-700' : 'text-slate-600'
                            }`}
                          >
                            {st.isTrue ? 'Đúng' : 'Sai'}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                {(selectedQuestion.explanation?.trim() ||
                  getExplanationImages(selectedQuestion).length > 0) && (
                  <div className="pt-2 border-t border-slate-200/70 text-xs text-slate-700 space-y-2">
                    <div>
                      <span className="font-semibold text-blue-800">Lời giải: </span>
                      {selectedQuestion.explanation?.trim() && (
                        <MathText text={selectedQuestion.explanation} />
                      )}
                    </div>
                    {getExplanationImages(selectedQuestion).length > 0 && (
                      <div className="flex flex-col gap-2">
                        {getExplanationImages(selectedQuestion).map((imgSrc, imgIdx) => (
                          <img
                            key={`${selectedQuestion.id}_akexp_${imgIdx}`}
                            src={imgSrc}
                            alt={`Ảnh lời giải Câu ${selectedQuestion.order} (${imgIdx + 1})`}
                            referrerPolicy="no-referrer"
                            className="max-h-48 w-auto max-w-full rounded border border-slate-200 bg-white object-contain"
                          />
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 sm:px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-700" />
                Đã sao chép bảng đáp án
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5 text-blue-700" />
                Sao chép bảng đáp án
              </>
            )}
          </button>

          <div className="flex items-center gap-2">
            {onEditExam && !exam.isSample && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onEditExam(exam);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-blue-200 bg-blue-50 text-xs font-semibold text-blue-800 hover:bg-blue-100 transition-colors whitespace-nowrap shrink-0"
              >
                <Pencil className="w-3.5 h-3.5" />
                Sửa đề &amp; đáp án
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              Đóng
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
