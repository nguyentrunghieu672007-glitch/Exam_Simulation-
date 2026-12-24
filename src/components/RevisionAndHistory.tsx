import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Clock,
  Eye,
  History,
  PauseCircle,
  Play,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import type { ExamAttemptRecord, PausedExamSession, WrongQuestionRecord } from '../types/exam';
import { MathText } from './MathText';
import { ScoreProgressChart } from './ScoreProgressChart';

interface RevisionBankProps {
  items: WrongQuestionRecord[];
  onToggleMastered: (item: WrongQuestionRecord) => void;
  onRemoveItem: (itemId: string) => void;
  onCreateDrillExam?: (items: WrongQuestionRecord[]) => void;
}

export const RevisionBankView: React.FC<RevisionBankProps> = ({
  items,
  onToggleMastered,
  onRemoveItem,
  onCreateDrillExam,
}) => {
  const [filter, setFilter] = useState<'pending' | 'mastered' | 'all'>('pending');
  const [revealedIds, setRevealedIds] = useState<string[]>([]);

  const filtered = useMemo(() => {
    if (filter === 'pending') return items.filter((i) => !i.mastered);
    if (filter === 'mastered') return items.filter((i) => i.mastered);
    return items;
  }, [items, filter]);

  const pendingCount = items.filter((i) => !i.mastered).length;

  return (
    <div className="space-y-6">
      <section className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-display font-bold text-slate-900">
            Ngân hàng câu hỏi cần ôn tập
          </h2>
          <p className="text-sm text-slate-600 mt-1">
            Mỗi câu trả lời sai hoặc chưa trọn điểm sẽ được tự động lưu tại đây để bạn luyện lại đến khi vững kiến thức.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {pendingCount > 0 && onCreateDrillExam && (
            <button
              type="button"
              onClick={() => onCreateDrillExam(items.filter((i) => !i.mastered))}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-700 text-white text-xs sm:text-sm font-semibold hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-4 h-4" />
              Làm đề ôn tập {pendingCount} câu sai
            </button>
          )}
        </div>
      </section>

      <div className="flex items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
          {(
            [
              { id: 'pending', label: `Cần ôn (${pendingCount})` },
              {
                id: 'mastered',
                label: `Đã nắm vững (${items.length - pendingCount})`,
              },
              { id: 'all', label: `Tất cả (${items.length})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                filter === tab.id
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center space-y-3">
          <BookOpen className="w-8 h-8 text-slate-400 mx-auto" />
          <div className="text-base font-display font-bold text-slate-900">
            {items.length === 0
              ? 'Chưa có câu sai nào được ghi nhận'
              : 'Không có câu hỏi nào trong mục này'}
          </div>
          <p className="text-sm text-slate-500 max-w-md mx-auto">
            Hãy hoàn thành một đề thi thử trong Kho đề thi; các câu làm sai sẽ tự động xuất hiện ở đây để bạn ôn tập.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filtered.map((item) => {
            const isRevealed = revealedIds.includes(item.id);
            return (
              <article
                key={item.id}
                className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
                  <div className="flex items-center gap-2 text-xs text-slate-500">
                    <span className="font-semibold text-slate-900">{item.subject}</span>
                    <span aria-hidden="true">·</span>
                    <span className="truncate max-w-[260px]">{item.examTitle}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">Câu {item.questionOrder}</span>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setRevealedIds((prev) =>
                          prev.includes(item.id)
                            ? prev.filter((id) => id !== item.id)
                            : [...prev, item.id],
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      {isRevealed ? 'Ẩn đáp án' : 'Xem đáp án'}
                    </button>

                    <button
                      type="button"
                      onClick={() => onToggleMastered(item)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                        item.mastered
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {item.mastered ? 'Đã nắm vững' : 'Đánh dấu đã thuộc'}
                    </button>

                    <button
                      type="button"
                      onClick={() => onRemoveItem(item.id)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50"
                      title="Xóa khỏi sổ ôn tập"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="text-[15px] leading-relaxed text-slate-900">
                  <MathText text={item.stem} />
                </div>

                {item.imageUrl && (
                  <img
                    src={item.imageUrl}
                    alt={`Hình câu ${item.questionOrder}`}
                    referrerPolicy="no-referrer"
                    className="max-h-56 rounded-lg border border-slate-200 bg-white object-contain"
                  />
                )}

                {item.type === 'mcq' && item.options.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-sm">
                    {item.options.map((opt) => {
                      const showRight = isRevealed && item.correctOption === opt.key;
                      return (
                        <div
                          key={opt.key}
                          className={`p-3 rounded-lg border flex items-start gap-2.5 ${
                            showRight
                              ? 'border-emerald-500 bg-emerald-50/70 text-emerald-950 font-medium'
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

                {item.type === 'true_false' && item.statements.length > 0 && (
                  <div className="border border-slate-200 rounded-lg divide-y divide-slate-200 text-sm">
                    {item.statements.map((st) => (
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

                {isRevealed && (
                  <div className="space-y-3">
                    <div className="bg-emerald-50/70 border border-emerald-200 rounded-lg px-4 py-3 text-sm text-emerald-950 space-y-1">
                      {item.studentAnswer && (
                        <div className="text-xs text-red-700 font-medium">
                          Bài làm trước đây: <span className="font-mono-code">{item.studentAnswer}</span>
                        </div>
                      )}
                      {item.type === 'mcq' && (
                        <div className="font-semibold">
                          Đáp án chính xác:{' '}
                          <span className="font-mono-code">
                            {item.correctOption || 'Chưa cập nhật'}
                          </span>
                        </div>
                      )}
                      {item.type === 'true_false' && (
                        <div className="font-semibold">
                          Đáp án chính xác:{' '}
                          <span className="font-mono-code">
                            {item.statements
                              .map((st) => `${st.id}) ${st.isTrue ? 'Đúng' : 'Sai'}`)
                              .join(' · ')}
                          </span>
                        </div>
                      )}
                      {item.type === 'short_answer' && (
                        <div className="font-semibold">
                          Đáp án chính xác:{' '}
                          <span className="font-mono-code">
                            {item.shortAnswer || 'Chưa cập nhật'}
                          </span>
                        </div>
                      )}
                      {item.type === 'essay' && (
                        <div className="font-semibold">
                          Dạng tự luận — Đối chiếu hướng dẫn giải chi tiết bên dưới.
                        </div>
                      )}
                    </div>

                    {(item.explanation?.trim() || item.explanationImageUrl) && (
                      <div className="bg-blue-50/40 border border-blue-200 rounded-lg px-4 py-3.5 space-y-2">
                        <div className="text-xs font-semibold text-blue-800">
                          Lời giải chi tiết
                        </div>
                        {item.explanation?.trim() && (
                          <div className="text-sm leading-relaxed text-slate-800">
                            <MathText text={item.explanation} />
                          </div>
                        )}
                        {item.explanationImageUrl && (
                          <img
                            src={item.explanationImageUrl}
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

interface HistoryViewProps {
  attempts: ExamAttemptRecord[];
  title?: string;
  subtitle?: string;
  isAdminView?: boolean;
  pausedSessions?: PausedExamSession[];
  resumingSessionId?: string | null;
  onResumePaused?: (session: PausedExamSession) => void;
  onDeletePaused?: (sessionKey: string) => void;
  onDeleteAttempt?: (attempt: ExamAttemptRecord) => void;
}

export const HistoryView: React.FC<HistoryViewProps> = ({
  attempts,
  title,
  subtitle,
  isAdminView = false,
  pausedSessions = [],
  resumingSessionId = null,
  onResumePaused,
  onDeletePaused,
  onDeleteAttempt,
}) => {
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  const filteredAttempts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return attempts;
    return attempts.filter(
      (a) =>
        a.examTitle.toLowerCase().includes(q) || a.subject.toLowerCase().includes(q),
    );
  }, [attempts, searchQuery]);

  const avgScore = useMemo(() => {
    if (attempts.length === 0) return 0;
    const sum = attempts.reduce((acc, a) => acc + (a.score / (a.maxScore || 10)) * 10, 0);
    return Number((sum / attempts.length).toFixed(2));
  }, [attempts]);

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

  return (
    <div className="space-y-6">
      {(title || subtitle) && (
        <section className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-2xl font-display font-bold text-slate-900">
              {title || 'Lịch sử làm bài'}
            </h2>
            {subtitle && (
              <p className="text-sm text-slate-600 max-w-3xl leading-relaxed">
                {subtitle}
              </p>
            )}
          </div>
          {isAdminView && pausedSessions.length > 0 && (
            <div className="text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-3.5 py-2 rounded-lg whitespace-nowrap shrink-0">
              Đang tạm dừng {pausedSessions.length} bài
            </div>
          )}
        </section>
      )}

      {/* Paused / Resumable Exams Section */}
      {pausedSessions.length > 0 && (
        <section className="bg-amber-50/60 border border-amber-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <PauseCircle className="w-5 h-5 text-amber-700 shrink-0" />
              <h3 className="text-base font-display font-bold text-slate-900">
                Bài làm đang tạm dừng ({pausedSessions.length})
              </h3>
            </div>
            <span className="text-xs text-slate-600">
              Bấm &quot;Tiếp tục làm&quot; để quay lại đúng câu và đáp án bạn đã lưu.
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {pausedSessions.map((session) => {
              const isUnlimited =
                session.instantCheckMode || !session.durationMinutes || session.durationMinutes <= 0;
              return (
                <article
                  key={session.sessionKey}
                  className="bg-white border border-amber-200/80 rounded-xl p-4 flex flex-col justify-between gap-3"
                >
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                      <span className="font-semibold text-blue-700">{session.subject}</span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={
                          session.instantCheckMode
                            ? 'font-semibold text-emerald-700'
                            : 'font-medium text-slate-700'
                        }
                      >
                        {session.instantCheckMode ? 'Chữa từng câu' : 'Làm bài đầy đủ'}
                      </span>
                      {session.classId && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-slate-600">Đề lớp học</span>
                        </>
                      )}
                    </div>
                    <h4 className="text-sm sm:text-base font-display font-bold text-slate-900 line-clamp-2">
                      {session.examTitle}
                    </h4>
                    <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 tabular-nums">
                      <span>
                        Đã làm: <strong className="text-slate-900">{session.answeredCount}/{session.totalQuestions}</strong> câu
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5 text-slate-400" />
                        {isUnlimited
                          ? '∞ Không giới hạn'
                          : `Còn ${formatCountdownShort(session.secondsLeft)}`}
                      </span>
                      {session.pausedAt > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-slate-500">
                            Lưu lúc {formatPausedAt(session.pausedAt)}
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                    {onResumePaused && (
                      <button
                        type="button"
                        disabled={resumingSessionId === session.sessionKey}
                        onClick={() => onResumePaused(session)}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-700 text-white text-xs font-semibold hover:bg-blue-800 disabled:opacity-50 transition-colors"
                      >
                        <Play className="w-3.5 h-3.5" />
                        {resumingSessionId === session.sessionKey
                          ? 'Đang mở lại...'
                          : 'Tiếp tục làm bài'}
                      </button>
                    )}
                    {onDeletePaused && (
                      <button
                        type="button"
                        onClick={() => onDeletePaused(session.sessionKey)}
                        className="inline-flex items-center justify-center p-2 rounded-lg border border-slate-200 text-slate-500 hover:text-red-600 hover:border-red-200 hover:bg-red-50 transition-colors"
                        title="Xóa bản lưu tạm này"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      <div className={`grid grid-cols-1 ${isAdminView ? 'sm:grid-cols-4' : 'sm:grid-cols-3'} gap-4`}>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs text-slate-500">Tổng số lượt làm đề</div>
          <div className="text-2xl font-display font-bold text-slate-900 tabular-nums mt-1">
            {attempts.length}
          </div>
        </div>
        {isAdminView && (
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="text-xs text-slate-500">Đang tạm dừng</div>
            <div className="text-2xl font-display font-bold text-amber-700 tabular-nums mt-1">
              {pausedSessions.length}
            </div>
          </div>
        )}
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs text-slate-500">Điểm trung bình (quy đổi hệ 10)</div>
          <div className="text-2xl font-display font-bold text-blue-700 tabular-nums mt-1">
            {avgScore} đ
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs text-slate-500">Bài thi gần nhất</div>
          <div className="text-sm font-semibold text-slate-900 truncate mt-2">
            {attempts[0]?.examTitle || 'Chưa có bài thi'}
          </div>
        </div>
      </div>

      {attempts.length > 0 && (
        <ScoreProgressChart
          title="Biểu đồ tiến độ điểm làm bài"
          subtitle="Điểm các lần làm đề được quy đổi về thang 10 để theo dõi xu hướng tiến bộ theo thời gian."
          points={progressPoints}
        />
      )}

      {attempts.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center space-y-3">
          <History className="w-8 h-8 text-slate-400 mx-auto" />
          <div className="text-base font-display font-bold text-slate-900">
            Chưa có lịch sử làm bài đã hoàn thành
          </div>
          <p className="text-sm text-slate-500 max-w-md mx-auto">
            {isAdminView
              ? 'Các đề thi bạn tự làm và bấm Nộp bài sẽ được lưu tại đây (không ảnh hưởng thống kê bài làm của học sinh).'
              : 'Kết quả các lần làm bài thi thử sẽ được lưu tại đây theo từng phần ABCD, Đúng/Sai và Trả lời ngắn.'}
          </p>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {attempts.length > 3 && (
            <div className="px-4 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
              <div className="text-sm font-display font-bold text-slate-900">
                Danh sách lượt đã nộp ({filteredAttempts.length})
              </div>
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm theo tên đề hoặc môn..."
                className="w-full sm:w-64 px-3 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          )}
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3.5 px-4">Tên đề thi</th>
                  <th className="py-3.5 px-4">Môn</th>
                  <th className="py-3.5 px-4 text-right">Điểm</th>
                  <th className="py-3.5 px-4 text-right">Phần I</th>
                  <th className="py-3.5 px-4 text-right">Phần II</th>
                  <th className="py-3.5 px-4 text-right">Phần III</th>
                  <th className="py-3.5 px-4 text-right">Thời gian</th>
                  <th className="py-3.5 px-4 text-right">Ngày làm</th>
                  {onDeleteAttempt && <th className="py-3.5 px-3 text-right">Xóa</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredAttempts.map((a) => (
                  <tr key={a.id} className="hover:bg-slate-50/70">
                    <td className="py-3.5 px-4 font-medium text-slate-900 max-w-[280px] truncate">
                      {a.examTitle}
                    </td>
                    <td className="py-3.5 px-4 text-slate-600">{a.subject}</td>
                    <td className="py-3.5 px-4 text-right font-mono-code font-semibold text-blue-700 tabular-nums">
                      {a.score}/{a.maxScore}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono-code text-slate-700 tabular-nums">
                      {a.part1Score}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono-code text-slate-700 tabular-nums">
                      {a.part2Score}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono-code text-slate-700 tabular-nums">
                      {a.part3Score}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono-code text-slate-600 tabular-nums">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5 text-slate-400" />
                        {formatDuration(a.durationSeconds)}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-right text-slate-500 tabular-nums">
                      {formatDate(a.createdAt)}
                    </td>
                    {onDeleteAttempt && (
                      <td className="py-3.5 px-3 text-right whitespace-nowrap">
                        {confirmDeleteId === a.id ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                onDeleteAttempt(a);
                                setConfirmDeleteId(null);
                              }}
                              className="px-2 py-1 rounded bg-red-600 text-white text-[11px] font-semibold hover:bg-red-700"
                            >
                              Xóa
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-1 rounded border border-slate-200 text-slate-600 text-[11px] hover:bg-slate-100"
                            >
                              Hủy
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(a.id)}
                            className="p-1.5 rounded text-slate-400 hover:text-red-600 hover:bg-red-50"
                            title="Xóa lượt làm bài này"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
