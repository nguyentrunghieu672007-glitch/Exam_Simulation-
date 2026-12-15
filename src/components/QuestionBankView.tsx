import React, { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  BookOpen,
  ChevronDown,
  ChevronUp,
  Layers,
  Pencil,
  Play,
  RefreshCw,
  Search,
  Tag,
} from 'lucide-react';
import { fetchExamQuestions } from '../services/firestoreService';
import type { Exam, ExamQuestion } from '../types/exam';
import { getEffectiveQuestionTopic, MATH_TOPIC_TAGS } from '../utils/examParser';
import { MathText } from './MathText';

interface QuestionBankViewProps {
  exams: Exam[];
  user: User | null;
  isAdmin: boolean;
  onStartDrillExam: (title: string, subject: string, questions: ExamQuestion[]) => void;
  onOpenExamInStudio?: (exam: Exam, questions: ExamQuestion[]) => void;
}

interface BankQuestionItem {
  uid: string;
  exam: Exam;
  question: ExamQuestion;
  topicTag: string;
}

const CORE_MATH_TAGS = ['Hàm số', 'Oxyz', 'Tích phân', 'Xác suất'] as const;
const PAGE_SIZE = 30;

export const QuestionBankView: React.FC<QuestionBankViewProps> = ({
  exams,
  user,
  isAdmin,
  onStartDrillExam,
  onOpenExamInStudio,
}) => {
  const [questionsByExamId, setQuestionsByExamId] = useState<Record<string, ExamQuestion[]>>({});
  const [loading, setLoading] = useState(false);
  const [refreshNonce, setRefreshNonce] = useState(0);

  const [selectedTopic, setSelectedTopic] = useState<string>('Tất cả');
  const [selectedExamId, setSelectedExamId] = useState<string>('all');
  const [selectedType, setSelectedType] = useState<'all' | 'mcq' | 'true_false' | 'short_answer'>(
    'all',
  );
  const [onlyWithSolution, setOnlyWithSolution] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedIds, setExpandedIds] = useState<string[]>([]);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  const examsSignature = useMemo(
    () =>
      exams
        .map((e) => `${e.id}:${e.totalQuestions || 0}:${e.isPersonal ? 1 : 0}`)
        .join('|'),
    [exams],
  );

  useEffect(() => {
    let cancelled = false;

    const loadAllQuestions = async () => {
      if (exams.length === 0) {
        setQuestionsByExamId({});
        return;
      }
      setLoading(true);
      try {
        const nextMap: Record<string, ExamQuestion[]> = {};
        const batchSize = 6;
        for (let i = 0; i < exams.length; i += batchSize) {
          const batch = exams.slice(i, i + batchSize);
          const settled = await Promise.allSettled(
            batch.map(async (ex) => {
              const qs = await fetchExamQuestions(ex, user?.uid);
              return { examId: ex.id, qs };
            }),
          );
          for (const res of settled) {
            if (res.status === 'fulfilled') {
              nextMap[res.value.examId] = res.value.qs;
            }
          }
        }
        if (!cancelled) {
          setQuestionsByExamId(nextMap);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    void loadAllQuestions();
    return () => {
      cancelled = true;
    };
  }, [examsSignature, user?.uid, refreshNonce, exams]);

  const allItems = useMemo<BankQuestionItem[]>(() => {
    const list: BankQuestionItem[] = [];
    for (const exam of exams) {
      const qs = questionsByExamId[exam.id] || exam.questions || [];
      for (const q of qs) {
        const topicTag = getEffectiveQuestionTopic(q, exam.subject);
        list.push({
          uid: `${exam.id}__${q.id}__${q.order}`,
          exam,
          question: q,
          topicTag,
        });
      }
    }
    return list;
  }, [exams, questionsByExamId]);

  const topicCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const core of CORE_MATH_TAGS) {
      map.set(core, 0);
    }
    for (const item of allItems) {
      map.set(item.topicTag, (map.get(item.topicTag) || 0) + 1);
    }
    return map;
  }, [allItems]);

  const orderedTopicTabs = useMemo(() => {
    const tabs: string[] = ['Tất cả', ...CORE_MATH_TAGS];
    for (const tag of MATH_TOPIC_TAGS) {
      if (!tabs.includes(tag) && (topicCounts.get(tag) || 0) > 0) {
        tabs.push(tag);
      }
    }
    for (const [tag, count] of topicCounts.entries()) {
      if (!tabs.includes(tag) && count > 0) {
        tabs.push(tag);
      }
    }
    return tabs;
  }, [topicCounts]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allItems.filter((item) => {
      if (selectedTopic !== 'Tất cả' && item.topicTag !== selectedTopic) return false;
      if (selectedExamId !== 'all' && item.exam.id !== selectedExamId) return false;
      if (selectedType !== 'all' && item.question.type !== selectedType) return false;
      if (onlyWithSolution && !item.question.explanation?.trim()) return false;
      if (q) {
        const inStem = item.question.stem.toLowerCase().includes(q);
        const inTopic = item.topicTag.toLowerCase().includes(q);
        const inExam = item.exam.title.toLowerCase().includes(q);
        const inChoices = item.question.options.some((o) => o.text.toLowerCase().includes(q));
        const inStatements = item.question.statements.some((s) =>
          s.text.toLowerCase().includes(q),
        );
        if (!inStem && !inTopic && !inExam && !inChoices && !inStatements) return false;
      }
      return true;
    });
  }, [allItems, selectedTopic, selectedExamId, selectedType, onlyWithSolution, searchQuery]);

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [selectedTopic, selectedExamId, selectedType, onlyWithSolution, searchQuery]);

  const visibleItems = useMemo(
    () => filteredItems.slice(0, visibleCount),
    [filteredItems, visibleCount],
  );

  const solvedTotal = useMemo(
    () => allItems.filter((i) => Boolean(i.question.explanation?.trim())).length,
    [allItems],
  );

  const activeTopicTotal = useMemo(() => {
    let count = 0;
    for (const val of topicCounts.values()) {
      if (val > 0) count += 1;
    }
    return count;
  }, [topicCounts]);

  const toggleExpand = (uid: string) => {
    setExpandedIds((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid],
    );
  };

  const handlePracticeFiltered = () => {
    if (filteredItems.length === 0) return;
    const picked = filteredItems.slice(0, 30).map((item, idx) => ({
      ...item.question,
      id: `bank_${idx + 1}_${item.question.id}`,
      order: idx + 1,
      topic: item.topicTag,
    }));
    const topicSuffix = selectedTopic !== 'Tất cả' ? ` — Chủ đề ${selectedTopic}` : '';
    onStartDrillExam(
      `Luyện tập Ngân hàng câu hỏi${topicSuffix} (${picked.length} câu)`,
      picked[0]?.topic || 'Toán',
      picked,
    );
  };

  const formatTypeLabel = (type: ExamQuestion['type']) => {
    if (type === 'true_false') return 'Phần II · Đúng/Sai';
    if (type === 'short_answer') return 'Phần III · Trả lời ngắn';
    return 'Phần I · ABCD';
  };

  const formatCorrectAnswer = (q: ExamQuestion) => {
    if (q.type === 'mcq') return q.correctOption || 'Chưa cập nhật';
    if (q.type === 'true_false') {
      return q.statements.map((s) => `${s.id}) ${s.isTrue ? 'Đúng' : 'Sai'}`).join(' · ');
    }
    return q.shortAnswer?.trim() || 'Chưa cập nhật';
  };

  return (
    <div className="space-y-6">
      {/* Header Section */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 sm:p-7 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="text-xs font-medium text-blue-700 flex items-center gap-1.5">
            <Tag className="w-3.5 h-3.5" />
            Tổng hợp câu hỏi từ các đề · Tự động gắn nhãn chuyên đề
          </div>
          <h1 className="text-2xl sm:text-3xl font-display font-bold text-slate-900 text-balance">
            Ngân hàng câu hỏi phân loại tự động
          </h1>
          <p className="text-sm text-slate-600 max-w-2xl">
            Liệt kê toàn bộ câu hỏi trích xuất từ các đề thi và tự động gắn nhãn chuyên đề Toán học
            (Hàm số, Oxyz, Tích phân, Xác suất...) để tra cứu và luyện tập theo từng mảng kiến thức.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            disabled={loading}
            onClick={() => setRefreshNonce((n) => n + 1)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg border border-slate-200 bg-white text-xs sm:text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-4 h-4 text-blue-700 ${loading ? 'animate-spin' : ''}`} />
            Làm mới
          </button>

          <button
            type="button"
            disabled={filteredItems.length === 0}
            onClick={handlePracticeFiltered}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-blue-700 text-white text-xs sm:text-sm font-semibold hover:bg-blue-800 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
          >
            <Play className="w-4 h-4" />
            Luyện tập bộ lọc ({Math.min(filteredItems.length, 30)} câu)
          </button>
        </div>
      </section>

      {/* Summary KPI Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Tổng câu hỏi đã lấy</div>
          <div className="text-2xl font-display font-bold text-slate-900 tabular-nums mt-1">
            {allItems.length}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Số đề thi nguồn</div>
          <div className="text-2xl font-display font-bold text-slate-900 tabular-nums mt-1">
            {exams.length}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Câu có lời giải LaTeX</div>
          <div className="text-2xl font-display font-bold text-emerald-700 tabular-nums mt-1">
            {solvedTotal}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Chuyên đề phân loại</div>
          <div className="text-2xl font-display font-bold text-blue-700 tabular-nums mt-1">
            {activeTopicTotal}
          </div>
        </div>
      </section>

      {/* Filter Bar */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        {/* Topic Tag Selector */}
        <div className="space-y-2">
          <div className="text-xs font-semibold text-slate-600">
            Lọc theo nhãn chuyên đề tự động:
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {orderedTopicTabs.map((tag) => {
              const count = tag === 'Tất cả' ? allItems.length : topicCounts.get(tag) || 0;
              const active = selectedTopic === tag;
              return (
                <button
                  key={tag}
                  type="button"
                  onClick={() => setSelectedTopic(tag)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 tabular-nums border ${
                    active
                      ? 'bg-slate-900 border-slate-900 text-white'
                      : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <span>{tag}</span>
                  <span
                    className={`text-[11px] font-mono-code ${
                      active ? 'text-slate-300' : 'text-slate-500'
                    }`}
                  >
                    ({count})
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Secondary Filters & Search */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 pt-3 border-t border-slate-100 items-center">
          <div className="md:col-span-4">
            <select
              value={selectedExamId}
              onChange={(e) => setSelectedExamId(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs sm:text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="all">Tất cả đề thi ({exams.length} đề)</option>
              {exams.map((ex) => {
                const cnt = (questionsByExamId[ex.id] || ex.questions || []).length;
                return (
                  <option key={ex.id} value={ex.id}>
                    {ex.title} ({cnt} câu)
                  </option>
                );
              })}
            </select>
          </div>

          <div className="md:col-span-3">
            <select
              value={selectedType}
              onChange={(e) =>
                setSelectedType(
                  e.target.value as 'all' | 'mcq' | 'true_false' | 'short_answer',
                )
              }
              className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs sm:text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="all">Mọi dạng thức câu hỏi</option>
              <option value="mcq">Phần I · Trắc nghiệm ABCD</option>
              <option value="true_false">Phần II · Đúng / Sai</option>
              <option value="short_answer">Phần III · Trả lời ngắn</option>
            </select>
          </div>

          <div className="md:col-span-3 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm công thức, từ khóa câu hỏi..."
              className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-200 bg-white text-xs sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div className="md:col-span-2 flex items-center justify-start md:justify-end">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer select-none whitespace-nowrap">
              <input
                type="checkbox"
                checked={onlyWithSolution}
                onChange={(e) => setOnlyWithSolution(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
              />
              <span>Có lời giải</span>
            </label>
          </div>
        </div>
      </section>

      {/* Questions Catalog List */}
      {loading && allItems.length === 0 ? (
        <div className="space-y-4">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className="bg-white border border-slate-200 rounded-xl p-6 h-36 animate-pulse"
            />
          ))}
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center space-y-3">
          <Layers className="w-8 h-8 text-slate-400 mx-auto" />
          <div className="text-base font-display font-bold text-slate-900">
            Không có câu hỏi nào khớp bộ lọc hiện tại
          </div>
          <p className="text-sm text-slate-500 max-w-md mx-auto">
            Hãy thử chọn nhãn chuyên đề &quot;Tất cả&quot; hoặc bỏ từ khóa tìm kiếm để xem toàn bộ
            câu hỏi từ các đề thi.
          </p>
        </div>
      ) : (
        <section className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200 overflow-hidden">
          {visibleItems.map((item, idx) => {
            const q = item.question;
            const isExpanded = expandedIds.includes(item.uid);
            const hasExplanation = Boolean(q.explanation?.trim());

            return (
              <article key={item.uid} className="p-5 sm:p-6 space-y-4">
                {/* Clean Unboxed Metadata Header (Zero-Pill Policy) */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span className="font-display font-bold text-sm text-slate-900 tabular-nums">
                      #{idx + 1}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-semibold text-blue-700">{item.topicTag}</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatTypeLabel(q.type)}</span>
                    <span aria-hidden="true">·</span>
                    <span className="text-slate-600 truncate max-w-[320px] sm:max-w-[460px]">
                      {item.exam.title} (Câu {q.order})
                    </span>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {isAdmin && !item.exam.isSample && onOpenExamInStudio && (
                      <button
                        type="button"
                        onClick={() =>
                          onOpenExamInStudio(
                            item.exam,
                            questionsByExamId[item.exam.id] || item.exam.questions || [],
                          )
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                      >
                        <Pencil className="w-3.5 h-3.5 text-blue-700" />
                        Sửa đề gốc
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => toggleExpand(item.uid)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                        isExpanded
                          ? 'border-blue-300 bg-blue-50 text-blue-800'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <BookOpen className="w-3.5 h-3.5 text-blue-700" />
                      <span>{isExpanded ? 'Ẩn đáp án' : 'Xem đáp án & lời giải'}</span>
                      {isExpanded ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                {/* Question Stem */}
                <div className="text-sm sm:text-[15px] text-slate-900 leading-relaxed">
                  <MathText text={q.stem} />
                </div>

                {q.imageUrl && (
                  <div className="max-w-md border border-slate-200 rounded-lg overflow-hidden bg-slate-50">
                    <img
                      src={q.imageUrl}
                      alt={`Hình minh họa câu ${q.order}`}
                      className="w-full h-auto object-contain max-h-60 mx-auto"
                    />
                  </div>
                )}

                {/* Options / Statements Preview */}
                {q.type === 'mcq' && q.options.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-sm">
                    {q.options.map((opt) => {
                      const highlightCorrect = isExpanded && q.correctOption === opt.key;
                      return (
                        <div
                          key={opt.key}
                          className={`flex items-start gap-2 px-3 py-2 rounded-lg border ${
                            highlightCorrect
                              ? 'border-emerald-500 bg-emerald-50/50 text-slate-900'
                              : 'border-slate-200 bg-slate-50/50 text-slate-800'
                          }`}
                        >
                          <span
                            className={`font-bold text-xs mt-0.5 shrink-0 ${
                              highlightCorrect ? 'text-emerald-700' : 'text-slate-600'
                            }`}
                          >
                            {opt.key}.
                          </span>
                          <div className="flex-1 min-w-0">
                            <MathText text={opt.text} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {q.type === 'true_false' && q.statements.length > 0 && (
                  <div className="space-y-1.5 text-sm">
                    {q.statements.map((st) => (
                      <div
                        key={st.id}
                        className="flex items-start justify-between gap-3 px-3 py-2 rounded-lg border border-slate-200 bg-slate-50/50"
                      >
                        <div className="flex items-start gap-2 flex-1 min-w-0 text-slate-800">
                          <span className="font-mono-code text-xs font-bold text-blue-700 mt-0.5 shrink-0">
                            {st.id})
                          </span>
                          <div className="flex-1 min-w-0">
                            <MathText text={st.text} />
                          </div>
                        </div>
                        {isExpanded && (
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

                {/* Expanded Answer & LaTeX Solution */}
                {isExpanded && (
                  <div className="pt-3 border-t border-slate-100 space-y-2 text-xs sm:text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-slate-700">Đáp án chuẩn:</span>
                      <span className="font-mono-code font-bold text-emerald-700">
                        {formatCorrectAnswer(q)}
                      </span>
                    </div>

                    {hasExplanation ? (
                      <div className="text-slate-800 leading-relaxed bg-slate-50/70 border border-slate-200 rounded-lg p-3.5">
                        <div className="text-xs font-semibold text-blue-700 mb-1">
                          Lời giải chi tiết:
                        </div>
                        <MathText text={q.explanation!} />
                      </div>
                    ) : (
                      <div className="text-xs text-slate-500 italic">
                        Câu hỏi này chưa có lời giải LaTeX chi tiết.
                      </div>
                    )}
                  </div>
                )}
              </article>
            );
          })}

          {visibleCount < filteredItems.length && (
            <div className="p-5 bg-slate-50/50 flex items-center justify-between gap-4">
              <span className="text-xs text-slate-500 tabular-nums">
                Đang hiển thị {visibleItems.length} / {filteredItems.length} câu hỏi
              </span>
              <button
                type="button"
                onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
                className="px-4 py-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
              >
                Xem thêm câu hỏi
              </button>
            </div>
          )}
        </section>
      )}
    </div>
  );
};
