import React, { useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  ArrowLeftRight,
  ArrowRight,
  BookOpen,
  Clock,
  Download,
  Eye,
  FilePlus2,
  GraduationCap,
  KeyRound,
  LogIn,
  LogOut,
  PauseCircle,
  Pencil,
  Play,
  Search,
  ShieldCheck,
  Trash2,
  Users,
} from 'lucide-react';
import { AdminExamDetailModal } from './components/AdminExamDetailModal';
import { AdminExamStudio } from './components/AdminExamStudio';
import { AdminMistakesView } from './components/AdminMistakesView';
import { AdminPracticeView } from './components/AdminPracticeView';
import { ClassroomsView } from './components/ClassroomsView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ExamAnswerKeyModal } from './components/ExamAnswerKeyModal';
import { ExamRoom } from './components/ExamRoom';
import { QuestionBankView } from './components/QuestionBankView';
import { HistoryView, RevisionBankView } from './components/RevisionAndHistory';
import { SAMPLE_EXAMS } from './data/sampleExams';
import { auth, isUserAdmin, signInWithGoogle, signOutUser } from './firebase';
import {
  claimPendingClassInvites,
  deleteExamDoc,
  deleteUserAttempt,
  ensureUserProfile,
  fetchExamQuestions,
  fetchPersonalExams,
  fetchPublishedExams,
  fetchUserAttempts,
  fetchWrongQuestions,
  recordAdminPracticeAttempt,
  recordExamAttemptAndMistakes,
  removeWrongQuestion,
  toggleWrongQuestionMastered,
} from './services/firestoreService';
import type {
  Exam,
  ExamAttemptRecord,
  ExamDraftState,
  ExamGradingResult,
  ExamQuestion,
  PausedExamSession,
  StudentAnswersMap,
  WrongQuestionRecord,
} from './types/exam';
import {
  formatDurationLabel,
  formatExamStructureSummary,
  getExamFormatLabel,
  getGradeLabel,
  getSafePdfHref,
  resolveExamFormat,
} from './utils/examParser';
import {
  type AdminSelfAssignedEntry,
  addAdminSelfAssigned,
  getPausedSessionKey,
  loadAdminSelfAssigned,
  loadCachedDrillQuestions,
  loadPausedExams,
  removeAdminSelfAssigned,
  removePausedExam,
  savePausedExam,
  toExamMetaFromPaused,
} from './utils/pausedExams';

type AppTab =
  | 'library'
  | 'questions'
  | 'admin_practice'
  | 'classes'
  | 'revision'
  | 'history'
  | 'mistakes'
  | 'admin';

