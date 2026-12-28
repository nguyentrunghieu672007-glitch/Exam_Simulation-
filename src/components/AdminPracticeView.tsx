import React, { useMemo, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  CheckCircle2,
  Clock,
  History,
  PauseCircle,
  Play,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { Exam, ExamAttemptRecord, PausedExamSession } from '../types/exam';
import {
  formatDurationLabel,
  formatExamStructureSummary,
  getExamFormatLabel,
  getGradeLabel,
  resolveExamFormat,
} from '../utils/examParser';
import {
  type AdminSelfAssignedEntry,
  getPausedSessionKey,
} from '../utils/pausedExams';
import { ScoreProgressChart } from './ScoreProgressChart';

const normalizeExamIdKey = (id: string) =>
  id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);

interface AdminPracticeViewProps {
  exams: Exam[];
  selfAssignedEntries: AdminSelfAssignedEntry[];
  attempts: ExamAttemptRecord[];
  pausedSessions: PausedExamSession[];
  loadingExamId: string | null;
  resumingSessionId: string | null;
  onAssignExam: (exam: Exam) => void;
  onUnassignExam: (examId: string) => void;
  onStartPracticeExam: (exam: Exam) => void;
  onResumePaused: (session: PausedExamSession) => void;
  onDeletePaused: (sessionKey: string) => void;
  onDeleteAttempt: (attempt: ExamAttemptRecord) => void;
}

