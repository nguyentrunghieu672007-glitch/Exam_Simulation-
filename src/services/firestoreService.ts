import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { getDownloadURL, ref as storageRef, uploadBytes } from 'firebase/storage';
import { updateProfile, type User } from 'firebase/auth';
import { db, handleFirestoreError, isUserAdmin, OperationType, storage } from '../firebase';
import { gradeExam, normalizeShortAnswer, resolveExamFormat } from '../utils/examParser';
import {
  MAX_QUESTION_TOTAL_IMAGE_CHARS,
  sanitizeImageArrayForFirestore,
} from '../utils/questionImages';
import type {
  AdminStudentAttemptDetail,
  AdminWrongQuestionDetail,
  BankQuestionRecord,
  ClassAssignment,
  ClassInvite,
  ClassJoinRequest,
  ClassMember,
  Classroom,
  ClassSubmission,
  Exam,
  ExamAttemptRecord,
  ExamFormat,
  ExamGrade,
  ExamGradingResult,
  ExamQuestion,
  StudentAnswersMap,
  StudentEnrolledClass,
  StudentQuestionAnswer,
  TeacherAnswerAsset,
  WrongQuestionRecord,
} from '../types/exam';

function sanitizeMcqOptions(options?: ExamQuestion['options']) {
  return (options || []).slice(0, 4).map((o) => {
    const clean: { key: 'A' | 'B' | 'C' | 'D'; text: string; imageUrl?: string } = {
      key: o.key,
      text: (o.text || '').slice(0, 1500),
    };
    if (typeof o.imageUrl === 'string' && o.imageUrl.trim() && o.imageUrl.length <= 160000) {
      clean.imageUrl = o.imageUrl;
    }
    return clean;
  });
}

function applyQuestionImagePayload(
  payload: Record<string, unknown>,
  q: {
    imageUrl?: string;
    imageUrls?: string[];
    explanationImageUrl?: string;
    explanationImageUrls?: string[];
  },
) {
  const optBytes = (payload.options as Array<{ imageUrl?: string }> | undefined)?.reduce(
    (sum, o) => sum + (o.imageUrl?.length || 0),
    0,
  ) || 0;
  const maxForQuestion = Math.max(180000, MAX_QUESTION_TOTAL_IMAGE_CHARS - optBytes);
  const qImgs = sanitizeImageArrayForFirestore(
    q.imageUrls,
    q.imageUrl,
    350000,
    Math.min(460000, maxForQuestion),
  );
  if (qImgs.length > 0) {
    payload.imageUrl = qImgs[0];
    payload.imageUrls = qImgs;
  }
  const usedByQ = qImgs.reduce((sum, u) => sum + u.length, 0);
  const maxForExp = Math.max(140000, MAX_QUESTION_TOTAL_IMAGE_CHARS - optBytes - usedByQ);
  const expImgs = sanitizeImageArrayForFirestore(
    q.explanationImageUrls,
    q.explanationImageUrl,
    350000,
    Math.min(460000, maxForExp),
  );
  if (expImgs.length > 0) {
    payload.explanationImageUrl = expImgs[0];
    payload.explanationImageUrls = expImgs;
  }
}

export function formatStudentAnswerSummary(
  q: Pick<ExamQuestion, 'type' | 'statements'>,
  ans?: StudentQuestionAnswer,
): string {
  if (!ans) return '(Bỏ trống)';
  if (q.type === 'mcq') {
    return ans.mcqChoice ? `Chọn ${ans.mcqChoice}` : '(Bỏ trống)';
  }
  if (q.type === 'true_false') {
    const tf = ans.tfChoices;
    if (!tf || Object.keys(tf).length === 0) return '(Bỏ trống)';
    const parts = (q.statements || []).slice(0, 4).map((st) => {
      const picked = tf[st.id];
      return `${st.id}) ${picked === true ? 'Đúng' : picked === false ? 'Sai' : '—'}`;
    });
    return parts.join(' · ') || '(Bỏ trống)';
  }
  if (q.type === 'short_answer') {
    return ans.shortInput?.trim() ? `Điền: ${ans.shortInput.trim()}` : '(Bỏ trống)';
  }
  return ans.essayText?.trim() ? ans.essayText.trim().slice(0, 180) : '(Bỏ trống)';
}

export function formatCorrectAnswerSummary(q: {
  type: ExamQuestion['type'];
  correctOption?: string;
  statements: ExamQuestion['statements'];
  shortAnswer?: string;
}): string {
  if (q.type === 'mcq') {
    return q.correctOption ? `Đáp án ${q.correctOption}` : 'Chưa cập nhật';
  }
  if (q.type === 'true_false') {
    const parts = (q.statements || [])
      .slice(0, 4)
      .map((st) => `${st.id}) ${st.isTrue ? 'Đúng' : 'Sai'}`);
    return parts.join(' · ') || 'Chưa cập nhật';
  }
  if (q.type === 'short_answer') {
    return q.shortAnswer?.trim() ? q.shortAnswer.trim() : 'Chưa cập nhật';
  }
  return 'Tự luận';
}

function serializeAnswersSummary(answers: StudentAnswersMap): string {
  const full = JSON.stringify(answers);
  if (full.length <= 39000) return full;

  const compact: StudentAnswersMap = {};
  for (const [qId, ans] of Object.entries(answers)) {
    compact[qId] = {
      ...ans,
      essayText: ans.essayText ? ans.essayText.slice(0, 600) : undefined,
    };
  }
  const second = JSON.stringify(compact);
  if (second.length <= 39000) return second;

  const ultraCompact: StudentAnswersMap = {};
  for (const [qId, ans] of Object.entries(compact)) {
    ultraCompact[qId] = {
      ...ans,
      essayText: ans.essayText ? ans.essayText.slice(0, 120) : undefined,
    };
  }
  const third = JSON.stringify(ultraCompact);
  return third.length <= 39000 ? third : '{}';
}

function sanitizeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120) || `id_${Date.now()}`;
}

function normalizeExamTitleKey(title?: string): string {
  return (title || '')
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/\s*-\s*/g, '-')
    .toLowerCase();
}