function MainApp() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);

  const [activeTab, setActiveTab] = useState<AppTab>('library');
  const [cloudExams, setCloudExams] = useState<Exam[]>([]);
  const [personalExams, setPersonalExams] = useState<Exam[]>([]);
  const [attempts, setAttempts] = useState<ExamAttemptRecord[]>([]);
  const [wrongQuestions, setWrongQuestions] = useState<WrongQuestionRecord[]>([]);
  const [pausedSessions, setPausedSessions] = useState<PausedExamSession[]>([]);
  const [selfAssignedEntries, setSelfAssignedEntries] = useState<AdminSelfAssignedEntry[]>([]);
  const [resumingSessionId, setResumingSessionId] = useState<string | null>(null);
  const [loadingData, setLoadingData] = useState(false);

  const [subjectFilter, setSubjectFilter] = useState<string>('Tất cả');
  const [gradeFilter, setGradeFilter] = useState<string>('Tất cả');
  const [searchQuery, setSearchQuery] = useState('');

  const [activeExamSession, setActiveExamSession] = useState<{
    exam: Exam;
    questions: ExamQuestion[];
    instantCheckMode?: boolean;
    initialDraft?: ExamDraftState | null;
  } | null>(null);
  const [editingExam, setEditingExam] = useState<{
    exam: Exam;
    questions: ExamQuestion[];
  } | null>(null);
  const [importedBankQuestions, setImportedBankQuestions] = useState<ExamQuestion[] | null>(
    null,
  );
  const [answerKeyModalData, setAnswerKeyModalData] = useState<{
    exam: Exam;
    questions: ExamQuestion[];
  } | null>(null);
  const [adminDetailModalData, setAdminDetailModalData] = useState<{
    exam: Exam;
    questions: ExamQuestion[];
  } | null>(null);
  const [loadingExamId, setLoadingExamId] = useState<string | null>(null);
  const [loadingAnswerKeyId, setLoadingAnswerKeyId] = useState<string | null>(null);
  const [loadingAdminDetailId, setLoadingAdminDetailId] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [viewAsRole, setViewAsRole] = useState<'admin' | 'student'>(() => {
    try {
      return localStorage.getItem('studyint_admin_view_mode') === 'student'
        ? 'student'
        : 'admin';
    } catch {
      return 'admin';
    }
  });

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
      if (!isUserAdmin(currentUser)) {
        setActiveTab((prev) =>
          prev === 'admin' || prev === 'mistakes' || prev === 'admin_practice'
            ? 'library'
            : prev,
        );
        setPausedSessions([]);
        setSelfAssignedEntries([]);
      } else if (currentUser) {
        setPausedSessions(loadPausedExams(currentUser.uid));
        setSelfAssignedEntries(loadAdminSelfAssigned(currentUser.uid));
      }
      if (currentUser) {
        try {
          await ensureUserProfile(currentUser);
          const claimed = await claimPendingClassInvites(currentUser).catch(() => 0);
          if (claimed > 0) {
            showToast(`Bạn vừa được tự động thêm vào ${claimed} lớp học mới!`);
          }
          await loadUserWorkspaceData(currentUser);
        } catch (err) {
          console.error('Failed to sync user workspace:', err);
          showToast('Không thể đồng bộ dữ liệu từ Firebase. Vui lòng thử đăng nhập lại.');
        }
      } else {
        setCloudExams([]);
        setPersonalExams([]);
        setAttempts([]);
        setWrongQuestions([]);
        setPausedSessions([]);
        setSelfAssignedEntries([]);
      }
    });
    return unsubscribe;
  }, []);

  const loadUserWorkspaceData = async (currentUser: User) => {
    setLoadingData(true);
    try {
      const [pubExams, persExams, userAttempts, userWrong] = await Promise.all([
        fetchPublishedExams(currentUser),
        fetchPersonalExams(currentUser.uid),
        fetchUserAttempts(currentUser.uid),
        fetchWrongQuestions(currentUser.uid),
      ]);
      setCloudExams(pubExams);
      setPersonalExams(persExams);
      setAttempts(userAttempts);
      setWrongQuestions(userWrong);
    } finally {
      setLoadingData(false);
    }
  };

  const showToast = (msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => setToastMsg((prev) => (prev === msg ? null : prev)), 8000);
  };

  const allExams = useMemo(() => {
    return [...personalExams, ...cloudExams, ...SAMPLE_EXAMS];
  }, [personalExams, cloudExams]);

  const availableSubjects = useMemo(() => {
    const set = new Set<string>(['Tất cả']);
    allExams.forEach((e) => set.add(e.subject));
    return Array.from(set);
  }, [allExams]);

  const filteredExams = useMemo(() => {
    const viewingAsStudent = isUserAdmin(user) && viewAsRole === 'student';
    return allExams.filter((exam) => {
      if (viewingAsStudent && exam.status === 'draft' && !exam.isPersonal) return false;
      if (subjectFilter !== 'Tất cả' && exam.subject !== subjectFilter) return false;
      if (gradeFilter !== 'Tất cả' && exam.grade !== gradeFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchTitle = exam.title.toLowerCase().includes(q);
        const matchSub = exam.subject.toLowerCase().includes(q);
        if (!matchTitle && !matchSub) return false;
      }
      return true;
    });
  }, [allExams, user, viewAsRole, subjectFilter, gradeFilter, searchQuery]);

  const handleStartExam = async (exam: Exam) => {
    setLoadingExamId(exam.id);
    try {
      const questions = await fetchExamQuestions(exam, user?.uid);
      if (questions.length === 0) {
        showToast('Đề thi này chưa có câu hỏi nào.');
        return;
      }
      const sessionKey = getPausedSessionKey(exam, false);
      const savedDraft = isUserAdmin(user)
        ? pausedSessions.find((s) => s.sessionKey === sessionKey) || null
        : null;
      setActiveExamSession({
        exam,
        questions,
        instantCheckMode: false,
        initialDraft: savedDraft || null,
      });
      if (savedDraft) {
        showToast(`Đã tiếp tục bài làm "${exam.title}" từ vị trí bạn đã tạm dừng.`);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể tải đề thi.');
    } finally {
      setLoadingExamId(null);
    }
  };

  const handlePauseExam = (snapshot: ExamDraftState) => {
    if (!activeExamSession || !user || !isUserAdmin(user)) {
      setActiveExamSession(null);
      return;
    }
    const { exam, questions, instantCheckMode } = activeExamSession;
    const nextList = savePausedExam(
      user.uid,
      exam,
      questions,
      snapshot,
      Boolean(instantCheckMode),
    );
    setPausedSessions(nextList);
    setActiveExamSession(null);
    showToast(
      `Đã lưu tạm bài "${exam.title}" (${snapshot.answeredCount}/${questions.length} câu). Bạn có thể mở lại trong mục Luyện tập.`,
    );
  };

  const handleAssignExamToSelf = (exam: Exam) => {
    if (!user || !isUserAdmin(user)) return;
    setSelfAssignedEntries(addAdminSelfAssigned(user.uid, exam.id));
    showToast(`Đã giao đề "${exam.title}" cho bản thân.`);
  };

  const handleUnassignExamFromSelf = (examId: string) => {
    if (!user || !isUserAdmin(user)) return;
    setSelfAssignedEntries(removeAdminSelfAssigned(user.uid, examId));
    showToast('Đã gỡ đề khỏi danh sách tự giao.');
  };

  const handleStartAdminPracticeExam = async (exam: Exam) => {
    setLoadingExamId(exam.id);
    try {
      const questions = await fetchExamQuestions(exam, user?.uid);
      if (questions.length === 0) {
        showToast('Đề thi này chưa có câu hỏi nào.');
        return;
      }
      const icKey = getPausedSessionKey(exam, true);
      const normalKey = getPausedSessionKey(exam, false);
      const savedDraft = isUserAdmin(user)
        ? pausedSessions.find((s) => s.sessionKey === icKey) ||
          pausedSessions.find((s) => s.sessionKey === normalKey) ||
          null
        : null;
      setActiveExamSession({
        exam,
        questions,
        instantCheckMode: true,
        initialDraft: savedDraft || null,
      });
      if (savedDraft) {
        showToast(`Đã tiếp tục bài "${exam.title}" từ vị trí bạn đã tạm dừng.`);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể tải đề thi.');
    } finally {
      setLoadingExamId(null);
    }
  };

  const handleResumePausedSession = async (session: PausedExamSession) => {
    if (!user || !isUserAdmin(user)) return;
    setResumingSessionId(session.sessionKey);
    try {
      const matchedInLibrary = !session.classId
        ? allExams.find((e) => e.id === session.examId)
        : undefined;
      const examMeta: Exam = matchedInLibrary || toExamMetaFromPaused(session);

      let questions: ExamQuestion[] = [];
      if (
        examMeta.isSample &&
        (examMeta.id.startsWith('drill_') || examMeta.id.startsWith('topic_drill_'))
      ) {
        questions = loadCachedDrillQuestions(user.uid, session.sessionKey) || [];
      } else if (examMeta.isSample && matchedInLibrary?.questions) {
        questions = matchedInLibrary.questions;
      } else {
        questions = await fetchExamQuestions(examMeta, user.uid);
      }

      if (questions.length === 0) {
        showToast('Không thể tìm thấy câu hỏi của bài tạm dừng này (đề có thể đã bị xóa).');
        return;
      }

      setActiveExamSession({
        exam: examMeta,
        questions,
        instantCheckMode: session.instantCheckMode,
        initialDraft: {
          answers: session.answers || {},
          revealedIds: session.revealedIds || {},
          flaggedIds: session.flaggedIds || [],
          activeIndex: session.activeIndex || 0,
          viewMode: session.viewMode || 'single',
          secondsLeft: session.secondsLeft || 0,
          elapsedSeconds: session.elapsedSeconds || 0,
          answeredCount: session.answeredCount || 0,
        },
      });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể mở lại bài làm tạm dừng.');
    } finally {
      setResumingSessionId(null);
    }
  };

  const handleDeletePausedSession = (sessionKey: string) => {
    if (!user) return;
    const nextList = removePausedExam(user.uid, sessionKey);
    setPausedSessions(nextList);
    showToast('Đã xóa bản lưu tạm.');
  };

  const handleDeleteAttempt = async (attempt: ExamAttemptRecord) => {
    if (!user) return;
    try {
      await deleteUserAttempt(user.uid, attempt.id);
      setAttempts((prev) => prev.filter((a) => a.id !== attempt.id));
      showToast('Đã xóa lượt làm bài khỏi lịch sử.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể xóa lượt làm bài.');
    }
  };

  const handleEditExam = async (exam: Exam) => {
    setLoadingExamId(exam.id);
    try {
      const questions = await fetchExamQuestions(exam, user?.uid);
      setEditingExam({ exam, questions });
      setActiveTab('admin');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể mở đề thi để chỉnh sửa.');
    } finally {
      setLoadingExamId(null);
    }
  };

  const handleOpenAnswerKey = async (exam: Exam) => {
    setLoadingAnswerKeyId(exam.id);
    try {
      const questions = await fetchExamQuestions(exam, user?.uid);
      setAnswerKeyModalData({ exam, questions });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể tải bảng đáp án của đề thi.');
    } finally {
      setLoadingAnswerKeyId(null);
    }
  };

  const handleOpenAdminExamDetail = async (exam: Exam) => {
    if (!isUserAdmin(user) || viewAsRole !== 'admin') return;
    setLoadingAdminDetailId(exam.id);
    try {
      const questions = await fetchExamQuestions(exam, user?.uid);
      setAdminDetailModalData({ exam, questions });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể tải nội dung chi tiết đề thi.');
    } finally {
      setLoadingAdminDetailId(null);
    }
  };

  const handleExamCompleted = async (
    answers: StudentAnswersMap,
    grading: ExamGradingResult,
    durationSeconds: number,
  ) => {
    if (!activeExamSession) return;
    const { exam, questions, instantCheckMode } = activeExamSession;

    // Clear any paused draft for this completed session
    if (user && isUserAdmin(user)) {
      const sessionKey = getPausedSessionKey(exam, Boolean(instantCheckMode));
      setPausedSessions(removePausedExam(user.uid, sessionKey));
    }

    if (instantCheckMode) {
      // Admin instant-check mode: save into Admin's own personal History only (do not touch student classroom submissions)
      if (user && isUserAdmin(user)) {
        try {
          await recordAdminPracticeAttempt({
            uid: user.uid,
            exam,
            answers,
            grading,
            durationSeconds,
          });
          await loadUserWorkspaceData(user);
        } catch (err) {
          console.error('Failed to record admin practice attempt:', err);
        }
      }
      return;
    }

    if (user) {
      try {
        await recordExamAttemptAndMistakes({
          uid: user.uid,
          studentName: user.displayName || user.email?.split('@')[0] || 'Học sinh',
          exam,
          questions,
          answers,
          grading,
          durationSeconds,
        });
        await loadUserWorkspaceData(user);
      } catch (err) {
        console.error('Failed to record attempt:', err);
      }
    } else {
      // Local fallback state when practicing sample exams before sign-in
      const localAttempt: ExamAttemptRecord = {
        id: `local_${Date.now()}`,
        ownerId: 'guest',
        examId: exam.id,
        examTitle: exam.title,
        subject: exam.subject,
        score: grading.totalScore,
        maxScore: grading.maxScore,
        part1Score: grading.part1Score,
        part2Score: grading.part2Score,
        part3Score: grading.part3Score,
        correctCount: grading.correctCount,
        totalCount: grading.totalCount,
        durationSeconds,
        answersSummary: JSON.stringify(answers),
        createdAt: new Date(),
      };
      setAttempts((prev) => [localAttempt, ...prev]);

      const missed = questions
        .filter((q) => !grading.perQuestion[q.id]?.isCorrect)
        .map((q) => ({
          id: `${exam.id}_q${q.order}`,
          ownerId: 'guest',
          examId: exam.id,
          examTitle: exam.title,
          subject: exam.subject,
          questionOrder: q.order,
          type: q.type,
          stem: q.stem,
          imageUrl: q.imageUrl,
          options: q.options,
          correctOption: q.correctOption,
          statements: q.statements,
          shortAnswer: q.shortAnswer,
          explanation: q.explanation,
          explanationImageUrl: q.explanationImageUrl,
          topic: q.topic,
          mastered: false,
          reviewCount: 0,
        }));
      if (missed.length > 0) {
        setWrongQuestions((prev) => {
          const existingIds = new Set(prev.map((x) => x.id));
          return [...missed.filter((m) => !existingIds.has(m.id)), ...prev];
        });
      }
    }
  };

  const handleDeleteExam = async (exam: Exam) => {
    if (!user || exam.isSample) return;
    try {
      await deleteExamDoc(exam, user);
      await loadUserWorkspaceData(user);
      showToast('Đã xóa đề thi.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể xóa đề thi.');
    }
  };

  const handleSignIn = async () => {
    try {
      await signInWithGoogle();
    } catch (err) {
      console.error('Sign in failed:', err);
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/unauthorized-domain') {
        showToast(
          `Domain hiện tại (${window.location.hostname}) chưa được thêm vào Authorized domains trong Firebase Authentication.`,
        );
      } else if (code === 'auth/operation-not-allowed') {
        showToast(
          'Chức năng đăng nhập bằng Google chưa được bật trong Firebase Console -> Authentication -> Sign-in method.',
        );
      } else if (code === 'auth/popup-blocked') {
        showToast('Trình duyệt đang chặn cửa sổ bật lên (Popup). Vui lòng cho phép popup rồi thử lại.');
      } else if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        showToast('Bạn đã đóng cửa sổ đăng nhập Google trước khi hoàn tất.');
      } else {
        showToast(
          `Đăng nhập không thành công${code ? ` (${code})` : ''}. Vui lòng thử lại.`,
        );
      }
    }
  };

  const handleCreateDrillExam = (items: WrongQuestionRecord[]) => {
    const questions: ExamQuestion[] = items.slice(0, 20).map((item, idx) => ({
      id: item.id,
      order: idx + 1,
      part:
        item.type === 'true_false'
          ? 'II'
          : item.type === 'short_answer'
            ? 'III'
            : item.type === 'essay'
              ? 'TL'
              : 'I',
      type: item.type,
      stem: item.stem,
      imageUrl: item.imageUrl,
      options: item.options,
      correctOption: item.correctOption as 'A' | 'B' | 'C' | 'D' | '',
      statements: item.statements,
      shortAnswer: item.shortAnswer,
      explanation: item.explanation,
      explanationImageUrl: item.explanationImageUrl,
      topic: item.topic,
      points:
        item.type === 'true_false' || item.type === 'essay'
          ? 1.0
          : item.type === 'short_answer'
            ? 0.5
            : 0.25,
    }));

    const drillExam: Exam = {
      id: `drill_${Date.now()}`,
      title: `Đề ôn tập các câu sai (${questions.length} câu)`,
      subject: items[0]?.subject || 'Tổng hợp',
      grade: 'THPTQG',
      examFormat: resolveExamFormat(undefined, questions),
      durationMinutes: Math.max(15, questions.length * 3),
      status: 'published',
      totalQuestions: questions.length,
      part1Count: questions.filter((q) => q.part === 'I').length,
      part2Count: questions.filter((q) => q.part === 'II').length,
      part3Count: questions.filter((q) => q.part === 'III').length,
      essayCount: questions.filter((q) => q.part === 'TL' || q.type === 'essay').length,
      authorId: user?.uid || 'guest',
      isSample: true,
    };
    setActiveExamSession({ exam: drillExam, questions });
  };

  const handleStartTopicDrillExam = (
    title: string,
    subject: string,
    questions: ExamQuestion[],
  ) => {
    const drillExam: Exam = {
      id: `topic_drill_${Date.now()}`,
      title,
      subject,
      grade: 'THPTQG',
      examFormat: resolveExamFormat(undefined, questions),
      durationMinutes: Math.max(15, questions.length * 3),
      status: 'published',
      totalQuestions: questions.length,
      part1Count: questions.filter((q) => q.part === 'I').length,
      part2Count: questions.filter((q) => q.part === 'II').length,
      part3Count: questions.filter((q) => q.part === 'III').length,
      essayCount: questions.filter((q) => q.part === 'TL' || q.type === 'essay').length,
      authorId: user?.uid || 'guest',
      isSample: true,
    };
    setActiveExamSession({ exam: drillExam, questions });
  };

  const isRealAdmin = isUserAdmin(user);
  const adminFlag = isRealAdmin && viewAsRole === 'admin';

  if (activeExamSession) {
    return (
      <ExamRoom
        exam={activeExamSession.exam}
        questions={activeExamSession.questions}
        onExit={() => setActiveExamSession(null)}
        onComplete={handleExamCompleted}
        instantCheckMode={Boolean(activeExamSession.instantCheckMode)}
        canPauseAndResume={isRealAdmin}
        initialDraft={activeExamSession.initialDraft || null}
        onPause={isRealAdmin ? handlePauseExam : undefined}
      />
    );
  }

  const handleSwitchViewRole = (nextRole: 'admin' | 'student') => {
    if (!isRealAdmin || nextRole === viewAsRole) return;
    setViewAsRole(nextRole);
    try {
      localStorage.setItem('studyint_admin_view_mode', nextRole);
    } catch {
      // Ignore storage failures
    }
    if (nextRole === 'student') {
      setActiveTab((prev) =>
        prev === 'admin' ||
        prev === 'mistakes' ||
        prev === 'questions' ||
        prev === 'admin_practice'
          ? 'library'
          : prev,
      );
      showToast('Đã chuyển sang chế độ Học sinh. Bạn có thể tự do quay lại chế độ Admin bất kỳ lúc nào.');
    } else {
      setActiveTab((prev) =>
        prev === 'revision' || prev === 'history' ? 'library' : prev,
      );
      showToast('Đã quay lại chế độ Admin.');
    }
  };

  const navItems: Array<{ id: AppTab; label: string }> = [
    { id: 'library', label: 'Kho đề thi' },
    ...(adminFlag
      ? ([
          { id: 'questions', label: 'Ngân hàng câu' },
          { id: 'admin_practice', label: 'Luyện tập' },
        ] as const)
      : []),
    { id: 'classes', label: 'Lớp học' },
    ...(!adminFlag
      ? ([
          { id: 'revision', label: 'Ôn tập sai' },
          { id: 'history', label: 'Lịch sử thi' },
        ] as const)
      : []),
    ...(adminFlag
      ? ([
          { id: 'mistakes', label: 'Câu sai học sinh' },
          { id: 'admin', label: 'Quản trị đề' },
        ] as const)
      : []),
  ];

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Top Bar Contract: Exactly 3 zones separated by gap-8 */}
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => setActiveTab('library')}
            className="text-lg font-display font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            Studyint
          </button>

          <nav className="hidden md:flex items-center gap-4 lg:gap-5 text-sm font-medium text-slate-600 overflow-x-auto">
            {navItems.map((nav) => (
              <button
                key={nav.id}
                type="button"
                onClick={() => setActiveTab(nav.id)}
                className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === nav.id
                    ? 'border-blue-700 text-slate-900 font-semibold'
                    : 'border-transparent hover:text-slate-900'
                }`}
              >
                {nav.label}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            {authReady && user && isRealAdmin && (
              <div
                className="inline-flex items-center p-0.5 rounded-lg border border-slate-200 bg-slate-100 shrink-0"
                role="group"
                aria-label="Chuyển đổi giữa chế độ Admin và Học sinh"
              >
                <button
                  type="button"
                  onClick={() => handleSwitchViewRole('admin')}
                  className={`inline-flex items-center gap-1 px-2 sm:px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                    viewAsRole === 'admin'
                      ? 'bg-blue-700 text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                  title="Chuyển sang chế độ Admin quản trị"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Admin</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSwitchViewRole('student')}
                  className={`inline-flex items-center gap-1 px-2 sm:px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                    viewAsRole === 'student'
                      ? 'bg-emerald-700 text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                  title="Truy cập tự do chế độ Học sinh"
                >
                  <GraduationCap className="w-3.5 h-3.5" />
                  <span className="sm:hidden">HS</span>
                  <span className="hidden sm:inline">Học sinh</span>
                </button>
              </div>
            )}

            {authReady && user ? (
              <button
                type="button"
                onClick={() => signOutUser()}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                title="Bấm để đăng xuất"
              >
                <span className={adminFlag ? 'text-blue-700' : 'text-emerald-700'}>
                  {adminFlag ? 'Admin' : 'Học sinh'}
                </span>
                <span className="text-slate-300" aria-hidden="true">·</span>
                <span className="max-w-[110px] truncate">
                  {user.displayName || user.email}
                </span>
                <LogOut className="w-3.5 h-3.5 text-slate-500" />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSignIn}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-700 text-white text-xs font-semibold hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0"
              >
                <LogIn className="w-3.5 h-3.5" />
                Đăng nhập
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Mobile Navigation Bar (below header on small screens) */}
      <div className="md:hidden bg-white border-b border-slate-200 px-4 py-2 flex items-center gap-2 overflow-x-auto">
        {navItems.map((nav) => (
          <button
            key={nav.id}
            type="button"
            onClick={() => setActiveTab(nav.id)}
            className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 ${
              activeTab === nav.id
                ? 'bg-blue-700 text-white'
                : 'bg-slate-100 text-slate-700'
            }`}
          >
            {nav.label}
          </button>
        ))}
      </div>

      {/* Main Container */}
      <main className="max-w-[1280px] w-full mx-auto px-4 sm:px-6 py-8 flex-1 space-y-8">
        {isRealAdmin && viewAsRole === 'student' && (
          <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-xs sm:text-sm text-emerald-950">
              <GraduationCap className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>
                Bạn đang truy cập ở <strong>chế độ Học sinh</strong> (đề thi không hiển thị ở Kho đề thi; học sinh chỉ làm đề bên trong Lớp học).
              </span>
            </div>
            <button
              type="button"
              onClick={() => handleSwitchViewRole('admin')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-700 text-white text-xs font-semibold hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0"
            >
              <ArrowLeftRight className="w-3.5 h-3.5" />
              Quay lại chế độ Admin
            </button>
          </div>
        )}

        {toastMsg && (
          <div className="bg-slate-900 text-white text-sm px-4 py-3 rounded-xl flex items-center justify-between">
            <span>{toastMsg}</span>
            <button
              type="button"
              onClick={() => setToastMsg(null)}
              className="text-xs text-slate-300 hover:text-white ml-4"
            >
              Đóng
            </button>
          </div>
        )}

        {activeTab === 'library' && (
          <div className="space-y-8">
            {/* Hero 2-Column Split with items-stretch */}
            <section className="bg-white border border-slate-200 rounded-xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch">
              <div className="lg:col-span-7 p-6 sm:p-8 flex flex-col justify-between gap-6">
                <div className="space-y-3">
                  <h1 className="text-2xl sm:text-4xl font-display font-bold text-slate-900 text-balance leading-tight">
                    Luyện đề thi hiệu quả thông minh
                  </h1>
                  <p className="text-sm sm:text-base text-slate-600 leading-relaxed max-w-2xl">
                    Làm bài trực tuyến với đồng hồ đếm ngược, bảng điều hướng câu hỏi, hỗ trợ hình vẽ phóng to theo Form Tổng hợp: Trắc nghiệm, Đúng/Sai, Trả lời ngắn và Tự luận.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  {adminFlag ? (
                    <>
                      <button
                        type="button"
                        onClick={() => handleStartExam(SAMPLE_EXAMS[0])}
                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-blue-700 text-white text-sm font-semibold hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0"
                      >
                        <Play className="w-4 h-4" />
                        Thi thử đề Toán 2026
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveTab('admin')}
                        className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-slate-200 bg-white text-sm font-semibold text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                      >
                        <FilePlus2 className="w-4 h-4 text-blue-700" />
                        Soạn đề LaTeX &amp; Quản trị
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => setActiveTab('classes')}
                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-blue-700 text-white text-sm font-semibold hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0"
                      >
                        <Users className="w-4 h-4" />
                        Vào lớp học của bạn
                      </button>
                      {!user && (
                        <button
                          type="button"
                          onClick={handleSignIn}
                          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-slate-200 bg-white text-sm font-semibold text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                        >
                          <LogIn className="w-4 h-4 text-blue-700" />
                          Đăng nhập học sinh
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>

              <div className="lg:col-span-5 relative min-h-[220px] bg-slate-100">
                <img
                  src="/src/assets/images/hero_exam_desk_1797092574529.jpg"
                  alt="Không gian ôn tập và làm đề thi THPT"
                  referrerPolicy="no-referrer"
                  className="w-full h-full lg:h-full object-cover"
                />
              </div>
            </section>

            {/* Summary KPI Strip */}
            <section className={`grid grid-cols-2 ${adminFlag ? 'lg:grid-cols-4' : 'lg:grid-cols-3'} gap-4`}>
              {adminFlag && (
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <div className="text-xs text-slate-500">Tổng số đề thi</div>
                  <div className="text-2xl font-display font-bold text-slate-900 tabular-nums mt-1">
                    {allExams.length}
                  </div>
                </div>
              )}
              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <div className="text-xs text-slate-500">Đề đã hoàn thành</div>
                <div className="text-2xl font-display font-bold text-slate-900 tabular-nums mt-1">
                  {attempts.length}
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <div className="text-xs text-slate-500">Câu cần ôn lại</div>
                <div className="text-2xl font-display font-bold text-blue-700 tabular-nums mt-1">
                  {wrongQuestions.filter((w) => !w.mastered).length}
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-4 col-span-2 lg:col-span-1">
                <div className="text-xs text-slate-500">Cấu trúc đề hỗ trợ</div>
                <div className="text-sm font-semibold text-slate-900 mt-2">
                  Form Tổng hợp (4 dạng câu)
                </div>
              </div>
            </section>

            {/* Quick Resume Strip for Admin */}
            {adminFlag && pausedSessions.length > 0 && (
              <section className="bg-amber-50/70 border border-amber-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <PauseCircle className="w-5 h-5 text-amber-700 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-sm font-display font-bold text-slate-900 truncate">
                      Bạn đang tạm dừng {pausedSessions.length} bài thi
                    </div>
                    <div className="text-xs text-slate-600 truncate">
                      Gần nhất: <strong>{pausedSessions[0].examTitle}</strong> ({pausedSessions[0].answeredCount}/{pausedSessions[0].totalQuestions} câu)
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={resumingSessionId === pausedSessions[0].sessionKey}
                    onClick={() => handleResumePausedSession(pausedSessions[0])}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-amber-600 text-white text-xs font-semibold hover:bg-amber-700 disabled:opacity-50 transition-colors whitespace-nowrap"
                  >
                    <Play className="w-3.5 h-3.5" />
                    {resumingSessionId === pausedSessions[0].sessionKey
                      ? 'Đang mở...'
                      : 'Tiếp tục làm'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('admin_practice')}
                    className="px-3 py-2 rounded-lg border border-amber-300 bg-white text-xs font-semibold text-amber-900 hover:bg-amber-50 transition-colors whitespace-nowrap"
                  >
                    Xem tất cả
                  </button>
                </div>
              </section>
            )}

            {!adminFlag ? (
              <section className="bg-white border border-slate-200 rounded-xl p-10 sm:p-14 text-center space-y-4">
                <div className="w-12 h-12 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center mx-auto">
                  <Users className="w-6 h-6" />
                </div>
                <div className="space-y-1.5">
                  <h2 className="text-xl font-display font-bold text-slate-900">
                    Đề thi chỉ mở bên trong Lớp học
                  </h2>
                  <p className="text-sm text-slate-600 max-w-md mx-auto leading-relaxed">
                    Kho đề thi không hiển thị công khai. Vui lòng vào mục <strong>Lớp học</strong> để tham gia lớp và làm các đề thi được giáo viên giao.
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => setActiveTab('classes')}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-blue-700 text-white text-sm font-semibold hover:bg-blue-800 transition-colors"
                  >
                    <Users className="w-4 h-4" />
                    Vào lớp học để làm đề
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </section>
            ) : (
            /* Filter & Search Bar */
            <section className="space-y-4">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg overflow-x-auto max-w-full">
                    {availableSubjects.map((sub) => (
                      <button
                        key={sub}
                        type="button"
                        onClick={() => setSubjectFilter(sub)}
                        className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                          subjectFilter === sub
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {sub}
                      </button>
                    ))}
                  </div>

                  <select
                    value={gradeFilter}
                    onChange={(e) => setGradeFilter(e.target.value)}
                    className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700"
                  >
                    <option value="Tất cả">Mọi khối lớp</option>
                    <option value="THPTQG">Thi thử THPT QG</option>
                    <option value="12">Lớp 12</option>
                    <option value="11">Lớp 11</option>
                    <option value="10">Lớp 10</option>
                  </select>
                </div>

                <div className="relative w-full md:w-72">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Tìm tên đề thi hoặc môn học..."
                    className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>

              {/* Exams Grid */}
              {loadingData ? (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                  {[1, 2, 3].map((n) => (
                    <div
                      key={n}
                      className="bg-white border border-slate-200 rounded-xl p-5 h-52 animate-pulse"
                    />
                  ))}
                </div>
              ) : filteredExams.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-xl p-12 text-center space-y-3">
                  <BookOpen className="w-8 h-8 text-slate-400 mx-auto" />
                  <div className="text-base font-display font-bold text-slate-900">
                    Không tìm thấy đề thi phù hợp
                  </div>
                  <p className="text-sm text-slate-500">
                    {adminFlag
                      ? 'Hãy thử đổi bộ lọc môn học hoặc chuyển sang mục Quản trị đề để tạo đề thi mới.'
                      : 'Hãy thử đổi bộ lọc môn học hoặc vào mục Lớp học để làm đề thầy/cô đã giao.'}
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                  {filteredExams.map((exam) => {
                    const canDelete =
                      !exam.isSample && Boolean(user) && (exam.isPersonal || adminFlag);

                    return (
                      <article
                        key={exam.id}
                        className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4 hover:border-slate-300 transition-colors"
                      >
                        <div className="space-y-2.5">
                          {/* Clean Unboxed Metadata (Zero-Pill Policy) */}
                          <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                            <div className="flex items-center gap-1.5 truncate">
                              <span className="font-semibold text-blue-700">{exam.subject}</span>
                              <span aria-hidden="true">·</span>
                              <span>{getGradeLabel(exam.grade)}</span>
                              <span aria-hidden="true">·</span>
                              <span className="font-medium text-slate-700">
                                {getExamFormatLabel(resolveExamFormat(exam))}
                              </span>
                              {exam.isPersonal && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>Đề của bạn</span>
                                </>
                              )}
                              {exam.status === 'draft' && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="text-amber-700 font-medium">Bản nháp</span>
                                </>
                              )}
                            </div>

                            {(adminFlag || canDelete) && (
                              <div className="flex items-center gap-1 shrink-0">
                                {adminFlag && (
                                  <>
                                    <button
                                      type="button"
                                      disabled={loadingAdminDetailId === exam.id}
                                      onClick={() => handleOpenAdminExamDetail(exam)}
                                      className="inline-flex items-center gap-1 px-2 py-1 rounded border border-blue-200 bg-blue-50/70 text-[11px] font-semibold text-blue-800 hover:bg-blue-100 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                                      title="Xem toàn bộ nội dung đề, thống kê và file đáp án Giảng viên"
                                    >
                                      <Eye className="w-3 h-3" />
                                      {loadingAdminDetailId === exam.id ? 'Đang mở...' : 'Xem đề'}
                                    </button>
                                    <button
                                      type="button"
                                      disabled={loadingAnswerKeyId === exam.id}
                                      onClick={() => handleOpenAnswerKey(exam)}
                                      className="inline-flex items-center gap-1 px-2 py-1 rounded border border-emerald-200 bg-emerald-50/70 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                                      title="Xem nhanh bảng đáp án toàn bộ các câu"
                                    >
                                      <KeyRound className="w-3 h-3" />
                                      {loadingAnswerKeyId === exam.id ? 'Đang tải...' : 'Đáp án'}
                                    </button>
                                  </>
                                )}
                                {canDelete && adminFlag && (
                                  <button
                                    type="button"
                                    onClick={() => handleEditExam(exam)}
                                    className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium text-blue-700 hover:bg-blue-50 whitespace-nowrap shrink-0"
                                    title="Chỉnh sửa & gắn lời giải LaTeX"
                                  >
                                    <Pencil className="w-3 h-3" />
                                    Sửa
                                  </button>
                                )}
                                {canDelete && (
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteExam(exam)}
                                    className="p-1 text-slate-400 hover:text-red-600 rounded"
                                    title="Xóa đề thi"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            )}
                          </div>

                          <h3 className="text-base font-display font-bold text-slate-900 leading-snug line-clamp-2">
                            {exam.title}
                          </h3>

                          {exam.description && (
                            <p className="text-xs text-slate-600 leading-relaxed line-clamp-2">
                              {exam.description}
                            </p>
                          )}
                        </div>

                        <div className="space-y-3 pt-3 border-t border-slate-100">
                          <div className="flex items-center justify-between text-xs text-slate-500 tabular-nums">
                            <span className="inline-flex items-center gap-1">
                              <Clock className="w-3.5 h-3.5" />
                              {formatDurationLabel(exam.durationMinutes)}
                            </span>
                            <span>{formatExamStructureSummary(exam)}</span>
                          </div>

                          <div className="flex items-center gap-2">
                            {getSafePdfHref(exam.pdfUrl) && (
                              <a
                                href={getSafePdfHref(exam.pdfUrl)!}
                                download={exam.pdfFileName || `${exam.title}.pdf`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-lg border border-blue-200 bg-blue-50 text-xs font-semibold text-blue-800 hover:bg-blue-100 transition-colors whitespace-nowrap shrink-0"
                                title="Tải đề PDF đính kèm trước khi làm bài"
                              >
                                <Download className="w-3.5 h-3.5" />
                                Tải PDF
                              </a>
                            )}
                            {(() => {
                              const pausedMatch = adminFlag
                                ? pausedSessions.find(
                                    (s) => s.sessionKey === getPausedSessionKey(exam, false),
                                  )
                                : undefined;
                              return (
                                <button
                                  type="button"
                                  disabled={loadingExamId === exam.id}
                                  onClick={() => handleStartExam(exam)}
                                  className={`flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-white text-xs sm:text-sm font-semibold disabled:opacity-50 transition-colors ${
                                    pausedMatch
                                      ? 'bg-amber-600 hover:bg-amber-700'
                                      : 'bg-slate-900 hover:bg-blue-700'
                                  }`}
                                >
                                  <span>
                                    {loadingExamId === exam.id
                                      ? 'Đang mở đề...'
                                      : pausedMatch
                                        ? `Tiếp tục (${pausedMatch.answeredCount}/${pausedMatch.totalQuestions})`
                                        : 'Vào phòng thi'}
                                  </span>
                                  <ArrowRight className="w-4 h-4" />
                                </button>
                              );
                            })()}
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
            )}
          </div>
        )}

        {activeTab === 'questions' && adminFlag && (
          <QuestionBankView
            exams={allExams}
            user={user}
            isAdmin={adminFlag}
            onStartDrillExam={handleStartTopicDrillExam}
            onOpenExamInStudio={(exam, questions) => {
              setEditingExam({ exam, questions });
              setActiveTab('admin');
            }}
            onCreateExamFromQuestions={(questions) => {
              setEditingExam(null);
              setImportedBankQuestions(questions);
              setActiveTab('admin');
            }}
          />
        )}

        {activeTab === 'admin_practice' && adminFlag && (
          <AdminPracticeView
            exams={allExams}
            selfAssignedEntries={selfAssignedEntries}
            attempts={attempts}
            pausedSessions={pausedSessions}
            loadingExamId={loadingExamId}
            resumingSessionId={resumingSessionId}
            onAssignExam={handleAssignExamToSelf}
            onUnassignExam={handleUnassignExamFromSelf}
            onStartPracticeExam={handleStartAdminPracticeExam}
            onResumePaused={handleResumePausedSession}
            onDeletePaused={handleDeletePausedSession}
            onDeleteAttempt={handleDeleteAttempt}
          />
        )}

        {activeTab === 'classes' && (
          <ClassroomsView
            user={user}
            isAdmin={adminFlag}
            availableExams={allExams}
            onRequestSignIn={handleSignIn}
            onStartAssignedExam={(assignedExam) => handleStartExam(assignedExam)}
            onStartAdminPractice={(exam, questions) => {
              const sessionKey = getPausedSessionKey(exam, true);
              const savedDraft = isUserAdmin(user)
                ? pausedSessions.find((s) => s.sessionKey === sessionKey) || null
                : null;
              setActiveExamSession({
                exam,
                questions,
                instantCheckMode: true,
                initialDraft: savedDraft || null,
              });
              if (savedDraft) {
                showToast(`Đã tiếp tục bài "${exam.title}" (chữa từng câu) từ vị trí bạn đã dừng.`);
              }
            }}
            onNotify={showToast}
          />
        )}

        {activeTab === 'revision' && !adminFlag && (
          <RevisionBankView
            items={wrongQuestions}
            onToggleMastered={async (item) => {
              if (user) {
                await toggleWrongQuestionMastered(user.uid, item);
                await loadUserWorkspaceData(user);
              } else {
                setWrongQuestions((prev) =>
                  prev.map((w) => (w.id === item.id ? { ...w, mastered: !w.mastered } : w)),
                );
              }
            }}
            onRemoveItem={async (itemId) => {
              if (user) {
                await removeWrongQuestion(user.uid, itemId);
                await loadUserWorkspaceData(user);
              } else {
                setWrongQuestions((prev) => prev.filter((w) => w.id !== itemId));
              }
            }}
            onCreateDrillExam={handleCreateDrillExam}
          />
        )}

        {activeTab === 'history' && !adminFlag && <HistoryView attempts={attempts} />}

        {activeTab === 'mistakes' && adminFlag && user && (
          <AdminMistakesView
            user={user}
            exams={allExams}
            onNotify={showToast}
          />
        )}

        {activeTab === 'admin' && adminFlag && (
          <AdminExamStudio
            user={user}
            editingExam={editingExam}
            importedBankQuestions={importedBankQuestions}
            managedExams={[...personalExams, ...cloudExams]}
            onClearEditingExam={() => setEditingExam(null)}
            onClearImportedBankQuestions={() => setImportedBankQuestions(null)}
            onEditExistingExam={handleEditExam}
            onDeleteExistingExam={handleDeleteExam}
            onRequestSignIn={handleSignIn}
            onExamSaved={async (_examId, isPersonal, regradeInfo) => {
              const wasEditing = Boolean(editingExam);
              setEditingExam(null);
              if (user) await loadUserWorkspaceData(user);
              setActiveTab('library');
              if (wasEditing) {
                if (regradeInfo?.rulesUpdateRequired) {
                  showToast(
                    'Đã cập nhật đề thi! Để tự động chấm lại điểm bài đã nộp của học sinh, hãy copy firestore.rules và bấm Publish trong Firebase Console.',
                  );
                } else if (regradeInfo && regradeInfo.submissionsRegraded > 0) {
                  showToast(
                    `Đã cập nhật đề thi, đồng bộ ${regradeInfo.assignmentsUpdated} lớp học và tự động chấm lại điểm cho ${regradeInfo.submissionsRegraded} bài làm của học sinh!`,
                  );
                } else if (regradeInfo && regradeInfo.assignmentsUpdated > 0) {
                  showToast(
                    `Đã cập nhật đề thi và đồng bộ ${regradeInfo.assignmentsUpdated} đề đã giao trong lớp học!`,
                  );
                } else if (regradeInfo && regradeInfo.attemptsRegraded > 0) {
                  showToast(
                    `Đã cập nhật đề thi và tự động chấm lại ${regradeInfo.attemptsRegraded} lượt làm bài!`,
                  );
                } else {
                  showToast('Đã cập nhật đề thi và đáp án/lời giải LaTeX!');
                }
              } else {
                showToast(
                  isPersonal
                    ? 'Đã lưu đề thi vào Kho đề cá nhân của bạn!'
                    : 'Đã xuất bản đề thi lên Kho đề chung!',
                );
              }
            }}
            onPreviewInExamRoom={(exam, questions) =>
              setActiveExamSession({ exam, questions })
            }
          />
        )}
      </main>

      {answerKeyModalData && (
        <ExamAnswerKeyModal
          exam={answerKeyModalData.exam}
          questions={answerKeyModalData.questions}
          onClose={() => setAnswerKeyModalData(null)}
          onEditExam={handleEditExam}
        />
      )}

      {adminDetailModalData && adminFlag && (
        <AdminExamDetailModal
          exam={adminDetailModalData.exam}
          questions={adminDetailModalData.questions}
          user={user}
          onClose={() => setAdminDetailModalData(null)}
          onEditExam={handleEditExam}
          onPreviewInExamRoom={(exam, questions) =>
            setActiveExamSession({ exam, questions })
          }
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <MainApp />
    </ErrorBoundary>
  );
}
