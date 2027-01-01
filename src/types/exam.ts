export type ExamGrade = '10' | '11' | '12' | 'THPTQG';
export type ExamFormat = 'thpt_2025' | 'full_mcq' | 'full_essay' | 'mixed';
export type ExamPart = 'I' | 'II' | 'III' | 'TL';
export type QuestionType = 'mcq' | 'true_false' | 'short_answer' | 'essay';
export type ExamStatus = 'draft' | 'published';

export interface McqOption {
  key: 'A' | 'B' | 'C' | 'D';
  text: string;
  imageUrl?: string;
}

export interface TrueFalseStatement {
  id: 'a' | 'b' | 'c' | 'd';
  text: string;
  isTrue: boolean;
}

export interface FigureBox {
  ymin: number;
  xmin: number;
  ymax: number;
  xmax: number;
}

export interface ExamQuestion {
  id: string;
  order: number;
  part: ExamPart;
  type: QuestionType;
  stem: string;
  imageUrl?: string;
  imageUrls?: string[];
  figurePageIndex?: number;
  figureBox?: FigureBox;
  options: McqOption[];
  correctOption?: 'A' | 'B' | 'C' | 'D' | '';
  statements: TrueFalseStatement[];
  shortAnswer?: string;
  explanation?: string;
  explanationImageUrl?: string;
  explanationImageUrls?: string[];
  points: number;
  topic?: string;
  sourceBankId?: string;
  authorId?: string;
  qualityWarning?: string;
}

export interface TeacherAnswerAsset {
  fileUrl: string;
  fileName: string;
  mimeType: string;
  updatedAt?: unknown;
  updatedBy?: string;
}