export const AdminPracticeView: React.FC<AdminPracticeViewProps> = ({
  exams,
  selfAssignedEntries,
  attempts,
  pausedSessions,
  loadingExamId,
  resumingSessionId,
  onAssignExam,
  onUnassignExam,
  onStartPracticeExam,
  onResumePaused,
  onDeletePaused,
  onDeleteAttempt,
}) => {
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'paused' | 'done'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [historySearch, setHistorySearch] = useState('');
  const [showChart, setShowChart] = useState(false);
  const [confirmDeleteAttemptId, setConfirmDeleteAttemptId] = useState<string | null>(null);

  const [showAssignModal, setShowAssignModal] = useState(false);
  const [modalSearch, setModalSearch] = useState('');
  const [modalSubject, setModalSubject] = useState('Tất cả');

  const assignedIdSet = useMemo(
    () => new Set(selfAssignedEntries.map((e) => e.examId)),
    [selfAssignedEntries],
  );

  // Map normalized examId -> attempts sorted newest first
  const attemptsByExamKey = useMemo(() => {
    const map = new Map<string, ExamAttemptRecord[]>();
    for (const a of attempts) {
      const key = normalizeExamIdKey(a.examId);
      const list = map.get(key) || [];
      list.push(a);
      map.set(key, list);
    }
    return map;
  }, [attempts]);

  // Helper to get matching paused session (prefer instant-check practice session, fallback to normal)
  const getPausedForExam = (exam: Exam): PausedExamSession | undefined => {
    const icKey = getPausedSessionKey(exam, true);
    const normalKey = getPausedSessionKey(exam, false);
    return (
      pausedSessions.find((s) => s.sessionKey === icKey) ||
      pausedSessions.find((s) => s.sessionKey === normalKey)
    );
  };

  const assignedItems = useMemo(() => {
    const examMap = new Map(exams.map((e) => [e.id, e]));
    return selfAssignedEntries
      .map((entry) => {
        const exam = examMap.get(entry.examId);
        if (!exam) return null;
        const paused = getPausedForExam(exam);
        const examAttempts = attemptsByExamKey.get(normalizeExamIdKey(exam.id)) || [];
        const latestAttempt = examAttempts[0] || null;
        const status: 'paused' | 'done' | 'pending' = paused
          ? 'paused'
          : latestAttempt
            ? 'done'
            : 'pending';
        return {
          exam,
          assignedAt: entry.assignedAt,
          paused,
          attempts: examAttempts,
          latestAttempt,
          status,
        };
      })
      .filter((item): item is NonNullable<typeof item> => Boolean(item));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exams, selfAssignedEntries, pausedSessions, attemptsByExamKey]);

  const otherPausedSessions = useMemo(() => {
    const coveredKeys = new Set(
      assignedItems.map((i) => i.paused?.sessionKey).filter(Boolean) as string[],
    );
    return pausedSessions.filter((s) => !coveredKeys.has(s.sessionKey));
  }, [pausedSessions, assignedItems]);

  const stats = useMemo(() => {
    const totalAssigned = assignedItems.length;
    const doneCount = assignedItems.filter((i) => i.status === 'done' || i.attempts.length > 0).length;
    const pausedCount = pausedSessions.length;
    const avgScore =
      attempts.length > 0
        ? Number(
            (
              attempts.reduce((acc, a) => acc + (a.score / (a.maxScore || 10)) * 10, 0) /
              attempts.length
            ).toFixed(2),
          )
        : 0;
    return { totalAssigned, doneCount, pausedCount, avgScore };
  }, [assignedItems, pausedSessions.length, attempts]);

  const filteredAssigned = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return assignedItems.filter((item) => {
      if (statusFilter === 'pending' && item.status !== 'pending') return false;
      if (statusFilter === 'paused' && item.status !== 'paused') return false;
      if (statusFilter === 'done' && item.attempts.length === 0) return false;
      if (q) {
        const matchTitle = item.exam.title.toLowerCase().includes(q);
        const matchSubject = item.exam.subject.toLowerCase().includes(q);
        if (!matchTitle && !matchSubject) return false;
      }
      return true;
    });
  }, [assignedItems, statusFilter, searchQuery]);

  const filteredAttempts = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    if (!q) return attempts;
    return attempts.filter(
      (a) =>
        a.examTitle.toLowerCase().includes(q) || a.subject.toLowerCase().includes(q),
    );
  }, [attempts, historySearch]);

  const modalSubjects = useMemo(() => {
    const set = new Set<string>(['Tất cả']);
    exams.forEach((e) => set.add(e.subject));
    return Array.from(set);
  }, [exams]);

  const modalFilteredExams = useMemo(() => {
    const q = modalSearch.trim().toLowerCase();
    return exams.filter((e) => {
      if (modalSubject !== 'Tất cả' && e.subject !== modalSubject) return false;
      if (q && !e.title.toLowerCase().includes(q) && !e.subject.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [exams, modalSubject, modalSearch]);

  const formatDuration = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}p ${String(s).padStart(2, '0')}s`;
  };

  const formatCountdownShort = (sec: number) => {
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    const mm = String(m).padStart(2, '0');
    const ss = String(s).padStart(2, '0');
    return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
  };

  const formatDate = (val: ExamAttemptRecord['createdAt']) => {
    if (!val) return 'Vừa xong';
    if (val instanceof Date) return val.toLocaleDateString('vi-VN');
    if (typeof val === 'object' && 'seconds' in val) {
      return new Date(val.seconds * 1000).toLocaleDateString('vi-VN');
    }
    return 'Vừa xong';
  };

  const formatPausedAt = (ts: number) => {
    if (!ts) return '';
    return new Date(ts).toLocaleString('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
      day: '2-digit',
      month: '2-digit',
    });
  };

  const progressPoints = useMemo(() => {
    return [...attempts]
      .reverse()
      .map((a) => ({
        id: a.id,
        label: a.examTitle,
        score: a.score,
        maxScore: a.maxScore || 10,
        part1Score: a.part1Score,
        part2Score: a.part2Score,
        part3Score: a.part3Score,
        dateLabel: formatDate(a.createdAt),
      }));
  }, [attempts]);

  const findExamByAttempt = (attempt: ExamAttemptRecord): Exam | undefined => {
    const key = normalizeExamIdKey(attempt.examId);
    return exams.find((e) => normalizeExamIdKey(e.id) === key);
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-2xl font-display font-bold text-slate-900">
            Luyện tập đề của Admin
          </h2>
          <p className="text-sm text-slate-600 max-w-2xl leading-relaxed">
            Tự giao đề cho bản thân để luyện với chế độ nộp và xem đáp án, lời giải chi tiết ngay từng câu. Có thể dừng lưu giữa chừng và tiếp tục làm lại bất cứ lúc nào.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowAssignModal(true)}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-blue-700 text-white text-xs sm:text-sm font-semibold hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          Giao đề cho bản thân
        </button>
      </section>

      {/* Summary KPI Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Đề đã tự giao</div>
          <div className="text-2xl font-display font-bold text-slate-900 tabular-nums mt-1">
            {stats.totalAssigned}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Đề đã làm xong</div>
          <div className="text-2xl font-display font-bold text-emerald-700 tabular-nums mt-1">
            {stats.doneCount}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Đang làm dở</div>
          <div className="text-2xl font-display font-bold text-amber-700 tabular-nums mt-1">
            {stats.pausedCount}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Điểm TB (hệ 10 · {attempts.length} lượt)</div>
          <div className="text-2xl font-display font-bold text-blue-700 tabular-nums mt-1">
            {stats.avgScore} đ
          </div>
        </div>
      </section>

      {/* Side-by-Side Workspace: Left = Self-Assigned Exams & Practice, Right = Admin History */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* LEFT COLUMN: Self-Assigned Practice Exams */}
        <section className="xl:col-span-7 space-y-4 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg overflow-x-auto max-w-full">
              {(
                [
                  { id: 'all', label: `Tất cả (${assignedItems.length})` },
                  {
                    id: 'pending',
                    label: `Chưa làm (${assignedItems.filter((i) => i.status === 'pending').length})`,
                  },
                  {
                    id: 'paused',
                    label: `Đang dở (${assignedItems.filter((i) => i.status === 'paused').length})`,
                  },
                  {
                    id: 'done',
                    label: `Đã làm (${assignedItems.filter((i) => i.attempts.length > 0).length})`,
                  },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    statusFilter === tab.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {assignedItems.length > 0 && (
              <div className="relative flex-1 min-w-[180px] sm:max-w-[240px]">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Tìm đề đã tự giao..."
                  className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            )}
          </div>

          {filteredAssigned.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3">
              <BookOpen className="w-8 h-8 text-slate-400 mx-auto" />
              <div className="text-base font-display font-bold text-slate-900">
                {assignedItems.length === 0
                  ? 'Bạn chưa tự giao đề nào'
                  : 'Không có đề phù hợp bộ lọc'}
              </div>
              <p className="text-sm text-slate-500 max-w-md mx-auto">
                {assignedItems.length === 0
                  ? 'Bấm "Giao đề cho bản thân" để chọn các đề từ Kho đề thi về luyện tập riêng, có lưu tiến độ và xem lời giải chi tiết từng câu.'
                  : 'Hãy thử đổi trạng thái lọc hoặc xóa từ khóa tìm kiếm.'}
              </p>
              {assignedItems.length === 0 && (
                <button
                  type="button"
                  onClick={() => setShowAssignModal(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 text-white text-xs sm:text-sm font-semibold hover:bg-blue-800 transition-colors"
                >
                  <Plus className="w-4 h-4" />
                  Chọn đề giao cho bản thân
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {filteredAssigned.map(({ exam, paused, latestAttempt, attempts: examAttempts }) => {
                const isDone = Boolean(latestAttempt);
                const isUnlimited =
                  !exam.durationMinutes || exam.durationMinutes <= 0;

                return (
                  <article
                    key={exam.id}
                    className={`bg-white border rounded-xl p-5 space-y-3 transition-colors ${
                      paused
                        ? 'border-amber-300'
                        : isDone
                          ? 'border-emerald-200'
                          : 'border-slate-200'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-1 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                          <span className="font-semibold text-blue-700">{exam.subject}</span>
                          <span aria-hidden="true">·</span>
                          <span>{getGradeLabel(exam.grade)}</span>
                          <span aria-hidden="true">·</span>
                          <span>{getExamFormatLabel(resolveExamFormat(exam))}</span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">{formatExamStructureSummary(exam)}</span>
                        </div>

                        <h3 className="text-base font-display font-bold text-slate-900 leading-snug">
                          {exam.title}
                        </h3>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {paused ? (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-md whitespace-nowrap">
                            <PauseCircle className="w-3.5 h-3.5" />
                            Đang làm dở
                          </span>
                        ) : isDone ? (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-md whitespace-nowrap">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Đã làm
                          </span>
                        ) : (
                          <span className="text-xs font-medium text-slate-500 bg-slate-100 px-2.5 py-1 rounded-md whitespace-nowrap">
                            Chưa làm
                          </span>
                        )}

                        <button
                          type="button"
                          onClick={() => onUnassignExam(exam.id)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors"
                          title="Gỡ đề này khỏi danh sách tự giao"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Progress / Completion Info */}
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 tabular-nums">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5 text-slate-400" />
                        {formatDurationLabel(exam.durationMinutes)}
                      </span>
                      {paused && (
                        <span className="text-amber-800 font-medium">
                          Đã làm {paused.answeredCount}/{paused.totalQuestions} câu
                          {!isUnlimited && !paused.instantCheckMode
                            ? ` · còn ${formatCountdownShort(paused.secondsLeft)}`
                            : ''}
                          {paused.pausedAt ? ` · lưu lúc ${formatPausedAt(paused.pausedAt)}` : ''}
                        </span>
                      )}
                      {latestAttempt && (
                        <span className="text-emerald-700 font-medium">
                          Đã làm {examAttempts.length} lần · Điểm gần nhất:{' '}
                          <strong className="font-mono-code">
                            {latestAttempt.score}/{latestAttempt.maxScore}
                          </strong>{' '}
                          ({formatDate(latestAttempt.createdAt)})
                        </span>
                      )}
                    </div>

                    {/* Actions */}
                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                      {paused ? (
                        <>
                          <button
                            type="button"
                            disabled={resumingSessionId === paused.sessionKey}
                            onClick={() => onResumePaused(paused)}
                            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-amber-600 text-white text-xs sm:text-sm font-semibold hover:bg-amber-700 disabled:opacity-50 transition-colors"
                          >
                            <Play className="w-3.5 h-3.5" />
                            {resumingSessionId === paused.sessionKey
                              ? 'Đang mở lại...'
                              : 'Tiếp tục làm bài'}
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeletePaused(paused.sessionKey)}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 text-xs font-medium text-slate-600 hover:text-red-600 hover:border-red-200 hover:bg-red-50 transition-colors"
                          >
                            Xóa bản lưu dở
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          disabled={loadingExamId === exam.id}
                          onClick={() => onStartPracticeExam(exam)}
                          className={`inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold disabled:opacity-50 transition-colors ${
                            isDone
                              ? 'bg-slate-900 text-white hover:bg-blue-700'
                              : 'bg-blue-700 text-white hover:bg-blue-800'
                          }`}
                        >
                          {isDone ? (
                            <RotateCcw className="w-3.5 h-3.5" />
                          ) : (
                            <Play className="w-3.5 h-3.5" />
                          )}
                          <span>
                            {loadingExamId === exam.id
                              ? 'Đang mở đề...'
                              : isDone
                                ? 'Làm lại (chữa từng câu)'
                                : 'Làm đề (chữa từng câu)'}
                          </span>
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {/* Other Paused Sessions (started from Library or Classrooms) */}
          {otherPausedSessions.length > 0 && (
            <div className="bg-amber-50/60 border border-amber-200 rounded-xl p-4 space-y-3">
              <div className="flex items-center gap-2">
                <PauseCircle className="w-4 h-4 text-amber-700 shrink-0" />
                <h3 className="text-sm font-display font-bold text-slate-900">
                  Bài làm dở khác ({otherPausedSessions.length})
                </h3>
              </div>
              <div className="space-y-2">
                {otherPausedSessions.map((session) => (
                  <div
                    key={session.sessionKey}
                    className="bg-white border border-amber-200/80 rounded-lg p-3.5 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="text-xs text-slate-500 flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-blue-700">{session.subject}</span>
                        <span aria-hidden="true">·</span>
                        <span>{session.instantCheckMode ? 'Chữa từng câu' : 'Làm bài đầy đủ'}</span>
                        {session.classId && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>Đề lớp học</span>
                          </>
                        )}
                      </div>
                      <div className="text-sm font-semibold text-slate-900 truncate">
                        {session.examTitle}
                      </div>
                      <div className="text-xs text-slate-600 tabular-nums">
                        Đã làm {session.answeredCount}/{session.totalQuestions} câu
                        {session.pausedAt ? ` · lưu lúc ${formatPausedAt(session.pausedAt)}` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={resumingSessionId === session.sessionKey}
                        onClick={() => onResumePaused(session)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-amber-600 text-white text-xs font-semibold hover:bg-amber-700 disabled:opacity-50"
                      >
                        <Play className="w-3 h-3" />
                        {resumingSessionId === session.sessionKey ? 'Đang mở...' : 'Tiếp tục'}
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeletePaused(session.sessionKey)}
                        className="p-1.5 rounded-lg border border-slate-200 text-slate-400 hover:text-red-600 hover:bg-red-50"
                        title="Xóa bản lưu dở"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* RIGHT COLUMN: Admin History Panel right beside Practice */}
        <aside className="xl:col-span-5 xl:sticky xl:top-20 bg-white border border-slate-200 rounded-xl overflow-hidden min-w-0">
          <div className="p-5 border-b border-slate-100 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <History className="w-4 h-4 text-blue-700 shrink-0" />
                <h3 className="text-base font-display font-bold text-slate-900 truncate">
                  Lịch sử làm bài của Admin
                </h3>
              </div>

              {attempts.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowChart((v) => !v)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    showChart
                      ? 'bg-blue-50 border-blue-200 text-blue-800'
                      : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <BarChart3 className="w-3 h-3" />
                  Biểu đồ
                </button>
              )}
            </div>

            {attempts.length > 0 && (
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={historySearch}
                  onChange={(e) => setHistorySearch(e.target.value)}
                  placeholder="Tìm trong lịch sử làm bài..."
                  className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50/70 text-xs text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            )}
          </div>

          {showChart && attempts.length > 0 && (
            <div className="p-4 border-b border-slate-100 bg-slate-50/50">
              <ScoreProgressChart
                title="Tiến độ điểm làm bài"
                subtitle="Quy đổi về thang 10."
                points={progressPoints}
              />
            </div>
          )}

          {filteredAttempts.length === 0 ? (
            <div className="p-8 text-center space-y-2">
              <History className="w-7 h-7 text-slate-300 mx-auto" />
              <div className="text-sm font-semibold text-slate-800">
                {attempts.length === 0
                  ? 'Chưa có lượt làm bài hoàn thành'
                  : 'Không tìm thấy bài phù hợp'}
              </div>
              <p className="text-xs text-slate-500">
                Khi bạn làm xong một đề và bấm Nộp bài, kết quả sẽ tự hiển thị ở đây (tách biệt với học sinh).
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 max-h-[62vh] overflow-y-auto">
              {filteredAttempts.map((a) => {
                const retryExam = findExamByAttempt(a);
                return (
                  <div key={a.id} className="p-4 hover:bg-slate-50/70 transition-colors space-y-2">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                          <span className="font-semibold text-blue-700">{a.subject}</span>
                          <span aria-hidden="true">·</span>
                          <span>{formatDate(a.createdAt)}</span>
                        </div>
                        <div className="text-sm font-semibold text-slate-900 line-clamp-2">
                          {a.examTitle}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="text-sm font-mono-code font-bold text-blue-700 tabular-nums">
                          {a.score}/{a.maxScore}
                        </div>
                        <div className="text-[11px] text-emerald-700 font-medium inline-flex items-center gap-0.5">
                          <CheckCircle2 className="w-3 h-3" />
                          Đã làm
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 tabular-nums">
                      <span>
                        PI: <strong className="text-slate-700 font-mono-code">{a.part1Score}</strong> · PII:{' '}
                        <strong className="text-slate-700 font-mono-code">{a.part2Score}</strong> · PIII:{' '}
                        <strong className="text-slate-700 font-mono-code">{a.part3Score}</strong> ·{' '}
                        {formatDuration(a.durationSeconds)}
                      </span>

                      <div className="flex items-center gap-1.5">
                        {retryExam && (
                          <button
                            type="button"
                            onClick={() => onStartPracticeExam(retryExam)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-200 text-slate-700 font-medium hover:bg-white transition-colors"
                          >
                            <RotateCcw className="w-2.5 h-2.5" />
                            Làm lại
                          </button>
                        )}
                        {confirmDeleteAttemptId === a.id ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                onDeleteAttempt(a);
                                setConfirmDeleteAttemptId(null);
                              }}
                              className="px-2 py-0.5 rounded bg-red-600 text-white font-semibold hover:bg-red-700"
                            >
                              Xóa
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteAttemptId(null)}
                              className="px-2 py-0.5 rounded border border-slate-200 text-slate-600 hover:bg-white"
                            >
                              Hủy
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteAttemptId(a.id)}
                            className="p-1 rounded text-slate-400 hover:text-red-600 hover:bg-red-50"
                            title="Xóa lượt làm bài này"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </aside>
      </div>

      {/* Modal: Giao đề cho bản thân */}
      {showAssignModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 p-4 flex items-center justify-center"
          onClick={() => setShowAssignModal(false)}
        >
          <div
            className="bg-white border border-slate-200 rounded-2xl w-full max-w-2xl max-h-[85vh] flex flex-col overflow-hidden shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-5 border-b border-slate-100 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-lg font-display font-bold text-slate-900">
                  Giao đề cho bản thân
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Chọn đề từ Kho đề thi để thêm vào khu vực luyện tập riêng của Admin.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAssignModal(false)}
                className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 border-b border-slate-100 flex flex-wrap items-center gap-2 bg-slate-50/70">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={modalSearch}
                  onChange={(e) => setModalSearch(e.target.value)}
                  placeholder="Tìm tên đề thi hoặc môn học..."
                  className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <select
                value={modalSubject}
                onChange={(e) => setModalSubject(e.target.value)}
                className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700"
              >
                {modalSubjects.map((sub) => (
                  <option key={sub} value={sub}>
                    {sub}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
              {modalFilteredExams.length === 0 ? (
                <div className="p-10 text-center text-sm text-slate-500">
                  Không tìm thấy đề thi phù hợp.
                </div>
              ) : (
                modalFilteredExams.map((exam) => {
                  const alreadyAssigned = assignedIdSet.has(exam.id);
                  const doneList = attemptsByExamKey.get(normalizeExamIdKey(exam.id)) || [];
                  const isDone = doneList.length > 0;
                  return (
                    <div
                      key={exam.id}
                      className="p-4 flex flex-wrap items-center justify-between gap-3 hover:bg-slate-50/70"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                          <span className="font-semibold text-blue-700">{exam.subject}</span>
                          <span aria-hidden="true">·</span>
                          <span>{getGradeLabel(exam.grade)}</span>
                          <span aria-hidden="true">·</span>
                          <span>{formatDurationLabel(exam.durationMinutes)}</span>
                          <span aria-hidden="true">·</span>
                          <span>{formatExamStructureSummary(exam)}</span>
                          {isDone && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-emerald-700 font-semibold">Đã làm</span>
                            </>
                          )}
                        </div>
                        <div className="text-sm font-semibold text-slate-900 truncate">
                          {exam.title}
                        </div>
                      </div>

                      {alreadyAssigned ? (
                        <button
                          type="button"
                          onClick={() => onUnassignExam(exam.id)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700 text-xs font-semibold hover:bg-red-50 hover:border-red-200 hover:text-red-700 transition-colors whitespace-nowrap shrink-0"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Đã giao
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onAssignExam(exam)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-700 text-white text-xs font-semibold hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Giao cho bản thân
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            <div className="p-4 border-t border-slate-100 flex justify-end bg-slate-50/70">
              <button
                type="button"
                onClick={() => setShowAssignModal(false)}
                className="px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
              >
                Xong
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