export async function ensureUserProfile(user: User): Promise<void> {
  const uid = user.uid;
  const publicPath = `users/${uid}`;
  const privatePath = `users/${uid}/private/profile`;

  try {
    const publicRef = doc(db, 'users', uid);
    const snap = await getDoc(publicRef);
    if (!snap.exists()) {
      await setDoc(publicRef, {
        uid,
        displayName: (user.displayName || user.email?.split('@')[0] || 'Học sinh').slice(0, 120),
        targetGrade: 'THPTQG',
        targetScore: 8.5,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    const privateRef = doc(db, 'users', uid, 'private', 'profile');
    const privateSnap = await getDoc(privateRef);
    if (!privateSnap.exists()) {
      await setDoc(privateRef, {
        uid,
        email: (user.email || 'unknown@user').slice(0, 200),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `${publicPath} | ${privatePath}`);
  }
}

export async function fetchPublishedExams(user: User | null): Promise<Exam[]> {
  if (!user) return [];
  const path = 'exams';
  try {
    const isAdmin = isUserAdmin(user);
    const q = isAdmin
      ? query(collection(db, path), orderBy('updatedAt', 'desc'), limit(40))
      : query(
          collection(db, path),
          where('status', '==', 'published'),
          limit(40),
        );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      ...(d.data() as Omit<Exam, 'id'>),
      id: d.id,
      isSample: false,
      isPersonal: false,
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchPersonalExams(uid: string): Promise<Exam[]> {
  const path = `users/${uid}/personalExams`;
  try {
    const q = query(
      collection(db, 'users', uid, 'personalExams'),
      where('authorId', '==', uid),
      limit(30),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      ...(d.data() as Omit<Exam, 'id'>),
      id: d.id,
      isPersonal: true,
      isSample: false,
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchExamQuestions(
  exam: Exam,
  uid?: string,
): Promise<ExamQuestion[]> {
  if (exam.isSample && exam.questions) {
    return exam.questions;
  }

  const isClassAssignment = Boolean(exam.classId && exam.assignmentId);
  const basePath = isClassAssignment
    ? `classrooms/${exam.classId}/assignments/${exam.assignmentId}/questions`
    : exam.isPersonal && uid
      ? `users/${uid}/personalExams/${exam.id}/questions`
      : `exams/${exam.id}/questions`;

  try {
    const colRef = isClassAssignment
      ? collection(
          db,
          'classrooms',
          exam.classId!,
          'assignments',
          exam.assignmentId!,
          'questions',
        )
      : exam.isPersonal && uid
        ? collection(db, 'users', uid, 'personalExams', exam.id, 'questions')
        : collection(db, 'exams', exam.id, 'questions');
    const q = query(colRef, orderBy('order', 'asc'), limit(120));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      ...(d.data() as Omit<ExamQuestion, 'id'>),
      id: d.id,
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, basePath);
  }
}

export async function saveExamWithQuestions(params: {
  user: User;
  examId?: string;
  examMeta: Omit<Exam, 'id' | 'authorId' | 'createdAt' | 'updatedAt' | 'questions'>;
  questions: ExamQuestion[];
  saveAsPersonal: boolean;
}): Promise<string> {
  const { user, examId, examMeta, questions, saveAsPersonal } = params;
  const uid = user.uid;
  const targetId = sanitizeId(examId || `exam_${Date.now()}`);
  const basePath = saveAsPersonal ? `users/${uid}/personalExams/${targetId}` : `exams/${targetId}`;

  try {
    const examRef = saveAsPersonal
      ? doc(db, 'users', uid, 'personalExams', targetId)
      : doc(db, 'exams', targetId);
    const existingExamSnap = await getDoc(examRef);
    const docExists = existingExamSnap.exists();

    const safePdfUrl = (examMeta.pdfUrl || '').trim().slice(0, 780000);
    const safePdfName = (examMeta.pdfFileName || '').trim().slice(0, 200);
    const showScoreToStudent = examMeta.showScoreToStudent !== false;
    const examFormat = examMeta.examFormat || resolveExamFormat(examMeta, questions);
    const essayCount = questions.filter((q) => q.part === 'TL' || q.type === 'essay').length;

    if (!docExists) {
      await setDoc(examRef, {
        title: examMeta.title.slice(0, 200),
        subject: examMeta.subject.slice(0, 60),
        grade: examMeta.grade,
        sourceCode: (examMeta.sourceCode || '').slice(0, 40),
        description: (examMeta.description || '').slice(0, 600),
        examFormat,
        durationMinutes: examMeta.durationMinutes,
        status: examMeta.status,
        pdfUrl: safePdfUrl,
        pdfFileName: safePdfName,
        showScoreToStudent,
        totalQuestions: questions.length,
        part1Count: questions.filter((q) => q.part === 'I').length,
        part2Count: questions.filter((q) => q.part === 'II').length,
        part3Count: questions.filter((q) => q.part === 'III').length,
        essayCount,
        authorId: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const existingData = existingExamSnap.data() || {};
      await updateDoc(examRef, {
        title: examMeta.title.slice(0, 200),
        subject: examMeta.subject.slice(0, 60),
        grade: examMeta.grade,
        sourceCode: (examMeta.sourceCode || '').slice(0, 40),
        description: (examMeta.description || '').slice(0, 600),
        examFormat,
        durationMinutes: examMeta.durationMinutes,
        status: examMeta.status,
        pdfUrl: safePdfUrl,
        pdfFileName: safePdfName,
        showScoreToStudent,
        totalQuestions: questions.length,
        part1Count: questions.filter((q) => q.part === 'I').length,
        part2Count: questions.filter((q) => q.part === 'II').length,
        part3Count: questions.filter((q) => q.part === 'III').length,
        essayCount,
        ...(existingData.authorId ? {} : { authorId: uid }),
        ...(existingData.createdAt ? {} : { createdAt: serverTimestamp() }),
        updatedAt: serverTimestamp(),
      });
    }

    const existingCreatedAt = new Map<string, unknown>();
    const existingIds = new Set<string>();
    if (docExists) {
      const prevCol = saveAsPersonal
        ? collection(db, 'users', uid, 'personalExams', targetId, 'questions')
        : collection(db, 'exams', targetId, 'questions');
      const prevSnap = await getDocs(prevCol);
      prevSnap.forEach((d) => {
        existingIds.add(d.id);
        existingCreatedAt.set(d.id, d.data().createdAt);
      });
    }

    const nextIds = new Set<string>();
    for (let offset = 0; offset < questions.length; offset += 40) {
      const chunk = questions.slice(offset, offset + 40);
      const batch = writeBatch(db);
      for (let idx = 0; idx < chunk.length; idx++) {
        const i = offset + idx;
        const q = chunk[idx];
        const qId = sanitizeId(q.id || `q_${i + 1}`);
        nextIds.add(qId);
        const qRef = saveAsPersonal
          ? doc(db, 'users', uid, 'personalExams', targetId, 'questions', qId)
          : doc(db, 'exams', targetId, 'questions', qId);

        const payload: Record<string, unknown> = {
          order: i + 1,
          part: q.part,
          type: q.type,
          stem: (q.stem || '').slice(0, 6000),
          options: sanitizeMcqOptions(q.options),
          statements: (q.statements || []).slice(0, 4).map((s) => ({
            id: s.id,
            text: (s.text || '').slice(0, 1500),
            isTrue: Boolean(s.isTrue),
          })),
          points: Number(
            q.points ??
              (q.part === 'II' || q.part === 'TL' ? 1.0 : q.part === 'III' ? 0.5 : 0.25),
          ),
          authorId: uid,
          createdAt: existingCreatedAt.get(qId) || serverTimestamp(),
          updatedAt: serverTimestamp(),
        };

        if (q.correctOption) {
          payload.correctOption = q.correctOption.slice(0, 4);
        }
        if (q.shortAnswer) {
          payload.shortAnswer = q.shortAnswer.slice(0, 12);
        }
        if (q.explanation && q.explanation.trim()) {
          payload.explanation = q.explanation.trim().slice(0, 4000);
        }
        applyQuestionImagePayload(payload, q);
        if (q.topic) {
          payload.topic = q.topic.slice(0, 120);
        }
        if (q.sourceBankId) {
          payload.sourceBankId = sanitizeId(q.sourceBankId);
        }

        batch.set(qRef, payload);
      }
      await batch.commit();
    }

    if (docExists) {
      const removedIds = Array.from(existingIds).filter((id) => !nextIds.has(id));
      for (let offset = 0; offset < removedIds.length; offset += 40) {
        const chunk = removedIds.slice(offset, offset + 40);
        const batch = writeBatch(db);
        for (const remId of chunk) {
          const remRef = saveAsPersonal
            ? doc(db, 'users', uid, 'personalExams', targetId, 'questions', remId)
            : doc(db, 'exams', targetId, 'questions', remId);
          batch.delete(remRef);
        }
        await batch.commit();
      }
    }
    return targetId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, basePath);
  }
}

export async function deleteExamDoc(
  exam: Exam,
  user: User,
): Promise<void> {
  const path = exam.isPersonal
    ? `users/${user.uid}/personalExams/${exam.id}`
    : `exams/${exam.id}`;
  try {
    const examRef = exam.isPersonal
      ? doc(db, 'users', user.uid, 'personalExams', exam.id)
      : doc(db, 'exams', exam.id);
    await deleteDoc(examRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function recordExamAttemptAndMistakes(params: {
  uid: string;
  studentName?: string;
  exam: Exam;
  questions: ExamQuestion[];
  answers: StudentAnswersMap;
  grading: ExamGradingResult;
  durationSeconds: number;
}): Promise<void> {
  const { uid, studentName, exam, questions, answers, grading, durationSeconds } = params;
  const attemptId = sanitizeId(`att_${Date.now()}`);
  const attemptPath = `users/${uid}/attempts/${attemptId}`;

  try {
    const safeAnswersSummary = serializeAnswersSummary(answers);
    const safeMaxScore = Math.max(1, Math.min(100, Number(grading.maxScore || 1)));
    const safeScore = Math.max(0, Math.min(100, Number(grading.totalScore || 0)));

    const attemptRef = doc(db, 'users', uid, 'attempts', attemptId);
    await setDoc(attemptRef, {
      ownerId: uid,
      examId: sanitizeId(exam.id),
      examTitle: exam.title.slice(0, 200),
      subject: exam.subject.slice(0, 60),
      score: safeScore,
      maxScore: safeMaxScore,
      part1Score: grading.part1Score,
      part2Score: grading.part2Score,
      part3Score: grading.part3Score,
      correctCount: grading.correctCount,
      totalCount: grading.totalCount,
      durationSeconds: Math.max(0, Math.round(durationSeconds)),
      answersSummary: safeAnswersSummary,
      createdAt: serverTimestamp(),
    });

    if (exam.classId && exam.assignmentId) {
      const subId = sanitizeId(`sub_${exam.assignmentId}_${uid}_${Date.now()}`);
      const subRef = doc(db, 'classrooms', exam.classId, 'submissions', subId);
      await setDoc(subRef, {
        classId: sanitizeId(exam.classId),
        assignmentId: sanitizeId(exam.assignmentId),
        examTitle: exam.title.slice(0, 200),
        subject: exam.subject.slice(0, 60),
        studentUid: uid,
        studentName: (studentName || 'Học sinh').slice(0, 120),
        score: safeScore,
        maxScore: safeMaxScore,
        part1Score: grading.part1Score,
        part2Score: grading.part2Score,
        part3Score: grading.part3Score,
        correctCount: grading.correctCount,
        totalCount: grading.totalCount,
        durationSeconds: Math.max(0, Math.round(durationSeconds)),
        answersSummary: safeAnswersSummary,
        createdAt: serverTimestamp(),
      });
    }

    // Save wrong or partially missed objective questions into revision bank (skip ungraded essays)
    const wrongItems = questions.filter(
      (q) => q.type !== 'essay' && q.part !== 'TL' && !grading.perQuestion[q.id]?.isCorrect,
    );
    if (wrongItems.length > 0) {
      const existingWrongMap = new Map<string, { reviewCount?: number }>();
      try {
        const existingSnap = await getDocs(
          query(collection(db, 'users', uid, 'wrongQuestions'), limit(300)),
        );
        existingSnap.forEach((d) => {
          const data = d.data() as { reviewCount?: number };
          existingWrongMap.set(d.id, { reviewCount: data.reviewCount });
        });
      } catch {
        // Proceed with individual lookup if collection scan unavailable
      }

      for (let offset = 0; offset < Math.min(wrongItems.length, 45); offset += 20) {
        const chunk = wrongItems.slice(offset, offset + 20);
        const batch = writeBatch(db);
        for (const q of chunk) {
          const itemId = sanitizeId(`${exam.id}_q${q.order}`);
          const itemRef = doc(db, 'users', uid, 'wrongQuestions', itemId);
          const safeOptions = sanitizeMcqOptions(q.options);
          const safeStatements = (q.statements || []).slice(0, 4).map((s) => ({
            id: s.id,
            text: (s.text || '').slice(0, 1500),
            isTrue: Boolean(s.isTrue),
          }));
          const commonFields: Record<string, unknown> = {
            examTitle: exam.title.slice(0, 200),
            subject: exam.subject.slice(0, 60),
            questionOrder: q.order,
            type: q.type,
            stem: q.stem.slice(0, 6000),
            options: safeOptions,
            statements: safeStatements,
            studentAnswer: formatStudentAnswerSummary(q, answers[q.id]).slice(0, 300),
            mastered: false,
            updatedAt: serverTimestamp(),
          };
          if (q.imageUrl && q.imageUrl.length <= 350000) commonFields.imageUrl = q.imageUrl;
          if (q.correctOption) commonFields.correctOption = q.correctOption.slice(0, 4);
          if (q.shortAnswer) commonFields.shortAnswer = q.shortAnswer.slice(0, 12);
          if (q.explanation) commonFields.explanation = q.explanation.slice(0, 4000);
          if (q.explanationImageUrl && q.explanationImageUrl.length <= 350000) {
            commonFields.explanationImageUrl = q.explanationImageUrl;
          }
          if (q.topic) commonFields.topic = q.topic.slice(0, 120);

          const prevDoc = existingWrongMap.get(itemId);
          if (prevDoc) {
            batch.update(itemRef, {
              ...commonFields,
              reviewCount: Number(prevDoc.reviewCount || 0) + 1,
            });
          } else {
            batch.set(itemRef, {
              ownerId: uid,
              examId: sanitizeId(exam.id),
              ...commonFields,
              reviewCount: 0,
              createdAt: serverTimestamp(),
            });
          }
        }
        await batch.commit();
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, attemptPath);
  }
}

export async function recordAdminPracticeAttempt(params: {
  uid: string;
  exam: Exam;
  answers: StudentAnswersMap;
  grading: ExamGradingResult;
  durationSeconds: number;
}): Promise<void> {
  const { uid, exam, answers, grading, durationSeconds } = params;
  const attemptId = sanitizeId(`att_${Date.now()}`);
  const attemptPath = `users/${uid}/attempts/${attemptId}`;

  try {
    const safeAnswersSummary = serializeAnswersSummary(answers);
    const safeMaxScore = Math.max(1, Math.min(100, Number(grading.maxScore || 1)));
    const safeScore = Math.max(0, Math.min(100, Number(grading.totalScore || 0)));

    await setDoc(doc(db, 'users', uid, 'attempts', attemptId), {
      ownerId: uid,
      examId: sanitizeId(exam.id),
      examTitle: exam.title.slice(0, 200),
      subject: exam.subject.slice(0, 60),
      score: safeScore,
      maxScore: safeMaxScore,
      part1Score: grading.part1Score,
      part2Score: grading.part2Score,
      part3Score: grading.part3Score,
      correctCount: grading.correctCount,
      totalCount: grading.totalCount,
      durationSeconds: Math.max(0, Math.round(durationSeconds)),
      answersSummary: safeAnswersSummary,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, attemptPath);
  }
}

export async function deleteUserAttempt(uid: string, attemptId: string): Promise<void> {
  const path = `users/${uid}/attempts/${attemptId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'attempts', attemptId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteAdminStudentAttemptRecord(
  record: AdminStudentAttemptDetail,
): Promise<void> {
  if (record.id.startsWith('legacy_')) {
    const colPath = `users/${record.studentUid}/wrongQuestions`;
    try {
      const snap = await getDocs(
        query(collection(db, 'users', record.studentUid, 'wrongQuestions'), limit(300)),
      );
      const targetExamKey = normalizeExamTitleKey(record.examTitle);
      const docsToDelete = snap.docs.filter((d) => {
        const data = d.data() as { examId?: string; examTitle?: string };
        return (
          (record.examId && data.examId === record.examId) ||
          (targetExamKey && normalizeExamTitleKey(data.examTitle) === targetExamKey)
        );
      });
      for (let i = 0; i < docsToDelete.length; i += 200) {
        const batch = writeBatch(db);
        for (const docSnap of docsToDelete.slice(i, i + 200)) {
          batch.delete(docSnap.ref);
        }
        await batch.commit();
      }
      return;
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, colPath);
    }
  }

  if (record.recordKind === 'submission' && record.classId) {
    const path = `classrooms/${record.classId}/submissions/${record.id}`;
    try {
      await deleteDoc(doc(db, 'classrooms', record.classId, 'submissions', record.id));
      return;
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  }

  await deleteUserAttempt(record.studentUid, record.id);
}

export async function fetchUserAttempts(uid: string): Promise<ExamAttemptRecord[]> {
  const path = `users/${uid}/attempts`;
  try {
    const q = query(collection(db, 'users', uid, 'attempts'), limit(80));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({
        ...(d.data() as Omit<ExamAttemptRecord, 'id'>),
        id: d.id,
      }))
      .sort((a, b) => toEpochMs(b.createdAt) - toEpochMs(a.createdAt))
      .slice(0, 40);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchWrongQuestions(uid: string): Promise<WrongQuestionRecord[]> {
  const path = `users/${uid}/wrongQuestions`;
  try {
    const q = query(collection(db, 'users', uid, 'wrongQuestions'), limit(180));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({
        ...(d.data() as Omit<WrongQuestionRecord, 'id'>),
        id: d.id,
      }))
      .sort(
        (a, b) =>
          toEpochMs((b.updatedAt as { seconds: number } | undefined) || undefined) -
          toEpochMs((a.updatedAt as { seconds: number } | undefined) || undefined),
      );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function toggleWrongQuestionMastered(
  uid: string,
  item: WrongQuestionRecord,
): Promise<void> {
  const path = `users/${uid}/wrongQuestions/${item.id}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'wrongQuestions', item.id), {
      mastered: !item.mastered,
      reviewCount: (item.reviewCount || 0) + 1,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function removeWrongQuestion(uid: string, itemId: string): Promise<void> {
  const path = `users/${uid}/wrongQuestions/${itemId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'wrongQuestions', itemId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// =========================
// CLASSROOM & JOIN CODE API
// =========================

function generateJoinCode(length = 6): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let result = '';
  for (let i = 0; i < length; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
}

export async function createClassroom(params: {
  user: User;
  name: string;
  subject: string;
  grade: ExamGrade;
  description?: string;
  customCode?: string;
}): Promise<Classroom> {
  const { user, name, subject, grade, description, customCode } = params;
  const classId = sanitizeId(`cls_${Date.now()}`);
  const teacherName = (user.displayName || user.email?.split('@')[0] || 'Giáo viên').slice(0, 120);

  const trimmedCustom = (customCode || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if ((customCode || '').trim().length > 0 && trimmedCustom.length < 4) {
    throw new Error('Mã lớp tự nhập cần ít nhất 4 ký tự chữ cái hoặc số (VD: TOAN12A1).');
  }

  let joinCode = trimmedCustom ? trimmedCustom.slice(0, 12) : generateJoinCode(6);

  const codeRef = doc(db, 'classCodes', joinCode);
  try {
    const existingCode = await getDoc(codeRef);
    if (existingCode.exists()) {
      if (trimmedCustom) {
        throw new Error(`Mã lớp "${joinCode}" đã tồn tại. Vui lòng chọn mã khác.`);
      }
      joinCode = generateJoinCode(7);
    }

    const finalCodeRef = doc(db, 'classCodes', joinCode);
    const classRef = doc(db, 'classrooms', classId);
    const batch = writeBatch(db);

    const payload = {
      name: name.trim().slice(0, 120),
      subject: subject.trim().slice(0, 60),
      grade,
      joinCode,
      description: (description || '').trim().slice(0, 400),
      teacherId: user.uid,
      teacherName,
      memberCount: 0,
      assignmentCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    batch.set(classRef, payload);
    batch.set(finalCodeRef, {
      code: joinCode,
      classId,
      className: payload.name,
      subject: payload.subject,
      grade,
      teacherId: user.uid,
      teacherName,
      isActive: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
    return {
      ...payload,
      id: classId,
    };
  } catch (error) {
    if (error instanceof Error && error.message.includes('Mã lớp')) throw error;
    handleFirestoreError(error, OperationType.WRITE, `classrooms/${classId}`);
  }
}

export async function fetchTeacherClassrooms(): Promise<Classroom[]> {
  const path = 'classrooms';
  try {
    const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(40));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      ...(d.data() as Omit<Classroom, 'id'>),
      id: d.id,
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function deleteClassroom(classroom: Classroom): Promise<void> {
  const path = `classrooms/${classroom.id}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'classrooms', classroom.id));
    batch.delete(doc(db, 'classCodes', classroom.joinCode));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchStudentEnrolledClasses(uid: string): Promise<StudentEnrolledClass[]> {
  const path = `users/${uid}/enrolledClasses`;
  try {
    const q = query(
      collection(db, 'users', uid, 'enrolledClasses'),
      where('studentUid', '==', uid),
      limit(40),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      ...(d.data() as Omit<StudentEnrolledClass, 'id'>),
      id: d.id,
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchStudentJoinRequests(uid: string): Promise<ClassJoinRequest[]> {
  const path = `users/${uid}/joinRequests`;
  try {
    const q = query(
      collection(db, 'users', uid, 'joinRequests'),
      where('studentUid', '==', uid),
      limit(30),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      ...(d.data() as Omit<ClassJoinRequest, 'id'>),
      id: d.id,
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function claimPendingClassInvites(user: User): Promise<number> {
  if (!user.email || !user.emailVerified) return 0;
  const emailLower = user.email.trim().toLowerCase();
  const path = 'pendingInvites';
  try {
    const q = query(
      collection(db, 'pendingInvites'),
      where('email', '==', emailLower),
      limit(30),
    );
    const snap = await getDocs(q);
    const pendingDocs = snap.docs.filter((d) => d.data().status === 'pending');
    if (pendingDocs.length === 0) return 0;

    let claimedCount = 0;
    const studentName = (user.displayName || emailLower.split('@')[0] || 'Học sinh').slice(0, 120);

    for (const invDoc of pendingDocs) {
      const inv = invDoc.data() as Omit<ClassInvite, 'id'>;
      const memberRef = doc(db, 'classrooms', inv.classId, 'members', user.uid);
      const enrolledRef = doc(db, 'users', user.uid, 'enrolledClasses', inv.classId);
      const existingMember = await getDoc(memberRef);

      const batch = writeBatch(db);
      if (!existingMember.exists()) {
        batch.set(memberRef, {
          classId: inv.classId,
          studentUid: user.uid,
          studentName,
          studentEmail: emailLower.slice(0, 200),
          joinMethod: 'invite_claimed',
          addedBy: inv.addedBy,
          inviteId: invDoc.id,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        batch.set(enrolledRef, {
          classId: inv.classId,
          className: inv.className,
          subject: inv.subject,
          grade: inv.grade,
          joinCode: inv.joinCode,
          teacherId: inv.teacherId,
          teacherName: inv.teacherName,
          studentUid: user.uid,
          joinedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        claimedCount += 1;
      }
      batch.update(invDoc.ref, {
        status: 'accepted',
        claimedUid: user.uid,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
    }

    return claimedCount;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function requestJoinClassByCode(
  user: User,
  rawCode: string,
  rawStudentName: string,
): Promise<{ status: 'requested' | 'already_member' | 'already_pending'; className: string }> {
  const cleanName = rawStudentName.trim().replace(/\s+/g, ' ').slice(0, 120);
  if (cleanName.length < 2) {
    throw new Error('Vui lòng nhập họ và tên học sinh đầy đủ (tối thiểu 2 ký tự).');
  }

  const code = rawCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code.length < 4 || code.length > 12) {
    throw new Error('Mã lớp học không hợp lệ (4–12 ký tự chữ/số).');
  }

  const codePath = `classCodes/${code}`;
  try {
    const codeSnap = await getDoc(doc(db, 'classCodes', code));
    if (!codeSnap.exists() || !codeSnap.data().isActive) {
      throw new Error('Không tìm thấy lớp học với mã này hoặc mã lớp đã tạm khóa.');
    }

    const codeData = codeSnap.data() as {
      classId: string;
      className: string;
      subject: string;
      grade: ExamGrade;
      teacherId: string;
      teacherName: string;
    };

    const memberSnap = await getDoc(
      doc(db, 'classrooms', codeData.classId, 'members', user.uid),
    );
    if (memberSnap.exists()) {
      return { status: 'already_member', className: codeData.className };
    }

    const classReqRef = doc(db, 'classrooms', codeData.classId, 'joinRequests', user.uid);
    const userReqRef = doc(db, 'users', user.uid, 'joinRequests', codeData.classId);
    const userProfileRef = doc(db, 'users', user.uid);
    const existingReq = await getDoc(classReqRef);

    if (existingReq.exists() && existingReq.data().status === 'pending') {
      return { status: 'already_pending', className: codeData.className };
    }

    const studentEmail = (user.email || 'student@user').toLowerCase().slice(0, 200);

    const batch = writeBatch(db);
    if (existingReq.exists() && existingReq.data().status === 'rejected') {
      batch.update(classReqRef, {
        status: 'pending',
        studentName: cleanName,
        updatedAt: serverTimestamp(),
      });
      batch.set(userReqRef, {
        classId: codeData.classId,
        className: codeData.className,
        subject: codeData.subject,
        grade: codeData.grade,
        joinCode: code,
        teacherName: codeData.teacherName,
        studentUid: user.uid,
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(classReqRef, {
        classId: codeData.classId,
        className: codeData.className,
        subject: codeData.subject,
        grade: codeData.grade,
        joinCode: code,
        teacherName: codeData.teacherName,
        studentUid: user.uid,
        studentName: cleanName,
        studentEmail,
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(userReqRef, {
        classId: codeData.classId,
        className: codeData.className,
        subject: codeData.subject,
        grade: codeData.grade,
        joinCode: code,
        teacherName: codeData.teacherName,
        studentUid: user.uid,
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    const profileSnap = await getDoc(userProfileRef);
    if (profileSnap.exists()) {
      batch.update(userProfileRef, {
        displayName: cleanName,
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
    await updateProfile(user, { displayName: cleanName }).catch(() => undefined);
    return { status: 'requested', className: codeData.className };
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('Mã lớp') ||
        error.message.includes('Không tìm thấy') ||
        error.message.includes('họ và tên'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, codePath);
  }
}

export async function fetchClassRosterData(classId: string): Promise<{
  members: ClassMember[];
  joinRequests: ClassJoinRequest[];
  invites: ClassInvite[];
  assignments: ClassAssignment[];
  submissions: ClassSubmission[];
}> {
  const path = `classrooms/${classId}`;
  try {
    const [membersSnap, reqsSnap, invitesSnap, assignSnap, subSnap] = await Promise.all([
      getDocs(query(collection(db, 'classrooms', classId, 'members'), limit(200))),
      getDocs(query(collection(db, 'classrooms', classId, 'joinRequests'), limit(200))),
      getDocs(query(collection(db, 'pendingInvites'), where('classId', '==', classId), limit(200))),
      getDocs(query(collection(db, 'classrooms', classId, 'assignments'), limit(60))),
      getDocs(query(collection(db, 'classrooms', classId, 'submissions'), limit(250))),
    ]);

    const assignments = assignSnap.docs
      .map((d) => ({
        ...(d.data() as Omit<ClassAssignment, 'id'>),
        id: d.id,
        assignmentId: d.id,
      }))
      .sort((a, b) => toEpochMs(b.createdAt) - toEpochMs(a.createdAt));

    const submissions = subSnap.docs
      .map((d) => ({ ...(d.data() as Omit<ClassSubmission, 'id'>), id: d.id }))
      .sort((a, b) => toEpochMs(b.createdAt) - toEpochMs(a.createdAt));

    return {
      members: membersSnap.docs.map((d) => ({ ...(d.data() as Omit<ClassMember, 'id'>), id: d.id })),
      joinRequests: reqsSnap.docs.map((d) => ({ ...(d.data() as Omit<ClassJoinRequest, 'id'>), id: d.id })),
      invites: invitesSnap.docs.map((d) => ({ ...(d.data() as Omit<ClassInvite, 'id'>), id: d.id })),
      assignments,
      submissions,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function approveJoinRequests(params: {
  teacherUser: User;
  classroom: Classroom;
  requests: ClassJoinRequest[];
}): Promise<void> {
  const { teacherUser, classroom, requests } = params;
  if (requests.length === 0) return;
  const path = `classrooms/${classroom.id}/joinRequests`;

  try {
    const batch = writeBatch(db);
    for (const req of requests.slice(0, 50)) {
      const memberRef = doc(db, 'classrooms', classroom.id, 'members', req.studentUid);
      const classReqRef = doc(db, 'classrooms', classroom.id, 'joinRequests', req.studentUid);
      const userReqRef = doc(db, 'users', req.studentUid, 'joinRequests', classroom.id);
      const enrolledRef = doc(db, 'users', req.studentUid, 'enrolledClasses', classroom.id);

      batch.set(memberRef, {
        classId: classroom.id,
        studentUid: req.studentUid,
        studentName: (req.studentName || 'Học sinh').slice(0, 120),
        studentEmail: (req.studentEmail || 'student@user').slice(0, 200),
        joinMethod: 'code_approved',
        addedBy: teacherUser.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.update(classReqRef, {
        status: 'approved',
        updatedAt: serverTimestamp(),
      });
      batch.set(
        userReqRef,
        {
          classId: classroom.id,
          className: classroom.name,
          subject: classroom.subject,
          grade: classroom.grade,
          joinCode: classroom.joinCode,
          teacherName: classroom.teacherName,
          studentUid: req.studentUid,
          status: 'approved',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );
      batch.set(enrolledRef, {
        classId: classroom.id,
        className: classroom.name,
        subject: classroom.subject,
        grade: classroom.grade,
        joinCode: classroom.joinCode,
        teacherId: classroom.teacherId,
        teacherName: classroom.teacherName,
        studentUid: req.studentUid,
        joinedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    batch.update(doc(db, 'classrooms', classroom.id), {
      memberCount: increment(requests.slice(0, 50).length),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function rejectJoinRequest(
  classroom: Classroom,
  req: ClassJoinRequest,
): Promise<void> {
  const path = `classrooms/${classroom.id}/joinRequests/${req.studentUid}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'classrooms', classroom.id, 'joinRequests', req.studentUid), {
      status: 'rejected',
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'users', req.studentUid, 'joinRequests', classroom.id), {
      status: 'rejected',
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function addStudentInvitesByEmails(params: {
  teacherUser: User;
  classroom: Classroom;
  rawEmails: string;
  existingMemberEmails: string[];
  existingPendingEmails: string[];
}): Promise<{ addedCount: number; skippedCount: number }> {
  const { teacherUser, classroom, rawEmails, existingMemberEmails, existingPendingEmails } = params;
  const tokens = rawEmails
    .split(/[\s,;|\n]+/)
    .map((s) => s.trim().toLowerCase())
    .filter((s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s));

  const uniqueEmails = Array.from(new Set(tokens));
  const alreadySet = new Set([
    ...existingMemberEmails.map((e) => e.toLowerCase()),
    ...existingPendingEmails.map((e) => e.toLowerCase()),
  ]);

  const toInvite = uniqueEmails.filter((email) => !alreadySet.has(email));
  const skippedCount = uniqueEmails.length - toInvite.length;
  if (toInvite.length === 0) {
    return { addedCount: 0, skippedCount };
  }

  const path = 'pendingInvites';
  try {
    for (let offset = 0; offset < toInvite.length; offset += 40) {
      const chunk = toInvite.slice(offset, offset + 40);
      const batch = writeBatch(db);
      for (const email of chunk) {
        const invId = sanitizeId(
          `inv_${classroom.id}_${email.replace(/[^a-z0-9]/g, '_').slice(0, 40)}_${Date.now().toString(36)}`,
        );
        batch.set(doc(db, 'pendingInvites', invId), {
          classId: classroom.id,
          className: classroom.name,
          subject: classroom.subject,
          grade: classroom.grade,
          joinCode: classroom.joinCode,
          teacherId: classroom.teacherId,
          teacherName: classroom.teacherName,
          email: email.slice(0, 200),
          status: 'pending',
          addedBy: teacherUser.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }
    return { addedCount: toInvite.length, skippedCount };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function removeClassMember(
  classroom: Classroom,
  studentUid: string,
): Promise<void> {
  const path = `classrooms/${classroom.id}/members/${studentUid}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'classrooms', classroom.id, 'members', studentUid));
    batch.delete(doc(db, 'users', studentUid, 'enrolledClasses', classroom.id));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function revokePendingInvite(inviteId: string): Promise<void> {
  const path = `pendingInvites/${inviteId}`;
  try {
    await deleteDoc(doc(db, 'pendingInvites', inviteId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function assignExamToClass(params: {
  user: User;
  classroom: Classroom;
  sourceExam: Exam;
  dueDateLabel?: string;
  showScoreToStudent?: boolean;
  showExplanationToStudent?: boolean;
}): Promise<string> {
  const {
    user,
    classroom,
    sourceExam,
    dueDateLabel,
    showScoreToStudent,
    showExplanationToStudent,
  } = params;
  const assignmentId = sanitizeId(`asg_${sourceExam.id}_${Date.now()}`);
  const path = `classrooms/${classroom.id}/assignments/${assignmentId}`;

  try {
    const questions = await fetchExamQuestions(sourceExam, user.uid);
    if (questions.length === 0) {
      throw new Error('Đề thi được chọn chưa có câu hỏi nào.');
    }

    const assignRef = doc(db, 'classrooms', classroom.id, 'assignments', assignmentId);
    const resolvedFormat = sourceExam.examFormat || resolveExamFormat(sourceExam, questions);
    await setDoc(assignRef, {
      classId: classroom.id,
      sourceExamId: sanitizeId(sourceExam.id),
      assignedBy: user.uid,
      dueDateLabel: (dueDateLabel || '').trim().slice(0, 80),
      title: sourceExam.title.slice(0, 200),
      subject: sourceExam.subject.slice(0, 60),
      grade: sourceExam.grade,
      sourceCode: (sourceExam.sourceCode || '').slice(0, 40),
      description: (sourceExam.description || '').slice(0, 600),
      examFormat: resolvedFormat,
      durationMinutes: sourceExam.durationMinutes,
      status: 'published',
      pdfUrl: (sourceExam.pdfUrl || '').slice(0, 780000),
      pdfFileName: (sourceExam.pdfFileName || '').slice(0, 200),
      showScoreToStudent:
        typeof showScoreToStudent === 'boolean'
          ? showScoreToStudent
          : sourceExam.showScoreToStudent !== false,
      showExplanationToStudent:
        typeof showExplanationToStudent === 'boolean'
          ? showExplanationToStudent
          : sourceExam.showExplanationToStudent !== false,
      totalQuestions: questions.length,
      part1Count: questions.filter((q) => q.part === 'I').length,
      part2Count: questions.filter((q) => q.part === 'II').length,
      part3Count: questions.filter((q) => q.part === 'III').length,
      essayCount: questions.filter((q) => q.part === 'TL' || q.type === 'essay').length,
      authorId: user.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    for (let offset = 0; offset < questions.length; offset += 40) {
      const chunk = questions.slice(offset, offset + 40);
      const batch = writeBatch(db);
      for (let i = 0; i < chunk.length; i++) {
        const q = chunk[i];
        const qId = sanitizeId(q.id || `q_${offset + i + 1}`);
        const qRef = doc(
          db,
          'classrooms',
          classroom.id,
          'assignments',
          assignmentId,
          'questions',
          qId,
        );
        const payload: Record<string, unknown> = {
          order: q.order || offset + i + 1,
          part: q.part,
          type: q.type,
          stem: (q.stem || '').slice(0, 6000),
          options: sanitizeMcqOptions(q.options),
          statements: (q.statements || []).slice(0, 4).map((s) => ({
            id: s.id,
            text: (s.text || '').slice(0, 1500),
            isTrue: Boolean(s.isTrue),
          })),
          points: Number(
            q.points ??
              (q.part === 'II' || q.part === 'TL' ? 1.0 : q.part === 'III' ? 0.5 : 0.25),
          ),
          authorId: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (q.correctOption) payload.correctOption = q.correctOption.slice(0, 4);
        if (q.shortAnswer) payload.shortAnswer = q.shortAnswer.slice(0, 12);
        if (q.explanation && q.explanation.trim()) payload.explanation = q.explanation.trim().slice(0, 4000);
        applyQuestionImagePayload(payload, q);
        if (q.topic) payload.topic = q.topic.slice(0, 120);
        batch.set(qRef, payload);
      }
      await batch.commit();
    }

    await updateDoc(doc(db, 'classrooms', classroom.id), {
      assignmentCount: increment(1),
      updatedAt: serverTimestamp(),
    });

    return assignmentId;
  } catch (error) {
    if (error instanceof Error && error.message.includes('chưa có câu hỏi')) throw error;
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function removeClassAssignment(
  classroom: Classroom,
  assignmentId: string,
): Promise<void> {
  const path = `classrooms/${classroom.id}/assignments/${assignmentId}`;
  try {
    await deleteDoc(doc(db, 'classrooms', classroom.id, 'assignments', assignmentId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function updateClassAssignmentScoreVisibility(
  classId: string,
  assignmentId: string,
  showScoreToStudent: boolean,
): Promise<void> {
  const path = `classrooms/${classId}/assignments/${assignmentId}`;
  try {
    await updateDoc(doc(db, 'classrooms', classId, 'assignments', assignmentId), {
      showScoreToStudent,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateClassAssignmentExplanationVisibility(
  classId: string,
  assignmentId: string,
  showExplanationToStudent: boolean,
): Promise<void> {
  const path = `classrooms/${classId}/assignments/${assignmentId}`;
  try {
    await updateDoc(doc(db, 'classrooms', classId, 'assignments', assignmentId), {
      showExplanationToStudent,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function uploadExamPdfFile(
  file: File,
  uid: string,
): Promise<{ pdfUrl: string; pdfFileName: string }> {
  const safeName = file.name.slice(0, 200) || 'de-thi.pdf';
  // For files <= 550KB, store directly as data URL for guaranteed persistence regardless of Storage bucket CORS/rules
  if (file.size <= 550 * 1024) {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('Không thể đọc file PDF.'));
      reader.readAsDataURL(file);
    });
    return { pdfUrl: dataUrl, pdfFileName: safeName };
  }

  // For larger PDFs (> 550KB), attempt Firebase Storage with timeout
  try {
    const cleanFileName = safeName.replace(/[^a-zA-Z0-9._-]/g, '_');
    const fileRef = storageRef(storage, `exam_pdfs/${uid}/${Date.now()}_${cleanFileName}`);
    const uploadPromise = uploadBytes(fileRef, file, { contentType: 'application/pdf' }).then(
      () => getDownloadURL(fileRef),
    );
    const timeoutPromise = new Promise<never>((_, reject) =>
      window.setTimeout(() => reject(new Error('STORAGE_TIMEOUT')), 9000),
    );
    const url = await Promise.race([uploadPromise, timeoutPromise]);
    return { pdfUrl: url, pdfFileName: safeName };
  } catch {
    throw new Error(
      'File PDF lớn hơn 550KB và Firebase Storage chưa bật quyền lưu trữ. Hãy dán đường dẫn PDF (Google Drive / URL trực tiếp) hoặc nén PDF dưới 550KB.',
    );
  }
}

export async function fetchStudentClassWorkspace(
  classId: string,
  studentUid: string,
): Promise<{
  assignments: ClassAssignment[];
  mySubmissions: ClassSubmission[];
}> {
  const path = `classrooms/${classId}/assignments`;
  try {
    const [assignSnap, subSnap] = await Promise.all([
      getDocs(
        query(
          collection(db, 'classrooms', classId, 'assignments'),
          orderBy('createdAt', 'desc'),
          limit(50),
        ),
      ),
      getDocs(
        query(
          collection(db, 'classrooms', classId, 'submissions'),
          where('studentUid', '==', studentUid),
          limit(50),
        ),
      ),
    ]);

    return {
      assignments: assignSnap.docs.map((d) => ({
        ...(d.data() as Omit<ClassAssignment, 'id'>),
        id: d.id,
        assignmentId: d.id,
      })),
      mySubmissions: subSnap.docs.map((d) => ({
        ...(d.data() as Omit<ClassSubmission, 'id'>),
        id: d.id,
      })),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export interface RegradeResultSummary {
  assignmentsUpdated: number;
  submissionsRegraded: number;
  attemptsRegraded: number;
  rulesUpdateRequired: boolean;
}

function regradeAnswersSummary(
  rawSummary: string | undefined,
  updatedQuestions: ExamQuestion[],
  oldIdByOrder: Map<number, string>,
  examFormat?: ExamFormat,
): {
  grading: ExamGradingResult;
  remappedSummary: string;
} | null {
  if (!rawSummary) return null;
  let parsed: StudentAnswersMap;
  try {
    parsed = JSON.parse(rawSummary) as StudentAnswersMap;
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object') return null;

  const remapped: StudentAnswersMap = {};
  for (const q of updatedQuestions) {
    const direct = parsed[q.id];
    const fallbackOldId = oldIdByOrder.get(q.order);
    const resolved = direct ?? (fallbackOldId ? parsed[fallbackOldId] : undefined);
    if (resolved) {
      remapped[q.id] = resolved;
    }
  }

  const grading = gradeExam(updatedQuestions, remapped, examFormat);
  return {
    grading,
    remappedSummary: serializeAnswersSummary(remapped),
  };
}

function isPermissionDeniedError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err || '')).toLowerCase();
  const code = (err as { code?: string })?.code?.toLowerCase() || '';
  return (
    code.includes('permission-denied') ||
    msg.includes('permission-denied') ||
    msg.includes('missing or insufficient permissions')
  );
}

export async function syncAndRegradeExamAssignmentsAndSubmissions(params: {
  user: User;
  sourceExamId: string;
  examMeta: Omit<Exam, 'id' | 'authorId' | 'createdAt' | 'updatedAt' | 'questions'>;
  questions: ExamQuestion[];
  previousQuestions?: ExamQuestion[];
}): Promise<RegradeResultSummary> {
  const { user, sourceExamId, examMeta, questions, previousQuestions = [] } = params;
  const cleanSourceId = sanitizeId(sourceExamId);
  const resolvedFormat = examMeta.examFormat || resolveExamFormat(examMeta, questions);

  const normalizedQuestions: ExamQuestion[] = questions.map((q, i) => ({
    ...q,
    id: sanitizeId(q.id || `q_${i + 1}`),
    order: i + 1,
    points: Number(
      q.points ??
        (q.part === 'II' || q.part === 'TL' ? 1.0 : q.part === 'III' ? 0.5 : 0.25),
    ),
  }));

  const defaultOldIdByOrder = new Map<number, string>();
  previousQuestions.forEach((pq, idx) => {
    defaultOldIdByOrder.set(pq.order || idx + 1, sanitizeId(pq.id || `q_${idx + 1}`));
  });

  let assignmentsUpdated = 0;
  let submissionsRegraded = 0;
  let attemptsRegraded = 0;
  let rulesUpdateRequired = false;

  const classrooms = await fetchTeacherClassrooms();
  const targetStudentIds = new Set<string>([user.uid]);
  const oldIdByExamOrAsgId = new Map<string, Map<number, string>>([
    [cleanSourceId, defaultOldIdByOrder],
  ]);

  for (const cls of classrooms) {
    // Include all classroom members so students who took the exam from Library are also re-graded
    try {
      const memSnap = await getDocs(
        query(collection(db, 'classrooms', cls.id, 'members'), limit(200)),
      );
      memSnap.forEach((m) => targetStudentIds.add(m.id));
    } catch {
      // Ignore if member list cannot be read
    }

    const asgQuery = query(
      collection(db, 'classrooms', cls.id, 'assignments'),
      where('sourceExamId', '==', cleanSourceId),
      limit(20),
    );
    const asgSnap = await getDocs(asgQuery);

    for (const asgDoc of asgSnap.docs) {
      const asgId = asgDoc.id;
      const oldAsgQSnap = await getDocs(
        collection(db, 'classrooms', cls.id, 'assignments', asgId, 'questions'),
      );
      const oldIdByOrder = new Map<number, string>(defaultOldIdByOrder);
      const existingCreatedAt = new Map<string, unknown>();
      const existingIds = new Set<string>();

      oldAsgQSnap.forEach((d) => {
        existingIds.add(d.id);
        const data = d.data();
        existingCreatedAt.set(d.id, data.createdAt);
        if (typeof data.order === 'number') {
          oldIdByOrder.set(data.order, d.id);
        }
      });
      oldIdByExamOrAsgId.set(asgId, oldIdByOrder);

      const existingAsgData = asgDoc.data();
      await updateDoc(asgDoc.ref, {
        title: examMeta.title.slice(0, 200),
        subject: examMeta.subject.slice(0, 60),
        grade: examMeta.grade,
        sourceCode: (examMeta.sourceCode || '').slice(0, 40),
        description: (examMeta.description || '').slice(0, 600),
        examFormat: resolvedFormat,
        durationMinutes: examMeta.durationMinutes,
        pdfUrl: (examMeta.pdfUrl || '').trim().slice(0, 780000),
        pdfFileName: (examMeta.pdfFileName || '').trim().slice(0, 200),
        showScoreToStudent:
          typeof existingAsgData.showScoreToStudent === 'boolean'
            ? existingAsgData.showScoreToStudent
            : examMeta.showScoreToStudent !== false,
        showExplanationToStudent:
          typeof existingAsgData.showExplanationToStudent === 'boolean'
            ? existingAsgData.showExplanationToStudent
            : examMeta.showExplanationToStudent !== false,
        totalQuestions: normalizedQuestions.length,
        part1Count: normalizedQuestions.filter((q) => q.part === 'I').length,
        part2Count: normalizedQuestions.filter((q) => q.part === 'II').length,
        part3Count: normalizedQuestions.filter((q) => q.part === 'III').length,
        essayCount: normalizedQuestions.filter((q) => q.part === 'TL' || q.type === 'essay').length,
        updatedAt: serverTimestamp(),
      });

      const nextIds = new Set<string>();
      for (let offset = 0; offset < normalizedQuestions.length; offset += 40) {
        const chunk = normalizedQuestions.slice(offset, offset + 40);
        const batch = writeBatch(db);
        for (const q of chunk) {
          nextIds.add(q.id);
          const qRef = doc(
            db,
            'classrooms',
            cls.id,
            'assignments',
            asgId,
            'questions',
            q.id,
          );
          const payload: Record<string, unknown> = {
            order: q.order,
            part: q.part,
            type: q.type,
            stem: (q.stem || '').slice(0, 6000),
            options: sanitizeMcqOptions(q.options),
            statements: (q.statements || []).slice(0, 4).map((s) => ({
              id: s.id,
              text: (s.text || '').slice(0, 1500),
              isTrue: Boolean(s.isTrue),
            })),
            points: q.points,
            authorId: user.uid,
            createdAt: existingCreatedAt.get(q.id) || serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          if (q.correctOption) payload.correctOption = q.correctOption.slice(0, 4);
          if (q.shortAnswer) payload.shortAnswer = q.shortAnswer.slice(0, 12);
          if (q.explanation && q.explanation.trim()) {
            payload.explanation = q.explanation.trim().slice(0, 4000);
          }
          applyQuestionImagePayload(payload, q);
          if (q.topic) payload.topic = q.topic.slice(0, 120);
          batch.set(qRef, payload);
        }
        await batch.commit();
      }

      const removedIds = Array.from(existingIds).filter((id) => !nextIds.has(id));
      for (let offset = 0; offset < removedIds.length; offset += 40) {
        const chunk = removedIds.slice(offset, offset + 40);
        const batch = writeBatch(db);
        for (const remId of chunk) {
          batch.delete(
            doc(db, 'classrooms', cls.id, 'assignments', asgId, 'questions', remId),
          );
        }
        await batch.commit();
      }
      assignmentsUpdated += 1;

      // Regrade all student submissions for this classroom assignment
      const subsSnap = await getDocs(
        query(
          collection(db, 'classrooms', cls.id, 'submissions'),
          where('assignmentId', '==', asgId),
          limit(200),
        ),
      );

      for (const subDoc of subsSnap.docs) {
        const subData = subDoc.data() as Omit<ClassSubmission, 'id'>;
        if (subData.studentUid) {
          targetStudentIds.add(subData.studentUid);
        }
        const regraded = regradeAnswersSummary(
          subData.answersSummary,
          normalizedQuestions,
          oldIdByOrder,
          resolvedFormat,
        );
        if (!regraded) continue;

        try {
          await updateDoc(subDoc.ref, {
            score: regraded.grading.totalScore,
            maxScore: regraded.grading.maxScore,
            part1Score: regraded.grading.part1Score,
            part2Score: regraded.grading.part2Score,
            part3Score: regraded.grading.part3Score,
            correctCount: regraded.grading.correctCount,
            totalCount: regraded.grading.totalCount,
            answersSummary: regraded.remappedSummary,
          });
          submissionsRegraded += 1;
        } catch (err) {
          if (isPermissionDeniedError(err)) {
            rulesUpdateRequired = true;
          } else {
            throw err;
          }
        }
      }
    }
  }

  // Regrade matching student attempts inside users/{studentUid}/attempts (both classroom assignments & direct library attempts)
  for (const studentUid of targetStudentIds) {
    try {
      const attSnap = await getDocs(
        query(collection(db, 'users', studentUid, 'attempts'), limit(60)),
      );
      for (const attDoc of attSnap.docs) {
        const attData = attDoc.data() as Omit<ExamAttemptRecord, 'id'>;
        const matchedOldMap = oldIdByExamOrAsgId.get(attData.examId);
        if (!matchedOldMap) continue;
        const regraded = regradeAnswersSummary(
          attData.answersSummary,
          normalizedQuestions,
          matchedOldMap,
          resolvedFormat,
        );
        if (!regraded) continue;
        await updateDoc(attDoc.ref, {
          score: regraded.grading.totalScore,
          maxScore: regraded.grading.maxScore,
          part1Score: regraded.grading.part1Score,
          part2Score: regraded.grading.part2Score,
          part3Score: regraded.grading.part3Score,
          correctCount: regraded.grading.correctCount,
          totalCount: regraded.grading.totalCount,
          answersSummary: regraded.remappedSummary,
        });
        attemptsRegraded += 1;
      }
    } catch (err) {
      if (isPermissionDeniedError(err)) {
        rulesUpdateRequired = true;
      }
    }
  }

  return {
    assignmentsUpdated,
    submissionsRegraded,
    attemptsRegraded,
    rulesUpdateRequired,
  };
}

// ==========================================
// STANDALONE QUESTION BANK CRUD
// ==========================================

export async function fetchBankQuestions(
  user: User | null,
): Promise<BankQuestionRecord[]> {
  if (!user) return [];
  const path = 'questionBank';
  try {
    const q = query(
      collection(db, path),
      orderBy('createdAt', 'desc'),
      limit(300),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      ...(d.data() as Omit<BankQuestionRecord, 'id'>),
      id: d.id,
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveBankQuestions(
  user: User,
  items: Array<
    Omit<BankQuestionRecord, 'id' | 'authorId' | 'createdAt' | 'updatedAt'> & {
      id?: string;
    }
  >,
): Promise<BankQuestionRecord[]> {
  if (!isUserAdmin(user)) {
    throw new Error('Chỉ tài khoản Admin mới có quyền tải câu hỏi lên Ngân hàng câu.');
  }
  const path = 'questionBank';
  const saved: BankQuestionRecord[] = [];
  try {
    for (let offset = 0; offset < items.length; offset += 40) {
      const chunk = items.slice(offset, offset + 40);
      const batch = writeBatch(db);
      for (let i = 0; i < chunk.length; i++) {
        const item = chunk[i];
        const qId = sanitizeId(
          item.id || `qb_${Date.now()}_${offset + i}_${Math.random().toString(36).slice(2, 6)}`,
        );
        const ref = doc(db, path, qId);

        const options = sanitizeMcqOptions(item.options);
        const statements = (item.statements || []).slice(0, 4).map((s) => ({
          id: s.id,
          text: (s.text || '').slice(0, 1500),
          isTrue: Boolean(s.isTrue),
        }));
        const topic = (item.topic || 'Chuyên đề khác').trim().slice(0, 120) || 'Chuyên đề khác';

        const payload: Record<string, unknown> = {
          part: item.part,
          type: item.type,
          stem: (item.stem || '').trim().slice(0, 6000),
          options,
          statements,
          topic,
          authorId: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };

        if (item.imageUrl && item.imageUrl.length <= 350000) {
          payload.imageUrl = item.imageUrl;
        }
        if (item.correctOption) {
          payload.correctOption = item.correctOption.slice(0, 4);
        }
        if (item.shortAnswer?.trim()) {
          payload.shortAnswer = item.shortAnswer.trim().slice(0, 12);
        }
        if (item.explanation?.trim()) {
          payload.explanation = item.explanation.trim().slice(0, 4000);
        }
        if (item.explanationImageUrl && item.explanationImageUrl.length <= 350000) {
          payload.explanationImageUrl = item.explanationImageUrl;
        }
        if (item.sourceNote?.trim()) {
          payload.sourceNote = item.sourceNote.trim().slice(0, 200);
        }
        if (item.usedInExamIds && item.usedInExamIds.length > 0) {
          payload.usedInExamIds = Array.from(
            new Set(item.usedInExamIds.map((x) => sanitizeId(x))),
          ).slice(0, 30);
        }

        batch.set(ref, payload);
        saved.push({
          id: qId,
          part: item.part,
          type: item.type,
          stem: payload.stem as string,
          imageUrl: payload.imageUrl as string | undefined,
          options,
          correctOption: (payload.correctOption as BankQuestionRecord['correctOption']) || '',
          statements,
          shortAnswer: payload.shortAnswer as string | undefined,
          explanation: payload.explanation as string | undefined,
          explanationImageUrl: payload.explanationImageUrl as string | undefined,
          topic,
          sourceNote: payload.sourceNote as string | undefined,
          usedInExamIds: (payload.usedInExamIds as string[]) || [],
          authorId: user.uid,
        });
      }
      await batch.commit();
    }
    return saved;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateBankQuestion(
  user: User,
  questionId: string,
  patch: Partial<
    Pick<
      BankQuestionRecord,
      | 'part'
      | 'type'
      | 'stem'
      | 'imageUrl'
      | 'options'
      | 'correctOption'
      | 'statements'
      | 'shortAnswer'
      | 'explanation'
      | 'explanationImageUrl'
      | 'topic'
      | 'sourceNote'
      | 'usedInExamIds'
    >
  >,
): Promise<void> {
  if (!isUserAdmin(user)) {
    throw new Error('Chỉ tài khoản Admin mới có quyền cập nhật câu hỏi.');
  }
  const safeId = sanitizeId(questionId);
  const path = `questionBank/${safeId}`;
  try {
    const updatePayload: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
    };
    if (patch.part !== undefined) updatePayload.part = patch.part;
    if (patch.type !== undefined) updatePayload.type = patch.type;
    if (patch.stem !== undefined) updatePayload.stem = patch.stem.trim().slice(0, 6000);
    if (patch.imageUrl !== undefined) {
      updatePayload.imageUrl =
        patch.imageUrl && patch.imageUrl.length <= 350000 ? patch.imageUrl : '';
    }
    if (patch.options !== undefined) {
      updatePayload.options = sanitizeMcqOptions(patch.options);
    }
    if (patch.correctOption !== undefined) {
      updatePayload.correctOption = (patch.correctOption || '').slice(0, 4);
    }
    if (patch.statements !== undefined) {
      updatePayload.statements = patch.statements.slice(0, 4).map((s) => ({
        id: s.id,
        text: (s.text || '').slice(0, 1500),
        isTrue: Boolean(s.isTrue),
      }));
    }
    if (patch.shortAnswer !== undefined) {
      updatePayload.shortAnswer = (patch.shortAnswer || '').trim().slice(0, 12);
    }
    if (patch.explanation !== undefined) {
      updatePayload.explanation = (patch.explanation || '').trim().slice(0, 4000);
    }
    if (patch.explanationImageUrl !== undefined) {
      updatePayload.explanationImageUrl =
        patch.explanationImageUrl && patch.explanationImageUrl.length <= 350000
          ? patch.explanationImageUrl
          : '';
    }
    if (patch.topic !== undefined) {
      updatePayload.topic =
        (patch.topic || 'Chuyên đề khác').trim().slice(0, 120) || 'Chuyên đề khác';
    }
    if (patch.sourceNote !== undefined) {
      updatePayload.sourceNote = (patch.sourceNote || '').trim().slice(0, 200);
    }
    if (patch.usedInExamIds !== undefined) {
      updatePayload.usedInExamIds = Array.from(
        new Set(patch.usedInExamIds.map((x) => sanitizeId(x))),
      ).slice(0, 30);
    }

    await updateDoc(doc(db, 'questionBank', safeId), updatePayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteBankQuestion(user: User, questionId: string): Promise<void> {
  if (!isUserAdmin(user)) {
    throw new Error('Chỉ tài khoản Admin mới có quyền xóa câu hỏi khỏi Ngân hàng câu.');
  }
  const safeId = sanitizeId(questionId);
  const path = `questionBank/${safeId}`;
  try {
    await deleteDoc(doc(db, 'questionBank', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function markBankQuestionsUsedInExam(
  user: User,
  bankIds: string[],
  examId: string,
): Promise<void> {
  if (!isUserAdmin(user) || bankIds.length === 0) return;
  const safeExamId = sanitizeId(examId);
  const uniqueIds = Array.from(new Set(bankIds.map((id) => sanitizeId(id))));
  for (const bankId of uniqueIds) {
    const path = `questionBank/${bankId}`;
    try {
      const ref = doc(db, 'questionBank', bankId);
      const snap = await getDoc(ref);
      if (!snap.exists()) continue;
      const prevIds = Array.isArray(snap.data().usedInExamIds)
        ? (snap.data().usedInExamIds as string[])
        : [];
      if (prevIds.includes(safeExamId)) continue;
      const nextIds = [...prevIds, safeExamId].slice(0, 30);
      await updateDoc(ref, {
        usedInExamIds: nextIds,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }
}

// ==========================================
// ADMIN STUDENT MISTAKES OVERVIEW & HISTORICAL BACKFILL
// ==========================================

function toEpochMs(val: unknown): number {
  if (!val) return 0;
  if (val instanceof Date) return val.getTime();
  if (
    typeof val === 'object' &&
    'seconds' in val &&
    typeof (val as { seconds: unknown }).seconds === 'number'
  ) {
    return (val as { seconds: number }).seconds * 1000;
  }
  return 0;
}

function buildWrongQuestionDetailsFromAnswers(
  questions: ExamQuestion[],
  parsedAnswers: StudentAnswersMap,
  examFormat?: ExamFormat,
): {
  wrongDetails: AdminWrongQuestionDetail[];
  grading: ExamGradingResult;
  totalObjectiveQuestions: number;
} {
  // Support matching by direct question id or fallback order key if IDs shifted on older saves
  const normalizedAnswers: StudentAnswersMap = { ...parsedAnswers };
  for (const q of questions) {
    if (!normalizedAnswers[q.id]) {
      const orderFallback = parsedAnswers[`q_${q.order}`];
      if (orderFallback) {
        normalizedAnswers[q.id] = orderFallback;
      }
    }
  }

  const resolvedFormat = examFormat || resolveExamFormat(undefined, questions);
  const grading = gradeExam(questions, normalizedAnswers, resolvedFormat);
  let totalObjectiveQuestions = 0;
  const wrongDetails: AdminWrongQuestionDetail[] = [];

  for (const q of questions) {
    const isEssay = q.type === 'essay' || q.part === 'TL';
    if (isEssay) continue;
    totalObjectiveQuestions += 1;

    const res = grading.perQuestion[q.id];
    if (res?.isCorrect) continue;

    const ans = normalizedAnswers[q.id];
    const earned = res?.earnedPoints ?? 0;
    const maxPts = res?.maxPoints ?? q.points ?? 0;
    wrongDetails.push({
      questionId: q.id,
      order: q.order,
      part: q.part,
      type: q.type,
      stem: q.stem,
      imageUrl: q.imageUrl,
      imageUrls: q.imageUrls,
      options: q.options || [],
      correctOption: q.correctOption,
      statements: q.statements || [],
      shortAnswer: q.shortAnswer,
      explanation: q.explanation,
      explanationImageUrl: q.explanationImageUrl,
      explanationImageUrls: q.explanationImageUrls,
      topic: q.topic,
      studentAnswerSummary: formatStudentAnswerSummary(q, ans),
      correctAnswerSummary: formatCorrectAnswerSummary(q),
      studentAnswerObj: ans,
      earnedPoints: earned,
      maxPoints: maxPts,
      isPartial: earned > 0 && earned < maxPts,
    });
  }

  return { wrongDetails, grading, totalObjectiveQuestions };
}

function convertLegacyWrongQuestionToDetail(
  wq: WrongQuestionRecord,
): AdminWrongQuestionDetail {
  const part =
    wq.type === 'true_false'
      ? 'II'
      : wq.type === 'short_answer'
        ? 'III'
        : wq.type === 'essay'
          ? 'TL'
          : 'I';
  return {
    questionId: wq.id,
    order: wq.questionOrder,
    part,
    type: wq.type,
    stem: wq.stem,
    imageUrl: wq.imageUrl,
    options: wq.options || [],
    correctOption: wq.correctOption,
    statements: wq.statements || [],
    shortAnswer: wq.shortAnswer,
    explanation: wq.explanation,
    explanationImageUrl: wq.explanationImageUrl,
    topic: wq.topic,
    studentAnswerSummary: wq.studentAnswer || '(Bản ghi cũ trước khi lưu lựa chọn HS)',
    correctAnswerSummary: formatCorrectAnswerSummary({
      type: wq.type,
      correctOption: wq.correctOption,
      statements: wq.statements || [],
      shortAnswer: wq.shortAnswer,
    }),
    earnedPoints: 0,
    maxPoints: wq.type === 'true_false' ? 1 : wq.type === 'short_answer' ? 0.5 : 0.25,
    isPartial: false,
    fromLegacyBank: true,
  };
}

export function buildZeroScoreWrongDetails(
  questions: ExamQuestion[],
  examFormat?: ExamFormat,
): {
  wrongDetails: AdminWrongQuestionDetail[];
  totalObjectiveQuestions: number;
} {
  const resolvedFormat = examFormat || resolveExamFormat(undefined, questions);
  const emptyGrading = gradeExam(questions, {}, resolvedFormat);
  const wrongDetails: AdminWrongQuestionDetail[] = [];
  let totalObjectiveQuestions = 0;

  for (const q of questions) {
    if (q.type === 'essay' || q.part === 'TL') continue;
    totalObjectiveQuestions += 1;
    const maxPts = emptyGrading.perQuestion[q.id]?.maxPoints ?? q.points ?? 0;
    wrongDetails.push({
      questionId: q.id,
      order: q.order,
      part: q.part,
      type: q.type,
      stem: q.stem,
      imageUrl: q.imageUrl,
      imageUrls: q.imageUrls,
      options: q.options || [],
      correctOption: q.correctOption,
      statements: q.statements || [],
      shortAnswer: q.shortAnswer,
      explanation: q.explanation,
      explanationImageUrl: q.explanationImageUrl,
      explanationImageUrls: q.explanationImageUrls,
      topic: q.topic,
      studentAnswerSummary: '(Bài 0 điểm — Sai / Bỏ trống toàn bộ)',
      correctAnswerSummary: formatCorrectAnswerSummary(q),
      earnedPoints: 0,
      maxPoints: maxPts,
      isPartial: false,
      fromLegacyBank: true,
    });
  }
  return { wrongDetails, totalObjectiveQuestions };
}

export interface AdminMistakesOverviewResult {
  records: AdminStudentAttemptDetail[];
  questionsCache: Record<string, ExamQuestion[]>;
  studentCount: number;
  legacyWrongQuestionsTotal: number;
}

export async function fetchAdminStudentMistakesOverview(
  adminUser: User,
  knownExams: Exam[],
): Promise<AdminMistakesOverviewResult> {
  if (!isUserAdmin(adminUser)) {
    throw new Error('Chỉ tài khoản Admin mới có quyền xem chi tiết câu sai của học sinh.');
  }

  const questionsCache: Record<string, ExamQuestion[]> = {};
  const examMetaById = new Map<string, Exam>();
  const examByNormalizedTitle = new Map<string, Exam>();

  for (const ex of knownExams) {
    examMetaById.set(ex.id, ex);
    const normTitle = normalizeExamTitleKey(ex.title);
    if (normTitle && !examByNormalizedTitle.has(normTitle)) {
      examByNormalizedTitle.set(normTitle, ex);
    }
    if (ex.isSample && ex.questions) {
      questionsCache[`exam:${ex.id}`] = ex.questions;
    }
  }

  // 1. Discover users (non-PII /users collection) & classrooms
  const studentNameMap = new Map<string, string>();
  const allStudentUids = new Set<string>();

  try {
    const usersSnap = await getDocs(query(collection(db, 'users'), limit(300)));
    usersSnap.forEach((d) => {
      allStudentUids.add(d.id);
      const data = d.data() as { displayName?: string };
      if (data.displayName) {
        studentNameMap.set(d.id, data.displayName);
      }
    });
  } catch (err) {
    if (!isPermissionDeniedError(err)) {
      handleFirestoreError(err, OperationType.LIST, 'users');
    }
  }

  const classrooms = await fetchTeacherClassrooms();
  const classroomNameMap = new Map<string, string>();
  const assignmentMetaMap = new Map<string, ClassAssignment>();
  const rawSubmissions: Array<{
    sub: ClassSubmission;
    className: string;
    assignment?: ClassAssignment;
  }> = [];

  await Promise.all(
    classrooms.map(async (cls) => {
      classroomNameMap.set(cls.id, cls.name);
      const [membersSnap, asgSnap, subsSnap] = await Promise.all([
        getDocs(query(collection(db, 'classrooms', cls.id, 'members'), limit(200))),
        getDocs(query(collection(db, 'classrooms', cls.id, 'assignments'), limit(80))),
        getDocs(query(collection(db, 'classrooms', cls.id, 'submissions'), limit(250))),
      ]);

      membersSnap.forEach((m) => {
        const mem = m.data() as ClassMember;
        allStudentUids.add(m.id);
        if (mem.studentName) studentNameMap.set(m.id, mem.studentName);
      });

      const localAsgMap = new Map<string, ClassAssignment>();
      asgSnap.forEach((a) => {
        const asg: ClassAssignment = {
          ...(a.data() as Omit<ClassAssignment, 'id'>),
          id: a.id,
          assignmentId: a.id,
          classId: cls.id,
        };
        localAsgMap.set(a.id, asg);
        assignmentMetaMap.set(`${cls.id}:${a.id}`, asg);
      });

      subsSnap.forEach((s) => {
        const sub: ClassSubmission = {
          ...(s.data() as Omit<ClassSubmission, 'id'>),
          id: s.id,
        };
        allStudentUids.add(sub.studentUid);
        if (sub.studentName && !studentNameMap.has(sub.studentUid)) {
          studentNameMap.set(sub.studentUid, sub.studentName);
        }
        rawSubmissions.push({
          sub,
          className: cls.name,
          assignment: localAsgMap.get(sub.assignmentId),
        });
      });
    }),
  );

  // 2. Fetch attempts & wrongQuestions for all discovered students (without orderBy so legacy docs lacking timestamps aren't dropped)
  const uidList = Array.from(allStudentUids);
  const rawAttempts: ExamAttemptRecord[] = [];
  const wrongBankByUid = new Map<string, WrongQuestionRecord[]>();

  for (let i = 0; i < uidList.length; i += 8) {
    const chunk = uidList.slice(i, i + 8);
    await Promise.all(
      chunk.map(async (uid) => {
        const [attRes, wqRes] = await Promise.allSettled([
          getDocs(query(collection(db, 'users', uid, 'attempts'), limit(150))),
          getDocs(query(collection(db, 'users', uid, 'wrongQuestions'), limit(250))),
        ]);
        if (attRes.status === 'fulfilled') {
          attRes.value.forEach((d) => {
            rawAttempts.push({
              ...(d.data() as Omit<ExamAttemptRecord, 'id'>),
              id: d.id,
            });
          });
        }
        if (wqRes.status === 'fulfilled') {
          wrongBankByUid.set(
            uid,
            wqRes.value.docs.map((d) => ({
              ...(d.data() as Omit<WrongQuestionRecord, 'id'>),
              id: d.id,
            })),
          );
        }
      }),
    );
  }

  // 3. Pre-load question banks for referenced assignments & exams
  const assignmentFetchPairs = new Map<string, { classId: string; assignmentId: string }>();
  const examFetchIds = new Set<string>();
  const personalExamFetchIds = new Set<string>();

  for (const { sub, assignment } of rawSubmissions) {
    assignmentFetchPairs.set(`${sub.classId}:${sub.assignmentId}`, {
      classId: sub.classId,
      assignmentId: sub.assignmentId,
    });
    if (assignment?.sourceExamId) {
      const meta = examMetaById.get(assignment.sourceExamId);
      if (meta?.isPersonal) personalExamFetchIds.add(assignment.sourceExamId);
      else examFetchIds.add(assignment.sourceExamId);
    }
    const titleMatched = examByNormalizedTitle.get(normalizeExamTitleKey(sub.examTitle));
    if (titleMatched && !titleMatched.isSample) {
      if (titleMatched.isPersonal) personalExamFetchIds.add(titleMatched.id);
      else examFetchIds.add(titleMatched.id);
    }
  }

  for (const att of rawAttempts) {
    const examMeta = examMetaById.get(att.examId);
    if (examMeta && !examMeta.isSample) {
      if (examMeta.isPersonal) personalExamFetchIds.add(att.examId);
      else examFetchIds.add(att.examId);
    } else if (!examMeta) {
      examFetchIds.add(att.examId);
    }
    const titleMatched = examByNormalizedTitle.get(normalizeExamTitleKey(att.examTitle));
    if (titleMatched && !titleMatched.isSample) {
      if (titleMatched.isPersonal) personalExamFetchIds.add(titleMatched.id);
      else examFetchIds.add(titleMatched.id);
    }
  }

  await Promise.all([
    ...Array.from(assignmentFetchPairs.entries()).map(async ([key, pair]) => {
      try {
        const qSnap = await getDocs(
          query(
            collection(db, 'classrooms', pair.classId, 'assignments', pair.assignmentId, 'questions'),
            orderBy('order', 'asc'),
            limit(120),
          ),
        );
        if (!qSnap.empty) {
          questionsCache[`asg:${key}`] = qSnap.docs.map((d) => ({
            ...(d.data() as Omit<ExamQuestion, 'id'>),
            id: d.id,
          }));
        }
      } catch {
        // Ignore if assignment deleted
      }
    }),
    ...Array.from(examFetchIds).map(async (examId) => {
      if (questionsCache[`exam:${examId}`]) return;
      try {
        const qSnap = await getDocs(
          query(collection(db, 'exams', examId, 'questions'), orderBy('order', 'asc'), limit(120)),
        );
        if (!qSnap.empty) {
          questionsCache[`exam:${examId}`] = qSnap.docs.map((d) => ({
            ...(d.data() as Omit<ExamQuestion, 'id'>),
            id: d.id,
          }));
        }
      } catch {
        // Ignore if exam deleted or personal
      }
    }),
    ...Array.from(personalExamFetchIds).map(async (examId) => {
      if (questionsCache[`exam:${examId}`]) return;
      try {
        const qSnap = await getDocs(
          query(
            collection(db, 'users', adminUser.uid, 'personalExams', examId, 'questions'),
            orderBy('order', 'asc'),
            limit(120),
          ),
        );
        if (!qSnap.empty) {
          questionsCache[`exam:${examId}`] = qSnap.docs.map((d) => ({
            ...(d.data() as Omit<ExamQuestion, 'id'>),
            id: d.id,
          }));
        }
      } catch {
        // Ignore
      }
    }),
  ]);

  const resolveQuestionsForSubmission = (
    sub: ClassSubmission,
    asg?: ClassAssignment,
  ): { questions: ExamQuestion[]; examFormat?: ExamFormat; cacheKey: string } => {
    const asgKey = `asg:${sub.classId}:${sub.assignmentId}`;
    if (questionsCache[asgKey]?.length) {
      return {
        questions: questionsCache[asgKey],
        examFormat: asg?.examFormat,
        cacheKey: asgKey,
      };
    }
    if (asg?.sourceExamId && questionsCache[`exam:${asg.sourceExamId}`]?.length) {
      return {
        questions: questionsCache[`exam:${asg.sourceExamId}`],
        examFormat: asg.examFormat,
        cacheKey: `exam:${asg.sourceExamId}`,
      };
    }
    const titleMatched = examByNormalizedTitle.get(normalizeExamTitleKey(sub.examTitle));
    if (titleMatched && questionsCache[`exam:${titleMatched.id}`]?.length) {
      return {
        questions: questionsCache[`exam:${titleMatched.id}`],
        examFormat: titleMatched.examFormat,
        cacheKey: `exam:${titleMatched.id}`,
      };
    }
    return { questions: [], cacheKey: asgKey };
  };

  const resolveQuestionsForAttempt = (
    att: ExamAttemptRecord,
  ): { questions: ExamQuestion[]; examFormat?: ExamFormat; cacheKey: string } => {
    const directKey = `exam:${att.examId}`;
    if (questionsCache[directKey]?.length) {
      return {
        questions: questionsCache[directKey],
        examFormat: examMetaById.get(att.examId)?.examFormat,
        cacheKey: directKey,
      };
    }
    for (const [key, asg] of assignmentMetaMap.entries()) {
      if (asg.id === att.examId && questionsCache[`asg:${key}`]?.length) {
        return {
          questions: questionsCache[`asg:${key}`],
          examFormat: asg.examFormat,
          cacheKey: `asg:${key}`,
        };
      }
    }
    const titleMatched = examByNormalizedTitle.get(normalizeExamTitleKey(att.examTitle));
    if (titleMatched && questionsCache[`exam:${titleMatched.id}`]?.length) {
      return {
        questions: questionsCache[`exam:${titleMatched.id}`],
        examFormat: titleMatched.examFormat,
        cacheKey: `exam:${titleMatched.id}`,
      };
    }
    return { questions: [], cacheKey: directKey };
  };

  // Index attempts that carry answersSummary by student for cross-hydration
  const attemptsByUid = new Map<string, ExamAttemptRecord[]>();
  for (const att of rawAttempts) {
    const list = attemptsByUid.get(att.ownerId) || [];
    list.push(att);
    attemptsByUid.set(att.ownerId, list);
  }

  const records: AdminStudentAttemptDetail[] = [];
  const matchedWrongDocKeys = new Set<string>();

  // 4. Build classroom submission details
  for (const { sub, className, assignment } of rawSubmissions) {
    let effectiveRawAnswers = sub.answersSummary;
    if (!effectiveRawAnswers) {
      const subTs = toEpochMs(sub.createdAt);
      const subTitleNorm = normalizeExamTitleKey(sub.examTitle);
      const candidates = (attemptsByUid.get(sub.studentUid) || []).filter(
        (att) =>
          Boolean(att.answersSummary) &&
          (att.examId === sub.assignmentId ||
            (assignment?.sourceExamId && att.examId === assignment.sourceExamId) ||
            normalizeExamTitleKey(att.examTitle) === subTitleNorm) &&
          Math.abs(att.score - sub.score) < 0.05 &&
          (subTs === 0 || toEpochMs(att.createdAt) === 0 || Math.abs(toEpochMs(att.createdAt) - subTs) <= 180_000),
      );
      if (candidates.length > 0) {
        effectiveRawAnswers = candidates[0].answersSummary;
      }
    }

    let parsedAnswers: StudentAnswersMap | null = null;
    if (effectiveRawAnswers) {
      try {
        const parsed = JSON.parse(effectiveRawAnswers) as StudentAnswersMap;
        if (parsed && typeof parsed === 'object') parsedAnswers = parsed;
      } catch {
        parsedAnswers = null;
      }
    }

    const { questions, examFormat } = resolveQuestionsForSubmission(sub, assignment);
    const hasDetailedAnswers = Boolean(parsedAnswers);
    const studentWrongBank = wrongBankByUid.get(sub.studentUid) || [];
    const subTitleNorm = normalizeExamTitleKey(sub.examTitle);
    const legacyMatches = studentWrongBank.filter(
      (wq) =>
        wq.examId === sub.assignmentId ||
        (assignment?.sourceExamId && wq.examId === assignment.sourceExamId) ||
        normalizeExamTitleKey(wq.examTitle) === subTitleNorm,
    );

    let wrongDetails: AdminWrongQuestionDetail[] = [];
    let totalObjectiveQuestions = questions.filter(
      (q) => q.type !== 'essay' && q.part !== 'TL',
    ).length;
    let missingQuestionsReason: AdminStudentAttemptDetail['missingQuestionsReason'] = null;

    if (hasDetailedAnswers && questions.length > 0 && parsedAnswers) {
      const built = buildWrongQuestionDetailsFromAnswers(questions, parsedAnswers, examFormat);
      wrongDetails = built.wrongDetails;
      totalObjectiveQuestions = built.totalObjectiveQuestions;
      legacyMatches.forEach((wq) => matchedWrongDocKeys.add(`${sub.studentUid}:${wq.id}`));
    } else if (legacyMatches.length > 0) {
      wrongDetails = legacyMatches
        .sort((a, b) => a.questionOrder - b.questionOrder)
        .map(convertLegacyWrongQuestionToDetail);
      legacyMatches.forEach((wq) => matchedWrongDocKeys.add(`${sub.studentUid}:${wq.id}`));
    } else if (
      !hasDetailedAnswers &&
      questions.length > 0 &&
      sub.score === 0 &&
      sub.correctCount === 0
    ) {
      const zeroBuilt = buildZeroScoreWrongDetails(questions, examFormat);
      wrongDetails = zeroBuilt.wrongDetails;
      totalObjectiveQuestions = zeroBuilt.totalObjectiveQuestions;
    } else if (!hasDetailedAnswers) {
      missingQuestionsReason = 'no_answers_summary';
    } else {
      missingQuestionsReason = 'exam_not_found';
    }

    records.push({
      id: sub.id,
      recordKind: 'submission',
      source: 'classroom',
      studentUid: sub.studentUid,
      studentName: sub.studentName || studentNameMap.get(sub.studentUid) || 'Học sinh',
      classId: sub.classId,
      className,
      assignmentId: sub.assignmentId,
      examId: sub.assignmentId,
      sourceExamId: assignment?.sourceExamId,
      examTitle: sub.examTitle,
      subject: sub.subject,
      score: sub.score,
      maxScore: sub.maxScore,
      part1Score: sub.part1Score,
      part2Score: sub.part2Score,
      part3Score: sub.part3Score,
      correctCount: sub.correctCount,
      totalCount: sub.totalCount,
      durationSeconds: sub.durationSeconds,
      createdAt: sub.createdAt,
      hasDetailedAnswers,
      wrongDetails,
      totalObjectiveQuestions,
      missingQuestionsReason,
      rawAnswersSummary: effectiveRawAnswers,
    });
  }

  // 5. Add non-duplicated attempts (Kho đề tự luyện / lịch sử cũ)
  for (const att of rawAttempts) {
    const attTs = toEpochMs(att.createdAt);
    const attTitleNorm = normalizeExamTitleKey(att.examTitle);
    const isMirrorOfSubmission = records.some(
      (rec) =>
        rec.recordKind === 'submission' &&
        rec.studentUid === att.ownerId &&
        (rec.assignmentId === att.examId ||
          rec.sourceExamId === att.examId ||
          normalizeExamTitleKey(rec.examTitle) === attTitleNorm) &&
        Math.abs(toEpochMs(rec.createdAt) - attTs) <= 180_000 &&
        Math.abs(rec.score - att.score) < 0.05,
    );
    if (isMirrorOfSubmission) continue;

    let parsedAnswers: StudentAnswersMap | null = null;
    if (att.answersSummary) {
      try {
        const parsed = JSON.parse(att.answersSummary) as StudentAnswersMap;
        if (parsed && typeof parsed === 'object') parsedAnswers = parsed;
      } catch {
        parsedAnswers = null;
      }
    }

    const { questions, examFormat } = resolveQuestionsForAttempt(att);
    const hasDetailedAnswers = Boolean(parsedAnswers);
    const studentWrongBank = wrongBankByUid.get(att.ownerId) || [];
    const legacyMatches = studentWrongBank.filter(
      (wq) =>
        wq.examId === att.examId ||
        normalizeExamTitleKey(wq.examTitle) === attTitleNorm,
    );

    let wrongDetails: AdminWrongQuestionDetail[] = [];
    let totalObjectiveQuestions = questions.filter(
      (q) => q.type !== 'essay' && q.part !== 'TL',
    ).length;
    let missingQuestionsReason: AdminStudentAttemptDetail['missingQuestionsReason'] = null;

    if (hasDetailedAnswers && questions.length > 0 && parsedAnswers) {
      const built = buildWrongQuestionDetailsFromAnswers(questions, parsedAnswers, examFormat);
      wrongDetails = built.wrongDetails;
      totalObjectiveQuestions = built.totalObjectiveQuestions;
      legacyMatches.forEach((wq) => matchedWrongDocKeys.add(`${att.ownerId}:${wq.id}`));
    } else if (legacyMatches.length > 0) {
      wrongDetails = legacyMatches
        .sort((a, b) => a.questionOrder - b.questionOrder)
        .map(convertLegacyWrongQuestionToDetail);
      legacyMatches.forEach((wq) => matchedWrongDocKeys.add(`${att.ownerId}:${wq.id}`));
    } else if (
      !hasDetailedAnswers &&
      questions.length > 0 &&
      att.score === 0 &&
      att.correctCount === 0
    ) {
      const zeroBuilt = buildZeroScoreWrongDetails(questions, examFormat);
      wrongDetails = zeroBuilt.wrongDetails;
      totalObjectiveQuestions = zeroBuilt.totalObjectiveQuestions;
    } else if (!hasDetailedAnswers) {
      missingQuestionsReason = 'no_answers_summary';
    } else {
      missingQuestionsReason = 'exam_not_found';
    }

    records.push({
      id: att.id,
      recordKind: 'attempt',
      source: 'library',
      studentUid: att.ownerId,
      studentName: studentNameMap.get(att.ownerId) || 'Học sinh',
      examId: att.examId,
      examTitle: att.examTitle,
      subject: att.subject,
      score: att.score,
      maxScore: att.maxScore,
      part1Score: att.part1Score,
      part2Score: att.part2Score,
      part3Score: att.part3Score,
      correctCount: att.correctCount,
      totalCount: att.totalCount,
      durationSeconds: att.durationSeconds,
      createdAt: att.createdAt,
      hasDetailedAnswers,
      wrongDetails,
      totalObjectiveQuestions,
      missingQuestionsReason,
      rawAnswersSummary: att.answersSummary,
    });
  }

  // 6. Synthesize any unmatched legacy wrongQuestions (ancient attempts whose attempt log wasn't fetched)
  let legacyWrongQuestionsTotal = 0;
  for (const [uid, list] of wrongBankByUid.entries()) {
    legacyWrongQuestionsTotal += list.length;
    const unmatched = list.filter((wq) => !matchedWrongDocKeys.has(`${uid}:${wq.id}`));
    if (unmatched.length === 0) continue;

    const groupedByExam = new Map<string, WrongQuestionRecord[]>();
    for (const wq of unmatched) {
      const groupKey = wq.examId || normalizeExamTitleKey(wq.examTitle);
      const arr = groupedByExam.get(groupKey) || [];
      arr.push(wq);
      groupedByExam.set(groupKey, arr);
    }

    for (const [examKey, groupItems] of groupedByExam.entries()) {
      const first = groupItems[0];
      records.push({
        id: `legacy_${uid}_${sanitizeId(examKey)}`,
        recordKind: 'attempt',
        source: 'library',
        studentUid: uid,
        studentName: studentNameMap.get(uid) || 'Học sinh',
        examId: first.examId,
        examTitle: first.examTitle,
        subject: first.subject,
        score: 0,
        maxScore: 10,
        part1Score: 0,
        part2Score: 0,
        part3Score: 0,
        correctCount: 0,
        totalCount: groupItems.length,
        durationSeconds: 0,
        createdAt:
          (first.updatedAt as { seconds: number; nanoseconds: number } | undefined) || null,
        hasDetailedAnswers: false,
        wrongDetails: groupItems
          .sort((a, b) => a.questionOrder - b.questionOrder)
          .map(convertLegacyWrongQuestionToDetail),
        totalObjectiveQuestions: groupItems.length,
        missingQuestionsReason: null,
      });
    }
  }

  records.sort((a, b) => toEpochMs(b.createdAt) - toEpochMs(a.createdAt));

  return {
    records,
    questionsCache,
    studentCount: allStudentUids.size,
    legacyWrongQuestionsTotal,
  };
}

export interface SubmissionFallbackContext {
  recoveredAnswersSummary?: string;
  wrongBankMatches: WrongQuestionRecord[];
}

export async function fetchStudentSubmissionFallbackContext(params: {
  adminUser: User;
  studentUid: string;
  assignmentId: string;
  sourceExamId?: string;
  examTitle: string;
  score?: number;
  createdAt?: ClassSubmission['createdAt'];
}): Promise<SubmissionFallbackContext> {
  const { adminUser, studentUid, assignmentId, sourceExamId, examTitle, score, createdAt } = params;
  if (!isUserAdmin(adminUser)) {
    return { wrongBankMatches: [] };
  }

  const normTitle = normalizeExamTitleKey(examTitle);
  const subTs = toEpochMs(createdAt);

  const [attRes, wqRes] = await Promise.allSettled([
    getDocs(query(collection(db, 'users', studentUid, 'attempts'), limit(150))),
    getDocs(query(collection(db, 'users', studentUid, 'wrongQuestions'), limit(250))),
  ]);

  let recoveredAnswersSummary: string | undefined;
  if (attRes.status === 'fulfilled') {
    const attempts = attRes.value.docs
      .map((d) => ({
        ...(d.data() as Omit<ExamAttemptRecord, 'id'>),
        id: d.id,
      }))
      .filter(
        (att) =>
          Boolean(att.answersSummary) &&
          (att.examId === assignmentId ||
            (sourceExamId && att.examId === sourceExamId) ||
            normalizeExamTitleKey(att.examTitle) === normTitle),
      );

    if (attempts.length > 0) {
      attempts.sort((a, b) => {
        const scoreDiffA = typeof score === 'number' ? Math.abs(a.score - score) : 0;
        const scoreDiffB = typeof score === 'number' ? Math.abs(b.score - score) : 0;
        if (Math.abs(scoreDiffA - scoreDiffB) > 0.05) return scoreDiffA - scoreDiffB;
        const timeDiffA = subTs ? Math.abs(toEpochMs(a.createdAt) - subTs) : 0;
        const timeDiffB = subTs ? Math.abs(toEpochMs(b.createdAt) - subTs) : 0;
        return timeDiffA - timeDiffB;
      });
      const best = attempts[0];
      if (typeof score !== 'number' || Math.abs(best.score - score) < 0.05 || attempts.length === 1) {
        recoveredAnswersSummary = best.answersSummary;
      }
    }
  }

  const wrongBankMatches: WrongQuestionRecord[] = [];
  if (wqRes.status === 'fulfilled') {
    wqRes.value.docs.forEach((d) => {
      const item: WrongQuestionRecord = {
        ...(d.data() as Omit<WrongQuestionRecord, 'id'>),
        id: d.id,
      };
      if (
        item.examId === assignmentId ||
        (sourceExamId && item.examId === sourceExamId) ||
        normalizeExamTitleKey(item.examTitle) === normTitle
      ) {
        wrongBankMatches.push(item);
      }
    });
    wrongBankMatches.sort((a, b) => a.questionOrder - b.questionOrder);
  }

  return { recoveredAnswersSummary, wrongBankMatches };
}

export async function saveAdminStudentMistakesForSubmission(params: {
  adminUser: User;
  studentUid: string;
  examId: string;
  sourceExamId?: string;
  examTitle: string;
  subject: string;
  questions: ExamQuestion[];
  selectedWrongIds: string[];
  existingWrongMatches?: WrongQuestionRecord[];
  customStudentAnswers?: StudentAnswersMap;
  classId?: string;
  submissionId?: string;
  allAnswersEntered?: boolean;
}): Promise<{ savedCount: number; updatedSubmissionAnswers: boolean }> {
  const {
    adminUser,
    studentUid,
    examId,
    sourceExamId,
    examTitle,
    subject,
    questions,
    selectedWrongIds,
    existingWrongMatches = [],
    customStudentAnswers,
    classId,
    submissionId,
    allAnswersEntered,
  } = params;

  if (!isUserAdmin(adminUser)) {
    throw new Error('Chỉ tài khoản Admin mới có quyền cập nhật câu sai cho học sinh.');
  }

  const selectedSet = new Set(selectedWrongIds);
  const safeExamId = sanitizeId(examId);
  const normTitle = normalizeExamTitleKey(examTitle);
  const existingByOrder = new Map<number, WrongQuestionRecord>();
  for (const wq of existingWrongMatches) {
    existingByOrder.set(wq.questionOrder, wq);
  }

  let savedCount = 0;
  let updatedSubmissionAnswers = false;

  if (allAnswersEntered && customStudentAnswers && classId && submissionId) {
    const serialized = serializeAnswersSummary(customStudentAnswers);
    await updateDoc(doc(db, 'classrooms', classId, 'submissions', submissionId), {
      answersSummary: serialized,
    });
    updatedSubmissionAnswers = true;
  }

  // Upsert ticked wrong questions
  for (const q of questions) {
    if (!selectedSet.has(q.id)) continue;
    const prev = existingByOrder.get(q.order);
    const targetDocId = prev?.id || sanitizeId(`${safeExamId}_q${q.order}`);
    const ref = doc(db, 'users', studentUid, 'wrongQuestions', targetDocId);

    const safeOptions = sanitizeMcqOptions(q.options);
    const safeStatements = (q.statements || []).slice(0, 4).map((s) => ({
      id: s.id,
      text: (s.text || '').slice(0, 1500),
      isTrue: Boolean(s.isTrue),
    }));

    const studentAnswerStr =
      customStudentAnswers && customStudentAnswers[q.id]
        ? formatStudentAnswerSummary(q, customStudentAnswers[q.id]).slice(0, 300)
        : prev?.studentAnswer && !prev.studentAnswer.startsWith('(')
          ? prev.studentAnswer.slice(0, 300)
          : 'Giáo viên đánh dấu sai (bài nộp cũ)';

    const existingSnap = await getDoc(ref);
    if (!existingSnap.exists()) {
      const payload: Record<string, unknown> = {
        ownerId: studentUid,
        examId: safeExamId,
        examTitle: examTitle.slice(0, 200),
        subject: subject.slice(0, 60),
        questionOrder: q.order,
        type: q.type,
        stem: (q.stem || `Câu ${q.order}`).slice(0, 6000),
        options: safeOptions,
        statements: safeStatements,
        studentAnswer: studentAnswerStr,
        mastered: false,
        reviewCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (q.imageUrl && q.imageUrl.length <= 350000) payload.imageUrl = q.imageUrl;
      if (q.correctOption) payload.correctOption = q.correctOption.slice(0, 4);
      if (q.shortAnswer) payload.shortAnswer = q.shortAnswer.slice(0, 12);
      if (q.explanation) payload.explanation = q.explanation.slice(0, 4000);
      if (q.explanationImageUrl && q.explanationImageUrl.length <= 350000) {
        payload.explanationImageUrl = q.explanationImageUrl;
      }
      if (q.topic) payload.topic = q.topic.slice(0, 120);
      await setDoc(ref, payload);
    } else {
      const patch: Record<string, unknown> = {
        examId: safeExamId,
        examTitle: examTitle.slice(0, 200),
        subject: subject.slice(0, 60),
        questionOrder: q.order,
        type: q.type,
        stem: (q.stem || `Câu ${q.order}`).slice(0, 6000),
        options: safeOptions,
        statements: safeStatements,
        studentAnswer: studentAnswerStr,
        mastered: false,
        updatedAt: serverTimestamp(),
      };
      if (q.imageUrl && q.imageUrl.length <= 350000) patch.imageUrl = q.imageUrl;
      if (q.correctOption) patch.correctOption = q.correctOption.slice(0, 4);
      if (q.shortAnswer) patch.shortAnswer = q.shortAnswer.slice(0, 12);
      if (q.explanation) patch.explanation = q.explanation.slice(0, 4000);
      if (q.explanationImageUrl && q.explanationImageUrl.length <= 350000) {
        patch.explanationImageUrl = q.explanationImageUrl;
      }
      if (q.topic) patch.topic = q.topic.slice(0, 120);
      await updateDoc(ref, patch);
    }
    savedCount += 1;
  }

  // Remove any previously recorded wrongQuestions for this exam that were unchecked
  const selectedOrders = new Set(
    questions.filter((q) => selectedSet.has(q.id)).map((q) => q.order),
  );
  for (const prev of existingWrongMatches) {
    const belongsToExam =
      prev.examId === safeExamId ||
      prev.examId === examId ||
      (sourceExamId && prev.examId === sourceExamId) ||
      normalizeExamTitleKey(prev.examTitle) === normTitle;
    if (belongsToExam && !selectedOrders.has(prev.questionOrder)) {
      try {
        await deleteDoc(doc(db, 'users', studentUid, 'wrongQuestions', prev.id));
      } catch {
        // Non-blocking cleanup
      }
    }
  }

  return { savedCount, updatedSubmissionAnswers };
}

export interface BackfillMistakesSummary {
  scannedRecords: number;
  regradedRecords: number;
  createdWrongQuestions: number;
  updatedWrongQuestions: number;
}

export async function backfillHistoricalStudentMistakes(
  adminUser: User,
  records: AdminStudentAttemptDetail[],
  questionsCache: Record<string, ExamQuestion[]>,
  knownExams: Exam[],
): Promise<BackfillMistakesSummary> {
  if (!isUserAdmin(adminUser)) {
    throw new Error('Chỉ tài khoản Admin mới có quyền cập nhật dữ liệu quá khứ.');
  }

  let scannedRecords = 0;
  let regradedRecords = 0;
  let createdWrongQuestions = 0;
  let updatedWrongQuestions = 0;

  const examByTitle = new Map<string, Exam>();
  const examById = new Map<string, Exam>();
  for (const ex of knownExams) {
    examById.set(ex.id, ex);
    examByTitle.set(ex.title.trim().toLowerCase(), ex);
  }

  for (const rec of records) {
    if (rec.id.startsWith('legacy_') || !rec.rawAnswersSummary) continue;
    scannedRecords += 1;

    let parsedAnswers: StudentAnswersMap | null = null;
    try {
      const parsed = JSON.parse(rec.rawAnswersSummary) as StudentAnswersMap;
      if (parsed && typeof parsed === 'object') parsedAnswers = parsed;
    } catch {
      parsedAnswers = null;
    }
    if (!parsedAnswers) continue;

    let questions: ExamQuestion[] = [];
    let format: ExamFormat | undefined;

    if (rec.source === 'classroom' && rec.classId && rec.assignmentId) {
      questions = questionsCache[`asg:${rec.classId}:${rec.assignmentId}`] || [];
    }
    if (questions.length === 0 && rec.sourceExamId) {
      questions = questionsCache[`exam:${rec.sourceExamId}`] || [];
      format = examById.get(rec.sourceExamId)?.examFormat;
    }
    if (questions.length === 0) {
      questions = questionsCache[`exam:${rec.examId}`] || [];
      format = examById.get(rec.examId)?.examFormat;
    }
    if (questions.length === 0) {
      const byTitle = examByTitle.get(rec.examTitle.trim().toLowerCase());
      if (byTitle) {
        questions = questionsCache[`exam:${byTitle.id}`] || [];
        format = byTitle.examFormat;
      }
    }
    if (questions.length === 0) continue;

    const { wrongDetails, grading } = buildWrongQuestionDetailsFromAnswers(
      questions,
      parsedAnswers,
      format,
    );

    const safeMaxScore = Math.max(1, Math.min(100, Number(grading.maxScore || 1)));
    const safeScore = Math.max(0, Math.min(100, Number(grading.totalScore || 0)));

    const needsRegradeUpdate =
      Math.abs(rec.score - safeScore) > 0.01 ||
      Math.abs(rec.maxScore - safeMaxScore) > 0.01 ||
      rec.correctCount !== grading.correctCount ||
      rec.totalCount !== grading.totalCount;

    if (needsRegradeUpdate) {
      try {
        const targetRef =
          rec.recordKind === 'submission' && rec.classId
            ? doc(db, 'classrooms', rec.classId, 'submissions', rec.id)
            : doc(db, 'users', rec.studentUid, 'attempts', rec.id);
        await updateDoc(targetRef, {
          score: safeScore,
          maxScore: safeMaxScore,
          part1Score: grading.part1Score,
          part2Score: grading.part2Score,
          part3Score: grading.part3Score,
          correctCount: grading.correctCount,
          totalCount: grading.totalCount,
          answersSummary: serializeAnswersSummary(parsedAnswers),
        });
        regradedRecords += 1;
      } catch (err) {
        console.warn('Backfill regrade skipped for', rec.id, err);
      }
    }

    // Backfill wrongQuestions in users/{studentUid}/wrongQuestions
    for (const wd of wrongDetails.slice(0, 45)) {
      const itemId = sanitizeId(`${rec.examId}_q${wd.order}`);
      const itemRef = doc(db, 'users', rec.studentUid, 'wrongQuestions', itemId);
      try {
        const existingSnap = await getDoc(itemRef);
        const safeOptions = sanitizeMcqOptions(wd.options);
        const safeStatements = (wd.statements || []).slice(0, 4).map((s) => ({
          id: s.id,
          text: (s.text || '').slice(0, 1500),
          isTrue: Boolean(s.isTrue),
        }));
        const studentAnsText = wd.studentAnswerSummary.slice(0, 300);

        if (!existingSnap.exists()) {
          const createPayload: Record<string, unknown> = {
            ownerId: rec.studentUid,
            examId: sanitizeId(rec.examId),
            examTitle: rec.examTitle.slice(0, 200),
            subject: rec.subject.slice(0, 60),
            questionOrder: wd.order,
            type: wd.type,
            stem: wd.stem.slice(0, 6000),
            options: safeOptions,
            statements: safeStatements,
            studentAnswer: studentAnsText,
            mastered: false,
            reviewCount: 0,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          if (wd.imageUrl && wd.imageUrl.length <= 350000) createPayload.imageUrl = wd.imageUrl;
          if (wd.correctOption) createPayload.correctOption = wd.correctOption.slice(0, 4);
          if (wd.shortAnswer) createPayload.shortAnswer = wd.shortAnswer.slice(0, 12);
          if (wd.explanation) createPayload.explanation = wd.explanation.slice(0, 4000);
          if (wd.explanationImageUrl && wd.explanationImageUrl.length <= 350000) {
            createPayload.explanationImageUrl = wd.explanationImageUrl;
          }
          if (wd.topic) createPayload.topic = wd.topic.slice(0, 120);
          await setDoc(itemRef, createPayload);
          createdWrongQuestions += 1;
        } else {
          const existingData = existingSnap.data() as WrongQuestionRecord;
          const patchPayload: Record<string, unknown> = {
            examTitle: rec.examTitle.slice(0, 200),
            subject: rec.subject.slice(0, 60),
            type: wd.type,
            stem: wd.stem.slice(0, 6000),
            options: safeOptions,
            statements: safeStatements,
            studentAnswer: studentAnsText,
            updatedAt: serverTimestamp(),
          };
          if (wd.imageUrl && wd.imageUrl.length <= 350000) patchPayload.imageUrl = wd.imageUrl;
          if (wd.correctOption) patchPayload.correctOption = wd.correctOption.slice(0, 4);
          if (wd.shortAnswer) patchPayload.shortAnswer = wd.shortAnswer.slice(0, 12);
          if (wd.explanation) patchPayload.explanation = wd.explanation.slice(0, 4000);
          if (wd.explanationImageUrl && wd.explanationImageUrl.length <= 350000) {
            patchPayload.explanationImageUrl = wd.explanationImageUrl;
          }
          if (wd.topic) patchPayload.topic = wd.topic.slice(0, 120);

          const needsSync =
            existingData.studentAnswer !== studentAnsText ||
            existingData.stem !== patchPayload.stem ||
            (patchPayload.explanation && existingData.explanation !== patchPayload.explanation);
          if (needsSync) {
            await updateDoc(itemRef, patchPayload);
            updatedWrongQuestions += 1;
          }
        }
      } catch (err) {
        console.warn('WrongQuestion backfill skipped for', itemId, err);
      }
    }
  }

  return {
    scannedRecords,
    regradedRecords,
    createdWrongQuestions,
    updatedWrongQuestions,
  };
}

// ==========================================
// ADMIN-ONLY TEACHER ANSWER KEY FILE (PDF / WORD)
// ==========================================

function resolveTeacherFileMimeType(file: File): string | null {
  const name = (file.name || '').toLowerCase();
  const type = (file.type || '').toLowerCase();
  if (type === 'application/pdf' || name.endsWith('.pdf')) {
    return 'application/pdf';
  }
  if (
    type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    name.endsWith('.docx')
  ) {
    return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  }
  if (type === 'application/msword' || name.endsWith('.doc')) {
    return 'application/msword';
  }
  return null;
}

export async function uploadTeacherAnswerFile(
  file: File,
  uid: string,
): Promise<TeacherAnswerAsset> {
  const canonicalMime = resolveTeacherFileMimeType(file);
  if (!canonicalMime) {
    throw new Error(
      'Chỉ hỗ trợ file đáp án giảng viên định dạng PDF (.pdf) hoặc Word (.doc, .docx).',
    );
  }
  const safeName = (file.name || 'dap-an-giang-vien').trim().slice(0, 200);

  // Store files <= 650KB directly as Data URL in admin-only subcollection for guaranteed persistence
  if (file.size <= 650 * 1024) {
    const rawDataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Không thể đọc file đáp án đã chọn.'));
      reader.readAsDataURL(file);
    });
    const base64Idx = rawDataUrl.indexOf(';base64,');
    const normalizedDataUrl =
      base64Idx !== -1 ? `data:${canonicalMime}${rawDataUrl.slice(base64Idx)}` : rawDataUrl;

    if (normalizedDataUrl.length <= 895000) {
      return {
        fileUrl: normalizedDataUrl,
        fileName: safeName,
        mimeType: canonicalMime,
      };
    }
  }

  // Fallback for larger files (> 650KB): Firebase Storage
  try {
    const cleanFileName = safeName.replace(/[^a-zA-Z0-9._-]/g, '_');
    const fileRef = storageRef(storage, `teacher_answer_keys/${uid}/${Date.now()}_${cleanFileName}`);
    const uploadPromise = uploadBytes(fileRef, file, { contentType: canonicalMime }).then(() =>
      getDownloadURL(fileRef),
    );
    const timeoutPromise = new Promise<never>((_, reject) =>
      window.setTimeout(() => reject(new Error('STORAGE_TIMEOUT')), 9000),
    );
    const url = await Promise.race([uploadPromise, timeoutPromise]);
    return {
      fileUrl: url,
      fileName: safeName,
      mimeType: canonicalMime,
    };
  } catch {
    throw new Error(
      'File lớn hơn 650KB và Firebase Storage chưa bật quyền lưu trữ. Hãy nén file dưới 650KB hoặc dán đường dẫn Google Drive / URL trực tiếp.',
    );
  }
}

function getTeacherAnswerAssetDocInfo(
  user: User,
  exam: Pick<Exam, 'id' | 'isPersonal'>,
) {
  const safeId = sanitizeId(exam.id);
  if (exam.isPersonal) {
    return {
      path: `users/${user.uid}/personalExams/${safeId}/adminAssets/teacherAnswerKey`,
      ref: doc(db, 'users', user.uid, 'personalExams', safeId, 'adminAssets', 'teacherAnswerKey'),
    };
  }
  return {
    path: `exams/${safeId}/adminAssets/teacherAnswerKey`,
    ref: doc(db, 'exams', safeId, 'adminAssets', 'teacherAnswerKey'),
  };
}

export async function fetchTeacherAnswerAsset(
  user: User | null,
  exam: Pick<Exam, 'id' | 'isPersonal' | 'isSample'> & { sourceExamId?: string },
): Promise<TeacherAnswerAsset | null> {
  if (!user || !isUserAdmin(user) || (exam.isSample && !exam.sourceExamId)) return null;

  const candidates: Array<{ id: string; isPersonal: boolean }> = [];
  const pushUnique = (id?: string, isPersonal = false) => {
    if (!id) return;
    const safeId = sanitizeId(id);
    if (!candidates.some((c) => sanitizeId(c.id) === safeId && c.isPersonal === isPersonal)) {
      candidates.push({ id: safeId, isPersonal });
    }
  };

  pushUnique(exam.id, Boolean(exam.isPersonal));
  if (exam.sourceExamId) {
    pushUnique(exam.sourceExamId, Boolean(exam.isPersonal));
    pushUnique(exam.sourceExamId, !exam.isPersonal);
  }
  pushUnique(exam.id, !exam.isPersonal);

  let lastError: unknown = null;
  let lastPath = '';
  for (const candidate of candidates) {
    const { path, ref } = getTeacherAnswerAssetDocInfo(user, candidate);
    lastPath = path;
    try {
      const snap = await getDoc(ref);
      if (snap.exists()) {
        return snap.data() as TeacherAnswerAsset;
      }
    } catch (error) {
      lastError = error;
    }
  }
  if (lastError) {
    handleFirestoreError(lastError, OperationType.GET, lastPath);
  }
  return null;
}

function clampUtf8(input: string, maxBytes: number): string {
  let result = '';
  let bytes = 0;
  for (const ch of input) {
    const code = ch.codePointAt(0) || 0;
    const charBytes = code <= 0x7f ? 1 : code <= 0x7ff ? 2 : code <= 0xffff ? 3 : 4;
    if (bytes + charBytes > maxBytes) break;
    result += ch;
    bytes += charBytes;
  }
  return result;
}

export async function saveTeacherAnswerAsset(
  user: User,
  exam: Pick<Exam, 'id' | 'isPersonal' | 'isSample'>,
  asset: TeacherAnswerAsset,
): Promise<void> {
  if (!isUserAdmin(user)) {
    throw new Error('Chỉ tài khoản Admin mới có quyền lưu file đáp án giảng viên.');
  }
  if (exam.isSample) return;
  const { path, ref } = getTeacherAnswerAssetDocInfo(user, exam);
  try {
    const cleanFileName = clampUtf8((asset.fileName || 'dap-an-giang-vien').trim(), 190) || 'dap-an-giang-vien';
    await setDoc(ref, {
      fileUrl: asset.fileUrl.trim().slice(0, 895000),
      fileName: cleanFileName,
      mimeType: (asset.mimeType || 'application/pdf').trim().slice(0, 140),
      updatedBy: user.uid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteTeacherAnswerAsset(
  user: User,
  exam: Pick<Exam, 'id' | 'isPersonal' | 'isSample'>,
): Promise<void> {
  if (!isUserAdmin(user)) {
    throw new Error('Chỉ tài khoản Admin mới có quyền xóa file đáp án giảng viên.');
  }
  if (exam.isSample) return;
  const { path, ref } = getTeacherAnswerAssetDocInfo(user, exam);
  try {
    await deleteDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}




