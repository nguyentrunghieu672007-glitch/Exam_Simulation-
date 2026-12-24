import React, { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  BookOpen,
  CheckCircle2,
  Eye,
  EyeOff,
  Play,
  RotateCcw,
  Search,
  Trash2,
  XCircle,
} from 'lucide-react';
import { fetchExamQuestions } from '../services/firestoreService';
import type {
  Exam,
  ExamAttemptRecord,
  ExamPart,
  ExamQuestion,
  StudentAnswersMap,
  WrongQuestionRecord,
} from '../types/exam';
import {
  getEffectiveQuestionTopic,
  gradeExam,
} from '../utils/examParser';
import { MathText } from './MathText';

interface StudentPracticeViewProps {
  user: User | null;
  exams: Exam[];
  attempts: ExamAttemptRecord[];
  wrongQuestions: WrongQuestionRecord[];
  onStartDrillExam: (title: string, subject: string, questions: ExamQuestion[]) => void;
  onToggleMastered: (item: WrongQuestionRecord) => void;
  onRemoveWrongItem: (itemId: string) => void;
  onRequestSignIn: () => void;
}

type PracticeStatus = 'wrong' | 'correct' | 'unanswered';
type PracticeFilter = 'all' | 'wrong' | 'correct' | 'pending';

interface PracticeItem {
  key: string;
  examId: string;
  examTitle: string;
  subject: string;
  questionOrder: number;
  status: PracticeStatus;
  studentAnswerLabel?: string;
  question: ExamQuestion;
  wrongRecord?: WrongQuestionRecord;
  attemptedAtMs: number;
}

function normalizeTitleKey(title?: string): string {
  return (title || '')
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/\s*-\s*/g, '-')
    .toLowerCase();
}

function sanitizeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120) || '';
}

function parseAnswersSummary(raw?: string): StudentAnswersMap | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as StudentAnswersMap;
    }
  } catch {
    // Ignore invalid JSON
  }
  return null;
}

function toTimestampMs(val: ExamAttemptRecord['createdAt']): number {
  if (!val) return 0;
  if (val instanceof Date) return val.getTime();
  if (typeof val === 'object' && 'seconds' in val) return val.seconds * 1000;
  return 0;
}

function formatStudentAnswerLabel(q: ExamQuestion, ans?: StudentAnswersMap[string]): string {
  if (!ans) return '';
  if (q.type === 'mcq') return ans.mcqChoice || '';
  if (q.type === 'true_false') {
    const tf = ans.tfChoices || {};
    const parts = (['a', 'b', 'c', 'd'] as const)
      .filter((id) => typeof tf[id] === 'boolean')
      .map((id) => `${id}) ${tf[id] ? 'Đúng' : 'Sai'}`);
    return parts.join(' · ');
  }
  if (q.type === 'short_answer') return (ans.shortInput || '').trim();
  if (q.type === 'essay') return (ans.essayText || '').trim();
  return '';
}

function wrongRecordToExamQuestion(item: WrongQuestionRecord): ExamQuestion {
  const part: ExamPart =
    item.type === 'true_false'
      ? 'II'
      : item.type === 'short_answer'
        ? 'III'
        : item.type === 'essay'
          ? 'TL'
          : 'I';
  const normalizedCorrect =
    item.correctOption === 'A' ||
    item.correctOption === 'B' ||
    item.correctOption === 'C' ||
    item.correctOption === 'D'
      ? item.correctOption
      : '';
  return {
    id: item.id,
    order: item.questionOrder,
    part,
    type: item.type,
    stem: item.stem,
    imageUrl: item.imageUrl,
    options: item.options || [],
    correctOption: normalizedCorrect,
    statements: item.statements || [],
    shortAnswer: item.shortAnswer,
    explanation: item.explanation,
    explanationImageUrl: item.explanationImageUrl,
    topic: item.topic,
    points: part === 'II' || part === 'TL' ? 1.0 : part === 'III' ? 0.5 : 0.25,
  };
}