export interface Exam {
  id: string;
  title: string;
  subject: string;
  grade: ExamGrade;
  sourceCode?: string;
  description?: string;
  examFormat?: ExamFormat;
  durationMinutes: number;
  status: ExamStatus;
  totalQuestions: number;
  part1Count: number;
  part2Count: number;
  part3Count: number;
  essayCount?: number;
  authorId: string;
  isSample?: boolean;
  isPersonal?: boolean;
  pdfUrl?: string;
  pdfFileName?: string;
  showScoreToStudent?: boolean;
  showExplanationToStudent?: boolean;
  classId?: string;
  assignmentId?: string;
  questions?: ExamQuestion[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StudentQuestionAnswer {
  mcqChoice?: 'A' | 'B' | 'C' | 'D';
  tfChoices?: Partial<Record<'a' | 'b' | 'c' | 'd', boolean>>;
  shortInput?: string;
  essayText?: string;
}

export type StudentAnswersMap = Record<string, StudentQuestionAnswer>;

export interface QuestionGradeResult {
  questionId: string;
  order: number;
  part: ExamPart;
  type: QuestionType;
  earnedPoints: number;
  maxPoints: number;
  isCorrect: boolean;
  tfCorrectSubCount?: number;
  tfWrongSubCount?: number;
}

export interface ExamGradingResult {
  totalScore: number;
  maxScore: number;
  part1Score: number;
  part2Score: number;
  part3Score: number;
  essayCount?: number;
  essayMaxScore?: number;
  objectiveMaxScore?: number;
  correctCount: number;
  totalCount: number;
  perQuestion: Record<string, QuestionGradeResult>;
}

export interface Classroom {
  id: string;
  name: string;
  subject: string;
  grade: ExamGrade;
  joinCode: string;
  description?: string;
  teacherId: string;
  teacherName: string;
  memberCount: number;
  assignmentCount: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StudentEnrolledClass {
  id: string;
  classId: string;
  className: string;
  subject: string;
  grade: ExamGrade;
  joinCode: string;
  teacherId: string;
  teacherName: string;
  studentUid: string;
  joinedAt?: unknown;
  updatedAt?: unknown;
}

export interface ClassMember {
  id: string;
  classId: string;
  studentUid: string;
  studentName: string;
  studentEmail: string;
  joinMethod: 'code_approved' | 'teacher_added' | 'invite_claimed';
  addedBy: string;
  inviteId?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ClassJoinRequest {
  id: string;
  classId: string;
  className: string;
  subject?: string;
  grade?: ExamGrade;
  joinCode: string;
  teacherName?: string;
  studentUid: string;
  studentName: string;
  studentEmail?: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ClassInvite {
  id: string;
  classId: string;
  className: string;
  subject: string;
  grade: ExamGrade;
  joinCode: string;
  teacherId: string;
  teacherName: string;
  email: string;
  status: 'pending' | 'accepted';
  addedBy: string;
  claimedUid?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ClassAssignment extends Exam {
  classId: string;
  sourceExamId: string;
  dueDateLabel?: string;
  assignedBy: string;
}

export interface ClassSubmission {
  id: string;
  classId: string;
  assignmentId: string;
  examTitle: string;
  subject: string;
  studentUid: string;
  studentName: string;
  score: number;
  maxScore: number;
  part1Score: number;
  part2Score: number;
  part3Score: number;
  correctCount: number;
  totalCount: number;
  durationSeconds: number;
  answersSummary?: string;
  createdAt?: { seconds: number; nanoseconds: number } | Date | null;
}

export interface ExamAttemptRecord {
  id: string;
  ownerId: string;
  examId: string;
  examTitle: string;
  subject: string;
  score: number;
  maxScore: number;
  part1Score: number;
  part2Score: number;
  part3Score: number;
  correctCount: number;
  totalCount: number;
  durationSeconds: number;
  answersSummary?: string;
  createdAt?: { seconds: number; nanoseconds: number } | Date | null;
}

export interface ExamDraftState {
  answers: StudentAnswersMap;
  revealedIds: Record<string, boolean>;
  flaggedIds: string[];
  activeIndex: number;
  viewMode: 'single' | 'all';
  secondsLeft: number;
  elapsedSeconds: number;
  answeredCount: number;
}

export interface PausedExamSession extends ExamDraftState {
  sessionKey: string;
  examId: string;
  examTitle: string;
  subject: string;
  grade: ExamGrade;
  examFormat?: ExamFormat;
  durationMinutes: number;
  totalQuestions: number;
  instantCheckMode: boolean;
  isPersonal?: boolean;
  isSample?: boolean;
  classId?: string;
  assignmentId?: string;
  sourceCode?: string;
  showScoreToStudent?: boolean;
  showExplanationToStudent?: boolean;
  pausedAt: number;
}

export interface WrongQuestionRecord {
  id: string;
  ownerId: string;
  examId: string;
  examTitle: string;
  subject: string;
  questionOrder: number;
  type: QuestionType;
  stem: string;
  imageUrl?: string;
  options: McqOption[];
  correctOption?: string;
  statements: TrueFalseStatement[];
  shortAnswer?: string;
  explanation?: string;
  explanationImageUrl?: string;
  topic?: string;
  studentAnswer?: string;
  mastered: boolean;
  reviewCount: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type AdminStudentWorkSource = 'classroom' | 'library';

export interface AdminWrongQuestionDetail {
  questionId: string;
  order: number;
  part: ExamPart;
  type: QuestionType;
  stem: string;
  imageUrl?: string;
  imageUrls?: string[];
  options: McqOption[];
  correctOption?: string;
  statements: TrueFalseStatement[];
  shortAnswer?: string;
  explanation?: string;
  explanationImageUrl?: string;
  explanationImageUrls?: string[];
  topic?: string;
  studentAnswerSummary: string;
  correctAnswerSummary: string;
  studentAnswerObj?: StudentQuestionAnswer;
  earnedPoints: number;
  maxPoints: number;
  isPartial: boolean;
  fromLegacyBank?: boolean;
}

export interface AdminStudentAttemptDetail {
  id: string;
  recordKind: 'submission' | 'attempt';
  source: AdminStudentWorkSource;
  studentUid: string;
  studentName: string;
  classId?: string;
  className?: string;
  assignmentId?: string;
  examId: string;
  sourceExamId?: string;
  examTitle: string;
  subject: string;
  score: number;
  maxScore: number;
  part1Score: number;
  part2Score: number;
  part3Score: number;
  correctCount: number;
  totalCount: number;
  durationSeconds: number;
  createdAt?: { seconds: number; nanoseconds: number } | Date | null;
  hasDetailedAnswers: boolean;
  wrongDetails: AdminWrongQuestionDetail[];
  totalObjectiveQuestions: number;
  missingQuestionsReason?: 'no_answers_summary' | 'exam_not_found' | null;
  rawAnswersSummary?: string;
}

export interface UploadedExamPage {
  pageIndex: number;
  label: string;
  dataUrl: string;
  base64: string;
  aiBase64?: string;
  mimeType: string;
  width: number;
  height: number;
}

export interface ParsedExamResponse {
  examTitle: string;
  subject: string;
  grade: ExamGrade;
  durationMinutes: number;
  filteredNoise: string[];
  questions: Array<
    Omit<ExamQuestion, 'id' | 'points'> & {
      hasFigure?: boolean;
      figurePageIndex?: number;
      figureBox?: FigureBox;
    }
  >;
}

export interface BankQuestionRecord {
  id: string;
  part: ExamPart;
  type: QuestionType;
  stem: string;
  imageUrl?: string;
  options: McqOption[];
  correctOption?: 'A' | 'B' | 'C' | 'D' | '';
  statements: TrueFalseStatement[];
  shortAnswer?: string;
  explanation?: string;
  explanationImageUrl?: string;
  topic: string;
  sourceNote?: string;
  usedInExamIds?: string[];
  authorId: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}
