import type { Exam, ExamDraftState, ExamQuestion, PausedExamSession } from '../types/exam';

const getStorageKey = (uid: string) => `studyint_admin_paused_exams_${uid}`;
const getDrillQuestionsKey = (uid: string, sessionKey: string) =>
  `studyint_admin_paused_q_${uid}_${sessionKey}`;

export function getPausedSessionKey(exam: Pick<Exam, 'id' | 'classId'>, instantCheckMode = false): string {
  const raw = `${exam.classId ? `${exam.classId}_` : ''}${exam.id}${instantCheckMode ? '_ic' : ''}`;
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
}

export function loadPausedExams(uid: string): PausedExamSession[] {
  try {
    const raw = localStorage.getItem(getStorageKey(uid));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is PausedExamSession =>
          Boolean(
            item &&
              typeof item === 'object' &&
              typeof (item as PausedExamSession).sessionKey === 'string' &&
              typeof (item as PausedExamSession).examId === 'string',
          ),
      )
      .sort((a, b) => (b.pausedAt || 0) - (a.pausedAt || 0));
  } catch {
    return [];
  }
}

export function savePausedExam(
  uid: string,
  exam: Exam,
  questions: ExamQuestion[],
  draft: ExamDraftState,
  instantCheckMode: boolean,
): PausedExamSession[] {
  const sessionKey = getPausedSessionKey(exam, instantCheckMode);
  const entry: PausedExamSession = {
    sessionKey,
    examId: exam.id,
    examTitle: exam.title,
    subject: exam.subject,
    grade: exam.grade,
    examFormat: exam.examFormat,
    durationMinutes: exam.durationMinutes,
    totalQuestions: questions.length || exam.totalQuestions || 0,
    instantCheckMode,
    isPersonal: exam.isPersonal,
    isSample: exam.isSample,
    classId: exam.classId,
    assignmentId: exam.assignmentId,
    sourceCode: exam.sourceCode,
    showScoreToStudent: exam.showScoreToStudent,
    showExplanationToStudent: exam.showExplanationToStudent,
    answers: draft.answers,
    revealedIds: draft.revealedIds,
    flaggedIds: draft.flaggedIds,
    activeIndex: draft.activeIndex,
    viewMode: draft.viewMode,
    secondsLeft: draft.secondsLeft,
    elapsedSeconds: draft.elapsedSeconds,
    answeredCount: draft.answeredCount,
    pausedAt: Date.now(),
  };

  const current = loadPausedExams(uid).filter((item) => item.sessionKey !== sessionKey);
  const next = [entry, ...current].slice(0, 30);

  try {
    localStorage.setItem(getStorageKey(uid), JSON.stringify(next));
  } catch {
    // If quota exceeded, keep latest entries
    const trimmed = next.slice(0, 10);
    try {
      localStorage.setItem(getStorageKey(uid), JSON.stringify(trimmed));
    } catch {
      // Ignore unrecoverable storage quota errors
    }
  }

  // Cache questions for generated drill / temporary exams not stored in Firestore
  if (exam.isSample && (exam.id.startsWith('drill_') || exam.id.startsWith('topic_drill_'))) {
    try {
      localStorage.setItem(getDrillQuestionsKey(uid, sessionKey), JSON.stringify(questions));
    } catch {
      // Ignore quota errors for large base64 question arrays
    }
  }

  return next;
}

export function loadCachedDrillQuestions(uid: string, sessionKey: string): ExamQuestion[] | null {
  try {
    const raw = localStorage.getItem(getDrillQuestionsKey(uid, sessionKey));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) && parsed.length > 0 ? (parsed as ExamQuestion[]) : null;
  } catch {
    return null;
  }
}

export function removePausedExam(uid: string, sessionKey: string): PausedExamSession[] {
  const next = loadPausedExams(uid).filter((item) => item.sessionKey !== sessionKey);
  try {
    localStorage.setItem(getStorageKey(uid), JSON.stringify(next));
    localStorage.removeItem(getDrillQuestionsKey(uid, sessionKey));
  } catch {
    // Ignore storage errors
  }
  return next;
}

export function toExamMetaFromPaused(session: PausedExamSession): Exam {
  return {
    id: session.examId,
    title: session.examTitle,
    subject: session.subject,
    grade: session.grade,
    examFormat: session.examFormat,
    durationMinutes: session.durationMinutes,
    status: 'published',
    totalQuestions: session.totalQuestions,
    part1Count: 0,
    part2Count: 0,
    part3Count: 0,
    authorId: 'admin',
    isPersonal: session.isPersonal,
    isSample: session.isSample,
    classId: session.classId,
    assignmentId: session.assignmentId,
    sourceCode: session.sourceCode,
    showScoreToStudent: session.showScoreToStudent,
    showExplanationToStudent: session.showExplanationToStudent,
  };
}

export interface AdminSelfAssignedEntry {
  examId: string;
  assignedAt: number;
}

const getSelfAssignedKey = (uid: string) => `studyint_admin_self_assigned_${uid}`;

export function loadAdminSelfAssigned(uid: string): AdminSelfAssignedEntry[] {
  try {
    const raw = localStorage.getItem(getSelfAssignedKey(uid));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is AdminSelfAssignedEntry =>
          Boolean(
            item &&
              typeof item === 'object' &&
              typeof (item as AdminSelfAssignedEntry).examId === 'string',
          ),
      )
      .sort((a, b) => (b.assignedAt || 0) - (a.assignedAt || 0));
  } catch {
    return [];
  }
}

export function addAdminSelfAssigned(
  uid: string,
  examId: string,
): AdminSelfAssignedEntry[] {
  const current = loadAdminSelfAssigned(uid).filter((e) => e.examId !== examId);
  const next: AdminSelfAssignedEntry[] = [
    { examId, assignedAt: Date.now() },
    ...current,
  ].slice(0, 100);
  try {
    localStorage.setItem(getSelfAssignedKey(uid), JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
  return next;
}

export function removeAdminSelfAssigned(
  uid: string,
  examId: string,
): AdminSelfAssignedEntry[] {
  const next = loadAdminSelfAssigned(uid).filter((e) => e.examId !== examId);
  try {
    localStorage.setItem(getSelfAssignedKey(uid), JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
  return next;
}
