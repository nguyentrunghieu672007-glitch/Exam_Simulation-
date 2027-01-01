import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  ArrowRight,
  Award,
  BookOpen,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileText,
  KeyRound,
  LogIn,
  Play,
  Plus,
  RefreshCw,
  Search,
  Send,
  Trash2,
  TrendingUp,
  User as UserIcon,
  UserCheck,
  UserPlus,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { formatFirestoreUiError, isUserAdmin } from '../firebase';
import { AdminExamDetailModal } from './AdminExamDetailModal';
import {
  getExplanationImages,
  getQuestionImages,
} from '../utils/questionImages';
import { MathText } from './MathText';
import { ScoreProgressChart } from './ScoreProgressChart';
import {
  addStudentInvitesByEmails,
  approveJoinRequests,
  assignExamToClass,
  createClassroom,
  deleteClassroom,
  fetchClassRosterData,
  fetchExamQuestions,
  fetchStudentClassWorkspace,
  fetchStudentEnrolledClasses,
  fetchStudentJoinRequests,
  fetchStudentSubmissionFallbackContext,
  fetchTeacherClassrooms,
  rejectJoinRequest,
  removeClassAssignment,
  removeClassMember,
  requestJoinClassByCode,
  revokePendingInvite,
  saveAdminStudentMistakesForSubmission,
  type SubmissionFallbackContext,
  updateClassAssignmentExplanationVisibility,
  updateClassAssignmentScoreVisibility,
} from '../services/firestoreService';
import type {
  ClassAssignment,
  ClassInvite,
  ClassJoinRequest,
  ClassMember,
  Classroom,
  ClassSubmission,
  Exam,
  ExamGrade,
  ExamQuestion,
  StudentAnswersMap,
  StudentEnrolledClass,
  WrongQuestionRecord,
} from '../types/exam';
import {
  formatDurationLabel,
  formatExamStructureSummary,
  getExamFormatLabel,
  getGradeLabel,
  getSafePdfHref,
  gradeExam,
  normalizeShortAnswer,
  resolveExamFormat,
} from '../utils/examParser';

interface ClassroomsViewProps {
  user: User | null;
  isAdmin: boolean;
  availableExams: Exam[];
  onRequestSignIn: () => void;
  onStartAssignedExam: (exam: Exam) => void;
  onStartAdminPractice?: (exam: Exam, questions: ExamQuestion[]) => void;
  onNotify: (msg: string) => void;
}

