import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Bookmark,
  BookOpen,
  Check,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileCheck2,
  FileText,
  GripVertical,
  LayoutGrid,
  List,
  Maximize2,
  Minus,
  PanelRightClose,
  PanelRightOpen,
  PauseCircle,
  Play,
  Plus,
  Printer,
  RotateCcw,
  X,
  XCircle,
} from 'lucide-react';
import type {
  Exam,
  ExamDraftState,
  ExamGradingResult,
  ExamQuestion,
  StudentAnswersMap,
} from '../types/exam';
import {
  formatDurationLabel,
  formatExamStructureSummary,
  getExamFormatLabel,
  getSafePdfHref,
  gradeExam,
  isValidShortAnswerFormat,
  normalizeShortAnswer,
  resolveExamFormat,
} from '../utils/examParser';
import { ExamPdfPrintModal } from './ExamPdfPrintModal';
import {
  getExplanationImages,
  getQuestionImages,
} from '../utils/questionImages';
import { MathText } from './MathText';

interface ExamRoomProps {
  exam: Exam;
  questions: ExamQuestion[];
  onExit: () => void;
  onComplete: (
    answers: StudentAnswersMap,
    grading: ExamGradingResult,
    durationSeconds: number,
  ) => void;
  instantCheckMode?: boolean;
  canPauseAndResume?: boolean;
  initialDraft?: ExamDraftState | null;
  onPause?: (snapshot: ExamDraftState) => void;
}