export const StudentPracticeView: React.FC<StudentPracticeViewProps> = ({
  user,
  exams,
  attempts,
  wrongQuestions,
  onStartDrillExam,
  onToggleMastered,
  onRemoveWrongItem,
  onRequestSignIn,
}) => {
  const [filter, setFilter] = useState<PracticeFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [subjectFilter, setSubjectFilter] = useState('Tất cả');
  const [examFilter, setExamFilter] = useState('all');
  const [revealedKeys, setRevealedKeys] = useState<string[]>([]);
  const [loadedQuestionsByExamId, setLoadedQuestionsByExamId] = useState<
    Record<string, ExamQuestion[]>
  >({});
  const [loadingAttempts, setLoadingAttempts] = useState(false);

  // Match an attempt to an Exam document in the available library
  const resolveExamForAttempt = useMemo(() => {
    const byId = new Map<string, Exam>();
    const bySanitized = new Map<string, Exam>();
    const byTitle = new Map<string, Exam>();
    exams.forEach((ex) => {
      byId.set(ex.id, ex);
      bySanitized.set(sanitizeId(ex.id), ex);
      const tKey = normalizeTitleKey(ex.title);
      if (tKey && !byTitle.has(tKey)) byTitle.set(tKey, ex);
    });
    return (att: ExamAttemptRecord): Exam | undefined =>
      byId.get(att.examId) ||
      bySanitized.get(sanitizeId(att.examId)) ||
      byTitle.get(normalizeTitleKey(att.examTitle));
  }, [exams]);

  // Load questions for up to 12 most recent unique attempted exams that have saved answers
  useEffect(() => {
    const uniqueTargets: Array<{ attemptExamId: string; exam: Exam }> = [];
    const seen = new Set<string>();

    const sortedAttempts = attempts
      .slice()
      .sort((a, b) => toTimestampMs(b.createdAt) - toTimestampMs(a.createdAt));

    for (const att of sortedAttempts) {
      if (uniqueTargets.length >= 12) break;
      if (seen.has(att.examId)) continue;
      if (!parseAnswersSummary(att.answersSummary)) continue;
      if (loadedQuestionsByExamId[att.examId]) {
        seen.add(att.examId);
        continue;
      }
      const matched = resolveExamForAttempt(att);
      if (matched) {
        seen.add(att.examId);
        uniqueTargets.push({ attemptExamId: att.examId, exam: matched });
      }
    }

    if (uniqueTargets.length === 0) return;

    let cancelled = false;
    setLoadingAttempts(true);

    Promise.all(
      uniqueTargets.map(async ({ attemptExamId, exam }) => {
        try {
          const qs = await fetchExamQuestions(exam, user?.uid);
          return { attemptExamId, qs };
        } catch {
          return { attemptExamId, qs: [] as ExamQuestion[] };
        }
      }),
    )
      .then((results) => {
        if (cancelled) return;
        setLoadedQuestionsByExamId((prev) => {
          const next = { ...prev };
          let changed = false;
          for (const { attemptExamId, qs } of results) {
            if (!next[attemptExamId]) {
              next[attemptExamId] = qs;
              changed = true;
            }
          }
          return changed ? next : prev;
        });
      })
      .finally(() => {
        if (!cancelled) setLoadingAttempts(false);
      });

    return () => {
      cancelled = true;
    };
  }, [attempts, resolveExamForAttempt, user?.uid, loadedQuestionsByExamId]);

  // Build unified list of questions the student has done + gotten wrong
  const practiceItems = useMemo<PracticeItem[]>(() => {
    const map = new Map<string, PracticeItem>();

    // Index wrong bank records by normalized title+order and by examId+order
    const wrongByKey = new Map<string, WrongQuestionRecord>();
    wrongQuestions.forEach((w) => {
      wrongByKey.set(`${normalizeTitleKey(w.examTitle)}::${w.questionOrder}`, w);
    });

    // 1. Add all questions evaluated from latest attempt per exam
    const sortedAttempts = attempts
      .slice()
      .sort((a, b) => toTimestampMs(b.createdAt) - toTimestampMs(a.createdAt));

    const processedExams = new Set<string>();
    for (const att of sortedAttempts) {
      if (processedExams.has(att.examId)) continue;
      const ansMap = parseAnswersSummary(att.answersSummary);
      const questions = loadedQuestionsByExamId[att.examId];
      if (!ansMap || !questions || questions.length === 0) continue;

      processedExams.add(att.examId);
      const matchedExam = resolveExamForAttempt(att);
      const grading = gradeExam(
        questions,
        ansMap,
        matchedExam?.examFormat,
      );
      const attMs = toTimestampMs(att.createdAt);

      for (const q of questions) {
        const key = `${normalizeTitleKey(att.examTitle)}::${q.order}`;
        const studentAns = ansMap[q.id];
        const studentAnswerLabel = formatStudentAnswerLabel(q, studentAns);
        const pq = grading.perQuestion[q.id];
        const matchedWrong = wrongByKey.get(key);

        let status: PracticeStatus = 'unanswered';
        if (q.type === 'essay' || q.part === 'TL') {
          status = studentAnswerLabel ? 'correct' : 'unanswered';
        } else if (!studentAnswerLabel) {
          status = 'wrong';
        } else if (pq?.isCorrect) {
          status = 'correct';
        } else {
          status = 'wrong';
        }

        // Only include answered questions or wrong questions so skipped essays don't clutter
        if (q.type === 'essay' && status === 'unanswered') continue;

        map.set(key, {
          key,
          examId: att.examId,
          examTitle: att.examTitle,
          subject: att.subject,
          questionOrder: q.order,
          status,
          studentAnswerLabel,
          question: q,
          wrongRecord: matchedWrong,
          attemptedAtMs: attMs,
        });
      }
    }

    // 2. Ensure every question in the student's wrong bank is included (e.g. older attempts or class assignments)
    for (const w of wrongQuestions) {
      const key = `${normalizeTitleKey(w.examTitle)}::${w.questionOrder}`;
      const existing = map.get(key);
      if (existing) {
        existing.wrongRecord = w;
        if (!existing.studentAnswerLabel && w.studentAnswer) {
          existing.studentAnswerLabel = w.studentAnswer;
        }
        continue;
      }
      map.set(key, {
        key,
        examId: w.examId,
        examTitle: w.examTitle,
        subject: w.subject,
        questionOrder: w.questionOrder,
        status: 'wrong',
        studentAnswerLabel: w.studentAnswer,
        question: wrongRecordToExamQuestion(w),
        wrongRecord: w,
        attemptedAtMs: 0,
      });
    }

    return Array.from(map.values()).sort((a, b) => {
      if (b.attemptedAtMs !== a.attemptedAtMs) return b.attemptedAtMs - a.attemptedAtMs;
      if (a.examTitle !== b.examTitle) return a.examTitle.localeCompare(b.examTitle, 'vi');
      return a.questionOrder - b.questionOrder;
    });
  }, [attempts, wrongQuestions, loadedQuestionsByExamId, resolveExamForAttempt]);

  const counts = useMemo(() => {
    const total = practiceItems.length;
    const wrong = practiceItems.filter((i) => i.status === 'wrong').length;
    const correct = practiceItems.filter((i) => i.status === 'correct').length;
    const pending = practiceItems.filter(
      (i) => i.status === 'wrong' && !(i.wrongRecord?.mastered),
    ).length;
    return { total, wrong, correct, pending };
  }, [practiceItems]);

  const availableSubjects = useMemo(() => {
    const set = new Set<string>(['Tất cả']);
    practiceItems.forEach((i) => set.add(i.subject));
    return Array.from(set);
  }, [practiceItems]);

  const availableAttemptExams = useMemo(() => {
    const map = new Map<string, string>();
    practiceItems.forEach((i) => {
      if (!map.has(i.examTitle)) map.set(i.examTitle, i.examTitle);
    });
    return Array.from(map.values());
  }, [practiceItems]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return practiceItems.filter((item) => {
      if (filter === 'wrong' && item.status !== 'wrong') return false;
      if (filter === 'correct' && item.status !== 'correct') return false;
      if (
        filter === 'pending' &&
        (item.status !== 'wrong' || Boolean(item.wrongRecord?.mastered))
      ) {
        return false;
      }
      if (subjectFilter !== 'Tất cả' && item.subject !== subjectFilter) return false;
      if (examFilter !== 'all' && item.examTitle !== examFilter) return false;
      if (!q) return true;
      const topic = getEffectiveQuestionTopic(item.question, item.subject).toLowerCase();
      return (
        item.question.stem.toLowerCase().includes(q) ||
        item.examTitle.toLowerCase().includes(q) ||
        item.subject.toLowerCase().includes(q) ||
        topic.includes(q)
      );
    });
  }, [practiceItems, filter, subjectFilter, examFilter, searchQuery]);

  const handleStartFilteredDrill = (mode: 'filtered' | 'wrong') => {
    const source =
      mode === 'wrong'
        ? practiceItems.filter((i) => i.status === 'wrong' && !i.wrongRecord?.mastered)
        : filteredItems;
    if (source.length === 0) return;

    const drillQuestions: ExamQuestion[] = source.slice(0, 30).map((item, idx) => ({
      ...item.question,
      id: `practice_${idx + 1}_${item.question.id}`,
      order: idx + 1,
    }));

    const title =
      mode === 'wrong'
        ? `Luyện lại ${drillQuestions.length} câu làm sai`
        : `Luyện tập ${drillQuestions.length} câu đã chọn`;
    const subject =
      subjectFilter !== 'Tất cả'
        ? subjectFilter
        : drillQuestions.length > 0
          ? source[0].subject
          : 'Tổng hợp';

    onStartDrillExam(title, subject, drillQuestions);
  };

  const toggleReveal = (key: string) => {
    setRevealedKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-2xl font-display font-bold text-slate-900">
            Luyện tập câu đã làm &amp; câu làm sai
          </h2>
          <p className="text-sm text-slate-600">
            Tổng hợp tự động toàn bộ câu hỏi bạn đã làm trong các đề thi và những câu cần ôn lại để luyện tập chủ động.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {counts.pending > 0 && (
            <button
              type="button"
              onClick={() => handleStartFilteredDrill('wrong')}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-blue-700 text-white text-xs sm:text-sm font-semibold hover:bg-blue-800 transition-colors whitespace-nowrap"
            >
              <RotateCcw className="w-4 h-4" />
              Luyện lại {Math.min(counts.pending, 30)} câu sai
            </button>
          )}
          {filteredItems.length > 0 && (
            <button
              type="button"
              onClick={() => handleStartFilteredDrill('filtered')}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-slate-200 bg-white text-slate-800 text-xs sm:text-sm font-semibold hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              <Play className="w-4 h-4 text-blue-700" />
              Tạo đề luyện ({Math.min(filteredItems.length, 30)} câu)
            </button>
          )}
        </div>
      </section>

      {/* Summary KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
          <div className="text-xs text-slate-500">Tổng câu đã làm</div>
          <div className="text-2xl font-display font-bold text-slate-900 tabular-nums mt-1">
            {counts.total}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
          <div className="text-xs text-slate-500">Câu làm đúng</div>
          <div className="text-2xl font-display font-bold text-emerald-700 tabular-nums mt-1">
            {counts.correct}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
          <div className="text-xs text-slate-500">Câu làm sai</div>
          <div className="text-2xl font-display font-bold text-red-700 tabular-nums mt-1">
            {counts.wrong}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
          <div className="text-xs text-slate-500">Đề đã tham gia</div>
          <div className="text-2xl font-display font-bold text-blue-700 tabular-nums mt-1">
            {attempts.length}
          </div>
        </div>
      </div>

      {/* Filters */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg max-w-full">
            {(
              [
                { id: 'all', label: `Tất cả (${counts.total})` },
                { id: 'wrong', label: `Làm sai (${counts.wrong})` },
                { id: 'pending', label: `Cần ôn lại (${counts.pending})` },
                { id: 'correct', label: `Làm đúng (${counts.correct})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                  filter === tab.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {loadingAttempts && (
            <span className="text-xs text-slate-500">Đang đồng bộ câu hỏi từ các đề đã làm...</span>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-6 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm nội dung câu hỏi, chuyên đề hoặc tên đề..."
              className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
          <select
            value={subjectFilter}
            onChange={(e) => setSubjectFilter(e.target.value)}
            className="md:col-span-3 px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
          >
            {availableSubjects.map((sub) => (
              <option key={sub} value={sub}>
                {sub === 'Tất cả' ? 'Tất cả môn học' : sub}
              </option>
            ))}
          </select>
          <select
            value={examFilter}
            onChange={(e) => setExamFilter(e.target.value)}
            className="md:col-span-3 px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
          >
            <option value="all">Tất cả đề đã làm</option>
            {availableAttemptExams.map((title) => (
              <option key={title} value={title}>
                {title}
              </option>
            ))}
          </select>
        </div>
      </section>

      {/* Content */}
      {!user && practiceItems.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center space-y-3">
          <BookOpen className="w-8 h-8 text-blue-700 mx-auto" />
          <div className="text-base font-display font-bold text-slate-900">
            Đăng nhập để lưu lại toàn bộ câu hỏi đã làm &amp; làm sai
          </div>
          <p className="text-sm text-slate-500 max-w-md mx-auto">
            Sau khi đăng nhập và hoàn thành các đề thi, hệ thống sẽ tự động ghi nhận từng câu đúng/sai tại đây để bạn ôn tập mọi lúc.
          </p>
          <button
            type="button"
            onClick={onRequestSignIn}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-blue-700 text-white text-sm font-semibold hover:bg-blue-800 transition-colors"
          >
            Đăng nhập bằng Google
          </button>
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center space-y-3">
          <BookOpen className="w-8 h-8 text-slate-400 mx-auto" />
          <div className="text-base font-display font-bold text-slate-900">
            {loadingAttempts
              ? 'Đang tải danh sách câu hỏi đã làm...'
              : practiceItems.length === 0
                ? 'Chưa có câu hỏi nào được ghi nhận'
                : 'Không có câu hỏi phù hợp với bộ lọc hiện tại'}
          </div>
          <p className="text-sm text-slate-500 max-w-md mx-auto">
            {practiceItems.length === 0
              ? 'Hãy vào Kho đề thi hoặc Lớp học để làm đề đầu tiên. Mọi câu đã làm và câu làm sai sẽ tự động hiển thị tại đây.'
              : 'Thử đổi tab lọc hoặc xóa từ khóa tìm kiếm để xem các câu hỏi khác.'}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredItems.map((item) => {
            const q = item.question;
            const isRevealed = revealedKeys.includes(item.key);
            const topic = getEffectiveQuestionTopic(q, item.subject);
            const isWrong = item.status === 'wrong';
            const isMastered = Boolean(item.wrongRecord?.mastered);

            return (
              <article
                key={item.key}
                className={`bg-white border rounded-xl p-5 sm:p-6 space-y-4 ${
                  isWrong && !isMastered
                    ? 'border-red-200'
                    : item.status === 'correct'
                      ? 'border-emerald-200/80'
                      : 'border-slate-200'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    {isWrong ? (
                      <span
                        className={`inline-flex items-center gap-1 font-semibold ${
                          isMastered ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {isMastered ? (
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                          <XCircle className="w-3.5 h-3.5 shrink-0" />
                        )}
                        {isMastered ? 'Đã nắm vững' : 'Làm sai'}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        Làm đúng
                      </span>
                    )}
                    <span aria-hidden="true">·</span>
                    <span className="font-semibold text-slate-900 tabular-nums">
                      Câu {item.questionOrder}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-medium text-blue-700">{topic}</span>
                    <span aria-hidden="true">·</span>
                    <span className="truncate max-w-[260px]">{item.examTitle}</span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => toggleReveal(item.key)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                    >
                      {isRevealed ? (
                        <EyeOff className="w-3.5 h-3.5" />
                      ) : (
                        <Eye className="w-3.5 h-3.5" />
                      )}
                      {isRevealed ? 'Ẩn đáp án' : 'Xem đáp án & lời giải'}
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        onStartDrillExam(
                          `Luyện lại Câu ${item.questionOrder} — ${item.examTitle}`,
                          item.subject,
                          [{ ...q, id: `single_${item.key}`, order: 1 }],
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-blue-200 bg-blue-50/70 text-xs font-semibold text-blue-800 hover:bg-blue-100 whitespace-nowrap"
                    >
                      <Play className="w-3 h-3" />
                      Luyện câu này
                    </button>

                    {item.wrongRecord && (
                      <>
                        <button
                          type="button"
                          onClick={() => onToggleMastered(item.wrongRecord!)}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap ${
                            isMastered
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                              : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {isMastered ? 'Đã thuộc' : 'Đánh dấu đã thuộc'}
                        </button>
                        <button
                          type="button"
                          onClick={() => onRemoveWrongItem(item.wrongRecord!.id)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50"
                          title="Xóa khỏi danh sách câu sai"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {/* Stem & Image */}
                <div className="text-[15px] leading-relaxed text-slate-900 space-y-2.5">
                  <MathText text={q.stem || '(Câu hỏi dạng hình ảnh)'} />
                  {q.imageUrl && (
                    <img
                      src={q.imageUrl}
                      alt={`Hình minh họa Câu ${item.questionOrder}`}
                      referrerPolicy="no-referrer"
                      className="max-h-60 w-auto max-w-full rounded-lg border border-slate-200 bg-white object-contain"
                    />
                  )}
                </div>

                {/* Options / Statements */}
                {q.type === 'mcq' && q.options.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-sm">
                    {q.options.map((opt) => {
                      const isCorrectOpt = isRevealed && q.correctOption === opt.key;
                      const isStudentPick = item.studentAnswerLabel === opt.key;
                      return (
                        <div
                          key={opt.key}
                          className={`p-3 rounded-lg border flex items-start gap-2.5 ${
                            isCorrectOpt
                              ? 'border-emerald-500 bg-emerald-50/70 text-emerald-950 font-medium'
                              : isStudentPick && isWrong
                                ? 'border-red-300 bg-red-50/60 text-red-900'
                                : isStudentPick && !isWrong
                                  ? 'border-emerald-300 bg-emerald-50/40 text-emerald-900'
                                  : 'border-slate-200 bg-slate-50/50 text-slate-700'
                          }`}
                        >
                          <span className="font-mono-code font-bold shrink-0">{opt.key}.</span>
                          <div className="flex-1 min-w-0 space-y-1.5">
                            {opt.text && <MathText text={opt.text} />}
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
                  <div className="border border-slate-200 rounded-lg divide-y divide-slate-200 text-sm">
                    {q.statements.map((st) => (
                      <div key={st.id} className="p-3 flex items-center justify-between gap-4">
                        <div className="flex items-start gap-2">
                          <span className="font-mono-code font-semibold text-blue-700">
                            {st.id})
                          </span>
                          <MathText text={st.text} />
                        </div>
                        {isRevealed && (
                          <span
                            className={`text-xs font-semibold shrink-0 ${
                              st.isTrue ? 'text-emerald-700' : 'text-slate-600'
                            }`}
                          >
                            {st.isTrue ? 'Đúng' : 'Sai'}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {/* Student's previous answer summary */}
                {item.studentAnswerLabel ? (
                  <div
                    className={`text-xs font-medium px-3 py-2 rounded-lg border inline-flex flex-wrap items-center gap-1.5 ${
                      isWrong
                        ? 'bg-red-50/70 border-red-200 text-red-800'
                        : 'bg-emerald-50/70 border-emerald-200 text-emerald-800'
                    }`}
                  >
                    <span>Bạn đã chọn / nhập:</span>
                    <span className="font-mono-code font-bold">{item.studentAnswerLabel}</span>
                  </div>
                ) : isWrong ? (
                  <div className="text-xs font-medium px-3 py-2 rounded-lg border bg-amber-50/70 border-amber-200 text-amber-800 inline-flex items-center gap-1.5">
                    <span>Bạn đã bỏ trống hoặc chưa hoàn thành câu này.</span>
                  </div>
                ) : null}

                {/* Answer & Explanation */}
                {isRevealed && (
                  <div className="space-y-3">
                    <div className="bg-emerald-50/70 border border-emerald-200 rounded-lg px-4 py-3 text-sm text-emerald-950 space-y-1">
                      {q.type === 'mcq' && (
                        <div className="font-semibold">
                          Đáp án đúng:{' '}
                          <span className="font-mono-code">{q.correctOption || 'Chưa cập nhật'}</span>
                        </div>
                      )}
                      {q.type === 'true_false' && (
                        <div className="font-semibold">
                          Đáp án đúng:{' '}
                          <span className="font-mono-code">
                            {q.statements
                              .map((st) => `${st.id}) ${st.isTrue ? 'Đúng' : 'Sai'}`)
                              .join(' · ')}
                          </span>
                        </div>
                      )}
                      {q.type === 'short_answer' && (
                        <div className="font-semibold">
                          Đáp án đúng:{' '}
                          <span className="font-mono-code">{q.shortAnswer || 'Chưa cập nhật'}</span>
                        </div>
                      )}
                      {q.type === 'essay' && (
                        <div className="font-semibold">
                          Dạng tự luận — Đối chiếu hướng dẫn giải bên dưới.
                        </div>
                      )}
                    </div>

                    {(q.explanation?.trim() || q.explanationImageUrl) && (
                      <div className="bg-blue-50/40 border border-blue-200 rounded-lg px-4 py-3.5 space-y-2">
                        <div className="text-xs font-semibold text-blue-800">
                          Lời giải chi tiết
                        </div>
                        {q.explanation?.trim() && (
                          <div className="text-sm leading-relaxed text-slate-800">
                            <MathText text={q.explanation} />
                          </div>
                        )}
                        {q.explanationImageUrl && (
                          <img
                            src={q.explanationImageUrl}
                            alt={`Ảnh lời giải Câu ${item.questionOrder}`}
                            referrerPolicy="no-referrer"
                            className="max-h-60 w-auto max-w-full rounded-lg border border-slate-200 bg-white object-contain"
                          />
                        )}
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
  );
};