export const ClassroomsView: React.FC<ClassroomsViewProps> = ({
  user,
  isAdmin,
  availableExams,
  onRequestSignIn,
  onStartAssignedExam,
  onStartAdminPractice,
  onNotify,
}) => {
  // Teacher state
  const [teacherClasses, setTeacherClasses] = useState<Classroom[]>([]);
  const [selectedClassId, setSelectedClassId] = useState<string | null>(null);
  const [teacherSubTab, setTeacherSubTab] = useState<
    'assignments' | 'unassigned' | 'students' | 'scores'
  >('assignments');
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newClassName, setNewClassName] = useState('');
  const [newClassSubject, setNewClassSubject] = useState('Toán');
  const [newClassGrade, setNewClassGrade] = useState<ExamGrade>('12');
  const [newClassCode, setNewClassCode] = useState('');
  const [newClassDesc, setNewClassDesc] = useState('');
  const [creatingClass, setCreatingClass] = useState(false);

  const [rosterMembers, setRosterMembers] = useState<ClassMember[]>([]);
  const [rosterRequests, setRosterRequests] = useState<ClassJoinRequest[]>([]);
  const [rosterInvites, setRosterInvites] = useState<ClassInvite[]>([]);
  const [rosterAssignments, setRosterAssignments] = useState<ClassAssignment[]>([]);
  const [rosterSubmissions, setRosterSubmissions] = useState<ClassSubmission[]>([]);
  const [loadingRoster, setLoadingRoster] = useState(false);

  const [bulkEmailsInput, setBulkEmailsInput] = useState('');
  const [addingEmails, setAddingEmails] = useState(false);
  const [selectedExamToAssign, setSelectedExamToAssign] = useState<string>('');
  const [assignDueLabel, setAssignDueLabel] = useState('');
  const [assignShowScore, setAssignShowScore] = useState(true);
  const [assignShowExplanation, setAssignShowExplanation] = useState(true);
  const [assigningExam, setAssigningExam] = useState(false);
  const [quickAssigningExamId, setQuickAssigningExamId] = useState<string | null>(null);
  const [unassignedSearch, setUnassignedSearch] = useState('');
  const [unassignedSubject, setUnassignedSubject] = useState('Tất cả');
  const [scoreFilterAssignmentId, setScoreFilterAssignmentId] = useState<string>('all');
  const [selectedProgressStudentUid, setSelectedProgressStudentUid] = useState<string>('');
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [togglingScoreId, setTogglingScoreId] = useState<string | null>(null);
  const [togglingExplanationId, setTogglingExplanationId] = useState<string | null>(null);
  const [inspectingSubmission, setInspectingSubmission] = useState<ClassSubmission | null>(null);
  const [inspectedQuestionsCache, setInspectedQuestionsCache] = useState<
    Record<string, ExamQuestion[]>
  >({});
  const [inspectFallbackCache, setInspectFallbackCache] = useState<
    Record<string, SubmissionFallbackContext>
  >({});
  const [loadingInspectQuestions, setLoadingInspectQuestions] = useState(false);
  const [inspectLoadError, setInspectLoadError] = useState<string | null>(null);
  const [inspectFilter, setInspectFilter] = useState<'all' | 'wrong' | 'correct'>('all');
  const [editingLegacyMistakes, setEditingLegacyMistakes] = useState(false);
  const [manualWrongIds, setManualWrongIds] = useState<string[]>([]);
  const [savingManualMistakes, setSavingManualMistakes] = useState(false);
  const [previewDetailModal, setPreviewDetailModal] = useState<{
    exam: Exam;
    questions: ExamQuestion[];
    teacherAssetExam: Pick<Exam, 'id' | 'isPersonal' | 'isSample'> & { sourceExamId?: string };
  } | null>(null);
  const [loadingPreviewExamId, setLoadingPreviewExamId] = useState<string | null>(null);
  const [loadingPracticeExamId, setLoadingPracticeExamId] = useState<string | null>(null);

  // Student state
  const [enrolledClasses, setEnrolledClasses] = useState<StudentEnrolledClass[]>([]);
  const [studentJoinRequests, setStudentJoinRequests] = useState<ClassJoinRequest[]>([]);
  const [selectedStudentClassId, setSelectedStudentClassId] = useState<string | null>(null);
  const [studentAssignments, setStudentAssignments] = useState<ClassAssignment[]>([]);
  const [studentSubmissions, setStudentSubmissions] = useState<ClassSubmission[]>([]);
  const [studentAssignmentFilter, setStudentAssignmentFilter] = useState<'all' | 'todo' | 'done'>(
    'all',
  );
  const [studentNameInput, setStudentNameInput] = useState(user?.displayName || '');
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [submittingJoin, setSubmittingJoin] = useState(false);
  const [loadingList, setLoadingList] = useState(false);
  const [loadingStudentWorkspace, setLoadingStudentWorkspace] = useState(false);

  useEffect(() => {
    if (user?.displayName) {
      setStudentNameInput((prev) => (prev.trim() ? prev : user.displayName || ''));
    }
  }, [user]);

  const loadOverview = useCallback(async () => {
    if (!user) return;
    setLoadingList(true);
    try {
      if (isAdmin) {
        const list = await fetchTeacherClassrooms();
        setTeacherClasses(list);
        if (list.length > 0) {
          setSelectedClassId((prev) =>
            prev && list.some((c) => c.id === prev) ? prev : list[0].id,
          );
        } else {
          setSelectedClassId(null);
        }
      } else {
        const realAdmin = isUserAdmin(user);
        const [enrolled, reqs, adminClasses] = await Promise.all([
          fetchStudentEnrolledClasses(user.uid),
          fetchStudentJoinRequests(user.uid),
          realAdmin ? fetchTeacherClassrooms() : Promise.resolve([]),
        ]);

        const mergedClasses: StudentEnrolledClass[] = [...enrolled];
        const existingIds = new Set(enrolled.map((c) => c.classId));
        for (const cls of adminClasses) {
          if (existingIds.has(cls.id)) continue;
          mergedClasses.push({
            id: cls.id,
            classId: cls.id,
            className: cls.name,
            subject: cls.subject,
            grade: cls.grade,
            joinCode: cls.joinCode,
            teacherId: cls.teacherId,
            teacherName: cls.teacherName,
            studentUid: user.uid,
          });
        }

        setEnrolledClasses(mergedClasses);
        setStudentJoinRequests(reqs);
        if (mergedClasses.length > 0) {
          setSelectedStudentClassId((prev) =>
            prev && mergedClasses.some((c) => c.classId === prev) ? prev : mergedClasses[0].classId,
          );
        } else {
          setSelectedStudentClassId(null);
        }
      }
    } catch (err) {
      onNotify(formatFirestoreUiError(err, 'Không thể tải danh sách lớp học.'));
    } finally {
      setLoadingList(false);
    }
  }, [user, isAdmin, onNotify]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const loadTeacherRoster = useCallback(async (classId: string) => {
    setLoadingRoster(true);
    try {
      const data = await fetchClassRosterData(classId);
      setRosterMembers(data.members);
      setRosterRequests(data.joinRequests);
      setRosterInvites(data.invites);
      setRosterAssignments(data.assignments);
      setRosterSubmissions(data.submissions);
    } catch (err) {
      onNotify(formatFirestoreUiError(err, 'Không thể tải dữ liệu lớp học.'));
    } finally {
      setLoadingRoster(false);
    }
  }, [onNotify]);

  useEffect(() => {
    if (isAdmin && selectedClassId) {
      loadTeacherRoster(selectedClassId);
    }
  }, [isAdmin, selectedClassId, loadTeacherRoster]);

  const loadStudentWorkspace = useCallback(
    async (classId: string) => {
      if (!user) return;
      setLoadingStudentWorkspace(true);
      try {
        const data = await fetchStudentClassWorkspace(classId, user.uid);
        setStudentAssignments(data.assignments);
        setStudentSubmissions(data.mySubmissions);
      } catch (err) {
        onNotify(formatFirestoreUiError(err, 'Không thể tải đề thi của lớp.'));
      } finally {
        setLoadingStudentWorkspace(false);
      }
    },
    [user, onNotify],
  );

  useEffect(() => {
    if (!isAdmin && user && selectedStudentClassId) {
      loadStudentWorkspace(selectedStudentClassId);
    }
  }, [isAdmin, user, selectedStudentClassId, loadStudentWorkspace]);

  useEffect(() => {
    if (availableExams.length > 0 && !selectedExamToAssign) {
      setSelectedExamToAssign(availableExams[0].id);
    }
  }, [availableExams, selectedExamToAssign]);

  const selectedClassroom = useMemo(
    () => teacherClasses.find((c) => c.id === selectedClassId) || null,
    [teacherClasses, selectedClassId],
  );

  const selectedStudentClass = useMemo(
    () => enrolledClasses.find((c) => c.classId === selectedStudentClassId) || null,
    [enrolledClasses, selectedStudentClassId],
  );

  const pendingJoinRequests = useMemo(
    () => rosterRequests.filter((r) => r.status === 'pending'),
    [rosterRequests],
  );

  const pendingEmailInvites = useMemo(
    () => rosterInvites.filter((inv) => inv.status === 'pending'),
    [rosterInvites],
  );

  const assignedExamIds = useMemo(() => {
    const ids = new Set<string>();
    rosterAssignments.forEach((asg) => {
      if (asg.sourceExamId) ids.add(asg.sourceExamId);
      if (asg.id) ids.add(asg.id);
    });
    return ids;
  }, [rosterAssignments]);

  const isExamAssignedToClass = useCallback(
    (exam: Exam): boolean => {
      const sanitizedId = exam.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
      return assignedExamIds.has(exam.id) || assignedExamIds.has(sanitizedId);
    },
    [assignedExamIds],
  );

  const unassignedExams = useMemo(
    () => availableExams.filter((ex) => !isExamAssignedToClass(ex)),
    [availableExams, isExamAssignedToClass],
  );

  const unassignedSubjects = useMemo(() => {
    const set = new Set<string>(['Tất cả']);
    unassignedExams.forEach((ex) => set.add(ex.subject));
    return Array.from(set);
  }, [unassignedExams]);

  const filteredUnassignedExams = useMemo(() => {
    const q = unassignedSearch.trim().toLowerCase();
    return unassignedExams.filter((ex) => {
      if (unassignedSubject !== 'Tất cả' && ex.subject !== unassignedSubject) return false;
      if (!q) return true;
      return (
        ex.title.toLowerCase().includes(q) ||
        ex.subject.toLowerCase().includes(q) ||
        (ex.sourceCode || '').toLowerCase().includes(q)
      );
    });
  }, [unassignedExams, unassignedSearch, unassignedSubject]);

  const filteredSubmissions = useMemo(() => {
    if (scoreFilterAssignmentId === 'all') return rosterSubmissions;
    return rosterSubmissions.filter((s) => s.assignmentId === scoreFilterAssignmentId);
  }, [rosterSubmissions, scoreFilterAssignmentId]);

  const progressStudentOptions = useMemo(() => {
    const map = new Map<string, string>();
    rosterMembers.forEach((m) => map.set(m.studentUid, m.studentName));
    rosterSubmissions.forEach((s) => {
      if (!map.has(s.studentUid)) map.set(s.studentUid, s.studentName);
    });
    return Array.from(map.entries()).map(([uid, name]) => ({ uid, name }));
  }, [rosterMembers, rosterSubmissions]);

  useEffect(() => {
    if (progressStudentOptions.length === 0) {
      setSelectedProgressStudentUid('');
      return;
    }
    setSelectedProgressStudentUid((prev) => {
      if (prev && progressStudentOptions.some((o) => o.uid === prev)) return prev;
      const withSubmission = rosterSubmissions[0]?.studentUid;
      return withSubmission || progressStudentOptions[0].uid;
    });
  }, [progressStudentOptions, rosterSubmissions]);

  const formatDuration = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}p ${String(s).padStart(2, '0')}s`;
  };

  const toTimestampMs = (val: ClassSubmission['createdAt']): number => {
    if (!val) return 0;
    if (val instanceof Date) return val.getTime();
    if (typeof val === 'object' && 'seconds' in val) return val.seconds * 1000;
    return 0;
  };

  const formatDate = (val: ClassSubmission['createdAt']) => {
    if (!val) return 'Vừa xong';
    if (val instanceof Date) return val.toLocaleDateString('vi-VN');
    if (typeof val === 'object' && 'seconds' in val) {
      return new Date(val.seconds * 1000).toLocaleDateString('vi-VN');
    }
    return 'Vừa xong';
  };

  const selectedStudentProgressPoints = useMemo(() => {
    if (!selectedProgressStudentUid) return [];
    return rosterSubmissions
      .filter((s) => s.studentUid === selectedProgressStudentUid)
      .slice()
      .sort((a, b) => toTimestampMs(a.createdAt) - toTimestampMs(b.createdAt))
      .map((s) => ({
        id: s.id,
        label: s.examTitle,
        score: s.score,
        maxScore: s.maxScore || 10,
        part1Score: s.part1Score,
        part2Score: s.part2Score,
        part3Score: s.part3Score,
        dateLabel: formatDate(s.createdAt),
      }));
  }, [rosterSubmissions, selectedProgressStudentUid]);

  const handleCopyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(code);
      window.setTimeout(() => setCopiedCode(null), 2000);
    } catch {
      onNotify(`Mã lớp học: ${code}`);
    }
  };

  if (!user) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-4">
        <Users className="w-9 h-9 text-blue-700 mx-auto" />
        <h2 className="text-xl font-display font-bold text-slate-900">
          Đăng nhập để tham gia Lớp học
        </h2>
        <p className="text-sm text-slate-600 max-w-md mx-auto">
          Học sinh có thể nhập mã lớp học do giáo viên cung cấp để làm đề thi theo từng lớp và theo dõi kết quả.
        </p>
        <button
          type="button"
          onClick={onRequestSignIn}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-blue-700 text-white text-sm font-semibold hover:bg-blue-800 transition-colors"
        >
          <LogIn className="w-4 h-4" />
          Đăng nhập bằng Google
        </button>
      </div>
    );
  }

  // ============================
  // STUDENT VIEW (Non-Admin Only)
  // ============================
  if (!isAdmin) {
    const handleStudentJoinSubmit = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!studentNameInput.trim() || !joinCodeInput.trim()) return;
      setSubmittingJoin(true);
      try {
        const res = await requestJoinClassByCode(user, joinCodeInput, studentNameInput);
        setJoinCodeInput('');
        if (res.status === 'already_member') {
          onNotify(`Bạn đã là thành viên của lớp "${res.className}".`);
        } else if (res.status === 'already_pending') {
          onNotify(`Yêu cầu tham gia lớp "${res.className}" của bạn đang chờ Admin duyệt.`);
        } else {
          onNotify(
            `Đã gửi yêu cầu tham gia lớp "${res.className}" với tên "${studentNameInput.trim()}". Vui lòng đợi Admin duyệt.`,
          );
        }
        await loadOverview();
      } catch (err) {
        onNotify(formatFirestoreUiError(err, 'Không thể tham gia lớp học.'));
      } finally {
        setSubmittingJoin(false);
      }
    };

    const visiblePendingRequests = studentJoinRequests.filter((r) => r.status !== 'approved');

    return (
      <div className="space-y-6">
        {/* Join Class By Name + Code Banner */}
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="space-y-1">
            <h2 className="text-2xl font-display font-bold text-slate-900">
              Lớp học của tôi
            </h2>
            <p className="text-sm text-slate-600">
              Nhập họ và tên đầy đủ cùng mã lớp học do giáo viên (Admin) cung cấp, sau đó đợi duyệt để vào lớp làm bài.
            </p>
          </div>

          <form
            onSubmit={handleStudentJoinSubmit}
            className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
          >
            <div className="md:col-span-5 space-y-1">
              <label className="text-xs font-medium text-slate-600">
                Họ và tên học sinh *
              </label>
              <div className="relative">
                <UserIcon className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  required
                  value={studentNameInput}
                  onChange={(e) => setStudentNameInput(e.target.value)}
                  placeholder="Nhập họ tên của bạn (VD: Nguyễn Văn A)"
                  maxLength={120}
                  className="pl-9 pr-3 py-2.5 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 w-full focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>

            <div className="md:col-span-4 space-y-1">
              <label className="text-xs font-medium text-slate-600">
                Mã lớp học *
              </label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  required
                  value={joinCodeInput}
                  onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                  placeholder="Nhập mã lớp (VD: K9X4M2)"
                  maxLength={12}
                  className="pl-9 pr-3 py-2.5 rounded-lg border border-slate-300 bg-white font-mono-code text-sm uppercase text-slate-900 w-full focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>

            <div className="md:col-span-3">
              <button
                type="submit"
                disabled={submittingJoin || !studentNameInput.trim() || !joinCodeInput.trim()}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-blue-700 text-white text-sm font-semibold hover:bg-blue-800 disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <Send className="w-4 h-4" />
                {submittingJoin ? 'Đang gửi...' : 'Gửi yêu cầu vào lớp'}
              </button>
            </div>
          </form>
        </section>

        {/* Pending / Rejected Join Requests */}
        {visiblePendingRequests.length > 0 && (
          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-sm font-display font-bold text-slate-900">
                Yêu cầu tham gia lớp đang chờ duyệt
              </h3>
              <button
                type="button"
                onClick={() => loadOverview()}
                disabled={loadingList}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 hover:text-blue-800 disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingList ? 'animate-spin' : ''}`} />
                Kiểm tra duyệt
              </button>
            </div>
            <div className="divide-y divide-slate-100">
              {visiblePendingRequests.map((req) => (
                <div
                  key={req.id}
                  className="py-2.5 flex flex-wrap items-center justify-between gap-3 text-sm"
                >
                  <div className="flex items-center gap-2 text-slate-800">
                    <span className="font-semibold">{req.className}</span>
                    <span className="text-slate-300" aria-hidden="true">·</span>
                    <span className="font-mono-code text-xs text-slate-500">
                      Mã: {req.joinCode}
                    </span>
                    {req.teacherName && (
                      <>
                        <span className="text-slate-300" aria-hidden="true">·</span>
                        <span className="text-xs text-slate-500">GV: {req.teacherName}</span>
                      </>
                    )}
                  </div>
                  <span
                    className={`text-xs font-semibold ${
                      req.status === 'rejected' ? 'text-red-600' : 'text-amber-700'
                    }`}
                  >
                    {req.status === 'rejected' ? 'Đã bị từ chối' : 'Đang đợi Admin duyệt'}
                  </span>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Enrolled Classes + Assigned Exams */}
        {loadingList ? (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
            Đang tải lớp học của bạn...
          </div>
        ) : enrolledClasses.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-12 text-center space-y-3">
            <BookOpen className="w-8 h-8 text-slate-400 mx-auto" />
            <div className="text-base font-display font-bold text-slate-900">
              Bạn chưa tham gia lớp học nào
            </div>
            <p className="text-sm text-slate-500 max-w-md mx-auto">
              Hãy nhập mã lớp học ở khung phía trên để gửi yêu cầu vào lớp, hoặc đợi giáo viên thêm email của bạn vào danh sách lớp.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Enrolled Class List */}
            <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-4 space-y-2">
              <div className="px-2 pb-2 border-b border-slate-100 text-xs font-semibold text-slate-500">
                Danh sách lớp đã tham gia ({enrolledClasses.length})
              </div>
              {enrolledClasses.map((cls) => {
                const active = cls.classId === selectedStudentClassId;
                return (
                  <button
                    key={cls.classId}
                    type="button"
                    onClick={() => setSelectedStudentClassId(cls.classId)}
                    className={`w-full text-left p-3.5 rounded-lg border transition-colors ${
                      active
                        ? 'border-blue-600 bg-blue-50/70 text-slate-900'
                        : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                    }`}
                  >
                    <div className="font-display font-bold text-sm truncate">
                      {cls.className}
                    </div>
                    <div className="text-xs text-slate-500 mt-1 flex items-center gap-1.5">
                      <span className="font-medium text-blue-700">{cls.subject}</span>
                      <span aria-hidden="true">·</span>
                      <span>{getGradeLabel(cls.grade)}</span>
                      <span aria-hidden="true">·</span>
                      <span className="truncate">GV: {cls.teacherName}</span>
                    </div>
                  </button>
                );
              })}
            </aside>

            {/* Student View of Selected Class */}
            <div className="lg:col-span-8 space-y-5">
              {selectedStudentClass && (
                <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
                    <div>
                      <h3 className="text-xl font-display font-bold text-slate-900">
                        {selectedStudentClass.className}
                      </h3>
                      <div className="text-xs text-slate-500 mt-1 flex items-center gap-2">
                        <span className="font-semibold text-blue-700">
                          {selectedStudentClass.subject}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{getGradeLabel(selectedStudentClass.grade)}</span>
                        <span aria-hidden="true">·</span>
                        <span>Giáo viên: {selectedStudentClass.teacherName}</span>
                      </div>
                    </div>
                  </div>

                  {(() => {
                    const completedIds = new Set(studentSubmissions.map((s) => s.assignmentId));
                    const doneCount = studentAssignments.filter((a) =>
                      completedIds.has(a.id),
                    ).length;
                    const todoCount = Math.max(0, studentAssignments.length - doneCount);
                    const visibleAssignments = studentAssignments.filter((a) => {
                      const isDone = completedIds.has(a.id);
                      if (studentAssignmentFilter === 'done') return isDone;
                      if (studentAssignmentFilter === 'todo') return !isDone;
                      return true;
                    });

                    return (
                      <div className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="flex flex-wrap items-center gap-2">
                            <h4 className="text-sm font-display font-bold text-slate-900">
                              Đề thi được giao trong lớp
                            </h4>
                            {studentAssignments.length > 0 && (
                              <>
                                <span className="text-slate-300" aria-hidden="true">
                                  ·
                                </span>
                                <span className="text-xs font-semibold text-emerald-700 tabular-nums">
                                  Đã làm {doneCount}/{studentAssignments.length} đề
                                </span>
                              </>
                            )}
                          </div>

                          {studentAssignments.length > 0 && (
                            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                              {(
                                [
                                  {
                                    id: 'all',
                                    label: `Tất cả (${studentAssignments.length})`,
                                  },
                                  { id: 'todo', label: `Chưa làm (${todoCount})` },
                                  { id: 'done', label: `Đã làm (${doneCount})` },
                                ] as const
                              ).map((tab) => (
                                <button
                                  key={tab.id}
                                  type="button"
                                  onClick={() => setStudentAssignmentFilter(tab.id)}
                                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                                    studentAssignmentFilter === tab.id
                                      ? 'bg-white text-slate-900 shadow-sm'
                                      : 'text-slate-600 hover:text-slate-900'
                                  }`}
                                >
                                  {tab.label}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>

                        {loadingStudentWorkspace ? (
                          <div className="py-8 text-center text-sm text-slate-500">
                            Đang tải đề thi của lớp...
                          </div>
                        ) : studentAssignments.length === 0 ? (
                          <div className="py-8 text-center text-sm text-slate-500 border border-dashed border-slate-200 rounded-lg">
                            Giáo viên chưa giao đề thi nào cho lớp này.
                          </div>
                        ) : visibleAssignments.length === 0 ? (
                          <div className="py-8 text-center text-sm text-slate-500 border border-dashed border-slate-200 rounded-lg">
                            {studentAssignmentFilter === 'todo'
                              ? 'Tuyệt vời! Bạn đã làm hết tất cả đề được giao trong lớp này.'
                              : 'Bạn chưa hoàn thành đề thi nào trong lớp này.'}
                          </div>
                        ) : (
                          <div className="space-y-3">
                            {visibleAssignments.map((asg) => {
                              const mySubs = studentSubmissions.filter(
                                (s) => s.assignmentId === asg.id,
                              );
                              const isCompleted = mySubs.length > 0;
                              const myBest = mySubs
                                .slice()
                                .sort((a, b) => b.score - a.score)[0];
                              const safePdf = getSafePdfHref(asg.pdfUrl);
                              const canShowScore = asg.showScoreToStudent !== false;

                              return (
                                <div
                                  key={asg.id}
                                  className={`p-4 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-colors ${
                                    isCompleted
                                      ? 'border-emerald-200 bg-emerald-50/20 hover:border-emerald-300'
                                      : 'border-slate-200 bg-white hover:border-slate-300'
                                  }`}
                                >
                                  <div className="space-y-1.5 min-w-0">
                                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                                      {isCompleted ? (
                                        <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                          <span>
                                            Đã làm
                                            {mySubs.length > 1 ? ` (${mySubs.length} lần)` : ''}
                                          </span>
                                        </span>
                                      ) : (
                                        <span className="inline-flex items-center gap-1 font-semibold text-amber-700">
                                          <Clock className="w-3.5 h-3.5 shrink-0" />
                                          <span>Chưa làm</span>
                                        </span>
                                      )}
                                      <span aria-hidden="true">·</span>
                                      <span className="font-semibold text-blue-700">
                                        {asg.subject}
                                      </span>
                                      <span aria-hidden="true">·</span>
                                      <span className="tabular-nums">
                                        {formatDurationLabel(asg.durationMinutes)}
                                      </span>
                                      <span aria-hidden="true">·</span>
                                      <span className="font-medium text-slate-700">
                                        {getExamFormatLabel(resolveExamFormat(asg))}
                                      </span>
                                      <span aria-hidden="true">·</span>
                                      <span className="tabular-nums">
                                        {formatExamStructureSummary(asg)}
                                      </span>
                                      {asg.dueDateLabel && (
                                        <>
                                          <span aria-hidden="true">·</span>
                                          <span className="text-amber-700 font-medium">
                                            {asg.dueDateLabel}
                                          </span>
                                        </>
                                      )}
                                    </div>

                                    <div className="font-display font-bold text-base text-slate-900">
                                      {asg.title}
                                    </div>

                                    {asg.showExplanationToStudent === false && (
                                      <div className="text-xs text-slate-500 flex items-center gap-1.5">
                                        <EyeOff className="w-3.5 h-3.5 shrink-0" />
                                        <span>Giáo viên đang ẩn lời giải chi tiết cho đề này</span>
                                      </div>
                                    )}

                                    {myBest &&
                                      (canShowScore ? (
                                        <div className="text-xs font-medium text-emerald-700 flex items-center gap-1.5 tabular-nums">
                                          <Award className="w-3.5 h-3.5 shrink-0" />
                                          Điểm cao nhất của bạn: {myBest.score}/{myBest.maxScore}{' '}
                                          đ ({myBest.correctCount}/{myBest.totalCount} câu đúng)
                                        </div>
                                      ) : (
                                        <div className="text-xs font-medium text-slate-600 flex items-center gap-1.5">
                                          <EyeOff className="w-3.5 h-3.5 shrink-0" />
                                          Đã nộp bài · Giáo viên đang tạm ẩn điểm đề này
                                        </div>
                                      ))}
                                  </div>

                                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                                    {safePdf && (
                                      <a
                                        href={safePdf}
                                        download={asg.pdfFileName || `${asg.title}.pdf`}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-lg border border-blue-200 bg-blue-50 text-blue-800 text-xs sm:text-sm font-semibold hover:bg-blue-100 transition-colors whitespace-nowrap shrink-0"
                                        title="Tải file PDF đề thi trước khi làm"
                                      >
                                        <Download className="w-4 h-4" />
                                        <span>Tải PDF</span>
                                      </a>
                                    )}

                                    <button
                                      type="button"
                                      onClick={() =>
                                        onStartAssignedExam({
                                          ...asg,
                                          classId: selectedStudentClass.classId,
                                          assignmentId: asg.id,
                                        })
                                      }
                                      className={`inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                                        isCompleted
                                          ? 'border border-emerald-300 bg-white text-emerald-800 hover:bg-emerald-50'
                                          : 'bg-slate-900 text-white hover:bg-blue-700'
                                      }`}
                                    >
                                      <span>{isCompleted ? 'Làm lại đề' : 'Vào phòng thi'}</span>
                                      <ArrowRight className="w-4 h-4" />
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {(() => {
                    const visibleStudentSubmissions = studentSubmissions.filter((s) => {
                      const matchingAsg = studentAssignments.find((a) => a.id === s.assignmentId);
                      return matchingAsg ? matchingAsg.showScoreToStudent !== false : true;
                    });
                    if (visibleStudentSubmissions.length === 0) return null;
                    return (
                      <ScoreProgressChart
                        title="Biểu đồ tiến độ điểm của bạn trong lớp"
                        subtitle="Theo dõi điểm các đề đã nộp được phép hiển thị điểm trong lớp này (quy đổi về thang 10)."
                        points={visibleStudentSubmissions
                          .slice()
                          .sort((a, b) => toTimestampMs(a.createdAt) - toTimestampMs(b.createdAt))
                          .map((s) => ({
                            id: s.id,
                            label: s.examTitle,
                            score: s.score,
                            maxScore: s.maxScore || 10,
                            part1Score: s.part1Score,
                            part2Score: s.part2Score,
                            part3Score: s.part3Score,
                            dateLabel: formatDate(s.createdAt),
                          }))}
                      />
                    );
                  })()}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  // ============================
  // TEACHER / ADMIN VIEW
  // ============================
  const handleCreateClassroom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newClassName.trim()) return;
    setCreatingClass(true);
    try {
      const created = await createClassroom({
        user,
        name: newClassName,
        subject: newClassSubject,
        grade: newClassGrade,
        description: newClassDesc,
        customCode: newClassCode,
      });
      setNewClassName('');
      setNewClassCode('');
      setNewClassDesc('');
      setShowCreateForm(false);
      await loadOverview();
      setSelectedClassId(created.id);
      onNotify(`Đã tạo lớp "${created.name}" với mã lớp ${created.joinCode}`);
    } catch (err) {
      onNotify(formatFirestoreUiError(err, 'Không thể tạo lớp học.'));
    } finally {
      setCreatingClass(false);
    }
  };

  const handleBulkAddEmails = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedClassroom || !bulkEmailsInput.trim()) return;
    setAddingEmails(true);
    try {
      const result = await addStudentInvitesByEmails({
        teacherUser: user,
        classroom: selectedClassroom,
        rawEmails: bulkEmailsInput,
        existingMemberEmails: rosterMembers.map((m) => m.studentEmail),
        existingPendingEmails: pendingEmailInvites.map((i) => i.email),
      });
      setBulkEmailsInput('');
      await loadTeacherRoster(selectedClassroom.id);
      onNotify(
        `Đã thêm ${result.addedCount} email học sinh vào danh sách lớp${
          result.skippedCount > 0 ? ` (bỏ qua ${result.skippedCount} email trùng)` : ''
        }. Học sinh sẽ tự động vào lớp khi đăng nhập bằng email đó.`,
      );
    } catch (err) {
      onNotify(formatFirestoreUiError(err, 'Không thể thêm học sinh.'));
    } finally {
      setAddingEmails(false);
    }
  };

  const handleAssignExam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedClassroom || !selectedExamToAssign) return;
    const sourceExam = availableExams.find((ex) => ex.id === selectedExamToAssign);
    if (!sourceExam) return;
    setAssigningExam(true);
    try {
      await assignExamToClass({
        user,
        classroom: selectedClassroom,
        sourceExam,
        dueDateLabel: assignDueLabel,
        showScoreToStudent: assignShowScore,
        showExplanationToStudent: assignShowExplanation,
      });
      setAssignDueLabel('');
      await Promise.all([loadTeacherRoster(selectedClassroom.id), loadOverview()]);
      onNotify(`Đã giao đề "${sourceExam.title}" cho lớp ${selectedClassroom.name}.`);
    } catch (err) {
      onNotify(formatFirestoreUiError(err, 'Không thể giao đề cho lớp.'));
    } finally {
      setAssigningExam(false);
    }
  };

  const handleQuickAssignExam = async (sourceExam: Exam) => {
    if (!selectedClassroom) return;
    setQuickAssigningExamId(sourceExam.id);
    try {
      await assignExamToClass({
        user,
        classroom: selectedClassroom,
        sourceExam,
        dueDateLabel: assignDueLabel,
        showScoreToStudent: assignShowScore,
        showExplanationToStudent: assignShowExplanation,
      });
      await Promise.all([loadTeacherRoster(selectedClassroom.id), loadOverview()]);
      onNotify(`Đã giao đề "${sourceExam.title}" cho lớp ${selectedClassroom.name}.`);
    } catch (err) {
      onNotify(formatFirestoreUiError(err, 'Không thể giao đề cho lớp.'));
    } finally {
      setQuickAssigningExamId(null);
    }
  };

  const handleToggleAssignmentScoreVisibility = async (asg: ClassAssignment) => {
    if (!selectedClassroom) return;
    const nextVisible = !(asg.showScoreToStudent !== false);
    setTogglingScoreId(asg.id);
    try {
      await updateClassAssignmentScoreVisibility(selectedClassroom.id, asg.id, nextVisible);
      await loadTeacherRoster(selectedClassroom.id);
      onNotify(
        nextVisible
          ? `Đã bật hiển thị điểm cho học sinh ở đề "${asg.title}".`
          : `Đã ẩn điểm với học sinh ở đề "${asg.title}".`,
      );
    } catch (err) {
      onNotify(formatFirestoreUiError(err, 'Không thể cập nhật chế độ hiển thị điểm.'));
    } finally {
      setTogglingScoreId(null);
    }
  };

  const handleStartAdminPracticeExam = async (targetExam: Exam, sourceExamId?: string) => {
    if (!onStartAdminPractice) return;
    setLoadingPracticeExamId(targetExam.id);
    try {
      let loaded = await fetchExamQuestions(targetExam, user.uid).catch(() => []);
      if (loaded.length === 0 && sourceExamId) {
        const sourceFromList = availableExams.find((e) => e.id === sourceExamId);
        const sourceCandidate: Exam = sourceFromList || {
          ...targetExam,
          id: sourceExamId,
          classId: undefined,
          assignmentId: undefined,
        };
        loaded = await fetchExamQuestions(sourceCandidate, user.uid).catch(() => []);
      }
      if (loaded.length === 0) {
        onNotify('Không tìm thấy câu hỏi nào trong đề thi này.');
        return;
      }
      onStartAdminPractice(targetExam, loaded);
    } catch (err) {
      onNotify(formatFirestoreUiError(err, 'Không thể mở chế độ làm đề từng câu.'));
    } finally {
      setLoadingPracticeExamId(null);
    }
  };

  const handlePreviewExamDetail = async (targetExam: Exam, sourceExamId?: string) => {
    setLoadingPreviewExamId(targetExam.id);
    try {
      let loaded = await fetchExamQuestions(targetExam, user.uid).catch(() => []);
      if (loaded.length === 0 && sourceExamId) {
        const sourceFromList = availableExams.find((e) => e.id === sourceExamId);
        const sourceCandidate: Exam = sourceFromList || {
          ...targetExam,
          id: sourceExamId,
          classId: undefined,
          assignmentId: undefined,
        };
        loaded = await fetchExamQuestions(sourceCandidate, user.uid).catch(() => []);
      }
      if (loaded.length === 0) {
        onNotify('Không tìm thấy câu hỏi nào trong đề thi này.');
        return;
      }
      const resolvedSource =
        (sourceExamId
          ? availableExams.find(
              (e) =>
                e.id === sourceExamId ||
                e.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120) === sourceExamId,
            )
          : undefined) ||
        availableExams.find(
          (e) => normalizeTitleKey(e.title) === normalizeTitleKey(targetExam.title),
        );

      const teacherAssetExam: Pick<Exam, 'id' | 'isPersonal' | 'isSample'> & {
        sourceExamId?: string;
      } = resolvedSource
        ? {
            id: resolvedSource.id,
            isPersonal: resolvedSource.isPersonal,
            isSample: resolvedSource.isSample,
            sourceExamId: sourceExamId || resolvedSource.id,
          }
        : sourceExamId
          ? {
              id: sourceExamId,
              isPersonal: targetExam.isPersonal,
              isSample: false,
              sourceExamId,
            }
          : {
              id: targetExam.id,
              isPersonal: targetExam.isPersonal,
              isSample: targetExam.isSample,
            };

      setPreviewDetailModal({ exam: targetExam, questions: loaded, teacherAssetExam });
    } catch (err) {
      onNotify(formatFirestoreUiError(err, 'Không thể tải thông tin chi tiết của đề thi.'));
    } finally {
      setLoadingPreviewExamId((cur) => (cur === targetExam.id ? null : cur));
    }
  };

  const handleToggleAssignmentExplanationVisibility = async (asg: ClassAssignment) => {
    if (!selectedClassroom) return;
    const nextVisible = !(asg.showExplanationToStudent !== false);
    setTogglingExplanationId(asg.id);
    try {
      await updateClassAssignmentExplanationVisibility(
        selectedClassroom.id,
        asg.id,
        nextVisible,
      );
      await loadTeacherRoster(selectedClassroom.id);
      onNotify(
        nextVisible
          ? `Đã bật hiển thị lời giải chi tiết cho học sinh ở đề "${asg.title}".`
          : `Đã tắt hiển thị lời giải chi tiết với học sinh ở đề "${asg.title}".`,
      );
    } catch (err) {
      onNotify(formatFirestoreUiError(err, 'Không thể cập nhật chế độ hiển thị lời giải chi tiết.'));
    } finally {
      setTogglingExplanationId(null);
    }
  };

  const normalizeTitleKey = (s?: string) =>
    (s || '')
      .trim()
      .replace(/\s+/g, ' ')
      .replace(/\s*-\s*/g, '-')
      .toLowerCase();

  const handleInspectSubmission = async (
    sub: ClassSubmission,
    initialFilter: 'all' | 'wrong' | 'correct' = 'all',
  ) => {
    setInspectingSubmission(sub);
    setInspectFilter(initialFilter);
    setInspectLoadError(null);
    setEditingLegacyMistakes(false);

    const cachedQuestions = inspectedQuestionsCache[sub.assignmentId];
    const cachedFallback = inspectFallbackCache[sub.id];
    if (cachedQuestions && (sub.answersSummary || cachedFallback)) {
      if (cachedFallback && cachedQuestions.length > 0) {
        const orders = new Set(cachedFallback.wrongBankMatches.map((w) => w.questionOrder));
        setManualWrongIds(cachedQuestions.filter((q) => orders.has(q.order)).map((q) => q.id));
      } else {
        setManualWrongIds([]);
      }
      return;
    }

    setLoadingInspectQuestions(true);
    try {
      const matchedAsg = rosterAssignments.find((a) => a.id === sub.assignmentId);

      const loadQuestionsWithFallback = async (): Promise<ExamQuestion[]> => {
        if (cachedQuestions && cachedQuestions.length > 0) return cachedQuestions;

        const targetExam: Exam = matchedAsg
          ? { ...matchedAsg, classId: sub.classId, assignmentId: matchedAsg.id }
          : {
              id: sub.assignmentId,
              classId: sub.classId,
              assignmentId: sub.assignmentId,
              title: sub.examTitle,
              subject: sub.subject,
              grade: selectedClassroom?.grade || '12',
              durationMinutes: 90,
              status: 'published',
              totalQuestions: sub.totalCount,
              part1Count: 0,
              part2Count: 0,
              part3Count: 0,
              authorId: user.uid,
            };

        let loaded = await fetchExamQuestions(targetExam, user.uid).catch(() => []);
        if (loaded.length === 0 && matchedAsg?.sourceExamId) {
          const sourceFromList = availableExams.find((e) => e.id === matchedAsg.sourceExamId);
          const sourceCandidate: Exam = sourceFromList || {
            ...targetExam,
            id: matchedAsg.sourceExamId,
            classId: undefined,
            assignmentId: undefined,
          };
          loaded = await fetchExamQuestions(sourceCandidate, user.uid).catch(() => []);
        }
        if (loaded.length === 0) {
          const titleKey = normalizeTitleKey(sub.examTitle);
          const titleMatched = availableExams.find((e) => normalizeTitleKey(e.title) === titleKey);
          if (titleMatched) {
            loaded = await fetchExamQuestions(titleMatched, user.uid).catch(() => []);
          }
        }
        return loaded;
      };

      const loadFallbackContext = async (): Promise<SubmissionFallbackContext | null> => {
        if (sub.answersSummary) return null;
        if (cachedFallback) return cachedFallback;
        return fetchStudentSubmissionFallbackContext({
          adminUser: user,
          studentUid: sub.studentUid,
          assignmentId: sub.assignmentId,
          sourceExamId: matchedAsg?.sourceExamId,
          examTitle: sub.examTitle,
          score: sub.score,
          createdAt: sub.createdAt,
        });
      };

      const [loadedQuestions, fallbackCtx] = await Promise.all([
        loadQuestionsWithFallback(),
        loadFallbackContext(),
      ]);

      setInspectedQuestionsCache((prev) => ({
        ...prev,
        [sub.assignmentId]: loadedQuestions,
      }));
      if (fallbackCtx) {
        setInspectFallbackCache((prev) => ({
          ...prev,
          [sub.id]: fallbackCtx,
        }));
        const orders = new Set(fallbackCtx.wrongBankMatches.map((w) => w.questionOrder));
        setManualWrongIds(loadedQuestions.filter((q) => orders.has(q.order)).map((q) => q.id));
      } else {
        setManualWrongIds([]);
      }
    } catch (err) {
      setInspectLoadError(
        formatFirestoreUiError(err, 'Không thể tải danh sách câu hỏi của bài nộp này.'),
      );
    } finally {
      setLoadingInspectQuestions(false);
    }
  };

  const handleToggleManualWrongId = (questionId: string) => {
    setManualWrongIds((prev) =>
      prev.includes(questionId) ? prev.filter((id) => id !== questionId) : [...prev, questionId],
    );
  };

  const handleSaveManualWrongQuestions = async () => {
    if (!inspectingSubmission) return;
    const questions = inspectedQuestionsCache[inspectingSubmission.assignmentId] || [];
    if (questions.length === 0) return;

    const matchedAsg = rosterAssignments.find((a) => a.id === inspectingSubmission.assignmentId);
    const existingWrong = inspectFallbackCache[inspectingSubmission.id]?.wrongBankMatches || [];

    setSavingManualMistakes(true);
    try {
      await saveAdminStudentMistakesForSubmission({
        adminUser: user,
        studentUid: inspectingSubmission.studentUid,
        examId: inspectingSubmission.assignmentId,
        sourceExamId: matchedAsg?.sourceExamId,
        examTitle: inspectingSubmission.examTitle,
        subject: inspectingSubmission.subject,
        questions,
        selectedWrongIds: manualWrongIds,
        existingWrongMatches: existingWrong,
      });

      const refreshed = await fetchStudentSubmissionFallbackContext({
        adminUser: user,
        studentUid: inspectingSubmission.studentUid,
        assignmentId: inspectingSubmission.assignmentId,
        sourceExamId: matchedAsg?.sourceExamId,
        examTitle: inspectingSubmission.examTitle,
        score: inspectingSubmission.score,
        createdAt: inspectingSubmission.createdAt,
      });

      setInspectFallbackCache((prev) => ({
        ...prev,
        [inspectingSubmission.id]: refreshed,
      }));
      setEditingLegacyMistakes(false);
      setInspectFilter('wrong');
      onNotify(
        `Đã lưu ${manualWrongIds.length} câu sai cho học sinh ${inspectingSubmission.studentName}.`,
      );
    } catch (err) {
      onNotify(formatFirestoreUiError(err, 'Không thể lưu danh sách câu sai cho học sinh.'));
    } finally {
      setSavingManualMistakes(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Teacher Header */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-display font-bold text-slate-900">
            Quản lý lớp học &amp; Giao đề theo lớp
          </h2>
          <p className="text-sm text-slate-600 mt-1">
            Tạo lớp học với mã tham gia riêng, duyệt học sinh xin vào lớp, thêm hàng loạt học sinh theo email và theo dõi bảng điểm THPT 2025.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowCreateForm((v) => !v)}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-blue-700 text-white text-sm font-semibold hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          {showCreateForm ? 'Đóng biểu mẫu' : 'Tạo lớp học mới'}
        </button>
      </section>

      {/* Create Classroom Modal/Panel */}
      {showCreateForm && (
        <form
          onSubmit={handleCreateClassroom}
          className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
        >
          <h3 className="text-base font-display font-bold text-slate-900">
            Thông tin lớp học mới
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="lg:col-span-2 space-y-1">
              <label className="text-xs font-medium text-slate-600">Tên lớp học *</label>
              <input
                type="text"
                required
                value={newClassName}
                onChange={(e) => setNewClassName(e.target.value)}
                placeholder="VD: Toán 12A1 — Ôn thi THPT 2026"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-600">Môn học</label>
              <input
                type="text"
                required
                value={newClassSubject}
                onChange={(e) => setNewClassSubject(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-600">Khối lớp</label>
              <select
                value={newClassGrade}
                onChange={(e) => setNewClassGrade(e.target.value as ExamGrade)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
              >
                <option value="12">Lớp 12</option>
                <option value="THPTQG">Thi thử THPT QG</option>
                <option value="11">Lớp 11</option>
                <option value="10">Lớp 10</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-600">
                Mã lớp (để trống để tự sinh)
              </label>
              <input
                type="text"
                value={newClassCode}
                onChange={(e) => setNewClassCode(e.target.value.toUpperCase())}
                placeholder="VD: TOAN12A1"
                maxLength={12}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 font-mono-code text-sm uppercase text-slate-900"
              />
            </div>
            <div className="lg:col-span-3 space-y-1">
              <label className="text-xs font-medium text-slate-600">Mô tả ngắn (tùy chọn)</label>
              <input
                type="text"
                value={newClassDesc}
                onChange={(e) => setNewClassDesc(e.target.value)}
                placeholder="Lịch kiểm tra định kỳ hoặc ghi chú cho học sinh..."
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm text-slate-900"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={creatingClass || !newClassName.trim()}
              className="px-5 py-2 rounded-lg bg-blue-700 text-white text-xs sm:text-sm font-semibold hover:bg-blue-800 disabled:opacity-50"
            >
              {creatingClass ? 'Đang tạo lớp...' : 'Xác nhận tạo lớp'}
            </button>
          </div>
        </form>
      )}

      {/* Teacher Class List & Workspace */}
      {loadingList ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
          Đang tải danh sách lớp học...
        </div>
      ) : teacherClasses.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center space-y-3">
          <Users className="w-8 h-8 text-slate-400 mx-auto" />
          <div className="text-base font-display font-bold text-slate-900">
            Chưa có lớp học nào
          </div>
          <p className="text-sm text-slate-500 max-w-md mx-auto">
            Bấm &quot;Tạo lớp học mới&quot; để khởi tạo lớp học đầu tiên, lấy mã lớp gửi học sinh và giao đề thi riêng cho lớp.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Classroom List */}
          <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
            <div className="px-2 pb-2 border-b border-slate-100 text-xs font-semibold text-slate-500">
              Các lớp đang quản lý ({teacherClasses.length})
            </div>
            {teacherClasses.map((cls) => {
              const active = cls.id === selectedClassId;
              return (
                <div
                  key={cls.id}
                  onClick={() => setSelectedClassId(cls.id)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') setSelectedClassId(cls.id);
                  }}
                  className={`p-3.5 rounded-lg border cursor-pointer transition-colors ${
                    active
                      ? 'border-blue-600 bg-blue-50/70'
                      : 'border-slate-200 bg-white hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="font-display font-bold text-sm text-slate-900 line-clamp-1">
                      {cls.name}
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleCopyCode(cls.joinCode);
                      }}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 hover:bg-slate-200 font-mono-code text-[11px] font-semibold text-slate-700 shrink-0"
                      title="Sao chép mã lớp"
                    >
                      {copiedCode === cls.joinCode ? (
                        <Check className="w-3 h-3 text-emerald-600" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                      {cls.joinCode}
                    </button>
                  </div>
                  <div className="text-xs text-slate-500 mt-1.5 flex items-center gap-1.5 tabular-nums">
                    <span className="font-medium text-blue-700">{cls.subject}</span>
                    <span aria-hidden="true">·</span>
                    <span>{getGradeLabel(cls.grade)}</span>
                    <span aria-hidden="true">·</span>
                    <span>{cls.assignmentCount} đề</span>
                  </div>
                </div>
              );
            })}
          </aside>

          {/* Right: Selected Classroom Detail */}
          <div className="lg:col-span-8 space-y-5">
            {selectedClassroom && (
              <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
                {/* Classroom Header */}
                <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-100">
                  <div className="space-y-1">
                    <h3 className="text-xl font-display font-bold text-slate-900">
                      {selectedClassroom.name}
                    </h3>
                    <div className="text-xs text-slate-500 flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-blue-700">
                        {selectedClassroom.subject}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{getGradeLabel(selectedClassroom.grade)}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{rosterMembers.length} học sinh</span>
                      {pendingJoinRequests.length > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-semibold text-amber-700 tabular-nums">
                            {pendingJoinRequests.length} chờ duyệt
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleCopyCode(selectedClassroom.joinCode)}
                      className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-mono-code font-semibold text-slate-800 hover:bg-slate-100"
                    >
                      <span>Mã lớp: {selectedClassroom.joinCode}</span>
                      {copiedCode === selectedClassroom.joinCode ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5 text-slate-500" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={async () => {
                        await deleteClassroom(selectedClassroom);
                        await loadOverview();
                        onNotify(`Đã xóa lớp "${selectedClassroom.name}".`);
                      }}
                      className="p-2 rounded-lg border border-slate-200 text-slate-400 hover:text-red-600 hover:bg-red-50"
                      title="Xóa lớp học"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Sub-tabs */}
                <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg max-w-full">
                  {(
                    [
                      {
                        id: 'assignments',
                        label: `Đề thi đã giao (${rosterAssignments.length})`,
                      },
                      {
                        id: 'unassigned',
                        label: `Đề chưa giao (${unassignedExams.length})`,
                      },
                      {
                        id: 'students',
                        label: `Học sinh & Duyệt mã (${rosterMembers.length}${
                          pendingJoinRequests.length > 0 ? ` + ${pendingJoinRequests.length} chờ` : ''
                        })`,
                      },
                      {
                        id: 'scores',
                        label: `Bảng điểm & Tiến độ (${rosterSubmissions.length})`,
                      },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setTeacherSubTab(tab.id)}
                      className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                        teacherSubTab === tab.id
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                {loadingRoster ? (
                  <div className="py-10 text-center text-sm text-slate-500">
                    Đang tải dữ liệu lớp học...
                  </div>
                ) : (
                  <>
                    {/* SUB-TAB 1: ASSIGNMENTS */}
                    {teacherSubTab === 'assignments' && (
                      <div className="space-y-5">
                        <form
                          onSubmit={handleAssignExam}
                          className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3"
                        >
                          <div className="text-xs font-semibold text-slate-700">
                            Giao đề thi từ Kho đề cho lớp {selectedClassroom.name}
                          </div>
                          <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                            <select
                              value={selectedExamToAssign}
                              onChange={(e) => setSelectedExamToAssign(e.target.value)}
                              className="md:col-span-6 px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
                            >
                              {availableExams.map((ex) => (
                                <option key={ex.id} value={ex.id}>
                                  {ex.title} ({ex.subject} · {ex.totalQuestions} câu
                                  {isExamAssignedToClass(ex) ? ' · Đã giao' : ''})
                                </option>
                              ))}
                            </select>
                            <input
                              type="text"
                              value={assignDueLabel}
                              onChange={(e) => setAssignDueLabel(e.target.value)}
                              placeholder="Ghi chú hạn nộp (VD: Tối thứ 6)"
                              maxLength={80}
                              className="md:col-span-3 px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
                            />
                            <button
                              type="submit"
                              disabled={assigningExam || !selectedExamToAssign}
                              className="md:col-span-3 inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-blue-700 text-white text-xs sm:text-sm font-semibold hover:bg-blue-800 disabled:opacity-50"
                            >
                              <Plus className="w-4 h-4" />
                              {assigningExam ? 'Đang giao...' : 'Giao đề cho lớp'}
                            </button>
                          </div>

                          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-1 border-t border-slate-200/70">
                            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer select-none">
                              <input
                                type="checkbox"
                                checked={assignShowScore}
                                onChange={(e) => setAssignShowScore(e.target.checked)}
                                className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                              />
                              <span>Cho phép học sinh xem điểm ngay sau khi nộp</span>
                            </label>
                            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer select-none">
                              <input
                                type="checkbox"
                                checked={assignShowExplanation}
                                onChange={(e) => setAssignShowExplanation(e.target.checked)}
                                className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                              />
                              <span>Cho phép hiện lời giải chi tiết sau khi nộp bài</span>
                            </label>
                          </div>
                        </form>

                        {rosterAssignments.length === 0 ? (
                          <div className="py-8 text-center text-sm text-slate-500 border border-dashed border-slate-200 rounded-lg">
                            Chưa có đề thi nào được giao cho lớp này.
                          </div>
                        ) : (
                          <div className="space-y-3">
                            {rosterAssignments.map((asg) => {
                              const safePdf = getSafePdfHref(asg.pdfUrl);
                              const canShowScore = asg.showScoreToStudent !== false;
                              const canShowExplanation = asg.showExplanationToStudent !== false;
                              return (
                                <div
                                  key={asg.id}
                                  className="p-4 rounded-xl border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                                >
                                  <div className="space-y-1 min-w-0">
                                    <div className="font-display font-bold text-sm text-slate-900 truncate">
                                      {asg.title}
                                    </div>
                                    <div className="text-xs text-slate-500 flex flex-wrap items-center gap-2 tabular-nums">
                                      <span className="text-blue-700 font-medium">{asg.subject}</span>
                                      <span aria-hidden="true">·</span>
                                      <span>{formatDurationLabel(asg.durationMinutes)}</span>
                                      <span aria-hidden="true">·</span>
                                      <span className="font-medium text-slate-700">
                                        {getExamFormatLabel(resolveExamFormat(asg))}
                                      </span>
                                      <span aria-hidden="true">·</span>
                                      <span>{formatExamStructureSummary(asg)}</span>
                                      {asg.dueDateLabel && (
                                        <>
                                          <span aria-hidden="true">·</span>
                                          <span className="text-amber-700 font-medium">
                                            {asg.dueDateLabel}
                                          </span>
                                        </>
                                      )}
                                      {safePdf && (
                                        <>
                                          <span aria-hidden="true">·</span>
                                          <a
                                            href={safePdf}
                                            download={asg.pdfFileName || `${asg.title}.pdf`}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="inline-flex items-center gap-1 text-blue-700 font-medium hover:underline"
                                          >
                                            <FileText className="w-3 h-3" />
                                            <span>{asg.pdfFileName || 'PDF đính kèm'}</span>
                                          </a>
                                        </>
                                      )}
                                    </div>
                                  </div>

                                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                                    <button
                                      type="button"
                                      disabled={togglingScoreId === asg.id}
                                      onClick={() => handleToggleAssignmentScoreVisibility(asg)}
                                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                                        canShowScore
                                          ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                                          : 'border-slate-200 bg-slate-100 text-slate-600 hover:bg-slate-200'
                                      }`}
                                      title="Bấm để bật hoặc tắt việc hiển thị điểm cho học sinh khi nộp bài"
                                    >
                                      {canShowScore ? (
                                        <Eye className="w-3.5 h-3.5" />
                                      ) : (
                                        <EyeOff className="w-3.5 h-3.5" />
                                      )}
                                      <span>{canShowScore ? 'Đang hiện điểm HS' : 'Đang ẩn điểm HS'}</span>
                                    </button>
                                    <button
                                      type="button"
                                      disabled={togglingExplanationId === asg.id}
                                      onClick={() => handleToggleAssignmentExplanationVisibility(asg)}
                                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                                        canShowExplanation
                                          ? 'border-blue-200 bg-blue-50 text-blue-800 hover:bg-blue-100'
                                          : 'border-slate-200 bg-slate-100 text-slate-600 hover:bg-slate-200'
                                      }`}
                                      title="Bấm để cho phép hoặc không cho phép học sinh xem lời giải chi tiết sau khi nộp bài"
                                    >
                                      {canShowExplanation ? (
                                        <BookOpen className="w-3.5 h-3.5" />
                                      ) : (
                                        <EyeOff className="w-3.5 h-3.5" />
                                      )}
                                      <span>{canShowExplanation ? 'Hiện lời giải' : 'Ẩn lời giải'}</span>
                                    </button>
                                    {onStartAdminPractice && (
                                      <button
                                        type="button"
                                        disabled={loadingPracticeExamId === asg.id}
                                        onClick={() =>
                                          handleStartAdminPracticeExam(
                                            {
                                              ...asg,
                                              classId: selectedClassroom.id,
                                              assignmentId: asg.id,
                                            },
                                            asg.sourceExamId,
                                          )
                                        }
                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-blue-200 bg-blue-50 text-xs font-semibold text-blue-800 hover:bg-blue-100 disabled:opacity-50 whitespace-nowrap"
                                        title="Làm đề trực tiếp và bấm Nộp từng câu để hiện ngay đáp án & lời giải chi tiết"
                                      >
                                        <Play className="w-3.5 h-3.5" />
                                        <span>
                                          {loadingPracticeExamId === asg.id
                                            ? 'Đang mở...'
                                            : 'Làm đề (chữa từng câu)'}
                                        </span>
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      disabled={loadingPreviewExamId === asg.id}
                                      onClick={() =>
                                        handlePreviewExamDetail(
                                          {
                                            ...asg,
                                            classId: selectedClassroom.id,
                                            assignmentId: asg.id,
                                          },
                                          asg.sourceExamId,
                                        )
                                      }
                                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
                                    >
                                      <Eye className="w-3.5 h-3.5 text-blue-700" />
                                      <span>
                                        {loadingPreviewExamId === asg.id
                                          ? 'Đang mở...'
                                          : 'Xem thử đề'}
                                      </span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={async () => {
                                        await removeClassAssignment(selectedClassroom, asg.id);
                                        await loadTeacherRoster(selectedClassroom.id);
                                        onNotify('Đã gỡ đề khỏi lớp học.');
                                      }}
                                      className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50"
                                      title="Gỡ đề"
                                    >
                                      <Trash2 className="w-4 h-4" />
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}

                    {/* SUB-TAB 2: UNASSIGNED EXAMS */}
                    {teacherSubTab === 'unassigned' && (
                      <div className="space-y-4">
                        <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="text-xs font-semibold text-slate-700">
                              Các đề trong kho chưa giao cho lớp {selectedClassroom.name} (
                              {unassignedExams.length})
                            </div>
                            <span className="text-xs text-slate-500">
                              Tùy chỉnh mặc định rồi bấm &quot;Giao cho lớp&quot; ở từng đề
                            </span>
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                            <div className="md:col-span-5 relative">
                              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                              <input
                                type="text"
                                value={unassignedSearch}
                                onChange={(e) => setUnassignedSearch(e.target.value)}
                                placeholder="Tìm tên đề, môn học, mã đề..."
                                className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                              />
                            </div>
                            <select
                              value={unassignedSubject}
                              onChange={(e) => setUnassignedSubject(e.target.value)}
                              className="md:col-span-3 px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
                            >
                              {unassignedSubjects.map((sub) => (
                                <option key={sub} value={sub}>
                                  {sub === 'Tất cả' ? 'Tất cả môn học' : sub}
                                </option>
                              ))}
                            </select>
                            <input
                              type="text"
                              value={assignDueLabel}
                              onChange={(e) => setAssignDueLabel(e.target.value)}
                              placeholder="Hạn nộp mặc định (tùy chọn)"
                              maxLength={80}
                              className="md:col-span-4 px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
                            />
                          </div>

                          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-1 border-t border-slate-200/70">
                            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer select-none">
                              <input
                                type="checkbox"
                                checked={assignShowScore}
                                onChange={(e) => setAssignShowScore(e.target.checked)}
                                className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                              />
                              <span>Cho phép học sinh xem điểm ngay sau khi nộp</span>
                            </label>
                            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer select-none">
                              <input
                                type="checkbox"
                                checked={assignShowExplanation}
                                onChange={(e) => setAssignShowExplanation(e.target.checked)}
                                className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                              />
                              <span>Cho phép hiện lời giải chi tiết sau khi nộp bài</span>
                            </label>
                          </div>
                        </div>

                        {unassignedExams.length === 0 ? (
                          <div className="py-10 text-center text-sm text-slate-500 border border-dashed border-slate-200 rounded-lg">
                            Tất cả đề thi trong kho hiện tại đã được giao cho lớp này.
                          </div>
                        ) : filteredUnassignedExams.length === 0 ? (
                          <div className="py-8 text-center text-sm text-slate-500 border border-dashed border-slate-200 rounded-lg">
                            Không tìm thấy đề chưa giao phù hợp với bộ lọc hiện tại.
                          </div>
                        ) : (
                          <div className="space-y-3">
                            {filteredUnassignedExams.map((ex) => {
                              const isAssigningThis = quickAssigningExamId === ex.id;
                              return (
                                <div
                                  key={ex.id}
                                  className="p-4 rounded-xl border border-slate-200 bg-white hover:border-slate-300 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors"
                                >
                                  <div className="space-y-1 min-w-0">
                                    <div className="font-display font-bold text-sm text-slate-900 truncate">
                                      {ex.title}
                                    </div>
                                    <div className="text-xs text-slate-500 flex flex-wrap items-center gap-2 tabular-nums">
                                      <span className="text-blue-700 font-medium">{ex.subject}</span>
                                      <span aria-hidden="true">·</span>
                                      <span>{getGradeLabel(ex.grade)}</span>
                                      <span aria-hidden="true">·</span>
                                      <span>{formatDurationLabel(ex.durationMinutes)}</span>
                                      <span aria-hidden="true">·</span>
                                      <span className="font-medium text-slate-700">
                                        {getExamFormatLabel(resolveExamFormat(ex))}
                                      </span>
                                      <span aria-hidden="true">·</span>
                                      <span>{formatExamStructureSummary(ex)}</span>
                                      {ex.isSample && (
                                        <>
                                          <span aria-hidden="true">·</span>
                                          <span className="text-slate-400">Đề mẫu</span>
                                        </>
                                      )}
                                      {ex.isPersonal && (
                                        <>
                                          <span aria-hidden="true">·</span>
                                          <span className="text-slate-500">Đề cá nhân</span>
                                        </>
                                      )}
                                      {ex.status === 'draft' && (
                                        <>
                                          <span aria-hidden="true">·</span>
                                          <span className="text-amber-700 font-medium">Bản nháp</span>
                                        </>
                                      )}
                                    </div>
                                  </div>

                                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                                    {onStartAdminPractice && (
                                      <button
                                        type="button"
                                        disabled={loadingPracticeExamId === ex.id}
                                        onClick={() => handleStartAdminPracticeExam(ex)}
                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-blue-200 bg-blue-50 text-xs font-semibold text-blue-800 hover:bg-blue-100 disabled:opacity-50 whitespace-nowrap"
                                        title="Làm đề trực tiếp và bấm Nộp từng câu để hiện ngay đáp án & lời giải chi tiết"
                                      >
                                        <Play className="w-3.5 h-3.5" />
                                        <span>
                                          {loadingPracticeExamId === ex.id
                                            ? 'Đang mở...'
                                            : 'Làm đề (chữa từng câu)'}
                                        </span>
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      disabled={loadingPreviewExamId === ex.id}
                                      onClick={() => handlePreviewExamDetail(ex)}
                                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
                                    >
                                      <Eye className="w-3.5 h-3.5 text-blue-700" />
                                      <span>
                                        {loadingPreviewExamId === ex.id
                                          ? 'Đang mở...'
                                          : 'Xem thử đề'}
                                      </span>
                                    </button>
                                    <button
                                      type="button"
                                      disabled={Boolean(quickAssigningExamId)}
                                      onClick={() => handleQuickAssignExam(ex)}
                                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-blue-700 text-white text-xs font-semibold hover:bg-blue-800 disabled:opacity-50 transition-colors whitespace-nowrap"
                                    >
                                      <Plus className="w-3.5 h-3.5" />
                                      <span>{isAssigningThis ? 'Đang giao...' : 'Giao cho lớp'}</span>
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}

                    {/* SUB-TAB 3: STUDENTS, APPROVAL QUEUE & BULK EMAIL ADD */}
                    {teacherSubTab === 'students' && (
                      <div className="space-y-6">
                        {/* Pending Join Requests via Class Code */}
                        <div className="space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <h4 className="text-sm font-display font-bold text-slate-900">
                              Yêu cầu xin vào lớp qua mã ({pendingJoinRequests.length})
                            </h4>
                            {pendingJoinRequests.length > 1 && (
                              <button
                                type="button"
                                onClick={async () => {
                                  await approveJoinRequests({
                                    teacherUser: user,
                                    classroom: selectedClassroom,
                                    requests: pendingJoinRequests,
                                  });
                                  await loadTeacherRoster(selectedClassroom.id);
                                  onNotify(
                                    `Đã duyệt toàn bộ ${pendingJoinRequests.length} học sinh vào lớp.`,
                                  );
                                }}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700"
                              >
                                <UserCheck className="w-3.5 h-3.5" />
                                Duyệt tất cả ({pendingJoinRequests.length})
                              </button>
                            )}
                          </div>

                          {pendingJoinRequests.length === 0 ? (
                            <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-500">
                              Chưa có học sinh nào gửi yêu cầu chờ duyệt bằng mã lớp{' '}
                              <span className="font-mono-code font-semibold text-slate-800">
                                {selectedClassroom.joinCode}
                              </span>
                              .
                            </div>
                          ) : (
                            <div className="border border-slate-200 rounded-xl divide-y divide-slate-100">
                              {pendingJoinRequests.map((req) => (
                                <div
                                  key={req.id}
                                  className="p-3.5 flex flex-wrap items-center justify-between gap-3 text-sm"
                                >
                                  <div>
                                    <div className="font-semibold text-slate-900">
                                      {req.studentName}
                                    </div>
                                    <div className="text-xs text-slate-500">{req.studentEmail}</div>
                                  </div>
                                  <div className="flex items-center gap-2">
                                    <button
                                      type="button"
                                      onClick={async () => {
                                        await approveJoinRequests({
                                          teacherUser: user,
                                          classroom: selectedClassroom,
                                          requests: [req],
                                        });
                                        await loadTeacherRoster(selectedClassroom.id);
                                        onNotify(`Đã duyệt ${req.studentName} vào lớp.`);
                                      }}
                                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700"
                                    >
                                      <CheckCircle2 className="w-3.5 h-3.5" />
                                      Duyệt
                                    </button>
                                    <button
                                      type="button"
                                      onClick={async () => {
                                        await rejectJoinRequest(selectedClassroom, req);
                                        await loadTeacherRoster(selectedClassroom.id);
                                        onNotify(`Đã từ chối yêu cầu của ${req.studentName}.`);
                                      }}
                                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-600 hover:bg-red-50 hover:text-red-700"
                                    >
                                      <XCircle className="w-3.5 h-3.5" />
                                      Từ chối
                                    </button>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>

                        {/* Bulk Add Students By Email List */}
                        <form
                          onSubmit={handleBulkAddEmails}
                          className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3"
                        >
                          <div className="flex items-center gap-2 text-sm font-display font-bold text-slate-900">
                            <UserPlus className="w-4 h-4 text-blue-700" />
                            Thêm nhiều học sinh vào lớp (theo danh sách Email)
                          </div>
                          <p className="text-xs text-slate-600">
                            Dán nhiều Gmail học sinh (mỗi email 1 dòng, hoặc cách nhau bằng dấu phẩy). Khi học sinh đăng nhập bằng Google với email đó, hệ thống sẽ tự động xếp vào lớp ngay lập tức.
                          </p>
                          <textarea
                            rows={3}
                            value={bulkEmailsInput}
                            onChange={(e) => setBulkEmailsInput(e.target.value)}
                            placeholder={'hocsinh1@gmail.com\nhocsinh2@gmail.com, hocsinh3@gmail.com'}
                            className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm font-mono-code text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                          />
                          <div className="flex justify-end">
                            <button
                              type="submit"
                              disabled={addingEmails || !bulkEmailsInput.trim()}
                              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-700 text-white text-xs sm:text-sm font-semibold hover:bg-blue-800 disabled:opacity-50"
                            >
                              <UserPlus className="w-4 h-4" />
                              {addingEmails ? 'Đang thêm...' : 'Thêm danh sách học sinh'}
                            </button>
                          </div>
                        </form>

                        {/* Pending Invites */}
                        {pendingEmailInvites.length > 0 && (
                          <div className="space-y-2">
                            <h4 className="text-xs font-semibold text-slate-600">
                              Email đã thêm — chờ học sinh đăng nhập để kích hoạt ({pendingEmailInvites.length})
                            </h4>
                            <div className="border border-slate-200 rounded-xl divide-y divide-slate-100">
                              {pendingEmailInvites.map((inv) => (
                                <div
                                  key={inv.id}
                                  className="px-4 py-2.5 flex items-center justify-between text-xs"
                                >
                                  <span className="font-mono-code text-slate-800">{inv.email}</span>
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      await revokePendingInvite(inv.id);
                                      await loadTeacherRoster(selectedClassroom.id);
                                    }}
                                    className="text-slate-400 hover:text-red-600"
                                  >
                                    Thu hồi
                                  </button>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* Current Approved Roster */}
                        <div className="space-y-2.5">
                          <h4 className="text-sm font-display font-bold text-slate-900">
                            Danh sách học sinh chính thức ({rosterMembers.length})
                          </h4>
                          {rosterMembers.length === 0 ? (
                            <div className="p-4 rounded-lg border border-dashed border-slate-200 text-xs text-slate-500 text-center">
                              Lớp học chưa có học sinh nào tham gia.
                            </div>
                          ) : (
                            <div className="border border-slate-200 rounded-xl divide-y divide-slate-100">
                              {rosterMembers.map((m) => (
                                <div
                                  key={m.id}
                                  className="p-3.5 flex items-center justify-between gap-3 text-sm"
                                >
                                  <div>
                                    <div className="font-semibold text-slate-900">
                                      {m.studentName}
                                    </div>
                                    <div className="text-xs text-slate-500 flex items-center gap-2">
                                      <span>{m.studentEmail}</span>
                                      <span aria-hidden="true">·</span>
                                      <span>
                                        {m.joinMethod === 'code_approved'
                                          ? 'Duyệt qua mã lớp'
                                          : 'Thêm qua email'}
                                      </span>
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setSelectedProgressStudentUid(m.studentUid);
                                        setTeacherSubTab('scores');
                                      }}
                                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 text-xs font-medium text-blue-700 hover:bg-blue-50"
                                      title="Xem biểu đồ tiến độ điểm của học sinh này"
                                    >
                                      <TrendingUp className="w-3.5 h-3.5" />
                                      Tiến độ
                                    </button>
                                    <button
                                      type="button"
                                      onClick={async () => {
                                        await removeClassMember(selectedClassroom, m.studentUid);
                                        await loadTeacherRoster(selectedClassroom.id);
                                        onNotify(`Đã xóa ${m.studentName} khỏi lớp.`);
                                      }}
                                      className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50"
                                      title="Xóa khỏi lớp"
                                    >
                                      <Trash2 className="w-4 h-4" />
                                    </button>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                    {/* SUB-TAB 3: CLASS SCOREBOARD & PER-STUDENT PROGRESS */}
                    {teacherSubTab === 'scores' && (
                      <div className="space-y-6">
                        {/* Per-Student Progress Report Chart */}
                        <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-4">
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div>
                              <h4 className="text-sm font-display font-bold text-slate-900">
                                Báo cáo tiến độ điểm theo từng học sinh
                              </h4>
                              <p className="text-xs text-slate-500">
                                Chọn học sinh để xem đồ thị điểm số qua từng lần nộp bài và đánh giá mức độ tiến bộ.
                              </p>
                            </div>
                            {progressStudentOptions.length > 0 && (
                              <select
                                value={selectedProgressStudentUid}
                                onChange={(e) => setSelectedProgressStudentUid(e.target.value)}
                                className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs sm:text-sm font-medium text-slate-800"
                              >
                                {progressStudentOptions.map((opt) => (
                                  <option key={opt.uid} value={opt.uid}>
                                    {opt.name}
                                  </option>
                                ))}
                              </select>
                            )}
                          </div>

                          {progressStudentOptions.length === 0 ? (
                            <div className="py-6 text-center text-xs text-slate-500">
                              Chưa có học sinh nào trong lớp để thống kê tiến độ.
                            </div>
                          ) : (
                            <ScoreProgressChart
                              title={`Tiến độ làm bài: ${
                                progressStudentOptions.find(
                                  (o) => o.uid === selectedProgressStudentUid,
                                )?.name || 'Học sinh'
                              }`}
                              subtitle="Điểm từng bài được quy đổi về thang 10 để so sánh xu hướng tiến bộ."
                              points={selectedStudentProgressPoints}
                            />
                          )}
                        </div>

                        <div className="space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <h4 className="text-sm font-display font-bold text-slate-900">
                              Bảng điểm nộp bài (Thang THPT 2025)
                            </h4>
                            <select
                              value={scoreFilterAssignmentId}
                              onChange={(e) => setScoreFilterAssignmentId(e.target.value)}
                              className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-700"
                            >
                              <option value="all">Tất cả đề đã giao</option>
                              {rosterAssignments.map((asg) => (
                                <option key={asg.id} value={asg.id}>
                                  {asg.title}
                                </option>
                              ))}
                            </select>
                          </div>

                          {filteredSubmissions.length === 0 ? (
                            <div className="py-10 text-center text-sm text-slate-500 border border-dashed border-slate-200 rounded-lg">
                              Chưa có học sinh nào nộp bài trong lớp này.
                            </div>
                          ) : (
                            <div className="border border-slate-200 rounded-xl overflow-hidden">
                              <div className="overflow-x-auto">
                                <table className="w-full text-left border-collapse">
                                  <thead>
                                      <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                                        <th className="py-3 px-3.5">Học sinh</th>
                                        <th className="py-3 px-3.5">Đề thi</th>
                                        <th className="py-3 px-3.5 text-right">Tổng điểm</th>
                                        <th className="py-3 px-3.5 text-right">P.I</th>
                                        <th className="py-3 px-3.5 text-right">P.II</th>
                                        <th className="py-3 px-3.5 text-right">P.III</th>
                                        <th className="py-3 px-3.5 text-right">Thời gian</th>
                                        <th className="py-3 px-3.5 text-right">Ngày</th>
                                        <th className="py-3 px-3.5 text-right">Chi tiết</th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 text-xs sm:text-sm">
                                      {filteredSubmissions.map((s) => (
                                        <tr key={s.id} className="hover:bg-slate-50/70">
                                          <td className="py-3 px-3.5 font-medium text-slate-900">
                                            <button
                                              type="button"
                                              onClick={() => setSelectedProgressStudentUid(s.studentUid)}
                                              className={`text-left hover:text-blue-700 hover:underline ${
                                                selectedProgressStudentUid === s.studentUid
                                                  ? 'text-blue-700 font-semibold'
                                                  : ''
                                              }`}
                                              title="Bấm để xem đồ thị tiến độ của học sinh này"
                                            >
                                              {s.studentName}
                                            </button>
                                          </td>
                                          <td className="py-3 px-3.5 text-slate-600 max-w-[190px] truncate">
                                            {s.examTitle}
                                          </td>
                                          <td className="py-3 px-3.5 text-right font-mono-code font-bold text-blue-700 tabular-nums">
                                            {s.score}/{s.maxScore}
                                          </td>
                                          <td className="py-3 px-3.5 text-right font-mono-code text-slate-700 tabular-nums">
                                            {s.part1Score}
                                          </td>
                                          <td className="py-3 px-3.5 text-right font-mono-code text-slate-700 tabular-nums">
                                            {s.part2Score}
                                          </td>
                                          <td className="py-3 px-3.5 text-right font-mono-code text-slate-700 tabular-nums">
                                            {s.part3Score}
                                          </td>
                                          <td className="py-3 px-3.5 text-right font-mono-code text-slate-600 tabular-nums">
                                            <span className="inline-flex items-center gap-1">
                                              <Clock className="w-3 h-3 text-slate-400" />
                                              {formatDuration(s.durationSeconds)}
                                            </span>
                                          </td>
                                          <td className="py-3 px-3.5 text-right text-slate-500 tabular-nums">
                                            {formatDate(s.createdAt)}
                                          </td>
                                          <td className="py-3 px-3.5 text-right">
                                            <div className="inline-flex items-center justify-end gap-1.5">
                                              <button
                                                type="button"
                                                onClick={() => handleInspectSubmission(s, 'wrong')}
                                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-red-200 bg-red-50 text-xs font-semibold text-red-700 hover:bg-red-100 whitespace-nowrap"
                                                title="Xem nhanh các câu học sinh làm sai"
                                              >
                                                Câu sai
                                              </button>
                                              <button
                                                type="button"
                                                onClick={() => handleInspectSubmission(s, 'all')}
                                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-blue-200 bg-blue-50 text-xs font-semibold text-blue-800 hover:bg-blue-100 whitespace-nowrap"
                                                title="Xem chi tiết học sinh làm đúng hay sai từng câu"
                                              >
                                                <Eye className="w-3.5 h-3.5" />
                                                Xem chi tiết
                                              </button>
                                            </div>
                                          </td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

      {/* Admin Per-Question Student Submission Inspection Modal */}
      {inspectingSubmission && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 p-3 sm:p-6 flex items-center justify-center"
          onClick={() => setInspectingSubmission(null)}
        >
          <div
            className="bg-white rounded-2xl border border-slate-200 max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-4 bg-slate-50">
              <div className="space-y-1 min-w-0">
                <div className="text-xs font-semibold text-blue-700">
                  Chi tiết bài làm học sinh
                </div>
                <h3 className="text-lg font-display font-bold text-slate-900 truncate">
                  {inspectingSubmission.studentName} · {inspectingSubmission.examTitle}
                </h3>
                <div className="text-xs text-slate-600 flex flex-wrap items-center gap-2 tabular-nums">
                  <span className="font-bold text-blue-700">
                    Tổng: {inspectingSubmission.score}/{inspectingSubmission.maxScore} đ
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>P.I: {inspectingSubmission.part1Score}đ</span>
                  <span aria-hidden="true">·</span>
                  <span>P.II: {inspectingSubmission.part2Score}đ</span>
                  <span aria-hidden="true">·</span>
                  <span>P.III: {inspectingSubmission.part3Score}đ</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    Đúng trọn vẹn: {inspectingSubmission.correctCount}/{inspectingSubmission.totalCount}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>Thời gian: {formatDuration(inspectingSubmission.durationSeconds)}</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setInspectingSubmission(null)}
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-200 shrink-0"
                title="Đóng"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-5 overflow-y-auto flex-1 space-y-4">
              {(() => {
                if (loadingInspectQuestions) {
                  return (
                    <div className="py-12 text-center text-sm text-slate-500">
                      Đang tải danh sách câu hỏi và đối chiếu lịch sử câu sai của học sinh...
                    </div>
                  );
                }

                if (inspectLoadError) {
                  return (
                    <div className="p-5 rounded-xl border border-red-200 bg-red-50 text-sm text-red-800">
                      {inspectLoadError}
                    </div>
                  );
                }

                const fallbackCtx = inspectFallbackCache[inspectingSubmission.id];
                const rawAnswersSummary =
                  inspectingSubmission.answersSummary || fallbackCtx?.recoveredAnswersSummary;
                let parsedAnswers: StudentAnswersMap = {};
                let hasDetailedAnswers = false;
                if (rawAnswersSummary) {
                  try {
                    const parsed = JSON.parse(rawAnswersSummary) as StudentAnswersMap;
                    if (parsed && typeof parsed === 'object') {
                      parsedAnswers = parsed;
                      hasDetailedAnswers = true;
                    }
                  } catch {
                    hasDetailedAnswers = false;
                  }
                }

                const questions = inspectedQuestionsCache[inspectingSubmission.assignmentId] || [];
                const wrongBankMatches: WrongQuestionRecord[] =
                  fallbackCtx?.wrongBankMatches || [];
                const wrongByOrder = new Map<number, WrongQuestionRecord>();
                for (const wq of wrongBankMatches) {
                  wrongByOrder.set(wq.questionOrder, wq);
                }

                // Case A: Full per-question answers available (direct or cross-hydrated from attempts)
                if (hasDetailedAnswers && questions.length > 0) {
                  const normalizedAnswers: StudentAnswersMap = { ...parsedAnswers };
                  for (const q of questions) {
                    if (!normalizedAnswers[q.id] && parsedAnswers[`q_${q.order}`]) {
                      normalizedAnswers[q.id] = parsedAnswers[`q_${q.order}`];
                    }
                  }

                  const matchedAsg = rosterAssignments.find(
                    (a) => a.id === inspectingSubmission.assignmentId,
                  );
                  const grading = gradeExam(
                    questions,
                    normalizedAnswers,
                    resolveExamFormat(matchedAsg, questions),
                  );
                  const objectiveTotal = Math.max(0, questions.length - (grading.essayCount || 0));
                  const visibleQuestions = questions.filter((q) => {
                    const res = grading.perQuestion[q.id];
                    if (inspectFilter === 'wrong') return res?.type !== 'essay' && !res?.isCorrect;
                    if (inspectFilter === 'correct') return Boolean(res?.isCorrect);
                    return true;
                  });

                  return (
                    <div className="space-y-4">
                      {!inspectingSubmission.answersSummary && fallbackCtx?.recoveredAnswersSummary && (
                        <div className="px-4 py-2.5 rounded-lg border border-blue-200 bg-blue-50 text-xs text-blue-900">
                          Đã tự động khôi phục chi tiết lựa chọn từng câu từ lịch sử làm bài của học sinh.
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                          {(
                            [
                              { id: 'all', label: `Tất cả (${questions.length})` },
                              {
                                id: 'wrong',
                                label: `Câu sai / Chưa trọn điểm (${Math.max(0, objectiveTotal - grading.correctCount)})`,
                              },
                              { id: 'correct', label: `Câu đúng (${grading.correctCount})` },
                            ] as const
                          ).map((tab) => (
                            <button
                              key={tab.id}
                              type="button"
                              onClick={() => setInspectFilter(tab.id)}
                              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                                inspectFilter === tab.id
                                  ? 'bg-white text-slate-900 shadow-sm'
                                  : 'text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              {tab.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {visibleQuestions.length === 0 ? (
                        <div className="py-8 text-center text-sm text-slate-500 border border-dashed border-slate-200 rounded-xl">
                          Không có câu nào trong bộ lọc này.
                        </div>
                      ) : (
                        <div className="space-y-4">
                          {visibleQuestions.map((q) => {
                            const res = grading.perQuestion[q.id];
                            const ans = normalizedAnswers[q.id] || {};
                            const isEssay = q.type === 'essay' || q.part === 'TL';
                            const isFullCorrect = Boolean(res?.isCorrect);
                            const isPartial = !isFullCorrect && (res?.earnedPoints ?? 0) > 0;

                          return (
                            <div
                              key={q.id}
                              className={`p-4 sm:p-5 rounded-xl border space-y-3 ${
                                isEssay
                                  ? 'border-blue-200 bg-blue-50/20'
                                  : isFullCorrect
                                    ? 'border-emerald-200 bg-emerald-50/25'
                                    : isPartial
                                      ? 'border-amber-200 bg-amber-50/30'
                                      : 'border-red-200 bg-red-50/25'
                              }`}
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
                                <div className="flex items-center gap-2">
                                  <span className="font-display font-bold text-sm text-slate-900">
                                    Câu {q.order}
                                  </span>
                                  <span className="text-xs text-slate-500">
                                    {q.part === 'TL' ? 'Phần Tự luận' : `Phần ${q.part}`}
                                  </span>
                                </div>
                                {isEssay ? (
                                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-semibold tabular-nums bg-blue-100 text-blue-800">
                                    Tự luận · Chấm tay (Tối đa {res?.maxPoints ?? q.points} đ)
                                  </span>
                                ) : (
                                  <span
                                    className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-semibold tabular-nums ${
                                      isFullCorrect
                                        ? 'bg-emerald-100 text-emerald-800'
                                        : isPartial
                                          ? 'bg-amber-100 text-amber-800'
                                          : 'bg-red-100 text-red-800'
                                    }`}
                                  >
                                    {isFullCorrect ? (
                                      <CheckCircle2 className="w-3.5 h-3.5" />
                                    ) : (
                                      <XCircle className="w-3.5 h-3.5" />
                                    )}
                                    <span>
                                      {isFullCorrect
                                        ? 'Đúng'
                                        : isPartial
                                          ? 'Đúng một phần'
                                          : 'Sai / Bỏ trống'}{' '}
                                      (+{res?.earnedPoints ?? 0}/{res?.maxPoints ?? q.points} đ)
                                    </span>
                                  </span>
                                )}
                              </div>

                              <div className="text-sm text-slate-900 leading-relaxed">
                                <MathText text={q.stem} />
                              </div>

                              {getQuestionImages(q).length > 0 && (
                                <div className="flex flex-col gap-2">
                                  {getQuestionImages(q).map((imgSrc, imgIdx) => (
                                    <img
                                      key={`${q.id}_clsq_${imgIdx}`}
                                      src={imgSrc}
                                      alt={`Hình câu ${q.order} (${imgIdx + 1})`}
                                      referrerPolicy="no-referrer"
                                      className="max-h-56 w-auto rounded-lg border border-slate-200 object-contain"
                                    />
                                  ))}
                                </div>
                              )}

                              {q.type === 'mcq' && (
                                <div className="space-y-2">
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                    {q.options.map((opt) => {
                                      const picked = ans.mcqChoice === opt.key;
                                      const isAnswer = q.correctOption === opt.key;
                                      let style = 'border-slate-200 bg-white text-slate-700';
                                      if (isAnswer) {
                                        style = 'border-emerald-500 bg-emerald-50 text-emerald-950 font-medium';
                                      } else if (picked && !isAnswer) {
                                        style = 'border-red-400 bg-red-50 text-red-900';
                                      }
                                      return (
                                        <div
                                          key={opt.key}
                                          className={`px-3 py-2 rounded-lg border text-xs sm:text-sm flex items-start gap-2 ${style}`}
                                        >
                                          <span className="font-mono-code font-bold shrink-0">
                                            {opt.key}.
                                          </span>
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
                                          {picked && (
                                            <span className="text-[11px] font-semibold px-1.5 py-0.5 rounded bg-slate-900 text-white shrink-0">
                                              HS chọn
                                            </span>
                                          )}
                                          {isAnswer && (
                                            <span className="text-[11px] font-semibold px-1.5 py-0.5 rounded bg-emerald-700 text-white shrink-0">
                                              Đáp án
                                            </span>
                                          )}
                                        </div>
                                      );
                                    })}
                                  </div>
                                  <div className="text-xs text-slate-600 flex flex-wrap gap-4 pt-1">
                                    <span>
                                      Học sinh chọn:{' '}
                                      <strong className="font-mono-code text-slate-900">
                                        {ans.mcqChoice || '(Bỏ trống)'}
                                      </strong>
                                    </span>
                                    <span>
                                      Đáp án chuẩn:{' '}
                                      <strong className="font-mono-code text-emerald-700">
                                        {q.correctOption || '—'}
                                      </strong>
                                    </span>
                                  </div>
                                </div>
                              )}

                              {q.type === 'true_false' && (
                                <div className="space-y-1.5">
                                  {q.statements.map((st) => {
                                    const picked = ans.tfChoices?.[st.id];
                                    const subCorrect =
                                      typeof picked === 'boolean' && picked === st.isTrue;
                                    return (
                                      <div
                                        key={st.id}
                                        className={`p-2.5 rounded-lg border text-xs sm:text-sm flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                                          subCorrect
                                            ? 'border-emerald-200 bg-emerald-50/70'
                                            : 'border-red-200 bg-red-50/70'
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

                              {q.type === 'short_answer' && (
                                <div className="p-3 rounded-lg bg-white border border-slate-200 flex flex-wrap items-center gap-4 text-xs sm:text-sm">
                                  <span>
                                    Học sinh điền:{' '}
                                    <strong
                                      className={`font-mono-code ${
                                        normalizeShortAnswer(ans.shortInput) ===
                                        normalizeShortAnswer(q.shortAnswer)
                                          ? 'text-emerald-700'
                                          : 'text-red-700'
                                      }`}
                                    >
                                      {ans.shortInput?.trim() || '(Bỏ trống)'}
                                    </strong>
                                  </span>
                                  <span>
                                    Đáp án đúng:{' '}
                                    <strong className="font-mono-code text-emerald-700">
                                      {q.shortAnswer || '—'}
                                    </strong>
                                  </span>
                                </div>
                              )}

                              {(q.type === 'essay' || q.part === 'TL') && (
                                <div className="p-3 rounded-lg bg-white border border-slate-200 space-y-1.5 text-xs sm:text-sm">
                                  <div className="font-semibold text-slate-700">
                                    Bài làm tự luận của học sinh:
                                  </div>
                                  <div className="whitespace-pre-wrap text-slate-900 leading-relaxed">
                                    {ans.essayText?.trim() || '(Học sinh bỏ trống)'}
                                  </div>
                                </div>
                              )}

                              {(q.explanation?.trim() || getExplanationImages(q).length > 0) && (
                                <div className="p-3 rounded-lg bg-blue-50/70 border border-blue-100 text-xs sm:text-sm text-slate-800 space-y-2">
                                  <div className="font-semibold text-blue-900 flex items-center gap-1.5">
                                    <BookOpen className="w-3.5 h-3.5" />
                                    Lời giải tham khảo
                                  </div>
                                  {q.explanation?.trim() && <MathText text={q.explanation} />}
                                  {getExplanationImages(q).length > 0 && (
                                    <div className="flex flex-col gap-2">
                                      {getExplanationImages(q).map((imgSrc, imgIdx) => (
                                        <img
                                          key={`${q.id}_clsexp_${imgIdx}`}
                                          src={imgSrc}
                                          alt={`Ảnh lời giải Câu ${q.order} (${imgIdx + 1})`}
                                          referrerPolicy="no-referrer"
                                          className="max-h-56 w-auto max-w-full rounded border border-slate-200 bg-white object-contain"
                                        />
                                      ))}
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
                }

                // Case B: Original exam questions were removed, but wrongQuestions bank still has missed questions
                if (questions.length === 0 && wrongBankMatches.length > 0) {
                  return (
                    <div className="space-y-4">
                      <div className="px-4 py-3 rounded-xl border border-amber-200 bg-amber-50 text-xs sm:text-sm text-amber-900">
                        Đã khôi phục <strong>{wrongBankMatches.length}</strong> câu sai từ Sổ câu sai của học sinh (bài làm cũ).
                      </div>
                      {wrongBankMatches.map((wq) => (
                        <div
                          key={wq.id}
                          className="p-4 sm:p-5 rounded-xl border border-red-200 bg-red-50/25 space-y-3"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200/70">
                            <span className="font-display font-bold text-sm text-slate-900">
                              Câu {wq.questionOrder}
                            </span>
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-xs font-semibold bg-red-100 text-red-800">
                              <XCircle className="w-3.5 h-3.5" />
                              {wq.studentAnswer || 'Làm sai'}
                            </span>
                          </div>
                          <div className="text-sm text-slate-900 leading-relaxed">
                            <MathText text={wq.stem} />
                          </div>
                          {wq.imageUrl && (
                            <img
                              src={wq.imageUrl}
                              alt={`Hình câu ${wq.questionOrder}`}
                              referrerPolicy="no-referrer"
                              className="max-h-56 w-auto rounded-lg border border-slate-200 object-contain"
                            />
                          )}
                          {wq.type === 'mcq' && wq.options?.length > 0 && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              {wq.options.map((opt) => (
                                <div
                                  key={opt.key}
                                  className={`px-3 py-2 rounded-lg border text-xs sm:text-sm flex items-start gap-2 ${
                                    wq.correctOption === opt.key
                                      ? 'border-emerald-500 bg-emerald-50 text-emerald-950 font-medium'
                                      : 'border-slate-200 bg-white text-slate-700'
                                  }`}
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
                                </div>
                              ))}
                            </div>
                          )}
                          {(wq.explanation?.trim() || wq.explanationImageUrl) && (
                            <div className="p-3 rounded-lg bg-blue-50/70 border border-blue-100 text-xs sm:text-sm text-slate-800 space-y-2">
                              <div className="font-semibold text-blue-900 flex items-center gap-1.5">
                                <BookOpen className="w-3.5 h-3.5" />
                                Lời giải tham khảo
                              </div>
                              {wq.explanation?.trim() && <MathText text={wq.explanation} />}
                              {wq.explanationImageUrl && (
                                <img
                                  src={wq.explanationImageUrl}
                                  alt={`Ảnh lời giải Câu ${wq.questionOrder}`}
                                  referrerPolicy="no-referrer"
                                  className="max-h-56 w-auto max-w-full rounded border border-slate-200 bg-white object-contain"
                                />
                              )}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  );
                }

                // Case C: No questions and no wrongBankMatches
                if (questions.length === 0) {
                  return (
                    <div className="p-6 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-600 text-center">
                      Không tìm thấy câu hỏi của đề thi này (có thể đề thi đã bị gỡ khỏi lớp học).
                    </div>
                  );
                }

                // Case D: Questions exist, legacy submission without per-question answersSummary
                const isZeroScoreFullMiss =
                  inspectingSubmission.score === 0 && inspectingSubmission.correctCount === 0;
                const objectiveQuestions = questions.filter(
                  (q) => q.type !== 'essay' && q.part !== 'TL',
                );
                const hasRecordedWrongBank = wrongBankMatches.length > 0;
                const isSelectingLegacy =
                  editingLegacyMistakes || (!hasRecordedWrongBank && !isZeroScoreFullMiss);

                const effectiveWrongOrders = new Set<number>();
                if (hasRecordedWrongBank) {
                  wrongBankMatches.forEach((w) => effectiveWrongOrders.add(w.questionOrder));
                } else if (isZeroScoreFullMiss) {
                  objectiveQuestions.forEach((q) => effectiveWrongOrders.add(q.order));
                }

                const inferredWrongCount = effectiveWrongOrders.size;
                const displayQuestions =
                  isSelectingLegacy || inspectFilter === 'all'
                    ? questions
                    : questions.filter((q) => effectiveWrongOrders.has(q.order));

                return (
                  <div className="space-y-4">
                    {isZeroScoreFullMiss && !hasRecordedWrongBank && (
                      <div className="p-4 rounded-xl border border-red-200 bg-red-50/70 text-xs sm:text-sm text-red-950 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <span>
                          Bài nộp đạt <strong>0/{inspectingSubmission.maxScore}</strong> (0 câu đúng): tất cả{' '}
                          <strong>{objectiveQuestions.length}</strong> câu trắc nghiệm đều được hiển thị là sai / bỏ trống.
                        </span>
                      </div>
                    )}

                    {hasRecordedWrongBank && !editingLegacyMistakes && (
                      <div className="p-4 rounded-xl border border-blue-200 bg-blue-50/80 text-xs sm:text-sm text-blue-950 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <span>
                          Đã khôi phục <strong>{wrongBankMatches.length}</strong> câu sai đã lưu của học sinh cho bài này.
                        </span>
                        <button
                          type="button"
                          onClick={() => setEditingLegacyMistakes(true)}
                          className="px-3 py-1.5 rounded-lg bg-white border border-blue-300 text-blue-800 text-xs font-semibold hover:bg-blue-100 shrink-0"
                        >
                          Chỉnh sửa câu sai
                        </button>
                      </div>
                    )}

                    {!hasRecordedWrongBank && !isZeroScoreFullMiss && (
                      <div className="p-4 rounded-xl border border-amber-200 bg-amber-50 text-xs sm:text-sm text-amber-950 space-y-2">
                        <div className="font-semibold">
                          Bài nộp ngày cũ chỉ lưu điểm tổng hợp ({inspectingSubmission.correctCount}/{inspectingSubmission.totalCount} câu đúng)
                        </div>
                        <p className="leading-relaxed">
                          Trước đây hệ thống chưa lưu lại lựa chọn A/B/C/D cho lần nộp này và Sổ câu sai của học sinh cũng chưa ghi câu nào. Thầy/cô có thể xem toàn bộ đề ở dưới và đánh dấu nhanh các câu học sinh làm sai để lưu lại cho lần này.
                        </p>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-3">
                      {!isSelectingLegacy ? (
                        <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                          <button
                            type="button"
                            onClick={() => setInspectFilter('wrong')}
                            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                              inspectFilter === 'wrong'
                                ? 'bg-white text-slate-900 shadow-sm'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            Câu sai ({inferredWrongCount})
                          </button>
                          <button
                            type="button"
                            onClick={() => setInspectFilter('all')}
                            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                              inspectFilter === 'all'
                                ? 'bg-white text-slate-900 shadow-sm'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            Toàn bộ đề ({questions.length})
                          </button>
                        </div>
                      ) : (
                        <div className="text-xs font-semibold text-slate-700">
                          Đã đánh dấu sai:{' '}
                          <span className="text-red-700 font-bold tabular-nums">
                            {manualWrongIds.length}
                          </span>{' '}
                          / {objectiveQuestions.length} câu
                        </div>
                      )}

                      {isSelectingLegacy && (
                        <div className="flex items-center gap-2">
                          {hasRecordedWrongBank && (
                            <button
                              type="button"
                              onClick={() => setEditingLegacyMistakes(false)}
                              className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50"
                            >
                              Hủy
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={savingManualMistakes}
                            onClick={handleSaveManualWrongQuestions}
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-700 disabled:opacity-50"
                          >
                            <Check className="w-3.5 h-3.5" />
                            {savingManualMistakes
                              ? 'Đang lưu...'
                              : `Lưu ${manualWrongIds.length} câu sai cho học sinh`}
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="space-y-4">
                      {displayQuestions.map((q) => {
                        const recordedWrong = wrongByOrder.get(q.order);
                        const isEssay = q.type === 'essay' || q.part === 'TL';
                        const isWrong = isSelectingLegacy
                          ? manualWrongIds.includes(q.id)
                          : effectiveWrongOrders.has(q.order);

                        return (
                          <div
                            key={q.id}
                            className={`p-4 sm:p-5 rounded-xl border space-y-3 ${
                              isEssay
                                ? 'border-blue-200 bg-blue-50/20'
                                : isWrong
                                  ? 'border-red-200 bg-red-50/25'
                                  : 'border-slate-200 bg-white'
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
                              <div className="flex items-center gap-2">
                                <span className="font-display font-bold text-sm text-slate-900">
                                  Câu {q.order}
                                </span>
                                <span className="text-xs text-slate-500">
                                  {q.part === 'TL' ? 'Phần Tự luận' : `Phần ${q.part}`}
                                </span>
                              </div>

                              <div className="flex items-center gap-2">
                                {isSelectingLegacy && !isEssay ? (
                                  <button
                                    type="button"
                                    onClick={() => handleToggleManualWrongId(q.id)}
                                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-semibold border transition-colors ${
                                      isWrong
                                        ? 'bg-red-600 border-red-600 text-white'
                                        : 'bg-white border-slate-300 text-slate-700 hover:border-red-400 hover:text-red-700'
                                    }`}
                                  >
                                    <XCircle className="w-3.5 h-3.5" />
                                    {isWrong ? 'Đã đánh dấu sai' : 'Đánh dấu làm sai'}
                                  </button>
                                ) : isEssay ? (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-xs font-semibold bg-blue-100 text-blue-800">
                                    Tự luận
                                  </span>
                                ) : isWrong ? (
                                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-semibold bg-red-100 text-red-800">
                                    <XCircle className="w-3.5 h-3.5" />
                                    {recordedWrong?.studentAnswer ||
                                      (isZeroScoreFullMiss
                                        ? 'Bài 0 điểm — Sai / Bỏ trống'
                                        : 'Làm sai')}
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-xs font-semibold bg-emerald-100 text-emerald-800">
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    Chưa đánh dấu sai
                                  </span>
                                )}
                              </div>
                            </div>

                            <div className="text-sm text-slate-900 leading-relaxed">
                              <MathText text={q.stem} />
                            </div>

                            {getQuestionImages(q).length > 0 && (
                              <div className="flex flex-col gap-2">
                                {getQuestionImages(q).map((imgSrc, imgIdx) => (
                                  <img
                                    key={`${q.id}_clsaq_${imgIdx}`}
                                    src={imgSrc}
                                    alt={`Hình câu ${q.order} (${imgIdx + 1})`}
                                    referrerPolicy="no-referrer"
                                    className="max-h-56 w-auto rounded-lg border border-slate-200 object-contain"
                                  />
                                ))}
                              </div>
                            )}

                            {q.type === 'mcq' && (
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                {q.options.map((opt) => {
                                  const isAnswer = q.correctOption === opt.key;
                                  return (
                                    <div
                                      key={opt.key}
                                      className={`px-3 py-2 rounded-lg border text-xs sm:text-sm flex items-start gap-2 ${
                                        isAnswer
                                          ? 'border-emerald-500 bg-emerald-50 text-emerald-950 font-medium'
                                          : 'border-slate-200 bg-white text-slate-700'
                                      }`}
                                    >
                                      <span className="font-mono-code font-bold shrink-0">
                                        {opt.key}.
                                      </span>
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
                                      {isAnswer && (
                                        <span className="text-[11px] font-semibold px-1.5 py-0.5 rounded bg-emerald-700 text-white shrink-0">
                                          Đáp án
                                        </span>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            )}

                            {q.type === 'true_false' && (
                              <div className="space-y-1.5">
                                {q.statements.map((st) => (
                                  <div
                                    key={st.id}
                                    className="p-2.5 rounded-lg border border-slate-200 bg-white text-xs sm:text-sm flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                                  >
                                    <div className="flex items-start gap-2 min-w-0">
                                      <span className="font-mono-code font-bold text-slate-700 shrink-0">
                                        {st.id})
                                      </span>
                                      <span className="text-slate-800">
                                        <MathText text={st.text} />
                                      </span>
                                    </div>
                                    <span className="text-xs shrink-0">
                                      Đáp án:{' '}
                                      <strong className="text-emerald-800">
                                        {st.isTrue ? 'Đúng' : 'Sai'}
                                      </strong>
                                    </span>
                                  </div>
                                ))}
                              </div>
                            )}

                            {q.type === 'short_answer' && (
                              <div className="p-3 rounded-lg bg-white border border-slate-200 text-xs sm:text-sm">
                                Đáp án đúng:{' '}
                                <strong className="font-mono-code text-emerald-700">
                                  {q.shortAnswer || '—'}
                                </strong>
                              </div>
                            )}

                            {(q.explanation?.trim() || getExplanationImages(q).length > 0) && (
                              <div className="p-3 rounded-lg bg-blue-50/70 border border-blue-100 text-xs sm:text-sm text-slate-800 space-y-2">
                                <div className="font-semibold text-blue-900 flex items-center gap-1.5">
                                  <BookOpen className="w-3.5 h-3.5" />
                                  Lời giải tham khảo
                                </div>
                                {q.explanation?.trim() && <MathText text={q.explanation} />}
                                {getExplanationImages(q).length > 0 && (
                                  <div className="flex flex-col gap-2">
                                    {getExplanationImages(q).map((imgSrc, imgIdx) => (
                                      <img
                                        key={`${q.id}_clsaexp_${imgIdx}`}
                                        src={imgSrc}
                                        alt={`Ảnh lời giải Câu ${q.order} (${imgIdx + 1})`}
                                        referrerPolicy="no-referrer"
                                        className="max-h-56 w-auto max-w-full rounded border border-slate-200 bg-white object-contain"
                                      />
                                    ))}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>
        </div>
      )}
      {previewDetailModal && (
        <AdminExamDetailModal
          exam={previewDetailModal.exam}
          questions={previewDetailModal.questions}
          teacherAssetExam={previewDetailModal.teacherAssetExam}
          user={user}
          initialTab="info"
          onClose={() => setPreviewDetailModal(null)}
          onPreviewInExamRoom={(target) => onStartAssignedExam(target)}
        />
      )}
    </div>
  );
};