export const ExamRoom: React.FC<ExamRoomProps> = ({
  exam,
  questions,
  onExit,
  onComplete,
  instantCheckMode = false,
  canPauseAndResume = false,
  initialDraft = null,
  onPause,
}) => {
  const storageKey = `exam_draft_${exam.id}`;

  const [answers, setAnswers] = useState<StudentAnswersMap>(() => {
    if (initialDraft?.answers) return initialDraft.answers;
    if (instantCheckMode) return {};
    try {
      const saved = localStorage.getItem(storageKey);
      return saved ? (JSON.parse(saved) as StudentAnswersMap) : {};
    } catch {
      return {};
    }
  });
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>(
    () => initialDraft?.revealedIds || {},
  );
  const [flaggedIds, setFlaggedIds] = useState<string[]>(
    () => initialDraft?.flaggedIds || [],
  );
  const [activeIndex, setActiveIndex] = useState(() => {
    const idx = initialDraft?.activeIndex ?? 0;
    if (!Number.isFinite(idx) || idx < 0) return 0;
    return Math.min(idx, Math.max(0, questions.length - 1));
  });
  const [viewMode, setViewMode] = useState<'single' | 'all'>(
    () => initialDraft?.viewMode || 'single',
  );
  const isUnlimitedTime =
    instantCheckMode || !exam.durationMinutes || exam.durationMinutes <= 0;
  const [secondsLeft, setSecondsLeft] = useState(() => {
    if (isUnlimitedTime) return 0;
    if (initialDraft && typeof initialDraft.secondsLeft === 'number' && initialDraft.secondsLeft > 0) {
      return Math.min(exam.durationMinutes * 60, Math.round(initialDraft.secondsLeft));
    }
    return exam.durationMinutes * 60;
  });
  const startedAtRef = React.useRef<number | null>(
    initialDraft
      ? Date.now() - Math.max(0, initialDraft.elapsedSeconds || 0) * 1000
      : instantCheckMode || questions.length === 0
        ? Date.now()
        : null,
  );
  const [submittedResult, setSubmittedResult] = useState<ExamGradingResult | null>(null);
  const [reviewFilter, setReviewFilter] = useState<'all' | 'wrong' | 'correct'>('all');
  const [zoomedImageUrl, setZoomedImageUrl] = useState<string | null>(null);
  const [showSubmitConfirm, setShowSubmitConfirm] = useState(false);
  const [showExitConfirm, setShowExitConfirm] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const safePdfHref = useMemo(() => getSafePdfHref(exam.pdfUrl), [exam.pdfUrl]);
  const canShowScore = instantCheckMode || exam.showScoreToStudent !== false;
  const canShowExplanation = instantCheckMode || exam.showExplanationToStudent !== false;
  const [hasStarted, setHasStarted] = useState<boolean>(
    () => Boolean(initialDraft) || instantCheckMode || questions.length === 0,
  );
  const [showPdfPrintModal, setShowPdfPrintModal] = useState(false);
  const [navWidth, setNavWidth] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('exam_room_nav_width'));
      if (Number.isFinite(saved) && saved >= 190 && saved <= 440) return saved;
    } catch {
      // Ignore storage errors
    }
    return 300;
  });
  const [navCollapsed, setNavCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('exam_room_nav_collapsed') === '1';
    } catch {
      return false;
    }
  });
  const [isDraggingNav, setIsDraggingNav] = useState(false);
  const dragStartRef = React.useRef<{ x: number; width: number } | null>(null);

  const totalSeconds = isUnlimitedTime ? 0 : exam.durationMinutes * 60;

  useEffect(() => {
    if (hasStarted && startedAtRef.current === null) {
      startedAtRef.current = Date.now();
    }
  }, [hasStarted]);

  useEffect(() => {
    if (submittedResult || instantCheckMode) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify(answers));
    } catch {
      // Ignore storage quota errors
    }
  }, [answers, storageKey, submittedResult, instantCheckMode]);

  useEffect(() => {
    if (submittedResult || !hasStarted || isUnlimitedTime) return;
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [submittedResult, hasStarted, isUnlimitedTime]);

  useEffect(() => {
    try {
      localStorage.setItem('exam_room_nav_width', String(navWidth));
    } catch {
      // Ignore storage errors
    }
  }, [navWidth]);

  useEffect(() => {
    try {
      localStorage.setItem('exam_room_nav_collapsed', navCollapsed ? '1' : '0');
    } catch {
      // Ignore storage errors
    }
  }, [navCollapsed]);

  useEffect(() => {
    if (!isDraggingNav) return;
    const handlePointerMove = (e: PointerEvent) => {
      if (!dragStartRef.current) return;
      const deltaX = dragStartRef.current.x - e.clientX;
      const next = Math.min(440, Math.max(190, Math.round(dragStartRef.current.width + deltaX)));
      setNavWidth(next);
    };
    const handlePointerUp = () => {
      setIsDraggingNav(false);
      dragStartRef.current = null;
    };
    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, [isDraggingNav]);

  useEffect(() => {
    if (!isUnlimitedTime && secondsLeft === 0 && hasStarted && !submittedResult) {
      handleFinalizeSubmit();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [secondsLeft, hasStarted, isUnlimitedTime]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (submittedResult || !hasStarted || viewMode !== 'single') return;
      if (showSubmitConfirm || showExitConfirm || zoomedImageUrl || mobileNavOpen) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setActiveIndex((i) => Math.max(0, i - 1));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setActiveIndex((i) => Math.min(questions.length - 1, i + 1));
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    submittedResult,
    viewMode,
    showSubmitConfirm,
    showExitConfirm,
    zoomedImageUrl,
    mobileNavOpen,
    questions.length,
  ]);

  const isQuestionAnswered = (q: ExamQuestion): boolean => {
    const a = answers[q.id];
    if (!a) return false;
    if (q.type === 'mcq') return Boolean(a.mcqChoice);
    if (q.type === 'true_false') {
      const count = Object.keys(a.tfChoices || {}).length;
      return count === 4;
    }
    if (q.type === 'essay' || q.part === 'TL') {
      return Boolean(a.essayText && a.essayText.trim().length > 0);
    }
    return Boolean(a.shortInput && a.shortInput.trim().length > 0);
  };

  const isQuestionPartial = (q: ExamQuestion): boolean => {
    if (q.type !== 'true_false') return false;
    const count = Object.keys(answers[q.id]?.tfChoices || {}).length;
    return count > 0 && count < 4;
  };

  const answeredCount = useMemo(
    () => questions.filter((q) => isQuestionAnswered(q)).length,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [questions, answers],
  );

  const part1Questions = useMemo(
    () => questions.filter((q) => q.part === 'I'),
    [questions],
  );
  const part2Questions = useMemo(
    () => questions.filter((q) => q.part === 'II'),
    [questions],
  );
  const part3Questions = useMemo(
    () => questions.filter((q) => q.part === 'III'),
    [questions],
  );
  const essayQuestions = useMemo(
    () => questions.filter((q) => q.part === 'TL' || q.type === 'essay'),
    [questions],
  );
  const examFormat = useMemo(
    () => resolveExamFormat(exam, questions),
    [exam, questions],
  );

  const handleFinalizeSubmit = () => {
    const result = gradeExam(questions, answers, examFormat);
    const elapsed = isUnlimitedTime
      ? Math.max(
          1,
          startedAtRef.current ? Math.round((Date.now() - startedAtRef.current) / 1000) : 1,
        )
      : Math.max(1, totalSeconds - secondsLeft);
    setSubmittedResult(result);
    setShowSubmitConfirm(false);
    try {
      localStorage.removeItem(storageKey);
    } catch {
      // Ignore
    }
    onComplete(answers, result, elapsed);
  };

  const handlePauseExam = () => {
    if (!onPause) return;
    const elapsedSeconds = isUnlimitedTime
      ? Math.max(
          0,
          startedAtRef.current ? Math.round((Date.now() - startedAtRef.current) / 1000) : 0,
        )
      : Math.max(0, totalSeconds - secondsLeft);
    try {
      localStorage.removeItem(storageKey);
    } catch {
      // Ignore storage errors
    }
    onPause({
      answers,
      revealedIds,
      flaggedIds,
      activeIndex,
      viewMode,
      secondsLeft,
      elapsedSeconds,
      answeredCount,
    });
  };

  const setMcqAnswer = (questionId: string, optionKey: 'A' | 'B' | 'C' | 'D') => {
    if (submittedResult || (instantCheckMode && revealedIds[questionId])) return;
    setAnswers((prev) => ({
      ...prev,
      [questionId]: { ...prev[questionId], mcqChoice: optionKey },
    }));
  };

  const setTfAnswer = (
    questionId: string,
    statementId: 'a' | 'b' | 'c' | 'd',
    value: boolean,
  ) => {
    if (submittedResult || (instantCheckMode && revealedIds[questionId])) return;
    setAnswers((prev) => ({
      ...prev,
      [questionId]: {
        ...prev[questionId],
        tfChoices: {
          ...(prev[questionId]?.tfChoices || {}),
          [statementId]: value,
        },
      },
    }));
  };

  const setShortAnswer = (questionId: string, rawVal: string) => {
    if (submittedResult || (instantCheckMode && revealedIds[questionId])) return;
    const cleaned = rawVal.replace(/[^0-9.,-]/g, '').slice(0, 4);
    setAnswers((prev) => ({
      ...prev,
      [questionId]: { ...prev[questionId], shortInput: cleaned },
    }));
  };

  const setEssayAnswer = (questionId: string, rawVal: string) => {
    if (submittedResult || (instantCheckMode && revealedIds[questionId])) return;
    setAnswers((prev) => ({
      ...prev,
      [questionId]: { ...prev[questionId], essayText: rawVal.slice(0, 6000) },
    }));
  };

  const handleCheckSingleQuestion = (questionId: string) => {
    setRevealedIds((prev) => ({ ...prev, [questionId]: true }));
  };

  const handleResetSingleQuestion = (questionId: string) => {
    setRevealedIds((prev) => {
      const next = { ...prev };
      delete next[questionId];
      return next;
    });
    setAnswers((prev) => {
      const next = { ...prev };
      delete next[questionId];
      return next;
    });
  };

  const toggleFlag = (questionId: string) => {
    setFlaggedIds((prev) =>
      prev.includes(questionId)
        ? prev.filter((id) => id !== questionId)
        : [...prev, questionId],
    );
  };

  const jumpToQuestion = (qId: string) => {
    const idx = questions.findIndex((q) => q.id === qId);
    if (idx === -1) return;
    setActiveIndex(idx);
    setMobileNavOpen(false);
    if (viewMode === 'all' || submittedResult) {
      window.setTimeout(() => {
        const el = document.getElementById(`exam-question-${qId}`);
        el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 30);
    }
  };

  const formatCountdown = (secs: number): string => {
    const hrs = Math.floor(secs / 3600);
    const mins = Math.floor((secs % 3600) / 60);
    const remSecs = secs % 60;
    const mm = String(mins).padStart(2, '0');
    const ss = String(remSecs).padStart(2, '0');
    return hrs > 0 ? `${String(hrs).padStart(2, '0')}:${mm}:${ss}` : `${mm}:${ss}`;
  };

  const isLowTime = !isUnlimitedTime && secondsLeft <= 300;
  const isCriticalTime = !isUnlimitedTime && secondsLeft <= 120;

  const renderQuestionCard = (q: ExamQuestion, index: number) => {
    const ans = answers[q.id] || {};
    const isSingleRevealed = instantCheckMode && Boolean(revealedIds[q.id]);
    const isCardRevealed = Boolean(submittedResult) || isSingleRevealed;
    const gradeInfo = submittedResult
      ? submittedResult.perQuestion[q.id]
      : isSingleRevealed
        ? gradeExam([q], { [q.id]: ans }, examFormat).perQuestion[q.id]
        : undefined;
    const hasAnyInput =
      isQuestionAnswered(q) || isQuestionPartial(q);
    const isFlagged = flaggedIds.includes(q.id);
    const shortVal = ans.shortInput || '';
    const shortValid = isValidShortAnswerFormat(shortVal);

    return (
      <article
        key={q.id}
        id={`exam-question-${q.id}`}
        className="bg-white border border-slate-200 rounded-xl p-6 space-y-5"
      >
        {/* Question Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
          <div className="flex items-center gap-3 text-sm">
            <span className="font-display font-bold text-slate-900 tabular-nums">
              Câu {q.order}
            </span>
            <span className="text-slate-300" aria-hidden="true">·</span>
            <span className="text-slate-500">
              {q.part === 'I'
                ? 'Phần I: Trắc nghiệm ABCD'
                : q.part === 'II'
                  ? 'Phần II: Đúng / Sai'
                  : q.part === 'TL' || q.type === 'essay'
                    ? `Phần Tự luận (${q.points} đ)`
                    : 'Phần III: Trả lời ngắn'}
            </span>
            {q.topic && (
              <>
                <span className="text-slate-300 hidden sm:inline" aria-hidden="true">·</span>
                <span className="text-slate-500 hidden sm:inline">{q.topic}</span>
              </>
            )}
          </div>

          <div className="flex items-center gap-2">
            {isCardRevealed && canShowScore && gradeInfo && (
              gradeInfo.type === 'essay' ? (
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-md bg-blue-50 text-blue-800">
                  <span>Tự luận · Chờ chấm</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">Tối đa {gradeInfo.maxPoints} đ</span>
                </span>
              ) : (
                <span
                  className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-md ${
                    gradeInfo.isCorrect
                      ? 'bg-emerald-50 text-emerald-700'
                      : gradeInfo.earnedPoints > 0
                        ? 'bg-amber-50 text-amber-700'
                        : 'bg-red-50 text-red-700'
                  }`}
                >
                  {gradeInfo.isCorrect ? (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  ) : (
                    <XCircle className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {gradeInfo.isCorrect
                      ? 'Đúng'
                      : gradeInfo.earnedPoints > 0
                        ? 'Đúng một phần'
                        : 'Sai'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">
                    +{gradeInfo.earnedPoints}/{gradeInfo.maxPoints} đ
                  </span>
                </span>
              )
            )}

            {!submittedResult && (
              <button
                type="button"
                onClick={() => toggleFlag(q.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
                  isFlagged
                    ? 'bg-amber-50 border-amber-300 text-amber-800'
                    : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                <Bookmark className="w-3.5 h-3.5" />
                {isFlagged ? 'Đã đánh dấu' : 'Đánh dấu'}
              </button>
            )}
          </div>
        </div>

        {/* Question Stem */}
        <div className="text-[16px] leading-relaxed text-slate-900">
          <MathText text={q.stem} />
        </div>

        {/* Attached Figure / Diagram(s) with Zoom */}
        {(() => {
          const qImages = getQuestionImages(q);
          if (qImages.length === 0) return null;
          return (
            <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 flex flex-col items-center gap-4">
              {qImages.map((imgSrc, imgIdx) => (
                <div key={`${q.id}_img_${imgIdx}`} className="relative group max-w-full flex flex-col items-center">
                  <img
                    src={imgSrc}
                    alt={`Hình minh họa Câu ${q.order}${qImages.length > 1 ? ` (${imgIdx + 1})` : ''}`}
                    referrerPolicy="no-referrer"
                    onClick={() => setZoomedImageUrl(imgSrc)}
                    className="max-h-72 w-auto mx-auto rounded-lg border border-slate-200 bg-white object-contain cursor-zoom-in"
                  />
                  <button
                    type="button"
                    onClick={() => setZoomedImageUrl(imgSrc)}
                    className="mt-1.5 mx-auto flex items-center gap-1.5 text-xs font-medium text-blue-700 hover:text-blue-800 transition-colors"
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                    {qImages.length > 1 ? `Phóng to hình ${imgIdx + 1}` : 'Phóng to hình minh họa'}
                  </button>
                </div>
              ))}
            </div>
          );
        })()}

        {/* PART I: MCQ A/B/C/D */}
        {q.type === 'mcq' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
            {q.options.map((opt) => {
              const isSelected = ans.mcqChoice === opt.key;
              const isCorrectKey = isCardRevealed && canShowScore && q.correctOption === opt.key;
              const isWrongSelected =
                isCardRevealed &&
                canShowScore &&
                isSelected &&
                q.correctOption &&
                q.correctOption !== opt.key;

              let cardClass =
                'border-slate-200 bg-white text-slate-800 hover:border-slate-300 hover:bg-slate-50';
              let badgeClass = 'border-slate-300 bg-slate-50 text-slate-700';

              if (isCardRevealed && canShowScore) {
                if (isCorrectKey) {
                  cardClass = 'border-emerald-500 bg-emerald-50/70 text-emerald-950';
                  badgeClass = 'border-emerald-600 bg-emerald-600 text-white';
                } else if (isWrongSelected) {
                  cardClass = 'border-red-400 bg-red-50/70 text-red-950';
                  badgeClass = 'border-red-600 bg-red-600 text-white';
                }
              } else if (isSelected) {
                cardClass = 'border-blue-600 bg-blue-50/70 text-blue-950';
                badgeClass = 'border-blue-700 bg-blue-700 text-white';
              }

              return (
                <button
                  key={opt.key}
                  type="button"
                  disabled={isCardRevealed}
                  onClick={() => setMcqAnswer(q.id, opt.key)}
                  className={`flex items-start gap-3.5 p-4 rounded-xl border text-left transition-all min-h-[54px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${cardClass}`}
                >
                  <span
                    className={`w-7 h-7 rounded-full border text-xs font-bold flex items-center justify-center shrink-0 mt-0.5 transition-colors ${badgeClass}`}
                  >
                    {opt.key}
                  </span>
                  <span className="text-[15px] leading-snug flex-1 min-w-0 pt-0.5 space-y-2">
                    {opt.text && (
                      <span className="block">
                        <MathText text={opt.text} />
                      </span>
                    )}
                    {opt.imageUrl && (
                      <img
                        src={opt.imageUrl}
                        alt={`Đáp án ${opt.key}`}
                        referrerPolicy="no-referrer"
                        className="max-h-40 w-auto max-w-full rounded-md border border-slate-200 bg-white object-contain"
                      />
                    )}
                  </span>
                  {isCardRevealed && canShowScore && isCorrectKey && (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-1" />
                  )}
                  {isCardRevealed && canShowScore && isWrongSelected && (
                    <XCircle className="w-4 h-4 text-red-600 shrink-0 mt-1" />
                  )}
                </button>
              );
            })}
          </div>
        )}

        {/* PART II: TRUE / FALSE (4 statements a, b, c, d) */}
        {q.type === 'true_false' && (
          <div className="space-y-3 pt-1">
            <div className="flex items-center justify-between text-xs text-slate-500 px-1">
              <span>Chọn Đúng hoặc Sai cho từng ý (a, b, c, d)</span>
              <span className="tabular-nums">
                Đã chọn {Object.keys(ans.tfChoices || {}).length}/4 ý
              </span>
            </div>

            <div className="border border-slate-200 rounded-xl overflow-hidden divide-y divide-slate-200">
              {q.statements.map((st) => {
                const chosen = ans.tfChoices?.[st.id];
                const hasChosen = typeof chosen === 'boolean';
                const isSubCorrect =
                  isCardRevealed && canShowScore && hasChosen && chosen === st.isTrue;

                return (
                  <div
                    key={st.id}
                    className={`flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 ${
                      isCardRevealed && canShowScore
                        ? isSubCorrect
                          ? 'bg-emerald-50/40'
                          : 'bg-red-50/40'
                        : 'bg-white'
                    }`}
                  >
                    <div className="flex items-start gap-3 flex-1">
                      <span className="font-mono-code text-sm font-semibold text-blue-700 shrink-0 mt-0.5">
                        {st.id})
                      </span>
                      <div className="text-[15px] leading-relaxed text-slate-800">
                        <MathText text={st.text} />
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                      {isCardRevealed && canShowScore && (
                        <span
                          className={`text-xs font-medium mr-1 ${
                            isSubCorrect ? 'text-emerald-700' : 'text-red-700'
                          }`}
                        >
                          Đáp án: {st.isTrue ? 'Đúng' : 'Sai'}
                        </span>
                      )}

                      <button
                        type="button"
                        disabled={isCardRevealed}
                        onClick={() => setTfAnswer(q.id, st.id, true)}
                        className={`px-3.5 py-2 rounded-lg text-xs font-semibold border transition-colors min-w-[74px] min-h-[40px] flex items-center justify-center gap-1 whitespace-nowrap shrink-0 ${
                          chosen === true
                            ? 'bg-blue-700 border-blue-700 text-white'
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {chosen === true && <Check className="w-3.5 h-3.5" />}
                        Đúng
                      </button>

                      <button
                        type="button"
                        disabled={isCardRevealed}
                        onClick={() => setTfAnswer(q.id, st.id, false)}
                        className={`px-3.5 py-2 rounded-lg text-xs font-semibold border transition-colors min-w-[74px] min-h-[40px] flex items-center justify-center gap-1 whitespace-nowrap shrink-0 ${
                          chosen === false
                            ? 'bg-slate-900 border-slate-900 text-white'
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {chosen === false && <Check className="w-3.5 h-3.5" />}
                        Sai
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* PART III: SHORT ANSWER (4-cell OMR form) */}
        {q.type === 'short_answer' && (
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-600">
                Điền đáp án số (tối đa 4 ký tự, gồm dấu &quot;-&quot; hoặc dấu phẩy &quot;,&quot; / chấm &quot;.&quot;)
              </span>
              <span className="text-xs text-slate-500 tabular-nums">
                {shortVal.length}/4 ký tự
              </span>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-4">
              {/* 4-cell OMR visual box preview */}
              <div className="flex items-center gap-2" aria-label="Ô hiển thị phiếu trả lời 4 ký tự">
                {[0, 1, 2, 3].map((slot) => {
                  const char = shortVal[slot] || '';
                  return (
                    <div
                      key={slot}
                      className={`w-12 h-14 rounded-lg border-2 flex items-center justify-center font-mono-code text-xl font-semibold transition-colors ${
                        isCardRevealed && canShowScore
                          ? gradeInfo?.isCorrect
                            ? 'border-emerald-500 bg-emerald-50 text-emerald-800'
                            : 'border-red-400 bg-red-50 text-red-800'
                          : char
                            ? 'border-blue-600 bg-white text-slate-900'
                            : 'border-slate-300 bg-white text-slate-300'
                      }`}
                    >
                      {char || '·'}
                    </div>
                  );
                })}
              </div>

              {/* Input field + helper buttons */}
              <div className="flex-1 flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  inputMode="decimal"
                  maxLength={4}
                  disabled={isCardRevealed}
                  value={shortVal}
                  onChange={(e) => setShortAnswer(q.id, e.target.value)}
                  placeholder="Ví dụ: -1,5 hoặc 24"
                  className="w-44 px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white font-mono-code text-base text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600 disabled:bg-slate-100"
                />
                {!isCardRevealed && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setShortAnswer(
                          q.id,
                          shortVal.startsWith('-') ? shortVal.slice(1) : `-${shortVal}`,
                        )
                      }
                      className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-mono-code font-semibold text-slate-700 hover:bg-slate-100 min-h-[40px]"
                      title="Thêm/Bỏ dấu âm"
                    >
                      +/−
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (!shortVal.includes(',') && !shortVal.includes('.')) {
                          setShortAnswer(q.id, `${shortVal},`);
                        }
                      }}
                      className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-mono-code font-semibold text-slate-700 hover:bg-slate-100 min-h-[40px]"
                      title="Thêm dấu thập phân"
                    >
                      ,
                    </button>
                    {shortVal && (
                      <button
                        type="button"
                        onClick={() => setShortAnswer(q.id, '')}
                        className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-600 hover:bg-slate-100 min-h-[40px]"
                      >
                        Xóa
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>

            {!shortValid && (
              <p className="text-xs text-red-600 flex items-center gap-1.5">
                <AlertCircle className="w-3.5 h-3.5" />
                Đáp án chỉ gồm số, tối đa 1 dấu trừ ở đầu và dấu thập phân (tối đa 4 ký tự).
              </p>
            )}

            {isCardRevealed && canShowScore && (
              <div className="pt-2 border-t border-slate-200 flex items-center gap-3 text-sm">
                <span className="text-slate-600">Đáp án chuẩn:</span>
                <span className="font-mono-code font-semibold text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded">
                  {q.shortAnswer || 'Chưa cập nhật'}
                </span>
                {normalizeShortAnswer(shortVal) !== normalizeShortAnswer(q.shortAnswer) && (
                  <span className="text-xs text-slate-500">
                    (Bài làm của bạn: {shortVal || 'Bỏ trống'})
                  </span>
                )}
              </div>
            )}
          </div>
        )}

        {/* PART TL: ESSAY TEXT RESPONSE */}
        {(q.type === 'essay' || q.part === 'TL') && (
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-600">
                Bài làm tự luận (trình bày lời giải / đáp số chi tiết để nộp bài)
              </span>
              <span className="text-xs text-slate-500 tabular-nums">
                {(ans.essayText || '').length}/6000 ký tự
              </span>
            </div>

            <textarea
              rows={6}
              disabled={isCardRevealed}
              value={ans.essayText || ''}
              onChange={(e) => setEssayAnswer(q.id, e.target.value)}
              placeholder="Nhập lời giải, các bước biến đổi và kết luận của bạn tại đây..."
              className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 leading-relaxed focus:outline-none focus:ring-2 focus:ring-blue-600 disabled:bg-slate-100 disabled:text-slate-700"
            />

            {!isCardRevealed && ans.essayText && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setEssayAnswer(q.id, '')}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-600 hover:bg-slate-100"
                >
                  Xóa nội dung
                </button>
              </div>
            )}
          </div>
        )}

        {/* Admin Instant Check Button under each question */}
        {instantCheckMode && !submittedResult && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
            {!isSingleRevealed ? (
              <button
                type="button"
                onClick={() => handleCheckSingleQuestion(q.id)}
                className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap ${
                  hasAnyInput
                    ? 'bg-blue-700 text-white hover:bg-blue-800'
                    : 'border border-blue-200 bg-blue-50 text-blue-800 hover:bg-blue-100'
                }`}
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{hasAnyInput ? 'Nộp câu này' : 'Nộp câu này / Xem đáp án'}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => handleResetSingleQuestion(q.id)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Làm lại câu này</span>
              </button>
            )}
          </div>
        )}

        {/* Exact Right/Wrong & Correct Answer Block after Submission / Instant Check */}
        {isCardRevealed && canShowScore && gradeInfo && (
          <div className="pt-3 border-t border-slate-100">
            {gradeInfo.type === 'essay' ? (
              <div className="rounded-lg border border-blue-200 bg-blue-50/60 text-blue-950 px-4 py-3 text-sm flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium">
                  Bài tự luận đã được ghi nhận · Chờ giáo viên chấm hoặc tự đối chiếu với hướng dẫn giải bên dưới.
                </span>
                <span className="text-xs font-mono-code font-semibold tabular-nums">
                  Thang tối đa: {gradeInfo.maxPoints} điểm
                </span>
              </div>
            ) : (
              <div
                className={`rounded-lg border px-4 py-3 text-sm flex flex-wrap items-center justify-between gap-2 ${
                  gradeInfo.isCorrect
                    ? 'border-emerald-200 bg-emerald-50/60 text-emerald-900'
                    : gradeInfo.earnedPoints > 0
                      ? 'border-amber-200 bg-amber-50/60 text-amber-950'
                      : 'border-red-200 bg-red-50/60 text-red-900'
                }`}
              >
                <div className="flex flex-wrap items-center gap-2 font-medium">
                  <span>
                    {gradeInfo.isCorrect
                      ? 'Kết quả: Đúng'
                      : gradeInfo.earnedPoints > 0
                        ? `Kết quả: Đúng ${gradeInfo.tfCorrectSubCount ?? 0}/4 ý (Sai ${gradeInfo.tfWrongSubCount ?? 0} ý)`
                        : 'Kết quả: Sai'}
                  </span>
                  <span aria-hidden="true">·</span>
                  {q.type === 'mcq' && (
                    <span>
                      Đáp án chính xác:{' '}
                      <strong className="font-mono-code">
                        {q.correctOption || 'Chưa cập nhật'}
                      </strong>
                      {ans.mcqChoice && ans.mcqChoice !== q.correctOption && (
                        <span className="text-xs ml-2 opacity-80">
                          (Bạn chọn: {ans.mcqChoice})
                        </span>
                      )}
                      {!ans.mcqChoice && (
                        <span className="text-xs ml-2 opacity-80">(Bạn bỏ trống)</span>
                      )}
                    </span>
                  )}
                  {q.type === 'true_false' && (
                    <span>
                      Đáp án chính xác:{' '}
                      <strong className="font-mono-code">
                        {q.statements
                          .map((st) => `${st.id}) ${st.isTrue ? 'Đúng' : 'Sai'}`)
                          .join(' · ')}
                      </strong>
                    </span>
                  )}
                  {q.type === 'short_answer' && (
                    <span>
                      Đáp án chính xác:{' '}
                      <strong className="font-mono-code">
                        {q.shortAnswer || 'Chưa cập nhật'}
                      </strong>
                    </span>
                  )}
                </div>

                <span className="text-xs font-mono-code font-semibold tabular-nums">
                  +{gradeInfo.earnedPoints}/{gradeInfo.maxPoints} điểm
                </span>
              </div>
            )}
          </div>
        )}

        {isCardRevealed && (q.explanation?.trim() || getExplanationImages(q).length > 0) && (
          canShowExplanation ? (
            <div className="mt-3 rounded-lg border border-blue-200 bg-blue-50/40 px-4 py-3.5 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-blue-800">
                <BookOpen className="w-3.5 h-3.5" />
                <span>Lời giải chi tiết</span>
              </div>
              {q.explanation?.trim() && (
                <div className="text-sm leading-relaxed text-slate-800">
                  <MathText text={q.explanation} />
                </div>
              )}
              {getExplanationImages(q).length > 0 && (
                <div className="flex flex-col gap-2.5">
                  {getExplanationImages(q).map((imgSrc, imgIdx) => (
                    <div key={`${q.id}_expimg_${imgIdx}`}>
                      <img
                        src={imgSrc}
                        alt={`Ảnh lời giải Câu ${q.order}${getExplanationImages(q).length > 1 ? ` (${imgIdx + 1})` : ''}`}
                        referrerPolicy="no-referrer"
                        onClick={() => setZoomedImageUrl(imgSrc)}
                        className="max-h-72 w-auto max-w-full rounded-lg border border-slate-200 bg-white object-contain cursor-zoom-in"
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-2.5 flex items-center gap-2 text-xs text-slate-600">
              <EyeOff className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span>Giáo viên không bật hiển thị lời giải chi tiết cho bài giao này.</span>
            </div>
          )
        )}
      </article>
    );
  };

  const isCompactNav = navWidth <= 240;
  const isWideNav = navWidth >= 360;

  const renderNavigatorGroup = (title: string, items: ExamQuestion[], forceGrid5 = false) => {
    if (items.length === 0) return null;
    const gridColsClass = forceGrid5
      ? 'grid-cols-5 gap-2'
      : isCompactNav
        ? 'grid-cols-3 gap-1.5'
        : isWideNav
          ? 'grid-cols-6 gap-2'
          : 'grid-cols-5 gap-2';

    return (
      <div className="space-y-2">
        <div className="text-xs font-semibold text-slate-600 truncate" title={title}>
          {title}
        </div>
        <div className={`grid ${gridColsClass}`}>
          {items.map((q) => {
            const qIndex = questions.findIndex((item) => item.id === q.id);
            const isCurrent = viewMode === 'single' && activeIndex === qIndex;
            const answered = isQuestionAnswered(q);
            const partial = isQuestionPartial(q);
            const flagged = flaggedIds.includes(q.id);
            const isNavRevealed = instantCheckMode && Boolean(revealedIds[q.id]);
            const gradeInfo = submittedResult
              ? submittedResult.perQuestion[q.id]
              : isNavRevealed
                ? gradeExam([q], { [q.id]: answers[q.id] || {} }, examFormat).perQuestion[q.id]
                : undefined;

            let btnStyle = 'bg-white border-slate-200 text-slate-700 hover:border-slate-400';
            if ((submittedResult || isNavRevealed) && canShowScore && gradeInfo) {
              if (gradeInfo.type === 'essay') {
                btnStyle = answered
                  ? 'bg-blue-600 border-blue-600 text-white'
                  : 'bg-slate-100 border-slate-300 text-slate-700';
              } else {
                btnStyle = gradeInfo.isCorrect
                  ? 'bg-emerald-600 border-emerald-600 text-white'
                  : gradeInfo.earnedPoints > 0
                    ? 'bg-amber-500 border-amber-500 text-white'
                    : 'bg-red-600 border-red-600 text-white';
              }
            } else if (answered) {
              btnStyle = 'bg-blue-700 border-blue-700 text-white';
            } else if (partial) {
              btnStyle = 'bg-blue-50 border-blue-400 text-blue-800';
            }

            return (
              <button
                key={q.id}
                type="button"
                onClick={() => jumpToQuestion(q.id)}
                className={`relative rounded-lg border font-mono-code font-semibold transition-all flex items-center justify-center ${
                  !forceGrid5 && isCompactNav ? 'h-8 text-[11px]' : 'h-9 text-xs'
                } ${btnStyle} ${isCurrent ? 'ring-2 ring-blue-600 ring-offset-2' : ''}`}
              >
                {q.order}
                {flagged && !submittedResult && (
                  <span
                    className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-amber-500 border-2 border-white"
                    title="Đã đánh dấu"
                  />
                )}
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  const filteredQuestionsForReview = useMemo(() => {
    if (!submittedResult || !canShowScore) return questions;
    if (reviewFilter === 'wrong') {
      return questions.filter((q) => {
        const res = submittedResult.perQuestion[q.id];
        return res?.type !== 'essay' && !res?.isCorrect;
      });
    }
    if (reviewFilter === 'correct') {
      return questions.filter((q) => submittedResult.perQuestion[q.id]?.isCorrect);
    }
    return questions;
  }, [questions, submittedResult, canShowScore, reviewFilter]);

  const currentQuestion = questions[activeIndex] || questions[0];

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Top Sticky Exam Bar */}
      <div className="sticky top-0 z-30 bg-white border-b border-slate-200">
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => {
                if (submittedResult) {
                  onExit();
                  return;
                }
                const hasProgress =
                  answeredCount > 0 || Object.keys(revealedIds).length > 0;
                if (instantCheckMode && !hasProgress) {
                  onExit();
                  return;
                }
                setShowExitConfirm(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Thoát
            </button>
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-display font-bold text-slate-900 truncate">
                {exam.title}
              </h1>
              <div className="text-xs text-slate-500 truncate hidden sm:flex items-center gap-2">
                <span>{exam.subject}</span>
                {instantCheckMode && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-semibold text-blue-700">Chế độ Admin · Chữa từng câu</span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">Đã hoàn thành {answeredCount}/{questions.length} câu</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {questions.length > 0 && (
              <button
                type="button"
                onClick={() => setShowPdfPrintModal(true)}
                className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                title="Tổng hợp các câu hỏi thành file PDF A4 để in hoặc tải về"
              >
                <Printer className="w-3.5 h-3.5 text-blue-700" />
                <span>Xuất / In PDF đề</span>
              </button>
            )}
            {safePdfHref && (
              <a
                href={safePdfHref}
                download={exam.pdfFileName || `${exam.title}.pdf`}
                target="_blank"
                rel="noopener noreferrer"
                className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-blue-200 bg-blue-50 text-xs font-semibold text-blue-800 hover:bg-blue-100 transition-colors whitespace-nowrap shrink-0"
                title="Tải file PDF giáo viên đính kèm thêm"
              >
                <Download className="w-3.5 h-3.5" />
                <span>PDF đính kèm</span>
              </a>
            )}
            {!submittedResult ? (
              hasStarted ? (
                <>
                  <div
                    className={`flex items-center gap-2 px-3.5 py-2 rounded-lg border text-sm font-semibold tabular-nums whitespace-nowrap shrink-0 ${
                      isUnlimitedTime
                        ? 'bg-blue-50 border-blue-200 text-blue-800'
                        : isCriticalTime
                          ? 'bg-red-50 border-red-200 text-red-700 font-mono-code'
                          : isLowTime
                            ? 'bg-amber-50 border-amber-200 text-amber-800 font-mono-code'
                            : 'bg-slate-50 border-slate-200 text-slate-900 font-mono-code'
                    }`}
                  >
                    <Clock className="w-4 h-4" />
                    <span>
                      {isUnlimitedTime ? '∞ Không giới hạn' : formatCountdown(secondsLeft)}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => setMobileNavOpen(true)}
                    className="lg:hidden inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 whitespace-nowrap shrink-0"
                  >
                    <LayoutGrid className="w-4 h-4" />
                    Câu hỏi
                  </button>

                  {canPauseAndResume && onPause && (
                    <button
                      type="button"
                      onClick={handlePauseExam}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 text-xs sm:text-sm font-semibold hover:bg-amber-100 transition-colors whitespace-nowrap shrink-0"
                      title="Tạm dừng và lưu tiến độ để về sau làm tiếp"
                    >
                      <PauseCircle className="w-4 h-4 text-amber-700" />
                      <span className="hidden sm:inline">Dừng &amp; lưu</span>
                      <span className="sm:hidden">Dừng</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setShowSubmitConfirm(true)}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-700 text-white text-xs sm:text-sm font-semibold hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0"
                  >
                    <FileCheck2 className="w-4 h-4" />
                    Nộp bài
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setHasStarted(true)}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-700 text-white text-xs sm:text-sm font-semibold hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0"
                >
                  <Play className="w-4 h-4" />
                  Bắt đầu làm bài
                </button>
              )
            ) : (
              <button
                type="button"
                onClick={onExit}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-900 text-white text-xs sm:text-sm font-semibold hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
              >
                Về thư viện đề
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Main Content */}
      <div className="max-w-[1320px] w-full mx-auto px-4 sm:px-6 py-6 flex-1">
        {/* Pre-Exam Screen with Auto-Synthesized PDF & Print Option Before Starting */}
        {!hasStarted ? (
          <section className="max-w-2xl mx-auto bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-6 my-4">
            <div className="space-y-2">
              <div className="text-xs font-semibold text-blue-700">
                Chuẩn bị vào phòng thi · {exam.subject} · {getExamFormatLabel(examFormat)}
              </div>
              <h2 className="text-2xl font-display font-bold text-slate-900">
                {exam.title}
              </h2>
              <p className="text-sm text-slate-600 leading-relaxed">
                Thời gian làm bài:{' '}
                <strong className="text-slate-900">
                  {formatDurationLabel(exam.durationMinutes)}
                </strong>{' '}
                · Cấu trúc:{' '}
                <strong className="text-slate-900">
                  {formatExamStructureSummary({
                    ...exam,
                    examFormat,
                    part1Count: part1Questions.length,
                    part2Count: part2Questions.length,
                    part3Count: part3Questions.length,
                    essayCount: essayQuestions.length,
                    totalQuestions: questions.length,
                  })}
                </strong>
                .{' '}
                {isUnlimitedTime
                  ? 'Đề thi không giới hạn thời gian — bạn có thể làm bài thoải mái và bấm Nộp bài khi hoàn tất.'
                  : 'Đồng hồ sẽ bắt đầu đếm ngược khi bạn bấm "Bắt đầu làm bài ngay".'}
              </p>
            </div>

            {/* Auto-synthesized printable PDF from exam questions */}
            <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-5 space-y-3">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-lg bg-blue-700 text-white flex items-center justify-center shrink-0">
                  <Printer className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-blue-900">
                    Tổng hợp đề thi thành file PDF A4 để in ({questions.length} câu)
                  </div>
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                    Hệ thống tự động tổng hợp toàn bộ câu hỏi của đề thi này thành bản in chuẩn khổ A4 (kèm công thức Toán và hình vẽ, không kèm đáp án) để bạn tải về hoặc in ra làm nháp trước khi làm bài.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setShowPdfPrintModal(true)}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-white border border-blue-300 text-xs sm:text-sm font-semibold text-blue-800 hover:bg-blue-100 transition-colors"
                >
                  <Download className="w-4 h-4" />
                  Xem, Tải PDF hoặc In đề ({questions.length} câu)
                </button>
              </div>
            </div>

            {/* Optional teacher-attached external PDF */}
            {safePdfHref && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                  <FileText className="w-4 h-4 text-slate-600 shrink-0" />
                  <span className="truncate">
                    Tài liệu PDF đính kèm thêm: {exam.pdfFileName || 'de-thi.pdf'}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={safePdfHref}
                    download={exam.pdfFileName || 'de-thi.pdf'}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-xs font-semibold text-slate-800 hover:bg-slate-100 transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Tải file đính kèm
                  </a>
                  <a
                    href={safePdfHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-100 transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Mở tab mới
                  </a>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={onExit}
                className="px-4 py-2.5 rounded-lg border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Quay lại
              </button>
              <button
                type="button"
                onClick={() => setHasStarted(true)}
                className="inline-flex items-center gap-2 px-6 py-2.5 rounded-lg bg-blue-700 text-white text-sm font-semibold hover:bg-blue-800 transition-colors"
              >
                <Play className="w-4 h-4" />
                Bắt đầu làm bài ngay
              </button>
            </div>
          </section>
        ) : (
          <>
            {/* Top PDF Banner while in exam */}
            {safePdfHref && !submittedResult && (
              <div className="mb-5 bg-white border border-blue-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 text-xs sm:text-sm text-slate-700 min-w-0">
                  <FileText className="w-4 h-4 text-blue-700 shrink-0" />
                  <span className="truncate">
                    <strong>Tài liệu PDF đính kèm:</strong> {exam.pdfFileName || 'de-thi.pdf'}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <a
                    href={safePdfHref}
                    download={exam.pdfFileName || 'de-thi.pdf'}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-50 border border-blue-200 text-xs font-semibold text-blue-800 hover:bg-blue-100"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Tải PDF
                  </a>
                  <a
                    href={safePdfHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Xem
                  </a>
                </div>
              </div>
            )}

            {/* Result Summary Banner */}
            {submittedResult && (
              canShowScore ? (
                <section className="bg-white border border-slate-200 rounded-xl p-6 mb-6 space-y-5">
                  {(() => {
                    const essayCnt = submittedResult.essayCount || 0;
                    const objectiveCnt = Math.max(0, submittedResult.totalCount - essayCnt);
                    const isPureEssay = essayCnt > 0 && objectiveCnt === 0;
                    const objectiveWrong = Math.max(0, objectiveCnt - submittedResult.correctCount);

                    return (
                      <>
                        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-5 border-b border-slate-100">
                          <div>
                            <div className="text-xs font-medium text-emerald-700 mb-1">
                              {isPureEssay
                                ? 'Đã ghi nhận bài làm tự luận · Chờ giáo viên chấm'
                                : essayCnt > 0
                                  ? `Đã chấm phần trắc nghiệm (${submittedResult.objectiveMaxScore}đ) · ${essayCnt} câu tự luận (${submittedResult.essayMaxScore}đ) chờ chấm`
                                  : `Đã chấm điểm (${questions.length} câu)`}
                            </div>
                            <h2 className="text-2xl font-display font-bold text-slate-900">
                              Kết quả bài thi của bạn
                            </h2>
                            <p className="text-xs text-slate-500 mt-1">
                              {isPureEssay
                                ? 'Đối chiếu lời giải chi tiết hoặc hướng dẫn chấm ở từng câu bên dưới.'
                                : `Trắc nghiệm: 0,25đ/câu · Trả lời ngắn: 0,5đ/câu · Đúng/Sai (1đ): sai 1 ý -0,5đ (còn 0,5đ), sai 2 ý -0,75đ (còn 0,25đ), sai 3 ý -0,9đ (còn 0,1đ), sai 4 ý 0đ.`}
                            </p>
                          </div>
                          <div className="flex items-baseline gap-2">
                            {isPureEssay ? (
                              <span className="text-xl sm:text-2xl font-display font-bold text-blue-700 tabular-nums">
                                Chờ chấm ({submittedResult.maxScore} đ)
                              </span>
                            ) : (
                              <>
                                <span className="text-4xl font-display font-bold text-blue-700 tabular-nums">
                                  {submittedResult.totalScore}
                                </span>
                                <span className="text-sm text-slate-500 tabular-nums">
                                  / {essayCnt > 0 ? `${submittedResult.objectiveMaxScore}đ TN (Tổng ${submittedResult.maxScore}đ)` : `${submittedResult.maxScore} điểm`}
                                </span>
                              </>
                            )}
                          </div>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                          {part1Questions.length > 0 && (
                            <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
                              <div className="text-xs text-slate-500">
                                Phần I (ABCD)
                              </div>
                              <div className="text-lg font-display font-bold text-slate-900 tabular-nums mt-0.5">
                                {submittedResult.part1Score} đ
                              </div>
                            </div>
                          )}
                          {part2Questions.length > 0 && (
                            <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
                              <div className="text-xs text-slate-500">Phần II (Đúng/Sai)</div>
                              <div className="text-lg font-display font-bold text-slate-900 tabular-nums mt-0.5">
                                {submittedResult.part2Score} đ
                              </div>
                            </div>
                          )}
                          {part3Questions.length > 0 && (
                            <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
                              <div className="text-xs text-slate-500">Phần III (Trả lời ngắn)</div>
                              <div className="text-lg font-display font-bold text-slate-900 tabular-nums mt-0.5">
                                {submittedResult.part3Score} đ
                              </div>
                            </div>
                          )}
                          {essayCnt > 0 && (
                            <div className="p-3.5 rounded-lg bg-blue-50/70 border border-blue-200">
                              <div className="text-xs text-blue-800">Tự luận ({essayCnt} câu)</div>
                              <div className="text-base font-display font-bold text-blue-900 tabular-nums mt-0.5">
                                Chờ chấm ({submittedResult.essayMaxScore}đ)
                              </div>
                            </div>
                          )}
                          {objectiveCnt > 0 && (
                            <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
                              <div className="text-xs text-slate-500">Số câu đúng trọn vẹn</div>
                              <div className="text-lg font-display font-bold text-slate-900 tabular-nums mt-0.5">
                                {submittedResult.correctCount} / {objectiveCnt}
                              </div>
                            </div>
                          )}
                        </div>

                        {objectiveCnt > 0 && (
                          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                              {(
                                [
                                  { id: 'all', label: `Tất cả (${questions.length})` },
                                  { id: 'wrong', label: `Cần xem lại (${objectiveWrong})` },
                                  { id: 'correct', label: `Đúng (${submittedResult.correctCount})` },
                                ] as const
                              ).map((tab) => (
                                <button
                                  key={tab.id}
                                  type="button"
                                  onClick={() => setReviewFilter(tab.id)}
                                  className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                                    reviewFilter === tab.id
                                      ? 'bg-white text-slate-900 shadow-sm'
                                      : 'text-slate-600 hover:text-slate-900'
                                  }`}
                                >
                                  {tab.label}
                                </button>
                              ))}
                            </div>
                            <span className="text-xs text-slate-500">
                              Các câu trắc nghiệm chưa đạt điểm tối đa đã được tự động lưu vào mục Ôn tập sai.
                            </span>
                          </div>
                        )}
                      </>
                    );
                  })()}
                </section>
              ) : (
                <section className="bg-white border border-slate-200 rounded-xl p-6 mb-6 space-y-3">
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-full bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                      <CheckCircle2 className="w-5 h-5" />
                    </div>
                    <div className="space-y-1 flex-1">
                      <h2 className="text-xl font-display font-bold text-slate-900">
                        Đã nộp bài thi thành công
                      </h2>
                      <p className="text-sm text-slate-600 flex items-center gap-1.5">
                        <EyeOff className="w-4 h-4 text-slate-500 shrink-0" />
                        <span>
                          {canShowExplanation
                            ? 'Bài làm của bạn đã được lưu lại và gửi tới Admin. Điểm số và đáp án đúng/sai đang được giáo viên ẩn đối với đề này (bạn có thể xem lời giải chi tiết bên dưới).'
                            : 'Bài làm của bạn đã được lưu lại và gửi tới Admin. Điểm số, đáp án và lời giải chi tiết đang được giáo viên ẩn đối với đề này.'}
                        </span>
                      </p>
                    </div>
                  </div>
                </section>
              )
            )}

        <div className={`lg:flex lg:items-start ${isDraggingNav ? 'select-none' : ''}`}>
          {/* Left / Main Question Viewport */}
          <div className="flex-1 min-w-0 space-y-5">
            {!submittedResult ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setViewMode('single')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      viewMode === 'single'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Eye className="w-3.5 h-3.5" />
                    Từng câu
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('all')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      viewMode === 'all'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <List className="w-3.5 h-3.5" />
                    Toàn bộ đề
                  </button>
                </div>

                <div className="flex items-center gap-3">
                  {viewMode === 'single' && (
                    <span className="text-xs font-medium text-slate-500 tabular-nums">
                      Câu {activeIndex + 1} / {questions.length}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => setNavCollapsed((v) => !v)}
                    className="hidden lg:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                    title={
                      navCollapsed
                        ? 'Hiện bảng điều hướng câu hỏi'
                        : 'Ẩn bảng điều hướng để mở rộng khung đề'
                    }
                  >
                    {navCollapsed ? (
                      <>
                        <PanelRightOpen className="w-3.5 h-3.5 text-blue-700" />
                        <span>Mở bảng điều hướng</span>
                      </>
                    ) : (
                      <>
                        <PanelRightClose className="w-3.5 h-3.5 text-slate-500" />
                        <span>Thu gọn bảng câu hỏi</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            ) : (
              navCollapsed && (
                <div className="hidden lg:flex justify-end">
                  <button
                    type="button"
                    onClick={() => setNavCollapsed(false)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                  >
                    <PanelRightOpen className="w-3.5 h-3.5 text-blue-700" />
                    <span>Mở bảng điều hướng</span>
                  </button>
                </div>
              )
            )}

            {submittedResult ? (
              <div className="space-y-5">
                {filteredQuestionsForReview.map((q, idx) => renderQuestionCard(q, idx))}
              </div>
            ) : viewMode === 'single' && currentQuestion ? (
              <div className="space-y-4">
                {renderQuestionCard(currentQuestion, activeIndex)}
                <div className="flex items-center justify-between pt-2">
                  <button
                    type="button"
                    disabled={activeIndex === 0}
                    onClick={() => setActiveIndex((i) => Math.max(0, i - 1))}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-slate-200 bg-white text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 transition-colors"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    Câu trước
                  </button>
                  {activeIndex < questions.length - 1 ? (
                    <button
                      type="button"
                      onClick={() =>
                        setActiveIndex((i) => Math.min(questions.length - 1, i + 1))
                      }
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 transition-colors"
                    >
                      Câu tiếp theo
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setShowSubmitConfirm(true)}
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-blue-700 text-white text-sm font-semibold hover:bg-blue-800 transition-colors"
                    >
                      <FileCheck2 className="w-4 h-4" />
                      Hoàn tất &amp; Nộp bài
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-5">
                {questions.map((q, idx) => renderQuestionCard(q, idx))}
              </div>
            )}
          </div>

          {/* Interactive Drag Resizer + Right Sticky Question Navigator */}
          {!navCollapsed && (
            <>
              <div
                role="separator"
                aria-orientation="vertical"
                aria-label="Kéo để thay đổi độ rộng bảng điều hướng"
                onPointerDown={(e) => {
                  e.preventDefault();
                  dragStartRef.current = { x: e.clientX, width: navWidth };
                  setIsDraggingNav(true);
                }}
                onDoubleClick={() => setNavWidth(300)}
                title="Kéo trái/phải để chỉnh độ rộng bảng điều hướng (nhấp đúp để đặt lại)"
                className="hidden lg:flex w-5 shrink-0 self-stretch items-start justify-center pt-20 cursor-col-resize group select-none"
              >
                <div
                  className={`w-1.5 h-20 rounded-full flex items-center justify-center transition-colors ${
                    isDraggingNav
                      ? 'bg-blue-600'
                      : 'bg-slate-200 group-hover:bg-blue-400'
                  }`}
                >
                  <GripVertical className="w-3 h-3 text-white opacity-0 group-hover:opacity-100 transition-opacity" />
                </div>
              </div>

              <aside
                style={{ width: `${navWidth}px` }}
                className="hidden lg:block shrink-0 sticky top-20 bg-white border border-slate-200 rounded-xl p-4 space-y-4 transition-[padding] duration-150"
              >
                {/* Header + Size Controls */}
                <div className="space-y-2.5 pb-3 border-b border-slate-100">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-display font-bold text-slate-900 truncate">
                      {isCompactNav ? 'Câu hỏi' : 'Bảng điều hướng'}
                    </h3>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="text-xs text-slate-500 tabular-nums">
                        {answeredCount}/{questions.length}
                      </span>
                      <button
                        type="button"
                        onClick={() => setNavCollapsed(true)}
                        className="p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
                        title="Ẩn bảng điều hướng để mở rộng khung làm bài"
                      >
                        <PanelRightClose className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Quick Width Adjuster: -, Nhỏ, Vừa, Lớn, + */}
                  <div className="flex items-center justify-between gap-1 bg-slate-100 p-1 rounded-lg">
                    <button
                      type="button"
                      onClick={() => setNavWidth((w) => Math.max(190, w - 30))}
                      disabled={navWidth <= 190}
                      className="p-1 rounded text-slate-600 hover:bg-white hover:text-slate-900 disabled:opacity-35 transition-colors"
                      title="Thu nhỏ thanh điều hướng"
                    >
                      <Minus className="w-3 h-3" />
                    </button>

                    <div className="flex items-center gap-0.5 flex-1 justify-center">
                      {(
                        [
                          { label: 'Bé', width: 205 },
                          { label: 'Vừa', width: 300 },
                          { label: 'To', width: 390 },
                        ] as const
                      ).map((preset) => {
                        const isActive = Math.abs(navWidth - preset.width) <= 25;
                        return (
                          <button
                            key={preset.label}
                            type="button"
                            onClick={() => setNavWidth(preset.width)}
                            className={`px-2 py-0.5 rounded text-[11px] font-semibold transition-colors whitespace-nowrap ${
                              isActive
                                ? 'bg-white text-blue-700 shadow-sm'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            {preset.label}
                          </button>
                        );
                      })}
                    </div>

                    <button
                      type="button"
                      onClick={() => setNavWidth((w) => Math.min(440, w + 30))}
                      disabled={navWidth >= 440}
                      className="p-1 rounded text-slate-600 hover:bg-white hover:text-slate-900 disabled:opacity-35 transition-colors"
                      title="Phóng to thanh điều hướng"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                  </div>
                </div>

                <div className="space-y-4 max-h-[58vh] overflow-y-auto pr-1">
                  {renderNavigatorGroup(
                    isCompactNav ? 'Phần I' : 'Phần I · Trắc nghiệm ABCD',
                    part1Questions,
                  )}
                  {renderNavigatorGroup(
                    isCompactNav ? 'Phần II' : 'Phần II · Đúng / Sai (4 ý)',
                    part2Questions,
                  )}
                  {renderNavigatorGroup(
                    isCompactNav ? 'Phần III' : 'Phần III · Trả lời ngắn',
                    part3Questions,
                  )}
                  {renderNavigatorGroup(
                    isCompactNav ? 'Tự luận' : 'Phần Tự luận',
                    essayQuestions,
                  )}
                </div>

                <div
                  className={`pt-3 border-t border-slate-100 grid gap-2 text-[11px] text-slate-600 ${
                    isCompactNav ? 'grid-cols-1' : 'grid-cols-2'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span className="w-3 h-3 rounded bg-blue-700 shrink-0 inline-block" />
                    <span className="truncate">Đã hoàn thành</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="w-3 h-3 rounded border border-slate-300 bg-white shrink-0 inline-block" />
                    <span className="truncate">Chưa làm</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="w-3 h-3 rounded bg-blue-50 border border-blue-400 shrink-0 inline-block" />
                    <span className="truncate">Làm một phần</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="w-3 h-3 rounded-full bg-amber-500 shrink-0 inline-block" />
                    <span className="truncate">Đánh dấu xem lại</span>
                  </div>
                </div>
              </aside>
            </>
          )}
        </div>
          </>
        )}
      </div>

      {/* Mobile Navigator Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex justify-end lg:hidden">
          <div className="w-80 max-w-full bg-white h-full p-5 flex flex-col gap-5 overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="text-base font-display font-bold text-slate-900">
                Bảng điều hướng ({answeredCount}/{questions.length})
              </h3>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-4 flex-1">
              {renderNavigatorGroup('Phần I · Trắc nghiệm ABCD', part1Questions, true)}
              {renderNavigatorGroup('Phần II · Đúng / Sai', part2Questions, true)}
              {renderNavigatorGroup('Phần III · Trả lời ngắn', part3Questions, true)}
              {renderNavigatorGroup('Phần Tự luận', essayQuestions, true)}
            </div>
          </div>
        </div>
      )}

      {/* Image Zoom Lightbox Modal */}
      {zoomedImageUrl && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/80 p-4 flex items-center justify-center"
          onClick={() => setZoomedImageUrl(null)}
        >
          <div
            className="relative max-w-4xl w-full bg-white rounded-xl p-4"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setZoomedImageUrl(null)}
              className="absolute top-3 right-3 p-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700"
            >
              <X className="w-5 h-5" />
            </button>
            <img
              src={zoomedImageUrl}
              alt="Phóng to hình minh họa đề thi"
              referrerPolicy="no-referrer"
              className="max-h-[82vh] w-auto mx-auto object-contain rounded-lg"
            />
          </div>
        </div>
      )}

      {/* Submit Confirmation Modal */}
      {showSubmitConfirm && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 p-4 flex items-center justify-center">
          <div className="max-w-md w-full bg-white rounded-xl border border-slate-200 p-6 space-y-4">
            <h3 className="text-lg font-display font-bold text-slate-900">
              Xác nhận nộp bài thi
            </h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              Bạn đã hoàn thành{' '}
              <strong className="text-slate-900 tabular-nums">
                {answeredCount}/{questions.length}
              </strong>{' '}
              câu hỏi.{' '}
              {isUnlimitedTime ? (
                <>
                  Thời gian làm bài: <strong className="text-slate-900">Không giới hạn</strong>.{' '}
                </>
              ) : (
                <>
                  Thời gian còn lại:{' '}
                  <strong className="font-mono-code text-slate-900">
                    {formatCountdown(secondsLeft)}
                  </strong>
                  .{' '}
                </>
              )}
              {canShowScore
                ? 'Sau khi nộp bài, hệ thống sẽ chấm điểm ngay lập tức.'
                : 'Sau khi nộp bài, kết quả sẽ được lưu và gửi tới giáo viên.'}
            </p>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowSubmitConfirm(false)}
                className="px-4 py-2 rounded-lg border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Làm tiếp
              </button>
              <button
                type="button"
                onClick={handleFinalizeSubmit}
                className="px-4 py-2 rounded-lg bg-blue-700 text-white text-sm font-semibold hover:bg-blue-800"
              >
                Nộp bài ngay
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Exit Confirmation Modal */}
      {showExitConfirm && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 p-4 flex items-center justify-center">
          <div className="max-w-md w-full bg-white rounded-xl border border-slate-200 p-6 space-y-4">
            <h3 className="text-lg font-display font-bold text-slate-900">
              {canPauseAndResume && onPause ? 'Tạm dừng hay thoát phòng thi?' : 'Rời phòng thi?'}
            </h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              {canPauseAndResume && onPause
                ? 'Bạn có thể lưu tạm toàn bộ đáp án, câu đã chữa và thời gian còn lại để về sau mở lại tiếp tục từ đúng vị trí này.'
                : 'Đáp án nháp của bạn đã được lưu tạm trên trình duyệt, nhưng đồng hồ thi sẽ dừng lại. Bạn có chắc muốn quay về danh sách đề?'}
            </p>
            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setShowExitConfirm(false)}
                className="px-4 py-2 rounded-lg border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Ở lại làm bài
              </button>
              <button
                type="button"
                onClick={onExit}
                className="px-4 py-2 rounded-lg bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800"
              >
                {canPauseAndResume && onPause ? 'Thoát không lưu' : 'Thoát phòng thi'}
              </button>
              {canPauseAndResume && onPause && (
                <button
                  type="button"
                  onClick={handlePauseExam}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-amber-600 text-white text-sm font-semibold hover:bg-amber-700"
                >
                  <PauseCircle className="w-4 h-4" />
                  Lưu tạm &amp; rời đi
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Auto-Synthesized Printable PDF Modal */}
      {showPdfPrintModal && questions.length > 0 && (
        <ExamPdfPrintModal
          examTitle={exam.title}
          subject={exam.subject}
          grade={exam.grade}
          examFormat={examFormat}
          sourceCode={exam.sourceCode}
          durationMinutes={exam.durationMinutes}
          questions={questions}
          allowIncludeAnswers={Boolean(submittedResult && canShowScore)}
          initialIncludeAnswers={false}
          onClose={() => setShowPdfPrintModal(false)}
        />
      )}
    </div>
  );
};
