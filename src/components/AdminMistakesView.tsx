import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  BarChart3,
  BookOpen,
  Check,
  CheckCircle2,
  Clock,
  Eye,
  FileWarning,
  History,
  RefreshCw,
  Search,
  Trash2,
  Users,
  XCircle,
} from 'lucide-react';
import { formatFirestoreUiError } from '../firebase';
import {
  backfillHistoricalStudentMistakes,
  deleteAdminStudentAttemptRecord,
  fetchAdminStudentMistakesOverview,
  saveAdminStudentMistakesForSubmission,
  type BackfillMistakesSummary,
} from '../services/firestoreService';
import type {
  AdminStudentAttemptDetail,
  AdminWrongQuestionDetail,
  Exam,
  ExamQuestion,
  StudentAnswersMap,
} from '../types/exam';
import { gradeExam, normalizeShortAnswer, resolveExamFormat } from '../utils/examParser';
import {
  getExplanationImages,
  getQuestionImages,
} from '../utils/questionImages';
import { MathText } from './MathText';

interface AdminMistakesViewProps {
  user: User;
  exams: Exam[];
  onNotify: (message: string) => void;
}

type ViewMode = 'by_attempt' | 'by_question';
type SourceFilter = 'all' | 'classroom' | 'library';
type DetailTabFilter = 'wrong' | 'all';

