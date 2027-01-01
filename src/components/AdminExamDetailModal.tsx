import React, { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  BarChart3,
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  Info,
  KeyRound,
  Link2,
  Lock,
  Pencil,
  Play,
  Printer,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { formatFirestoreUiError, isUserAdmin } from '../firebase';
import {
  deleteTeacherAnswerAsset,
  fetchTeacherAnswerAsset,
  saveTeacherAnswerAsset,
  uploadTeacherAnswerFile,
} from '../services/firestoreService';
import type { Exam, ExamQuestion, TeacherAnswerAsset } from '../types/exam';
import {
  buildExamSummaryCounts,
  formatDurationLabel,
  getEffectiveQuestionTopic,
  getExamFormatLabel,
  getGradeLabel,
  getSafeAnswerFileHref,
  getSafePdfHref,
  resolveExamFormat,
} from '../utils/examParser';
import {
  buildClipboardAnswerText,
  ExamAnswerKeyGrid,
  formatCompactAnswerKey,
  hasQuestionAnswerKey,
} from './ExamAnswerKeyModal';
import { ExamPdfPrintModal } from './ExamPdfPrintModal';
import {
  getExplanationImages,
  getQuestionImages,
} from '../utils/questionImages';
import { MathText } from './MathText';

interface AdminExamDetailModalProps {
  exam: Exam;
  questions: ExamQuestion[];
  user: User | null;
  onClose: () => void;
  onEditExam?: (exam: Exam) => void;
  onPreviewInExamRoom?: (exam: Exam, questions: ExamQuestion[]) => void;
  onTeacherAssetChanged?: (examId: string, asset: TeacherAnswerAsset | null) => void;
  teacherAssetExam?: Pick<Exam, 'id' | 'isPersonal' | 'isSample'> & { sourceExamId?: string };
  initialTab?: DetailTab;
}

type DetailTab = 'questions' | 'info' | 'answerKey' | 'teacherFile';

function formatFirestoreDate(val?: unknown): string {
  if (!val) return 'Chưa rõ';
  let date: Date | null = null;
  if (val instanceof Date) {
    date = val;
  } else if (typeof val === 'object') {
    const maybe = val as { seconds?: unknown; toDate?: unknown };
    if (typeof maybe.toDate === 'function') {
      const converted = (maybe.toDate as () => unknown)();
      if (converted instanceof Date) date = converted;
    } else if (typeof maybe.seconds === 'number') {
      date = new Date(maybe.seconds * 1000);
    }
  }
  if (!date || Number.isNaN(date.getTime())) return 'Chưa rõ';
  return date.toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getFileTypeLabel(asset: TeacherAnswerAsset): string {
  const name = (asset.fileName || '').toLowerCase();
  const mime = (asset.mimeType || '').toLowerCase();
  if (mime.includes('pdf') || name.endsWith('.pdf')) return 'Tài liệu PDF (.pdf)';
  if (mime.includes('wordprocessingml') || name.endsWith('.docx')) return 'Tài liệu Word (.docx)';
  if (mime.includes('msword') || name.endsWith('.doc')) return 'Tài liệu Word (.doc)';
  return 'Tệp đính kèm';
}

function isPdfAsset(asset: TeacherAnswerAsset): boolean {
  const name = (asset.fileName || '').toLowerCase();
  const mime = (asset.mimeType || '').toLowerCase();
  const url = (asset.fileUrl || '').toLowerCase();
  return (
    mime.includes('pdf') ||
    name.endsWith('.pdf') ||
    url.startsWith('data:application/pdf') ||
    /\.pdf(?:[?#]|$)/i.test(url)
  );
}

export const AdminExamDetailModal: React.FC<AdminExamDetailModalProps> = ({
  exam,
  questions,
  user,
  onClose,
  onEditExam,
  onPreviewInExamRoom,
  onTeacherAssetChanged,
  teacherAssetExam,
  initialTab = 'questions',
}) => {
  const isAdmin = isUserAdmin(user);
  const resolvedTeacherAssetExam = useMemo(
    () => teacherAssetExam || exam,
    [teacherAssetExam, exam],
  );

  const [activeTab, setActiveTab] = useState<DetailTab>(initialTab);
  const [partFilter, setPartFilter] = useState<'all' | 'I' | 'II' | 'III' | 'TL'>('all');
  const [showCorrectAnswers, setShowCorrectAnswers] = useState(true);
  const [showExplanations, setShowExplanations] = useState(true);

  const [selectedKeyQuestion, setSelectedKeyQuestion] = useState<ExamQuestion | null>(
    questions[0] || null,
  );
  const [copiedKeys, setCopiedKeys] = useState(false);

  const [teacherAsset, setTeacherAsset] = useState<TeacherAnswerAsset | null>(null);
  const [loadingTeacherAsset, setLoadingTeacherAsset] = useState(false);
  const [savingTeacherAsset, setSavingTeacherAsset] = useState(false);
  const [teacherAssetUrlInput, setTeacherAssetUrlInput] = useState('');
  const [teacherAssetNameInput, setTeacherAssetNameInput] = useState('');
  const [teacherAssetError, setTeacherAssetError] = useState<string | null>(null);
  const [teacherAssetNotice, setTeacherAssetNotice] = useState<string | null>(null);

  const [pdfModal, setPdfModal] = useState<{ open: boolean; includeAnswers: boolean }>({
    open: false,
    includeAnswers: false,
  });

  useEffect(() => {
    setSelectedKeyQuestion(questions[0] || null);
  }, [questions]);

  useEffect(() => {
    if (!isAdmin || !user || resolvedTeacherAssetExam.isSample) {
      setTeacherAsset(null);
      return;
    }
    let cancelled = false;
    setLoadingTeacherAsset(true);
    setTeacherAssetError(null);
    fetchTeacherAnswerAsset(user, resolvedTeacherAssetExam)
      .then((asset) => {
        if (!cancelled) {
          setTeacherAsset(asset);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setTeacherAssetError(
            formatFirestoreUiError(
              err,
              'Không thể tải file đáp án giảng viên (kiểm tra kết nối hoặc quyền Firestore).',
            ),
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingTeacherAsset(false);
      });
    return () => {
      cancelled = true;
    };
  }, [resolvedTeacherAssetExam, isAdmin, user]);

  const counts = useMemo(() => buildExamSummaryCounts(questions), [questions]);
  const resolvedFormat = resolveExamFormat(exam, questions);
  const answeredCount = useMemo(
    () => questions.filter((q) => hasQuestionAnswerKey(q)).length,
    [questions],
  );
  const explainedCount = useMemo(
    () =>
      questions.filter((q) =>
        Boolean(q.explanation?.trim() || getExplanationImages(q).length > 0),
      ).length,
    [questions],
  );
  const totalPoints = useMemo(
    () =>
      Number(
        questions
          .reduce((sum, q) => sum + (Number(q.points) > 0 ? Number(q.points) : 0), 0)
          .toFixed(2),
      ),
    [questions],
  );

  const topicBreakdown = useMemo(() => {
    const map = new Map<string, number>();
    for (const q of questions) {
      const topic = getEffectiveQuestionTopic(q, exam.subject);
      map.set(topic, (map.get(topic) || 0) + 1);
    }
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  }, [questions, exam.subject]);

  const filteredQuestions = useMemo(() => {
    if (partFilter === 'all') return questions;
    if (partFilter === 'TL') {
      return questions.filter((q) => q.part === 'TL' || q.type === 'essay');
    }
    return questions.filter((q) => q.part === partFilter);
  }, [questions, partFilter]);

  if (!isAdmin) return null;

  const safeTeacherHref = getSafeAnswerFileHref(teacherAsset?.fileUrl);
  const safeStudentPdfHref = getSafePdfHref(exam.pdfUrl);

  const handleCopyAnswerKey = async () => {
    try {
      await navigator.clipboard.writeText(buildClipboardAnswerText(exam.title, questions));
      setCopiedKeys(true);
      window.setTimeout(() => setCopiedKeys(false), 2500);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleUploadTeacherFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !user || exam.isSample) return;

    setSavingTeacherAsset(true);
    setTeacherAssetError(null);
    setTeacherAssetNotice(null);
    try {
      const uploaded = await uploadTeacherAnswerFile(file, user.uid);
      await saveTeacherAnswerAsset(user, resolvedTeacherAssetExam, uploaded);
      setTeacherAsset(uploaded);
      onTeacherAssetChanged?.(resolvedTeacherAssetExam.id, uploaded);
      setTeacherAssetNotice(
        `Đã lưu file đáp án giảng viên "${uploaded.fileName}" (chỉ Admin xem thấy).`,
      );
    } catch (err) {
      setTeacherAssetError(
        formatFirestoreUiError(err, 'Không thể tải lên file đáp án giảng viên.'),
      );
    } finally {
      setSavingTeacherAsset(false);
    }
  };

  const handleSaveTeacherUrl = async () => {
    if (!user || exam.isSample) return;
    const trimmedUrl = teacherAssetUrlInput.trim();
    const safeUrl = getSafeAnswerFileHref(trimmedUrl);
    if (!safeUrl || trimmedUrl.startsWith('data:')) {
      setTeacherAssetError('Vui lòng nhập đường dẫn URL hợp lệ bắt đầu bằng https:// hoặc http://.');
      return;
    }

    const lower = safeUrl.toLowerCase();
    const guessedMime = lower.includes('.docx')
      ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      : lower.includes('.doc')
        ? 'application/msword'
        : 'application/pdf';
    const guessedName =
      teacherAssetNameInput.trim() ||
      (guessedMime.includes('pdf')
        ? `Dap-an-GV-${exam.sourceCode || exam.id}.pdf`
        : `Dap-an-GV-${exam.sourceCode || exam.id}.docx`);

    const asset: TeacherAnswerAsset = {
      fileUrl: safeUrl,
      fileName: guessedName.slice(0, 200),
      mimeType: guessedMime,
    };

    setSavingTeacherAsset(true);
    setTeacherAssetError(null);
    setTeacherAssetNotice(null);
    try {
      await saveTeacherAnswerAsset(user, resolvedTeacherAssetExam, asset);
      setTeacherAsset(asset);
      setTeacherAssetUrlInput('');
      setTeacherAssetNameInput('');
      onTeacherAssetChanged?.(resolvedTeacherAssetExam.id, asset);
      setTeacherAssetNotice('Đã gắn đường dẫn file đáp án giảng viên (chỉ Admin xem thấy).');
    } catch (err) {
      setTeacherAssetError(
        formatFirestoreUiError(err, 'Không thể lưu đường dẫn file đáp án giảng viên.'),
      );
    } finally {
      setSavingTeacherAsset(false);
    }
  };

  const handleDeleteTeacherAsset = async () => {
    if (!user || resolvedTeacherAssetExam.isSample || !teacherAsset) return;
    setSavingTeacherAsset(true);
    setTeacherAssetError(null);
    setTeacherAssetNotice(null);
    try {
      await deleteTeacherAnswerAsset(user, resolvedTeacherAssetExam);
      setTeacherAsset(null);
      onTeacherAssetChanged?.(resolvedTeacherAssetExam.id, null);
      setTeacherAssetNotice('Đã gỡ file đáp án giảng viên khỏi đề thi này.');
    } catch (err) {
      setTeacherAssetError(
        formatFirestoreUiError(err, 'Không thể xóa file đáp án giảng viên.'),
      );
    } finally {
      setSavingTeacherAsset(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        className="bg-white border border-slate-200 rounded-2xl w-full max-w-6xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Modal Header */}
        <div className="px-5 sm:px-6 py-4 border-b border-slate-200 bg-slate-50/60 flex items-start justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 tabular-nums">
              <span className="inline-flex items-center gap-1 font-semibold text-blue-700">
                <ShieldCheck className="w-3.5 h-3.5" />
                Chế độ Admin xem toàn bộ đề
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-semibold text-slate-800">{exam.subject}</span>
              <span aria-hidden="true">·</span>
              <span>{getGradeLabel(exam.grade)}</span>
              <span aria-hidden="true">·</span>
              <span>{getExamFormatLabel(resolvedFormat)}</span>
              {exam.sourceCode && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-code font-medium text-slate-700">
                    {exam.sourceCode}
                  </span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1">
                <Clock className="w-3.5 h-3.5" />
                {formatDurationLabel(exam.durationMinutes)}
              </span>
              {exam.status === 'draft' && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-amber-700 font-semibold">Bản nháp</span>
                </>
              )}
              {teacherAsset && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                    <Lock className="w-3 h-3" />
                    Có file ĐA Giảng viên
                  </span>
                </>
              )}
            </div>
            <h2 className="text-lg sm:text-xl font-display font-bold text-slate-900 truncate">
              {exam.title}
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 shrink-0 transition-colors"
            aria-label="Đóng cửa sổ xem đề"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Tabs Bar */}
        <div className="px-5 sm:px-6 pt-3 pb-0 border-b border-slate-200 bg-white flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 overflow-x-auto max-w-full">
            {(
              [
                {
                  id: 'questions',
                  label: `Nội dung đề & Lời giải (${questions.length})`,
                  icon: BookOpen,
                },
                {
                  id: 'info',
                  label: 'Thông tin & Thống kê đề',
                  icon: Info,
                },
                {
                  id: 'answerKey',
                  label: `Bảng đáp án (${answeredCount}/${questions.length})`,
                  icon: KeyRound,
                },
                {
                  id: 'teacherFile',
                  label: teacherAsset
                    ? 'File ĐA Giảng viên (Đã gắn)'
                    : 'File ĐA Giảng viên (Chỉ Admin)',
                  icon: Lock,
                },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs sm:text-sm font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'border-blue-700 text-blue-800'
                      : 'border-transparent text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="p-5 sm:p-6 overflow-y-auto flex-1 space-y-5 bg-slate-50/40">
          {activeTab === 'questions' && (
            <div className="space-y-4">
              {/* Filter & Display Toggles */}
              <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-xl p-3.5">
                <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto max-w-full">
                  {(
                    [
                      { id: 'all', label: `Tất cả (${questions.length})`, show: true },
                      { id: 'I', label: `Phần I ABCD (${counts.part1Count})`, show: counts.part1Count > 0 },
                      { id: 'II', label: `Phần II Đ/S (${counts.part2Count})`, show: counts.part2Count > 0 },
                      { id: 'III', label: `Phần III Ngắn (${counts.part3Count})`, show: counts.part3Count > 0 },
                      { id: 'TL', label: `Tự luận (${counts.essayCount})`, show: counts.essayCount > 0 },
                    ] as const
                  )
                    .filter((t) => t.show)
                    .map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setPartFilter(t.id)}
                        className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                          partFilter === t.id
                            ? 'bg-white text-slate-900 shadow-sm font-semibold'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowCorrectAnswers((v) => !v)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                      showCorrectAnswers
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                        : 'border-slate-200 bg-white text-slate-600'
                    }`}
                  >
                    {showCorrectAnswers ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                    {showCorrectAnswers ? 'Đang hiện đáp án đúng' : 'Đang ẩn đáp án đúng'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowExplanations((v) => !v)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                      showExplanations
                        ? 'border-blue-300 bg-blue-50 text-blue-800'
                        : 'border-slate-200 bg-white text-slate-600'
                    }`}
                  >
                    <BookOpen className="w-3.5 h-3.5" />
                    {showExplanations ? 'Đang hiện lời giải' : 'Đang ẩn lời giải'}
                  </button>
                </div>
              </div>

              {filteredQuestions.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
                  Không có câu hỏi nào trong mục đã chọn.
                </div>
              ) : (
                <div className="space-y-4">
                  {filteredQuestions.map((q) => {
                    const topic = getEffectiveQuestionTopic(q, exam.subject);
                    const hasExp = Boolean(
                      q.explanation?.trim() || getExplanationImages(q).length > 0,
                    );

                    return (
                      <article
                        key={q.id}
                        className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="font-display font-bold text-sm text-slate-900 tabular-nums">
                              Câu {q.order}
                            </span>
                            <span aria-hidden="true" className="text-slate-300">·</span>
                            <span className="font-medium text-blue-700">
                              {q.type === 'mcq'
                                ? 'Phần I · Trắc nghiệm ABCD'
                                : q.type === 'true_false'
                                  ? 'Phần II · Đúng / Sai'
                                  : q.type === 'essay' || q.part === 'TL'
                                    ? 'Phần Tự luận'
                                    : 'Phần III · Trả lời ngắn'}
                            </span>
                            <span aria-hidden="true" className="text-slate-300">·</span>
                            <span className="font-mono-code text-slate-600 tabular-nums">
                              {q.points}đ
                            </span>
                            <span aria-hidden="true" className="text-slate-300">·</span>
                            <span className="text-slate-500">{topic}</span>
                          </div>

                          {showCorrectAnswers && (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 font-mono-code">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Đáp án: {formatCompactAnswerKey(q)}
                            </span>
                          )}
                        </div>

                        <div className="text-sm text-slate-900 leading-relaxed space-y-2.5">
                          {q.stem?.trim() ? (
                            <MathText text={q.stem} />
                          ) : (
                            <span className="text-slate-400 italic">(Đề bài dạng ảnh minh họa)</span>
                          )}
                          {getQuestionImages(q).length > 0 && (
                            <div className="flex flex-col gap-2.5">
                              {getQuestionImages(q).map((imgSrc, imgIdx) => (
                                <img
                                  key={`${q.id}_dtq_${imgIdx}`}
                                  src={imgSrc}
                                  alt={`Hình minh họa Câu ${q.order} (${imgIdx + 1})`}
                                  referrerPolicy="no-referrer"
                                  className="max-h-72 w-auto max-w-full rounded-lg border border-slate-200 bg-white object-contain"
                                />
                              ))}
                            </div>
                          )}
                        </div>

                        {q.type === 'mcq' && q.options.length > 0 && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                            {q.options.map((opt) => {
                              const isCorrect = showCorrectAnswers && q.correctOption === opt.key;
                              return (
                                <div
                                  key={opt.key}
                                  className={`px-3.5 py-2.5 rounded-lg border text-xs sm:text-sm flex items-start gap-2 ${
                                    isCorrect
                                      ? 'border-emerald-400 bg-emerald-50 text-emerald-950 font-medium'
                                      : 'border-slate-200 bg-slate-50/50 text-slate-800'
                                  }`}
                                >
                                  <span className="font-mono-code font-bold shrink-0">{opt.key}.</span>
                                  <div className="flex-1 min-w-0 space-y-1.5">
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
                                        className="max-h-36 w-auto max-w-full rounded border border-slate-200 bg-white object-contain"
                                      />
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}

                        {q.type === 'true_false' && q.statements.length > 0 && (
                          <div className="space-y-1.5 pt-1">
                            {q.statements.map((st) => (
                              <div
                                key={st.id}
                                className="flex items-start justify-between gap-3 px-3.5 py-2 rounded-lg border border-slate-200 bg-slate-50/50 text-xs sm:text-sm"
                              >
                                <div className="text-slate-800">
                                  <span className="font-mono-code font-bold mr-2">{st.id})</span>
                                  <MathText text={st.text || '—'} />
                                </div>
                                {showCorrectAnswers && (
                                  <span
                                    className={`font-mono-code font-bold shrink-0 px-2 py-0.5 rounded ${
                                      st.isTrue
                                        ? 'bg-emerald-100 text-emerald-800'
                                        : 'bg-slate-200 text-slate-700'
                                    }`}
                                  >
                                    {st.isTrue ? 'Đúng' : 'Sai'}
                                  </span>
                                )}
                              </div>
                            ))}
                          </div>
                        )}

                        {q.type === 'short_answer' && showCorrectAnswers && (
                          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
                            <span className="font-semibold">Đáp án điền ô:</span>
                            <span className="font-mono-code font-bold text-sm">
                              {q.shortAnswer?.trim() || 'Chưa thiết lập'}
                            </span>
                          </div>
                        )}

                        {showExplanations && (
                          <div className="pt-3 border-t border-slate-100">
                            {hasExp ? (
                              <div className="rounded-lg bg-blue-50/50 border border-blue-100 p-3.5 space-y-2 text-xs sm:text-sm text-slate-800">
                                <div className="font-semibold text-blue-900 flex items-center gap-1.5 text-xs">
                                  <BookOpen className="w-3.5 h-3.5" />
                                  Lời giải chi tiết / Hướng dẫn chấm
                                </div>
                                {q.explanation?.trim() && (
                                  <div className="leading-relaxed">
                                    <MathText text={q.explanation} />
                                  </div>
                                )}
                                {getExplanationImages(q).length > 0 && (
                                  <div className="flex flex-col gap-2">
                                    {getExplanationImages(q).map((imgSrc, imgIdx) => (
                                      <img
                                        key={`${q.id}_dtexp_${imgIdx}`}
                                        src={imgSrc}
                                        alt={`Ảnh lời giải Câu ${q.order} (${imgIdx + 1})`}
                                        referrerPolicy="no-referrer"
                                        className="max-h-64 w-auto max-w-full rounded border border-slate-200 bg-white object-contain"
                                      />
                                    ))}
                                  </div>
                                )}
                              </div>
                            ) : (
                              <div className="text-xs text-slate-400 italic">
                                Chưa có lời giải chi tiết cho câu này.
                              </div>
                            )}
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {activeTab === 'info' && (
            <div className="space-y-5">
              {/* Overview Metrics */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5">
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <div className="text-xs text-slate-500">Tổng số câu hỏi</div>
                  <div className="text-2xl font-display font-bold text-slate-900 tabular-nums mt-1">
                    {questions.length}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
                    I: {counts.part1Count} · II: {counts.part2Count} · III: {counts.part3Count} · TL: {counts.essayCount}
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <div className="text-xs text-slate-500">Tổng thang điểm</div>
                  <div className="text-2xl font-display font-bold text-blue-700 tabular-nums mt-1">
                    {totalPoints}đ
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1">
                    {getExamFormatLabel(resolvedFormat)}
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <div className="text-xs text-slate-500">Độ phủ đáp án chuẩn</div>
                  <div className="text-2xl font-display font-bold text-emerald-700 tabular-nums mt-1">
                    {answeredCount}/{questions.length}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
                    {questions.length > 0
                      ? `${Math.round((answeredCount / questions.length) * 100)}% câu đã có đáp án`
                      : 'Chưa có câu hỏi'}
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <div className="text-xs text-slate-500">Độ phủ lời giải LaTeX</div>
                  <div className="text-2xl font-display font-bold text-slate-900 tabular-nums mt-1">
                    {explainedCount}/{questions.length}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
                    {questions.length > 0
                      ? `${Math.round((explainedCount / questions.length) * 100)}% câu có lời giải`
                      : 'Chưa có câu hỏi'}
                  </div>
                </div>
              </div>

              {/* Metadata Grid */}
              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                <div className="flex items-center gap-2 text-sm font-display font-bold text-slate-900">
                  <Info className="w-4 h-4 text-blue-700" />
                  <span>Thông tin chi tiết về đề thi</span>
                </div>

                <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
                  <div className="space-y-1">
                    <dt className="text-slate-500">Tên đề thi</dt>
                    <dd className="font-semibold text-slate-900">{exam.title}</dd>
                  </div>
                  <div className="space-y-1">
                    <dt className="text-slate-500">Môn học &amp; Khối</dt>
                    <dd className="font-semibold text-slate-900">
                      {exam.subject} · {getGradeLabel(exam.grade)}
                    </dd>
                  </div>
                  <div className="space-y-1">
                    <dt className="text-slate-500">Mã đề</dt>
                    <dd className="font-mono-code font-semibold text-slate-900">
                      {exam.sourceCode || 'Không có'}
                    </dd>
                  </div>
                  <div className="space-y-1">
                    <dt className="text-slate-500">Thời gian làm bài</dt>
                    <dd className="font-semibold text-slate-900 tabular-nums">
                      {formatDurationLabel(exam.durationMinutes)}
                    </dd>
                  </div>
                  <div className="space-y-1">
                    <dt className="text-slate-500">Phạm vi &amp; Trạng thái</dt>
                    <dd className="font-semibold text-slate-900">
                      {exam.isSample
                        ? 'Đề mẫu hệ thống'
                        : exam.isPersonal
                          ? 'Đề cá nhân'
                          : exam.status === 'draft'
                            ? 'Kho đề chung · Bản nháp (chỉ Admin thấy)'
                            : 'Kho đề chung · Đã công khai'}
                    </dd>
                  </div>
                  <div className="space-y-1">
                    <dt className="text-slate-500">Hiển thị kết quả cho học sinh</dt>
                    <dd className="font-semibold text-slate-900">
                      {exam.showScoreToStudent === false
                        ? 'Ẩn điểm & đáp án sau khi nộp'
                        : exam.showExplanationToStudent === false
                          ? 'Hiện điểm, ẩn lời giải chi tiết'
                          : 'Cho phép xem điểm, đáp án & lời giải'}
                    </dd>
                  </div>
                  <div className="space-y-1">
                    <dt className="text-slate-500 inline-flex items-center gap-1">
                      <Calendar className="w-3.5 h-3.5" />
                      Ngày tạo
                    </dt>
                    <dd className="font-medium text-slate-800 tabular-nums">
                      {formatFirestoreDate(exam.createdAt)}
                    </dd>
                  </div>
                  <div className="space-y-1">
                    <dt className="text-slate-500 inline-flex items-center gap-1">
                      <Calendar className="w-3.5 h-3.5" />
                      Cập nhật lần cuối
                    </dt>
                    <dd className="font-medium text-slate-800 tabular-nums">
                      {formatFirestoreDate(exam.updatedAt)}
                    </dd>
                  </div>
                  <div className="space-y-1">
                    <dt className="text-slate-500">File PDF đề học sinh đính kèm</dt>
                    <dd className="font-medium text-slate-800">
                      {safeStudentPdfHref ? (
                        <a
                          href={safeStudentPdfHref}
                          download={exam.pdfFileName || `${exam.title}.pdf`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-blue-700 hover:underline font-semibold"
                        >
                          <Download className="w-3.5 h-3.5" />
                          {exam.pdfFileName || 'Tải PDF đề học sinh'}
                        </a>
                      ) : (
                        <span className="text-slate-400">Không có file đính kèm riêng</span>
                      )}
                    </dd>
                  </div>
                </dl>

                {exam.description && (
                  <div className="pt-3 border-t border-slate-100 space-y-1 text-xs">
                    <div className="text-slate-500 font-medium">Mô tả đề thi</div>
                    <p className="text-slate-700 leading-relaxed">{exam.description}</p>
                  </div>
                )}
              </div>

              {/* Topic Distribution */}
              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                <div className="flex items-center gap-2 text-sm font-display font-bold text-slate-900">
                  <BarChart3 className="w-4 h-4 text-blue-700" />
                  <span>Phân bố câu hỏi theo chuyên đề ({topicBreakdown.length} chuyên đề)</span>
                </div>
                {topicBreakdown.length === 0 ? (
                  <p className="text-xs text-slate-500">Chưa có dữ liệu chuyên đề.</p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {topicBreakdown.map(([topic, count]) => (
                      <div
                        key={topic}
                        className="flex items-center justify-between px-3.5 py-2 rounded-lg border border-slate-200 bg-slate-50/70 text-xs"
                      >
                        <span className="font-medium text-slate-800 truncate pr-2">{topic}</span>
                        <span className="font-mono-code font-bold text-blue-700 shrink-0 tabular-nums">
                          {count} câu
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'answerKey' && (
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-display font-bold text-slate-900">
                    Bảng đáp án chuẩn toàn bộ {questions.length} câu
                  </h3>
                  <p className="text-xs text-slate-500">
                    Bấm vào bất kỳ ô câu hỏi nào bên dưới để kiểm tra đề bài và lời giải tương ứng.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleCopyAnswerKey}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50"
                >
                  {copiedKeys ? (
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
              </div>

              <ExamAnswerKeyGrid
                questions={questions}
                selectedQuestionId={selectedKeyQuestion?.id}
                onSelectQuestion={setSelectedKeyQuestion}
              />

              {selectedKeyQuestion && (
                <div className="pt-4 border-t border-slate-200 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-display font-bold text-sm text-slate-900 tabular-nums">
                      Xem nhanh Câu {selectedKeyQuestion.order}
                    </span>
                    <span className="font-mono-code font-bold text-emerald-700">
                      Đáp án: {formatCompactAnswerKey(selectedKeyQuestion)}
                    </span>
                  </div>
                  <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/70 text-xs sm:text-sm text-slate-800 space-y-2">
                    <MathText text={selectedKeyQuestion.stem || '(Đề bài dạng ảnh)'} />
                    {selectedKeyQuestion.explanation?.trim() && (
                      <div className="pt-2 border-t border-slate-200/70 text-xs text-slate-700">
                        <span className="font-semibold text-blue-800">Lời giải: </span>
                        <MathText text={selectedKeyQuestion.explanation} />
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {activeTab === 'teacherFile' && (
            <div className="space-y-4">
              {/* Strict Admin-Only Banner */}
              <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3.5 flex items-start gap-3 text-xs text-amber-950">
                <Lock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div className="font-semibold">
                    Khu vực riêng tư — Chỉ tài khoản Admin mới được phép xem và tải file đáp án giảng viên
                  </div>
                  <p className="text-amber-900/90 leading-relaxed">
                    Tài liệu PDF hoặc Word (.doc, .docx) được lưu trong phân vùng bảo mật riêng trên Firestore; tài khoản học sinh và chế độ xem thử Học sinh không thể truy cập hoặc nhìn thấy tệp này.
                  </p>
                </div>
              </div>

              {teacherAssetError && (
                <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 flex items-start gap-2 overflow-hidden">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span className="min-w-0 flex-1 break-words leading-relaxed">{teacherAssetError}</span>
                </div>
              )}

              {teacherAssetNotice && (
                <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" />
                  <span>{teacherAssetNotice}</span>
                </div>
              )}

              {resolvedTeacherAssetExam.isSample ? (
                <div className="bg-white border border-slate-200 rounded-xl p-6 text-xs text-slate-500">
                  Đây là đề mẫu hệ thống chỉ đọc. Hãy lưu thành đề mới trong mục Quản trị đề để đính kèm file đáp án giảng viên.
                </div>
              ) : (
                <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
                  {loadingTeacherAsset ? (
                    <div className="text-xs text-slate-500 py-4">
                      Đang kiểm tra file đáp án giảng viên...
                    </div>
                  ) : teacherAsset && safeTeacherHref ? (
                    <div className="space-y-4">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl border border-emerald-200 bg-emerald-50/50">
                        <div className="flex items-start gap-3 min-w-0">
                          <div className="w-10 h-10 rounded-lg bg-emerald-100 text-emerald-800 flex items-center justify-center shrink-0">
                            {isPdfAsset(teacherAsset) ? (
                              <FileText className="w-5 h-5" />
                            ) : (
                              <FileSpreadsheet className="w-5 h-5" />
                            )}
                          </div>
                          <div className="space-y-0.5 min-w-0">
                            <div className="text-sm font-display font-bold text-slate-900 truncate">
                              {teacherAsset.fileName}
                            </div>
                            <div className="text-xs text-slate-600 flex flex-wrap items-center gap-2">
                              <span>{getFileTypeLabel(teacherAsset)}</span>
                              {Boolean(teacherAsset.updatedAt) && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>Cập nhật {formatFirestoreDate(teacherAsset.updatedAt)}</span>
                                </>
                              )}
                            </div>
                            {!safeTeacherHref.startsWith('data:') && (
                              <a
                                href={safeTeacherHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="block text-xs text-blue-700 hover:underline break-all pt-0.5"
                              >
                                {safeTeacherHref}
                              </a>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <a
                            href={safeTeacherHref}
                            download={teacherAsset.fileName || 'dap-an-giang-vien'}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-700 text-white text-xs font-semibold hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0"
                          >
                            <Download className="w-3.5 h-3.5" />
                            Tải file xuống
                          </a>
                          {!safeTeacherHref.startsWith('data:') && (
                            <a
                              href={safeTeacherHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                              Mở tab mới
                            </a>
                          )}
                          <button
                            type="button"
                            disabled={savingTeacherAsset}
                            onClick={handleDeleteTeacherAsset}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-red-200 bg-white text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Gỡ file
                          </button>
                        </div>
                      </div>

                      {isPdfAsset(teacherAsset) ? (
                        (() => {
                          const driveMatch = safeTeacherHref.match(
                            /drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/i,
                          );
                          const embedSrc = driveMatch
                            ? `https://drive.google.com/file/d/${driveMatch[1]}/preview`
                            : safeTeacherHref;
                          return (
                            <div className="rounded-xl border border-slate-200 overflow-hidden bg-slate-100">
                              <iframe
                                src={embedSrc}
                                title={`Xem trước ${teacherAsset.fileName}`}
                                className="w-full h-[460px] bg-white"
                              />
                            </div>
                          );
                        })()
                      ) : (
                        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600 flex items-center gap-2.5">
                          <FileCheck2 className="w-4 h-4 text-blue-700 shrink-0" />
                          <span>
                            File Word (.doc / .docx) không hỗ trợ xem trực tiếp trong khung trình duyệt — hãy bấm <strong>Tải file xuống</strong> ở trên để mở bằng Microsoft Word.
                          </span>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-6 text-center space-y-2">
                      <FileText className="w-7 h-7 text-slate-400 mx-auto" />
                      <div className="text-sm font-semibold text-slate-800">
                        Chưa có file đáp án giảng viên cho đề này
                      </div>
                      <p className="text-xs text-slate-500">
                        Tải lên file PDF (.pdf) hoặc Word (.doc, .docx) bên dưới để lưu riêng cho Admin.
                      </p>
                    </div>
                  )}

                  {/* Upload / Replace or Paste URL */}
                  <div className="pt-4 border-t border-slate-100 grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <div className="text-xs font-semibold text-slate-700">
                        Tải lên từ máy tính (PDF hoặc Word ≤ 650KB lưu trực tiếp)
                      </div>
                      <label className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-blue-200 bg-blue-50 text-xs font-semibold text-blue-800 hover:bg-blue-100 cursor-pointer transition-colors">
                        <Upload className="w-4 h-4" />
                        <span>
                          {savingTeacherAsset
                            ? 'Đang tải lên...'
                            : teacherAsset
                              ? 'Thay bằng file PDF / Word khác'
                              : 'Chọn file PDF / Word (.pdf, .doc, .docx)'}
                        </span>
                        <input
                          type="file"
                          accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                          disabled={savingTeacherAsset}
                          onChange={handleUploadTeacherFile}
                          className="hidden"
                        />
                      </label>
                    </div>

                    <div className="space-y-2">
                      <div className="text-xs font-semibold text-slate-700">
                        Hoặc dán đường dẫn Google Drive / link PDF, Word (cho file dung lượng lớn)
                      </div>
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="url"
                          value={teacherAssetUrlInput}
                          onChange={(e) => setTeacherAssetUrlInput(e.target.value)}
                          placeholder="https://drive.google.com/..."
                          className="flex-1 px-3 py-2 rounded-lg border border-slate-300 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                        />
                        <input
                          type="text"
                          value={teacherAssetNameInput}
                          onChange={(e) => setTeacherAssetNameInput(e.target.value)}
                          placeholder="Tên file (tùy chọn)"
                          className="sm:w-40 px-3 py-2 rounded-lg border border-slate-300 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                        />
                        <button
                          type="button"
                          disabled={savingTeacherAsset || !teacherAssetUrlInput.trim()}
                          onClick={handleSaveTeacherUrl}
                          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap shrink-0"
                        >
                          <Link2 className="w-3.5 h-3.5" />
                          Lưu link
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer Action Bar */}
        <div className="px-5 sm:px-6 py-3.5 border-t border-slate-200 bg-white flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {questions.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => setPdfModal({ open: true, includeAnswers: false })}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 transition-colors"
                >
                  <Printer className="w-3.5 h-3.5 text-blue-700" />
                  PDF Học sinh
                </button>
                <button
                  type="button"
                  onClick={() => setPdfModal({ open: true, includeAnswers: true })}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 transition-colors"
                >
                  <FileText className="w-3.5 h-3.5 text-blue-700" />
                  PDF Giảng viên
                </button>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onPreviewInExamRoom && questions.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onPreviewInExamRoom(exam, questions);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 transition-colors"
              >
                <Play className="w-3.5 h-3.5 text-blue-700" />
                Thi thử trong phòng thi
              </button>
            )}

            {onEditExam && !exam.isSample && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onEditExam(exam);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-blue-200 bg-blue-50 text-xs font-semibold text-blue-800 hover:bg-blue-100 transition-colors"
              >
                <Pencil className="w-3.5 h-3.5" />
                Mở sửa đề
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 transition-colors"
            >
              Đóng
            </button>
          </div>
        </div>
      </div>

      {pdfModal.open && questions.length > 0 && (
        <ExamPdfPrintModal
          examTitle={exam.title}
          subject={exam.subject}
          grade={exam.grade}
          examFormat={resolvedFormat}
          sourceCode={exam.sourceCode}
          durationMinutes={exam.durationMinutes}
          questions={questions}
          allowIncludeAnswers={true}
          initialIncludeAnswers={pdfModal.includeAnswers}
          onClose={() => setPdfModal((prev) => ({ ...prev, open: false }))}
        />
      )}
    </div>
  );
};