function formatDateTime(val: AdminStudentAttemptDetail['createdAt']): string {
  if (!val) return 'Dữ liệu cũ';
  const dateObj =
    val instanceof Date
      ? val
      : typeof val === 'object' && 'seconds' in val
        ? new Date(val.seconds * 1000)
        : null;
  if (!dateObj || Number.isNaN(dateObj.getTime())) return 'Dữ liệu cũ';
  return dateObj.toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatDuration(seconds: number): string {
  if (!seconds || seconds <= 0) return '—';
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}p ${String(s).padStart(2, '0')}s`;
}

export const AdminMistakesView: React.FC<AdminMistakesViewProps> = ({
  user,
  exams,
  onNotify,
}) => {
  const [loading, setLoading] = useState(true);
  const [syncingPast, setSyncingPast] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [records, setRecords] = useState<AdminStudentAttemptDetail[]>([]);
  const [questionsCache, setQuestionsCache] = useState<Record<string, ExamQuestion[]>>({});
  const [studentCount, setStudentCount] = useState(0);
  const [lastBackfillInfo, setLastBackfillInfo] = useState<BackfillMistakesSummary | null>(null);

  const [viewMode, setViewMode] = useState<ViewMode>('by_attempt');
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');
  const [examFilter, setExamFilter] = useState<string>('all');
  const [studentFilter, setStudentFilter] = useState<string>('all');
  const [onlyWithWrong, setOnlyWithWrong] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState('');

  const [selectedRecordId, setSelectedRecordId] = useState<string | null>(null);
  const [detailFilter, setDetailFilter] = useState<DetailTabFilter>('wrong');
  const [expandedExplanations, setExpandedExplanations] = useState<Set<string>>(new Set());
  const [manualWrongIds, setManualWrongIds] = useState<string[]>([]);
  const [savingManualMistakes, setSavingManualMistakes] = useState(false);
  const [confirmDeleteRecordKey, setConfirmDeleteRecordKey] = useState<string | null>(null);
  const [deletingRecordKey, setDeletingRecordKey] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const data = await fetchAdminStudentMistakesOverview(user, exams);
      setRecords(data.records);
      setQuestionsCache(data.questionsCache);
      setStudentCount(data.studentCount);
      setSelectedRecordId((prev) => {
        if (prev && data.records.some((r) => r.id === prev)) return prev;
        const firstWithMistake = data.records.find((r) => r.wrongDetails.length > 0);
        return firstWithMistake?.id || data.records[0]?.id || null;
      });
    } catch (err) {
      setErrorMsg(
        formatFirestoreUiError(
          err,
          'Không thể tải dữ liệu bài làm học sinh. Hãy kiểm tra quyền Admin và firestore.rules.',
        ),
      );
    } finally {
      setLoading(false);
    }
  }, [user, exams]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const handleBackfillPast = async () => {
    setSyncingPast(true);
    try {
      const summary = await backfillHistoricalStudentMistakes(
        user,
        records,
        questionsCache,
        exams,
      );
      setLastBackfillInfo(summary);
      await loadOverview();
      onNotify(
        `Đã quét ${summary.scannedRecords} bài làm quá khứ: chấm lại ${summary.regradedRecords} bài, bổ sung ${summary.createdWrongQuestions} câu sai mới và cập nhật ${summary.updatedWrongQuestions} câu sai đã có.`,
      );
    } catch (err) {
      onNotify(
        formatFirestoreUiError(err, 'Không thể đồng bộ dữ liệu quá khứ.'),
      );
    } finally {
      setSyncingPast(false);
    }
  };

  const handleDeleteRecord = async (rec: AdminStudentAttemptDetail) => {
    const recKey = `${rec.recordKind}_${rec.id}`;
    setDeletingRecordKey(recKey);
    try {
      await deleteAdminStudentAttemptRecord(rec);
      setRecords((prev) => {
        const next = prev.filter((item) => !(item.recordKind === rec.recordKind && item.id === rec.id));
        if (selectedRecordId === rec.id) {
          setSelectedRecordId(next[0]?.id || null);
        }
        return next;
      });
      setConfirmDeleteRecordKey(null);
      onNotify(`Đã xóa bài làm "${rec.examTitle}" của ${rec.studentName}.`);
    } catch (err) {
      onNotify(
        formatFirestoreUiError(err, 'Không thể xóa bài làm này. Vui lòng kiểm tra quyền Admin.'),
      );
    } finally {
      setDeletingRecordKey(null);
    }
  };

  const examOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of records) {
      const title = r.examTitle.trim();
      if (title && !map.has(title)) {
        map.set(title, title);
      }
    }
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b, 'vi'));
  }, [records]);

  const studentOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of records) {
      if (!map.has(r.studentUid)) {
        map.set(r.studentUid, r.studentName || 'Học sinh');
      }
    }
    return Array.from(map.entries())
      .map(([uid, name]) => ({ uid, name }))
      .sort((a, b) => a.name.localeCompare(b.name, 'vi'));
  }, [records]);

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return records.filter((rec) => {
      if (sourceFilter !== 'all' && rec.source !== sourceFilter) return false;
      if (examFilter !== 'all' && rec.examTitle.trim() !== examFilter) return false;
      if (studentFilter !== 'all' && rec.studentUid !== studentFilter) return false;
      if (onlyWithWrong && rec.wrongDetails.length === 0) return false;
      if (q) {
        const matchHeader =
          rec.studentName.toLowerCase().includes(q) ||
          rec.examTitle.toLowerCase().includes(q) ||
          (rec.className || '').toLowerCase().includes(q);
        const matchStem = rec.wrongDetails.some((wd) => wd.stem.toLowerCase().includes(q));
        if (!matchHeader && !matchStem) return false;
      }
      return true;
    });
  }, [records, sourceFilter, examFilter, studentFilter, onlyWithWrong, searchQuery]);

  const selectedRecord = useMemo(() => {
    return (
      filteredRecords.find((r) => r.id === selectedRecordId) ||
      filteredRecords[0] ||
      null
    );
  }, [filteredRecords, selectedRecordId]);

  const stats = useMemo(() => {
    const totalAttempts = filteredRecords.length;
    const uniqueStudents = new Set(filteredRecords.map((r) => r.studentUid)).size;
    const totalWrongItems = filteredRecords.reduce(
      (acc, r) => acc + r.wrongDetails.length,
      0,
    );
    const withDetailedLogs = filteredRecords.filter(
      (r) => r.hasDetailedAnswers || r.wrongDetails.length > 0,
    ).length;
    return {
      totalAttempts,
      uniqueStudents: uniqueStudents || studentCount,
      totalWrongItems,
      withDetailedLogs,
    };
  }, [filteredRecords, studentCount]);

  // Aggregate weak questions across students for "Thống kê câu hay sai"
  const aggregatedQuestions = useMemo(() => {
    interface AggregatedEntry {
      key: string;
      examTitle: string;
      subject: string;
      detail: AdminWrongQuestionDetail;
      missCount: number;
      misses: Array<{
        recordId: string;
        studentUid: string;
        studentName: string;
        sourceLabel: string;
        studentAnswerSummary: string;
        earnedPoints: number;
        maxPoints: number;
        dateLabel: string;
      }>;
    }

    const map = new Map<string, AggregatedEntry>();
    for (const rec of filteredRecords) {
      const sourceLabel =
        rec.source === 'classroom'
          ? rec.className || 'Lớp học'
          : 'Kho đề tự luyện';
      for (const wd of rec.wrongDetails) {
        const key = `${rec.examTitle.trim().toLowerCase()}__q${wd.order}`;
        const existing = map.get(key);
        const missEntry = {
          recordId: rec.id,
          studentUid: rec.studentUid,
          studentName: rec.studentName,
          sourceLabel,
          studentAnswerSummary: wd.studentAnswerSummary,
          earnedPoints: wd.earnedPoints,
          maxPoints: wd.maxPoints,
          dateLabel: formatDateTime(rec.createdAt),
        };
        if (existing) {
          existing.missCount += 1;
          existing.misses.push(missEntry);
          if (!existing.detail.explanation && wd.explanation) {
            existing.detail = wd;
          }
        } else {
          map.set(key, {
            key,
            examTitle: rec.examTitle,
            subject: rec.subject,
            detail: wd,
            missCount: 1,
            misses: [missEntry],
          });
        }
      }
    }

    return Array.from(map.values()).sort(
      (a, b) => b.missCount - a.missCount || a.detail.order - b.detail.order,
    );
  }, [filteredRecords]);

  const selectedRecordQuestions = useMemo(() => {
    if (!selectedRecord) return [];
    let questions: ExamQuestion[] = [];
    if (selectedRecord.source === 'classroom' && selectedRecord.classId && selectedRecord.assignmentId) {
      questions =
        questionsCache[`asg:${selectedRecord.classId}:${selectedRecord.assignmentId}`] || [];
    }
    if (questions.length === 0 && selectedRecord.sourceExamId) {
      questions = questionsCache[`exam:${selectedRecord.sourceExamId}`] || [];
    }
    if (questions.length === 0) {
      questions = questionsCache[`exam:${selectedRecord.examId}`] || [];
    }
    if (questions.length === 0) {
      const norm = (s: string) =>
        s.trim().replace(/\s+/g, ' ').replace(/\s*-\s*/g, '-').toLowerCase();
      const target = norm(selectedRecord.examTitle);
      const matched = exams.find((e) => norm(e.title) === target);
      if (matched) {
        questions = questionsCache[`exam:${matched.id}`] || [];
      }
    }
    return questions;
  }, [selectedRecord, questionsCache, exams]);

  useEffect(() => {
    setManualWrongIds([]);
  }, [selectedRecord?.id]);

  // Build full questions + grading when user switches selectedRecord detail tab to 'all'
  const fullQuestionInspection = useMemo(() => {
    if (!selectedRecord || !selectedRecord.rawAnswersSummary) return null;
    let parsedAnswers: StudentAnswersMap | null = null;
    try {
      const p = JSON.parse(selectedRecord.rawAnswersSummary) as StudentAnswersMap;
      if (p && typeof p === 'object') parsedAnswers = p;
    } catch {
      return null;
    }
    if (!parsedAnswers || selectedRecordQuestions.length === 0) return null;

    const normalizedAnswers: StudentAnswersMap = { ...parsedAnswers };
    for (const q of selectedRecordQuestions) {
      if (!normalizedAnswers[q.id] && parsedAnswers[`q_${q.order}`]) {
        normalizedAnswers[q.id] = parsedAnswers[`q_${q.order}`];
      }
    }

    const grading = gradeExam(
      selectedRecordQuestions,
      normalizedAnswers,
      resolveExamFormat(undefined, selectedRecordQuestions),
    );
    return { questions: selectedRecordQuestions, normalizedAnswers, grading };
  }, [selectedRecord, selectedRecordQuestions]);

  const handleToggleManualWrongId = (qId: string) => {
    setManualWrongIds((prev) =>
      prev.includes(qId) ? prev.filter((id) => id !== qId) : [...prev, qId],
    );
  };

  const handleSaveManualWrongForRecord = async () => {
    if (!selectedRecord || selectedRecordQuestions.length === 0) return;
    setSavingManualMistakes(true);
    try {
      await saveAdminStudentMistakesForSubmission({
        adminUser: user,
        studentUid: selectedRecord.studentUid,
        examId: selectedRecord.assignmentId || selectedRecord.examId,
        sourceExamId: selectedRecord.sourceExamId,
        examTitle: selectedRecord.examTitle,
        subject: selectedRecord.subject,
        questions: selectedRecordQuestions,
        selectedWrongIds: manualWrongIds,
      });
      onNotify(
        `Đã lưu ${manualWrongIds.length} câu sai cho học sinh ${selectedRecord.studentName}.`,
      );
      await loadOverview();
    } catch (err) {
      onNotify(formatFirestoreUiError(err, 'Không thể lưu câu sai cho học sinh.'));
    } finally {
      setSavingManualMistakes(false);
    }
  };

  const toggleExplanation = (key: string) => {
    setExpandedExplanations((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="text-xs font-semibold text-blue-700">
            Quản trị &amp; Phân tích kết quả học sinh
          </div>
          <h2 className="text-2xl font-display font-bold text-slate-900">
            Chi tiết câu sai của học sinh
          </h2>
          <p className="text-sm text-slate-600 max-w-2xl leading-relaxed">
            Xem từng câu làm sai hoặc chưa trọn điểm của mọi học sinh sau khi nộp bài (cả Lớp học và Kho đề tự luyện), kèm đối chiếu đáp án học sinh đã chọn và lời giải chi tiết.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            disabled={loading || syncingPast}
            onClick={() => void loadOverview()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-xs sm:text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 transition-colors"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            Tải lại
          </button>

          <button
            type="button"
            disabled={loading || syncingPast || records.length === 0}
            onClick={handleBackfillPast}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-700 text-white text-xs sm:text-sm font-semibold hover:bg-blue-800 disabled:opacity-50 transition-colors"
            title="Quét toàn bộ bài làm cũ, chấm lại theo đáp án hiện tại và bổ sung đầy đủ câu sai quá khứ"
          >
            <History className={`w-4 h-4 ${syncingPast ? 'animate-spin' : ''}`} />
            {syncingPast ? 'Đang cập nhật quá khứ...' : 'Cập nhật & Đồng bộ quá khứ'}
          </button>
        </div>
      </section>

      {lastBackfillInfo && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3 text-xs sm:text-sm text-emerald-950 flex flex-wrap items-center justify-between gap-2">
          <span>
            Đã đồng bộ <strong>{lastBackfillInfo.scannedRecords}</strong> bài làm quá khứ:{' '}
            <strong>{lastBackfillInfo.regradedRecords}</strong> bài được cập nhật điểm,{' '}
            <strong>{lastBackfillInfo.createdWrongQuestions}</strong> câu sai được bổ sung mới,{' '}
            <strong>{lastBackfillInfo.updatedWrongQuestions}</strong> câu sai cũ được làm mới đáp án HS.
          </span>
          <button
            type="button"
            onClick={() => setLastBackfillInfo(null)}
            className="text-xs font-semibold text-emerald-800 hover:underline"
          >
            Ẩn
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-sm text-red-800 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* KPI Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Tổng lượt làm bài</div>
          <div className="text-2xl font-display font-bold text-slate-900 tabular-nums mt-1">
            {stats.totalAttempts}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Học sinh tham gia</div>
          <div className="text-2xl font-display font-bold text-slate-900 tabular-nums mt-1">
            {stats.uniqueStudents}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Tổng lượt câu làm sai</div>
          <div className="text-2xl font-display font-bold text-red-600 tabular-nums mt-1">
            {stats.totalWrongItems}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Bài có chi tiết từng câu</div>
          <div className="text-2xl font-display font-bold text-blue-700 tabular-nums mt-1">
            {stats.withDetailedLogs}
            <span className="text-xs font-normal text-slate-500 ml-1">
              /{stats.totalAttempts}
            </span>
          </div>
        </div>
      </section>

      {/* Filters & Mode Switch */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start">
            <button
              type="button"
              onClick={() => setViewMode('by_attempt')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                viewMode === 'by_attempt'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              Theo bài làm học sinh
            </button>
            <button
              type="button"
              onClick={() => setViewMode('by_question')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                viewMode === 'by_question'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5" />
              Thống kê câu hay sai ({aggregatedQuestions.length})
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value as SourceFilter)}
              className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700"
            >
              <option value="all">Tất cả nguồn bài</option>
              <option value="classroom">Trong lớp học</option>
              <option value="library">Kho đề tự luyện</option>
            </select>

            <select
              value={examFilter}
              onChange={(e) => setExamFilter(e.target.value)}
              className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 max-w-[230px]"
            >
              <option value="all">Tất cả đề thi ({examOptions.length})</option>
              {examOptions.map((title) => (
                <option key={title} value={title}>
                  {title}
                </option>
              ))}
            </select>

            <select
              value={studentFilter}
              onChange={(e) => setStudentFilter(e.target.value)}
              className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 max-w-[200px]"
            >
              <option value="all">Tất cả học sinh ({studentOptions.length})</option>
              {studentOptions.map((st) => (
                <option key={st.uid} value={st.uid}>
                  {st.name}
                </option>
              ))}
            </select>

            <label className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-lg border border-slate-200 bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={onlyWithWrong}
                onChange={(e) => setOnlyWithWrong(e.target.checked)}
                className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
              />
              Chỉ bài có câu sai
            </label>
          </div>
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Tìm theo tên học sinh, tên đề thi, lớp học hoặc nội dung câu hỏi..."
            className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>
      </section>

      {loading ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center text-sm text-slate-500">
          Đang tổng hợp dữ liệu bài nộp lớp học, lịch sử tự luyện và sổ câu sai quá khứ...
        </div>
      ) : filteredRecords.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center space-y-2.5">
          <BookOpen className="w-8 h-8 text-slate-400 mx-auto" />
          <div className="text-base font-display font-bold text-slate-900">
            Chưa có dữ liệu bài làm phù hợp bộ lọc
          </div>
          <p className="text-sm text-slate-500 max-w-md mx-auto">
            Thử nới lỏng bộ lọc đề thi hoặc học sinh, hoặc chờ học sinh hoàn thành một đề thi trên hệ thống.
          </p>
        </div>
      ) : viewMode === 'by_attempt' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left Column: Attempts List */}
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between text-xs font-semibold text-slate-700">
              <span>Danh sách bài làm ({filteredRecords.length})</span>
              <span className="text-slate-500 font-normal">Bấm để xem câu sai</span>
            </div>

            <div className="divide-y divide-slate-100 max-h-[72vh] overflow-y-auto">
              {filteredRecords.map((rec) => {
                const recKey = `${rec.recordKind}_${rec.id}`;
                const isSelected = selectedRecord?.id === rec.id;
                const wrongCount = rec.wrongDetails.length;
                const isLegacySynth = rec.id.startsWith('legacy_');
                const isConfirming = confirmDeleteRecordKey === recKey;
                const isDeleting = deletingRecordKey === recKey;
                return (
                  <div
                    key={recKey}
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      setSelectedRecordId(rec.id);
                      setDetailFilter('wrong');
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedRecordId(rec.id);
                        setDetailFilter('wrong');
                      }
                    }}
                    className={`w-full text-left p-4 transition-colors space-y-1.5 cursor-pointer ${
                      isSelected
                        ? 'bg-blue-50/80 border-l-4 border-l-blue-700'
                        : 'hover:bg-slate-50/80 border-l-4 border-l-transparent'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="font-display font-bold text-sm text-slate-900 truncate">
                          {rec.studentName}
                        </div>
                        <div className="text-xs font-medium text-slate-700 truncate mt-0.5">
                          {rec.examTitle}
                        </div>
                      </div>

                      <div className="flex items-start gap-1.5 shrink-0">
                        {!isLegacySynth && (
                          <div className="text-right">
                            <div className="font-mono-code text-sm font-bold text-blue-700 tabular-nums">
                              {rec.score}/{rec.maxScore}
                            </div>
                          </div>
                        )}

                        {isConfirming ? (
                          <div
                            className="inline-flex items-center gap-1"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              disabled={isDeleting}
                              onClick={() => void handleDeleteRecord(rec)}
                              className="px-2 py-0.5 rounded bg-red-600 text-white text-[11px] font-semibold hover:bg-red-700 disabled:opacity-50"
                            >
                              {isDeleting ? '...' : 'Xóa'}
                            </button>
                            <button
                              type="button"
                              disabled={isDeleting}
                              onClick={() => setConfirmDeleteRecordKey(null)}
                              className="px-2 py-0.5 rounded border border-slate-300 bg-white text-slate-600 text-[11px] hover:bg-slate-100"
                            >
                              Hủy
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setConfirmDeleteRecordKey(recKey);
                            }}
                            className="p-1 rounded text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors"
                            title="Xóa bài làm này"
                            aria-label={`Xóa bài làm ${rec.examTitle} của ${rec.studentName}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                      <div className="flex items-center gap-1.5 truncate">
                        <span className="font-semibold text-slate-700">
                          {rec.source === 'classroom'
                            ? rec.className || 'Lớp học'
                            : 'Kho đề tự luyện'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">{formatDateTime(rec.createdAt)}</span>
                      </div>

                      {rec.missingQuestionsReason === 'no_answers_summary' ? (
                        <span className="text-amber-700 font-medium shrink-0">
                          Bản ghi cũ (chỉ có điểm)
                        </span>
                      ) : rec.missingQuestionsReason === 'exam_not_found' ? (
                        <span className="text-slate-500 shrink-0">Không tìm thấy đề</span>
                      ) : wrongCount > 0 ? (
                        <span className="font-semibold text-red-600 tabular-nums shrink-0">
                          {wrongCount} câu sai
                        </span>
                      ) : (
                        <span className="font-semibold text-emerald-700 shrink-0">
                          Đúng hết
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right Column: Detailed Question Inspector */}
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
            {!selectedRecord ? (
              <div className="p-10 text-center text-sm text-slate-500">
                Chọn một bài làm ở danh sách bên trái để xem chi tiết câu sai.
              </div>
            ) : (
              <div>
                <div className="p-5 border-b border-slate-200 bg-slate-50 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="text-xs font-semibold text-blue-700">
                        {selectedRecord.source === 'classroom'
                          ? `Lớp học: ${selectedRecord.className || '—'}`
                          : 'Kho đề tự luyện'}
                      </div>
                      <h3 className="text-lg font-display font-bold text-slate-900">
                        {selectedRecord.studentName} · {selectedRecord.examTitle}
                      </h3>
                    </div>

                    <div className="flex items-start gap-3 shrink-0">
                      {!selectedRecord.id.startsWith('legacy_') && (
                        <div className="text-right">
                          <div className="text-xs text-slate-500">Tổng điểm</div>
                          <div className="text-xl font-display font-bold text-blue-700 tabular-nums">
                            {selectedRecord.score}/{selectedRecord.maxScore} đ
                          </div>
                        </div>
                      )}

                      {(() => {
                        const selKey = `${selectedRecord.recordKind}_${selectedRecord.id}`;
                        const isConfirmingSel = confirmDeleteRecordKey === selKey;
                        const isDeletingSel = deletingRecordKey === selKey;
                        return isConfirmingSel ? (
                          <div className="inline-flex items-center gap-1.5 pt-1">
                            <button
                              type="button"
                              disabled={isDeletingSel}
                              onClick={() => void handleDeleteRecord(selectedRecord)}
                              className="px-2.5 py-1.5 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-700 disabled:opacity-50"
                            >
                              {isDeletingSel ? 'Đang xóa...' : 'Xác nhận xóa'}
                            </button>
                            <button
                              type="button"
                              disabled={isDeletingSel}
                              onClick={() => setConfirmDeleteRecordKey(null)}
                              className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 text-xs font-medium hover:bg-slate-100"
                            >
                              Hủy
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteRecordKey(selKey)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-600 hover:border-red-200 hover:bg-red-50 hover:text-red-700 transition-colors mt-1"
                            title="Xóa bài làm này"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Xóa</span>
                          </button>
                        );
                      })()}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 tabular-nums">
                    {!selectedRecord.id.startsWith('legacy_') && (
                      <>
                        <span>P.I: {selectedRecord.part1Score}đ</span>
                        <span aria-hidden="true">·</span>
                        <span>P.II: {selectedRecord.part2Score}đ</span>
                        <span aria-hidden="true">·</span>
                        <span>P.III: {selectedRecord.part3Score}đ</span>
                        <span aria-hidden="true">·</span>
                        <span>
                          Đúng trọn vẹn: {selectedRecord.correctCount}/
                          {selectedRecord.totalCount}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          {formatDuration(selectedRecord.durationSeconds)}
                        </span>
                        <span aria-hidden="true">·</span>
                      </>
                    )}
                    <span>{formatDateTime(selectedRecord.createdAt)}</span>
                  </div>

                  {fullQuestionInspection && (
                    <div className="pt-1">
                      <div className="inline-flex items-center gap-1 p-1 bg-white border border-slate-200 rounded-lg">
                        <button
                          type="button"
                          onClick={() => setDetailFilter('wrong')}
                          className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors ${
                            detailFilter === 'wrong'
                              ? 'bg-red-50 text-red-700'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          Chỉ câu sai / chưa trọn điểm ({selectedRecord.wrongDetails.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => setDetailFilter('all')}
                          className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors ${
                            detailFilter === 'all'
                              ? 'bg-blue-50 text-blue-700'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          Tất cả câu ({fullQuestionInspection.questions.length})
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                <div className="p-5 space-y-4 max-h-[68vh] overflow-y-auto">
                  {detailFilter === 'wrong' ? (
                    selectedRecord.wrongDetails.length === 0 ? (
                      selectedRecord.missingQuestionsReason === 'no_answers_summary' ? (
                        selectedRecordQuestions.length > 0 ? (
                          <div className="space-y-4">
                            <div className="p-4 rounded-xl border border-amber-200 bg-amber-50 text-xs sm:text-sm text-amber-950 space-y-2">
                              <div className="font-semibold flex items-center gap-2">
                                <FileWarning className="w-4 h-4 shrink-0" />
                                Bài làm cũ chỉ lưu bảng điểm tổng hợp ({selectedRecord.correctCount}/{selectedRecord.totalCount} câu đúng)
                              </div>
                              <p className="text-xs leading-relaxed">
                                Trước đây hệ thống chưa ghi lựa chọn A/B/C/D cho lần nộp này. Thầy/cô có thể đánh dấu nhanh các câu học sinh làm sai ở danh sách đề bên dưới để lưu lại vĩnh viễn.
                              </p>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5">
                              <span className="text-xs font-semibold text-slate-700">
                                Đã chọn:{' '}
                                <strong className="text-red-700 tabular-nums">
                                  {manualWrongIds.length}
                                </strong>{' '}
                                câu sai
                              </span>
                              <button
                                type="button"
                                disabled={savingManualMistakes || manualWrongIds.length === 0}
                                onClick={handleSaveManualWrongForRecord}
                                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-700 disabled:opacity-50"
                              >
                                <Check className="w-3.5 h-3.5" />
                                {savingManualMistakes
                                  ? 'Đang lưu...'
                                  : `Lưu ${manualWrongIds.length} câu sai cho học sinh`}
                              </button>
                            </div>

                            <div className="space-y-3">
                              {selectedRecordQuestions
                                .filter((q) => q.type !== 'essay' && q.part !== 'TL')
                                .map((q) => {
                                  const isMarked = manualWrongIds.includes(q.id);
                                  return (
                                    <div
                                      key={q.id}
                                      className={`p-4 rounded-xl border space-y-2.5 ${
                                        isMarked
                                          ? 'border-red-300 bg-red-50/30'
                                          : 'border-slate-200 bg-white'
                                      }`}
                                    >
                                      <div className="flex items-center justify-between gap-2">
                                        <span className="font-display font-bold text-sm text-slate-900">
                                          Câu {q.order} (Phần {q.part})
                                        </span>
                                        <button
                                          type="button"
                                          onClick={() => handleToggleManualWrongId(q.id)}
                                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold border transition-colors ${
                                            isMarked
                                              ? 'bg-red-600 border-red-600 text-white'
                                              : 'bg-white border-slate-300 text-slate-700 hover:border-red-400 hover:text-red-700'
                                          }`}
                                        >
                                          <XCircle className="w-3.5 h-3.5" />
                                          {isMarked ? 'Đã đánh dấu sai' : 'Đánh dấu làm sai'}
                                        </button>
                                      </div>
                                      <div className="text-sm text-slate-900 leading-relaxed">
                                        <MathText text={q.stem} />
                                      </div>
                                    </div>
                                  );
                                })}
                            </div>
                          </div>
                        ) : (
                          <div className="p-5 rounded-xl border border-amber-200 bg-amber-50 text-sm text-amber-900 space-y-1.5">
                            <div className="font-semibold flex items-center gap-2">
                              <FileWarning className="w-4 h-4" />
                              Bài làm cũ chỉ lưu bảng điểm tổng hợp
                            </div>
                            <p className="text-xs leading-relaxed">
                              Lần thi này được nộp trước thời điểm hệ thống lưu đáp án từng câu của học sinh và không tìm thấy bộ câu hỏi gốc của đề. Các bài làm mới và các bài đã lưu đáp án chi tiết đều xem được đầy đủ từng câu.
                            </p>
                          </div>
                        )
                      ) : selectedRecord.missingQuestionsReason === 'exam_not_found' ? (
                        <div className="p-5 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-700">
                          Không tìm thấy danh sách câu hỏi gốc của đề thi này (có thể đề thi đã bị xóa khỏi Kho đề).
                        </div>
                      ) : (
                        <div className="p-8 rounded-xl border border-emerald-200 bg-emerald-50/50 text-center space-y-2">
                          <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto" />
                          <div className="font-display font-bold text-slate-900">
                            Học sinh không sai câu trắc nghiệm nào trong bài này!
                          </div>
                          <p className="text-xs text-slate-600">
                            Toàn bộ các câu trắc nghiệm chấm tự động đều đạt điểm tối đa.
                          </p>
                        </div>
                      )
                    ) : (
                      selectedRecord.wrongDetails.map((wd) => {
                        const expKey = `${selectedRecord.id}_${wd.questionId}`;
                        const showExp = expandedExplanations.has(expKey);
                        return (
                          <WrongDetailCard
                            key={expKey}
                            detail={wd}
                            showExplanation={showExp}
                            onToggleExplanation={() => toggleExplanation(expKey)}
                          />
                        );
                      })
                    )
                  ) : fullQuestionInspection ? (
                    fullQuestionInspection.questions.map((q) => {
                      const res = fullQuestionInspection.grading.perQuestion[q.id];
                      const ans = fullQuestionInspection.normalizedAnswers[q.id];
                      const isEssay = q.type === 'essay' || q.part === 'TL';
                      const isCorrect = Boolean(res?.isCorrect);
                      const earned = res?.earnedPoints ?? 0;
                      const maxPts = res?.maxPoints ?? q.points ?? 0;
                      const expKey = `${selectedRecord.id}_full_${q.id}`;
                      const showExp = expandedExplanations.has(expKey);

                      return (
                        <div
                          key={q.id}
                          className={`p-4 rounded-xl border space-y-3 ${
                            isEssay
                              ? 'border-blue-200 bg-blue-50/20'
                              : isCorrect
                                ? 'border-emerald-200 bg-emerald-50/25'
                                : earned > 0
                                  ? 'border-amber-200 bg-amber-50/30'
                                  : 'border-red-200 bg-red-50/25'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
                            <div className="text-xs font-semibold text-slate-700">
                              <span className="text-sm font-display font-bold text-slate-900 mr-2">
                                Câu {q.order}
                              </span>
                              <span>
                                {q.part === 'TL' ? 'Tự luận' : `Phần ${q.part}`}
                              </span>
                              {q.topic && (
                                <>
                                  <span className="mx-1.5" aria-hidden="true">·</span>
                                  <span className="text-slate-500 font-normal">{q.topic}</span>
                                </>
                              )}
                            </div>

                            <span
                              className={`inline-flex items-center gap-1 text-xs font-semibold tabular-nums ${
                                isEssay
                                  ? 'text-blue-700'
                                  : isCorrect
                                    ? 'text-emerald-700'
                                    : earned > 0
                                      ? 'text-amber-700'
                                      : 'text-red-700'
                              }`}
                            >
                              {isCorrect ? (
                                <CheckCircle2 className="w-3.5 h-3.5" />
                              ) : (
                                <XCircle className="w-3.5 h-3.5" />
                              )}
                              {isEssay
                                ? `Tự luận (${maxPts} đ)`
                                : `${isCorrect ? 'Đúng' : earned > 0 ? 'Đúng một phần' : 'Sai / Bỏ trống'} (+${earned}/${maxPts} đ)`}
                            </span>
                          </div>

                          <div className="text-sm text-slate-900 leading-relaxed">
                            <MathText text={q.stem} />
                          </div>

                          {getQuestionImages(q).length > 0 && (
                            <div className="flex flex-col gap-2">
                              {getQuestionImages(q).map((imgSrc, imgIdx) => (
                                <img
                                  key={`${q.id}_mq_${imgIdx}`}
                                  src={imgSrc}
                                  alt={`Hình câu ${q.order} (${imgIdx + 1})`}
                                  referrerPolicy="no-referrer"
                                  className="max-h-52 w-auto rounded-lg border border-slate-200 object-contain"
                                />
                              ))}
                            </div>
                          )}

                          <QuestionChoiceBreakdown
                            type={q.type}
                            options={q.options || []}
                            correctOption={q.correctOption}
                            statements={q.statements || []}
                            shortAnswer={q.shortAnswer}
                            studentAnswerObj={ans}
                            fallbackStudentSummary=""
                            fallbackCorrectSummary=""
                          />

                          {(q.explanation?.trim() || getExplanationImages(q).length > 0) && (
                            <div className="pt-1">
                              <button
                                type="button"
                                onClick={() => toggleExplanation(expKey)}
                                className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 hover:underline"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                {showExp ? 'Ẩn lời giải chi tiết' : 'Xem lời giải chi tiết'}
                              </button>
                              {showExp && (
                                <div className="mt-2 p-3 rounded-lg bg-blue-50/50 border border-blue-200 space-y-2 text-xs sm:text-sm text-slate-800">
                                  {q.explanation?.trim() && <MathText text={q.explanation} />}
                                  {getExplanationImages(q).length > 0 && (
                                    <div className="flex flex-col gap-2">
                                      {getExplanationImages(q).map((imgSrc, imgIdx) => (
                                        <img
                                          key={`${q.id}_mexp_${imgIdx}`}
                                          src={imgSrc}
                                          alt={`Lời giải câu ${q.order} (${imgIdx + 1})`}
                                          referrerPolicy="no-referrer"
                                          className="max-h-56 w-auto rounded border border-slate-200 object-contain"
                                        />
                                      ))}
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })
                  ) : null}
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        /* Mode 2: Aggregated weak questions across students */
        <div className="space-y-4">
          {aggregatedQuestions.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
              Không có dữ liệu câu sai nào trong bộ lọc hiện tại.
            </div>
          ) : (
            aggregatedQuestions.map((agg) => {
              const expKey = `agg_${agg.key}`;
              const showExp = expandedExplanations.has(expKey);
              return (
                <article
                  key={agg.key}
                  className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        <span className="font-semibold text-blue-700">{agg.subject}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-medium text-slate-800 truncate max-w-[360px]">
                          {agg.examTitle}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          Câu {agg.detail.order} (Phần {agg.detail.part})
                        </span>
                      </div>
                    </div>

                    <div className="text-xs font-bold text-red-700 bg-red-50 border border-red-200 px-3 py-1 rounded-lg tabular-nums shrink-0">
                      {agg.missCount} lượt học sinh làm sai
                    </div>
                  </div>

                  <div className="text-sm text-slate-900 leading-relaxed">
                    <MathText text={agg.detail.stem} />
                  </div>

                  {getQuestionImages(agg.detail).length > 0 && (
                    <div className="flex flex-col gap-2">
                      {getQuestionImages(agg.detail).map((imgSrc, imgIdx) => (
                        <img
                          key={`${agg.detail.questionId}_aggq_${imgIdx}`}
                          src={imgSrc}
                          alt={`Hình câu ${agg.detail.order} (${imgIdx + 1})`}
                          referrerPolicy="no-referrer"
                          className="max-h-52 w-auto rounded-lg border border-slate-200 object-contain"
                        />
                      ))}
                    </div>
                  )}

                  <div className="p-3 rounded-lg bg-emerald-50/70 border border-emerald-200 text-xs sm:text-sm text-emerald-950">
                    <strong>Đáp án chuẩn:</strong>{' '}
                    <span className="font-mono-code font-bold">
                      {agg.detail.correctAnswerSummary}
                    </span>
                  </div>

                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-slate-700">
                      Chi tiết học sinh làm sai câu này:
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                      {agg.misses.map((m, idx) => (
                        <div
                          key={`${m.recordId}_${idx}`}
                          className="p-2.5 rounded-lg border border-red-100 bg-red-50/40 text-xs flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-900 truncate">
                              {m.studentName}
                            </div>
                            <div className="text-[11px] text-slate-500 truncate">
                              {m.sourceLabel} · {m.dateLabel}
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="font-mono-code font-semibold text-red-700">
                              {m.studentAnswerSummary}
                            </div>
                            <div className="text-[11px] text-slate-500 tabular-nums">
                              +{m.earnedPoints}/{m.maxPoints} đ
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {(agg.detail.explanation?.trim() ||
                    getExplanationImages(agg.detail).length > 0) && (
                    <div>
                      <button
                        type="button"
                        onClick={() => toggleExplanation(expKey)}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 hover:underline"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        {showExp ? 'Ẩn lời giải chi tiết' : 'Xem lời giải chi tiết'}
                      </button>
                      {showExp && (
                        <div className="mt-2 p-3 rounded-lg bg-blue-50/50 border border-blue-200 space-y-2 text-xs sm:text-sm text-slate-800">
                          {agg.detail.explanation?.trim() && (
                            <MathText text={agg.detail.explanation} />
                          )}
                          {getExplanationImages(agg.detail).length > 0 && (
                            <div className="flex flex-col gap-2">
                              {getExplanationImages(agg.detail).map((imgSrc, imgIdx) => (
                                <img
                                  key={`${agg.detail.questionId}_aggexp_${imgIdx}`}
                                  src={imgSrc}
                                  alt={`Lời giải câu ${agg.detail.order} (${imgIdx + 1})`}
                                  referrerPolicy="no-referrer"
                                  className="max-h-56 w-auto rounded border border-slate-200 object-contain"
                                />
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </article>
              );
            })
          )}
        </div>
      )}
    </div>
  );
};

interface WrongDetailCardProps {
  detail: AdminWrongQuestionDetail;
  showExplanation: boolean;
  onToggleExplanation: () => void;
}

const WrongDetailCard: React.FC<WrongDetailCardProps> = ({
  detail,
  showExplanation,
  onToggleExplanation,
}) => {
  return (
    <div
      className={`p-4 sm:p-5 rounded-xl border space-y-3 ${
        detail.isPartial
          ? 'border-amber-200 bg-amber-50/30'
          : 'border-red-200 bg-red-50/25'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200/70">
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
          <span className="font-display font-bold text-sm text-slate-900">
            Câu {detail.order}
          </span>
          <span aria-hidden="true">·</span>
          <span>{detail.part === 'TL' ? 'Tự luận' : `Phần ${detail.part}`}</span>
          {detail.topic && (
            <>
              <span aria-hidden="true">·</span>
              <span>{detail.topic}</span>
            </>
          )}
          {detail.fromLegacyBank && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-amber-700 font-medium">Từ Sổ câu sai cũ</span>
            </>
          )}
        </div>

        <span
          className={`inline-flex items-center gap-1 text-xs font-semibold tabular-nums ${
            detail.isPartial ? 'text-amber-700' : 'text-red-700'
          }`}
        >
          <XCircle className="w-3.5 h-3.5" />
          {detail.isPartial ? 'Đúng một phần' : 'Sai / Bỏ trống'} (+
          {detail.earnedPoints}/{detail.maxPoints} đ)
        </span>
      </div>

      <div className="text-sm text-slate-900 leading-relaxed">
        <MathText text={detail.stem} />
      </div>

      {getQuestionImages(detail).length > 0 && (
        <div className="flex flex-col gap-2">
          {getQuestionImages(detail).map((imgSrc, imgIdx) => (
            <img
              key={`${detail.questionId}_detq_${imgIdx}`}
              src={imgSrc}
              alt={`Hình câu ${detail.order} (${imgIdx + 1})`}
              referrerPolicy="no-referrer"
              className="max-h-56 w-auto rounded-lg border border-slate-200 bg-white object-contain"
            />
          ))}
        </div>
      )}

      <QuestionChoiceBreakdown
        type={detail.type}
        options={detail.options}
        correctOption={detail.correctOption}
        statements={detail.statements}
        shortAnswer={detail.shortAnswer}
        studentAnswerObj={detail.studentAnswerObj}
        fallbackStudentSummary={detail.studentAnswerSummary}
        fallbackCorrectSummary={detail.correctAnswerSummary}
      />

      {(detail.explanation?.trim() || getExplanationImages(detail).length > 0) && (
        <div className="pt-1">
          <button
            type="button"
            onClick={onToggleExplanation}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 hover:underline"
          >
            <Eye className="w-3.5 h-3.5" />
            {showExplanation ? 'Ẩn lời giải chi tiết' : 'Xem lời giải chi tiết'}
          </button>

          {showExplanation && (
            <div className="mt-2 p-3.5 rounded-lg bg-blue-50/50 border border-blue-200 space-y-2 text-xs sm:text-sm text-slate-800">
              {detail.explanation?.trim() && <MathText text={detail.explanation} />}
              {getExplanationImages(detail).length > 0 && (
                <div className="flex flex-col gap-2">
                  {getExplanationImages(detail).map((imgSrc, imgIdx) => (
                    <img
                      key={`${detail.questionId}_detexp_${imgIdx}`}
                      src={imgSrc}
                      alt={`Lời giải câu ${detail.order} (${imgIdx + 1})`}
                      referrerPolicy="no-referrer"
                      className="max-h-56 w-auto rounded border border-slate-200 bg-white object-contain"
                    />
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

interface QuestionChoiceBreakdownProps {
  type: AdminWrongQuestionDetail['type'];
  options: AdminWrongQuestionDetail['options'];
  correctOption?: string;
  statements: AdminWrongQuestionDetail['statements'];
  shortAnswer?: string;
  studentAnswerObj?: AdminWrongQuestionDetail['studentAnswerObj'];
  fallbackStudentSummary: string;
  fallbackCorrectSummary: string;
}

const QuestionChoiceBreakdown: React.FC<QuestionChoiceBreakdownProps> = ({
  type,
  options,
  correctOption,
  statements,
  shortAnswer,
  studentAnswerObj,
  fallbackStudentSummary,
  fallbackCorrectSummary,
}) => {
  if (type === 'mcq') {
    const pickedKey = studentAnswerObj?.mcqChoice;
    return (
      <div className="space-y-2">
        {options.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {options.map((opt) => {
              const isPicked = pickedKey === opt.key;
              const isRight = correctOption === opt.key;
              let boxStyle = 'border-slate-200 bg-white text-slate-700';
              if (isRight) {
                boxStyle = 'border-emerald-500 bg-emerald-50 text-emerald-950 font-medium';
              } else if (isPicked && !isRight) {
                boxStyle = 'border-red-400 bg-red-50 text-red-900';
              }
              return (
                <div
                  key={opt.key}
                  className={`px-3 py-2 rounded-lg border text-xs sm:text-sm flex items-start gap-2 ${boxStyle}`}
                >
                  <span className="font-mono-code font-bold shrink-0">{opt.key}.</span>
                  <span className="flex-1 min-w-0 space-y-1.5">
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
                        className="max-h-32 w-auto max-w-full rounded border border-slate-200 bg-white object-contain"
                      />
                    )}
                  </span>
                  {isPicked && (
                    <span className="text-[11px] font-semibold px-1.5 py-0.5 rounded bg-red-700 text-white shrink-0">
                      HS chọn
                    </span>
                  )}
                  {isRight && (
                    <span className="text-[11px] font-semibold px-1.5 py-0.5 rounded bg-emerald-700 text-white shrink-0">
                      Đáp án
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        )}
        <div className="p-2.5 rounded-lg bg-white border border-slate-200 flex flex-wrap gap-4 text-xs">
          <span>
            Học sinh chọn:{' '}
            <strong className="font-mono-code text-red-700">
              {pickedKey || fallbackStudentSummary || '(Bỏ trống)'}
            </strong>
          </span>
          <span>
            Đáp án chuẩn:{' '}
            <strong className="font-mono-code text-emerald-700">
              {correctOption || fallbackCorrectSummary || '—'}
            </strong>
          </span>
        </div>
      </div>
    );
  }

  if (type === 'true_false') {
    const tfChoices = studentAnswerObj?.tfChoices;
    return (
      <div className="space-y-2">
        {statements.length > 0 && (
          <div className="space-y-1.5">
            {statements.map((st) => {
              const picked = tfChoices?.[st.id];
              const subCorrect =
                typeof picked === 'boolean' && picked === st.isTrue;
              return (
                <div
                  key={st.id}
                  className={`p-2.5 rounded-lg border text-xs sm:text-sm flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                    tfChoices
                      ? subCorrect
                        ? 'border-emerald-200 bg-emerald-50/70'
                        : 'border-red-200 bg-red-50/70'
                      : 'border-slate-200 bg-white'
                  }`}
                >
                  <div className="flex items-start gap-2 min-w-0">
                    <span className="font-mono-code font-bold text-slate-700 shrink-0">
                      {st.id})
                    </span>
                    <span className="text-slate-800">
                      <MathText text={st.text} />
                    </span>
                  </div>
                  <div className="flex items-center gap-3 shrink-0 text-xs tabular-nums">
                    {tfChoices && (
                      <span>
                        HS:{' '}
                        <strong
                          className={
                            subCorrect ? 'text-emerald-700' : 'text-red-700'
                          }
                        >
                          {picked === true
                            ? 'Đúng'
                            : picked === false
                              ? 'Sai'
                              : 'Bỏ trống'}
                        </strong>
                      </span>
                    )}
                    <span>
                      Đáp án:{' '}
                      <strong className="text-emerald-800">
                        {st.isTrue ? 'Đúng' : 'Sai'}
                      </strong>
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
        {!tfChoices && (
          <div className="p-2.5 rounded-lg bg-white border border-slate-200 flex flex-wrap gap-4 text-xs">
            <span>
              Học sinh làm:{' '}
              <strong className="font-mono-code text-red-700">
                {fallbackStudentSummary}
              </strong>
            </span>
            <span>
              Đáp án chuẩn:{' '}
              <strong className="font-mono-code text-emerald-700">
                {fallbackCorrectSummary}
              </strong>
            </span>
          </div>
        )}
      </div>
    );
  }

  if (type === 'short_answer') {
    const rawInput = studentAnswerObj?.shortInput;
    const isMatch =
      rawInput !== undefined &&
      normalizeShortAnswer(rawInput) === normalizeShortAnswer(shortAnswer);
    return (
      <div className="p-3 rounded-lg bg-white border border-slate-200 flex flex-wrap items-center gap-4 text-xs sm:text-sm">
        <span>
          Học sinh điền:{' '}
          <strong
            className={`font-mono-code ${
              isMatch ? 'text-emerald-700' : 'text-red-700'
            }`}
          >
            {rawInput?.trim() || fallbackStudentSummary || '(Bỏ trống)'}
          </strong>
        </span>
        <span>
          Đáp án đúng:{' '}
          <strong className="font-mono-code text-emerald-700">
            {shortAnswer || fallbackCorrectSummary || '—'}
          </strong>
        </span>
      </div>
    );
  }

  return (
    <div className="p-3 rounded-lg bg-white border border-slate-200 space-y-1 text-xs sm:text-sm">
      <div className="font-semibold text-slate-700">Bài làm tự luận:</div>
      <div className="whitespace-pre-wrap text-slate-800">
        {studentAnswerObj?.essayText?.trim() || fallbackStudentSummary || '(Bỏ trống)'}
      </div>
    </div>
  );
};
