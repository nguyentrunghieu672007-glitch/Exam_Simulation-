import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bold,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Code2,
  Download,
  Eye,
  FileText,
  Filter,
  Italic,
  KeyRound,
  Layers,
  Link2,
  ListChecks,
  Lock,
  Pencil,
  Play,
  Plus,
  Printer,
  RotateCcw,
  Save,
  Shuffle,
  Tag,
  Trash2,
  Underline,
  Upload,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import { formatFirestoreUiError, isUserAdmin } from '../firebase';
import {
  deleteTeacherAnswerAsset,
  fetchExamQuestions,
  fetchTeacherAnswerAsset,
  markBankQuestionsUsedInExam,
  saveExamWithQuestions,
  saveTeacherAnswerAsset,
  syncAndRegradeExamAssignmentsAndSubmissions,
  uploadTeacherAnswerFile,
  type RegradeResultSummary,
} from '../services/firestoreService';
import type {
  Exam,
  ExamFormat,
  ExamGrade,
  ExamPart,
  ExamQuestion,
  ExamStatus,
  ParsedExamResponse,
  QuestionType,
  TeacherAnswerAsset,
} from '../types/exam';
import {
  applyAnswerKeyToQuestions,
  buildExamSummaryCounts,
  compressOptionImage,
  compressQuestionImage,
  EXAM_FORMAT_OPTIONS,
  formatDurationLabel,
  formatExamStructureSummary,
  getEffectiveQuestionTopic,
  getExamFormatLabel,
  getGradeLabel,
  getSafeAnswerFileHref,
  getThpt2025MaxPoints,
  isValidShortAnswerFormat,
  MATH_TOPIC_TAGS,
  parseAnswerKeyLocal,
  parseBulkLatexSolutions,
  parseLatexExamLocal,
  resolveExamFormat,
} from '../utils/examParser';
import {
  getExplanationImages,
  getQuestionImages,
  MAX_IMAGES_PER_FIELD,
  MAX_MULTI_IMAGE_ITEM_CHARS,
  MAX_SINGLE_IMAGE_CHARS,
} from '../utils/questionImages';
import { AdminExamDetailModal } from './AdminExamDetailModal';
import {
  ExamAnswerKeyGrid,
  formatCompactAnswerKey,
} from './ExamAnswerKeyModal';
import { ExamPdfPrintModal } from './ExamPdfPrintModal';
import { MathText } from './MathText';
import {
  extractPastedImageFiles,
  OptionImageControl,
  PasteImageField,
} from './PasteImageField';

interface AdminExamStudioProps {
  user: User | null;
  editingExam?: { exam: Exam; questions: ExamQuestion[] } | null;
  importedBankQuestions?: ExamQuestion[] | null;
  managedExams?: Exam[];
  onClearEditingExam?: () => void;
  onClearImportedBankQuestions?: () => void;
  onEditExistingExam?: (exam: Exam) => void;
  onDeleteExistingExam?: (exam: Exam) => void;
  onRequestSignIn: () => void;
  onExamSaved: (
    examId: string,
    isPersonal: boolean,
    regradeInfo?: RegradeResultSummary,
  ) => void;
  onPreviewInExamRoom: (exam: Exam, questions: ExamQuestion[]) => void;
}

type StudioWorkbenchTab = 'questions' | 'solutions';

const LATEX_QUICK_SNIPPETS: Array<{ label: string; snippet: string }> = [
  { label: '$...$', snippet: '$ $' },
  { label: '$$...$$', snippet: '\n$$\n\n$$' },
  { label: 'Phân số', snippet: '\\dfrac{a}{b}' },
  { label: 'Căn', snippet: '\\sqrt{}' },
  { label: 'Tích phân', snippet: '\\int_{a}^{b} f(x)\\,dx' },
  { label: 'Giới hạn', snippet: '\\lim_{x \\to 0}' },
  { label: '⇔', snippet: '\\Leftrightarrow ' },
  { label: '⇒', snippet: '\\Rightarrow ' },
  { label: 'Hệ PT', snippet: '\\heva{ & \\\\ & }' },
  { label: 'ℝ', snippet: '\\mathbb{R}' },
];

const SAMPLE_COMBINED_LATEX = `% Mẫu đề Form Tổng hợp (Hỗ trợ chữ đậm \\textbf{}, in nghiêng \\textit{}, gạch chân \\underline{} từng chữ & 4 dạng câu hỏi)
PHẦN I
\\textbf{\\textit{Mark the letter A, B, C, or D on your answer sheet to indicate the word whose underlined part differs from the other three in pronunciation in each of the following questions.}}
\\begin{ex}
\\choice
{la\\underline{n}tern}
{importa\\underline{n}t}
{mo\\underline{n}ey}
{\\True tha\\underline{n}k}
\\loigiai{Phần gạch chân ở \\textbf{thank} phát âm là /ŋ/, các từ còn lại phát âm là /n/.}
\\end{ex}

\\begin{ex}
\\textbf{Chọn từ có phần gạch chân phát âm khác các từ còn lại.}
\\choice
{\\underline{ch}emist}
{\\underline{ch}orus}
{\\True \\underline{ch}ance}
{\\underline{ch}aos}
\\loigiai{Phần gạch chân ở \\textbf{chance} phát âm là /tʃ/, các từ còn lại phát âm là /k/.}
\\end{ex}

\\begin{ex}
The Vietnamese often prepare _______ to worship their ancestors during Tet holiday.
\\choice
{\\True offerings}
{lanterns}
{customs}
{longevities}
\\loigiai{\\textbf{offerings} (lễ vật cúng): Người Việt thường chuẩn bị lễ vật để thờ cúng tổ tiên vào dịp Tết.}
\\end{ex}

\\begin{ex}
Cho hàm số $y = \\dfrac{2x-1}{x+1}$. \\textbf{Tiệm cận đứng} của đồ thị hàm số là đường thẳng có phương trình:
\\choice
{\\True $x = -1$}
{$x = 2$}
{$y = 2$}
{$y = -1$}
\\loigiai{Mẫu thức $x + 1 = 0 \\Leftrightarrow x = -1$. Khi $x \\to -1^+$ thì $y \\to -\\infty$ nên tiệm cận đứng là $x = -1$.}
\\end{ex}

PHẦN II
\\begin{ex}
Cho hình chóp $S.ABCD$ có đáy $ABCD$ là hình vuông cạnh $a$, $SA \\perp (ABCD)$ và $SA = a\\sqrt{3}$. \\textbf{Xét tính đúng sai} của các mệnh đề sau:
\\choiceTF
{\\True $BC \\perp (SAB)$}
{\\True Thể tích khối chóp $S.ABCD$ bằng $\\dfrac{a^3\\sqrt{3}}{3}$}
{Góc giữa $SC$ và mặt phẳng $(ABCD)$ bằng $45^\\circ$}
{Khoảng cách từ $A$ đến mặt phẳng $(SBC)$ bằng $\\dfrac{a}{2}$}
\\loigiai{a) Đúng vì $BC \\perp AB$ và $BC \\perp SA$.
b) Đúng vì $V = \\dfrac{1}{3}a^2\\cdot a\\sqrt{3} = \\dfrac{a^3\\sqrt{3}}{3}$.
c) Sai vì $\\tan \\widehat{SCA} = \\dfrac{SA}{AC} = \\dfrac{\\sqrt{3}}{\\sqrt{2}} \\neq 1$.
d) Sai vì $d(A,(SBC)) = \\dfrac{a\\sqrt{3}}{2}$.}
\\end{ex}

PHẦN III
\\begin{ex}
Tính tích phân $I = \\int_0^2 (3x^2 + 2x)\\,dx$.
\\shortans{12}
\\loigiai{$I = \\left.(x^3 + x^2)\\right|_0^2 = (8 + 4) - 0 = 12$.}
\\end{ex}

PHẦN TỰ LUẬN
\\begin{bt}
Giải phương trình $\\log_2(x^2 - 3x + 2) = 1$.
\\loigiai{Điều kiện: $x^2 - 3x + 2 > 0 \\Leftrightarrow x < 1$ hoặc $x > 2$.
Phương trình tương đương $x^2 - 3x + 2 = 2 \\Leftrightarrow x(x - 3) = 0 \\Leftrightarrow x = 0$ hoặc $x = 3$ (thỏa mãn).}
\\end{bt}`;

const SAMPLE_BULK_SOLUTIONS_TEXT = `Câu 1: Ta có mẫu thức $x + 1 = 0 \\Leftrightarrow x = -1$. Khi $x \\to -1^+$ thì $y \\to -\\infty$ nên tiệm cận đứng là $x = -1$.
Câu 2:
a) Đúng vì $BC \\perp AB$ và $BC \\perp SA \\Rightarrow BC \\perp (SAB)$.
b) Đúng vì $V = \\dfrac{1}{3} S_{ABCD} \\cdot SA = \\dfrac{a^3\\sqrt{3}}{3}$.
Câu 3: $I = \\left.(x^3 + x^2)\\right|_0^2 = (8 + 4) - 0 = 12$.`;

const SUBJECT_OPTIONS = [
  'Toán',
  'Vật lí',
  'Hóa học',
  'Sinh học',
  'Ngữ văn',
  'Tiếng Anh',
  'Lịch sử',
  'Địa lí',
  'GDKT & PL',
  'Tin học',
];

export const AdminExamStudio: React.FC<AdminExamStudioProps> = ({
  user,
  editingExam,
  importedBankQuestions,
  managedExams = [],
  onClearEditingExam,
  onClearImportedBankQuestions,
  onEditExistingExam,
  onDeleteExistingExam,
  onRequestSignIn,
  onExamSaved,
  onPreviewInExamRoom,
}) => {
  const adminFlag = isUserAdmin(user);
  const latexTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  const [rawLatex, setRawLatex] = useState('');

  const wrapLatexSelection = (cmd: 'textbf' | 'textit' | 'underline') => {
    const el = latexTextareaRef.current;
    const prefix = `\\${cmd}{`;
    const suffix = '}';
    if (!el) {
      setRawLatex((prev) => `${prev}${prefix}${suffix}`);
      return;
    }
    const start = el.selectionStart ?? rawLatex.length;
    const end = el.selectionEnd ?? rawLatex.length;
    const selected = rawLatex.slice(start, end);
    const nextValue =
      rawLatex.slice(0, start) + prefix + selected + suffix + rawLatex.slice(end);
    setRawLatex(nextValue);
    requestAnimationFrame(() => {
      el.focus();
      const cursorStart = start + prefix.length;
      const cursorEnd = cursorStart + selected.length;
      el.setSelectionRange(cursorStart, cursorEnd);
    });
  };

  const insertLatexSnippet = (snippet: string) => {
    const el = latexTextareaRef.current;
    if (!el) {
      setRawLatex((prev) => `${prev}${snippet}`);
      return;
    }
    const start = el.selectionStart ?? rawLatex.length;
    const end = el.selectionEnd ?? rawLatex.length;
    const nextValue = rawLatex.slice(0, start) + snippet + rawLatex.slice(end);
    setRawLatex(nextValue);
    requestAnimationFrame(() => {
      el.focus();
      const pos = start + snippet.length;
      el.setSelectionRange(pos, pos);
    });
  };
  const [filteredNoise, setFilteredNoise] = useState<string[]>([]);
  const [showNoiseLog, setShowNoiseLog] = useState(false);

  const [examTitle, setExamTitle] = useState('Đề thi thử THPT Quốc Gia 2026 — Đề mới');
  const [subject, setSubject] = useState('Toán');
  const [grade, setGrade] = useState<ExamGrade>('THPTQG');
  const [examFormat, setExamFormat] = useState<ExamFormat>('mixed');
  const [sourceCode, setSourceCode] = useState('Mã đề 101');
  const [description, setDescription] = useState('');
  const [durationMinutes, setDurationMinutes] = useState(90);
  const [lastFiniteDuration, setLastFiniteDuration] = useState(90);
  const [status, setStatus] = useState<ExamStatus>('published');
  const [showScoreToStudent, setShowScoreToStudent] = useState(true);

  const [questions, setQuestions] = useState<ExamQuestion[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [workbenchTab, setWorkbenchTab] = useState<StudioWorkbenchTab>('questions');
  const [filterType, setFilterType] = useState<'all' | 'I' | 'II' | 'III' | 'TL' | 'issues'>('all');
  const [previewMathIds, setPreviewMathIds] = useState<string[]>([]);
  const [expandedExplanationIds, setExpandedExplanationIds] = useState<string[]>([]);

  const [appendOnParse, setAppendOnParse] = useState(false);
  const [parseStatusMsg, setParseStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [pdfModalConfig, setPdfModalConfig] = useState<{
    open: boolean;
    includeAnswers: boolean;
  }>({ open: false, includeAnswers: false });

  // Quick Answer Key Importer (collapsible)
  const [showAnswerKeyDrawer, setShowAnswerKeyDrawer] = useState(false);
  const [answerKeyText, setAnswerKeyText] = useState('');
  const [answerNumberingMode, setAnswerNumberingMode] = useState<
    'smart' | 'per_part' | 'continuous'
  >('smart');
  const [answerKeyStatus, setAnswerKeyStatus] = useState<string | null>(null);

  // Bulk LaTeX Solutions Importer (collapsible)
  const [showBulkSolutionDrawer, setShowBulkSolutionDrawer] = useState(false);
  const [bulkSolutionsText, setBulkSolutionsText] = useState('');
  const [bulkSolutionsStatus, setBulkSolutionsStatus] = useState<string | null>(null);

  // Question Shuffle Mode (collapsible)
  const [showShuffleDrawer, setShowShuffleDrawer] = useState(false);
  const [shuffleWithinParts, setShuffleWithinParts] = useState(true);
  const [shuffleMcqOptions, setShuffleMcqOptions] = useState(true);
  const [shuffleTfStatements, setShuffleTfStatements] = useState(false);
  const [preShuffleSnapshot, setPreShuffleSnapshot] = useState<ExamQuestion[] | null>(null);
  const [shuffleStatus, setShuffleStatus] = useState<string | null>(null);
  const [pendingShuffleExamId, setPendingShuffleExamId] = useState<string | null>(null);

  // Admin-only Teacher Answer File (PDF / Word)
  const [teacherAnswerAsset, setTeacherAnswerAsset] = useState<TeacherAnswerAsset | null>(null);
  const [teacherAnswerRemoved, setTeacherAnswerRemoved] = useState(false);
  const [teacherAnswerUrlInput, setTeacherAnswerUrlInput] = useState('');
  const [teacherAnswerNameInput, setTeacherAnswerNameInput] = useState('');
  const [uploadingTeacherFile, setUploadingTeacherFile] = useState(false);
  const [loadingTeacherFile, setLoadingTeacherFile] = useState(false);

  // Saved exams per-exam inline answer key boxes & full Admin detail modal
  const [expandedAnswerExamIds, setExpandedAnswerExamIds] = useState<string[]>([]);
  const [cachedExamQuestions, setCachedExamQuestions] = useState<
    Record<string, ExamQuestion[]>
  >({});
  const [loadingAnswerExamId, setLoadingAnswerExamId] = useState<string | null>(null);
  const [answerLoadError, setAnswerLoadError] = useState<Record<string, string>>({});
  const [detailModalExam, setDetailModalExam] = useState<{
    exam: Exam;
    questions: ExamQuestion[];
  } | null>(null);
  const [loadingDetailExamId, setLoadingDetailExamId] = useState<string | null>(null);

  useEffect(() => {
    setCachedExamQuestions({});
  }, [managedExams]);

  const handleToggleManagedExamAnswers = async (exam: Exam) => {
    const isOpen = expandedAnswerExamIds.includes(exam.id);
    if (isOpen) {
      setExpandedAnswerExamIds((prev) => prev.filter((id) => id !== exam.id));
      return;
    }
    setExpandedAnswerExamIds((prev) => [...prev, exam.id]);
    if (cachedExamQuestions[exam.id]) return;

    setLoadingAnswerExamId(exam.id);
    setAnswerLoadError((prev) => {
      const next = { ...prev };
      delete next[exam.id];
      return next;
    });
    try {
      const qs = await fetchExamQuestions(exam, user?.uid);
      setCachedExamQuestions((prev) => ({ ...prev, [exam.id]: qs }));
    } catch (err) {
      setAnswerLoadError((prev) => ({
        ...prev,
        [exam.id]: formatFirestoreUiError(err, 'Không thể tải danh sách đáp án của đề này.'),
      }));
    } finally {
      setLoadingAnswerExamId((cur) => (cur === exam.id ? null : cur));
    }
  };

  const handleOpenManagedExamDetail = async (exam: Exam) => {
    if (!adminFlag) return;
    if (cachedExamQuestions[exam.id]) {
      setDetailModalExam({ exam, questions: cachedExamQuestions[exam.id] });
      return;
    }
    setLoadingDetailExamId(exam.id);
    setErrorMsg(null);
    try {
      const qs = await fetchExamQuestions(exam, user?.uid);
      setCachedExamQuestions((prev) => ({ ...prev, [exam.id]: qs }));
      setDetailModalExam({ exam, questions: qs });
    } catch (err) {
      setErrorMsg(formatFirestoreUiError(err, 'Không thể mở chi tiết đề thi này.'));
    } finally {
      setLoadingDetailExamId((cur) => (cur === exam.id ? null : cur));
    }
  };

  useEffect(() => {
    if (!editingExam) return;
    const { exam: ex, questions: qs } = editingExam;
    setExamTitle(ex.title);
    setSubject(ex.subject);
    setGrade(ex.grade);
    setExamFormat(resolveExamFormat(ex, qs));
    setSourceCode(ex.sourceCode || '');
    setDescription(ex.description || '');
    const nextDuration =
      ex.durationMinutes !== undefined && ex.durationMinutes !== null && Number(ex.durationMinutes) <= 0
        ? 0
        : Number(ex.durationMinutes) || 90;
    setDurationMinutes(nextDuration);
    if (nextDuration > 0) setLastFiniteDuration(nextDuration);
    setStatus(ex.status || 'published');
    setShowScoreToStudent(ex.showScoreToStudent !== false);
    setQuestions(qs);
    setFilterType('all');
    setExpandedExplanationIds(qs.map((q) => q.id));
    setPreShuffleSnapshot(null);
    setShuffleStatus(null);
    if (pendingShuffleExamId === ex.id) {
      setShowShuffleDrawer(true);
      setShowAnswerKeyDrawer(false);
      setShowBulkSolutionDrawer(false);
      setPendingShuffleExamId(null);
      window.setTimeout(() => {
        document
          .getElementById('studio-workbench-section')
          ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    }
    setTeacherAnswerRemoved(false);
    setTeacherAnswerUrlInput('');
    setTeacherAnswerNameInput('');
    setParseStatusMsg(
      `Đã mở đề "${ex.title}" (${qs.length} câu). Bạn có thể trộn câu, sửa đề, đáp án hoặc gửi lời giải LaTeX cho từng câu rồi lưu cập nhật.`,
    );
    setErrorMsg(null);

    if (adminFlag && user && !ex.isSample) {
      let cancelled = false;
      setLoadingTeacherFile(true);
      fetchTeacherAnswerAsset(user, ex)
        .then((asset) => {
          if (!cancelled) setTeacherAnswerAsset(asset);
        })
        .catch(() => {
          if (!cancelled) setTeacherAnswerAsset(null);
        })
        .finally(() => {
          if (!cancelled) setLoadingTeacherFile(false);
        });
      return () => {
        cancelled = true;
      };
    }
    setTeacherAnswerAsset(null);
  }, [editingExam, adminFlag, user]);

  useEffect(() => {
    if (!importedBankQuestions || importedBankQuestions.length === 0) return;
    const reindexed = importedBankQuestions.map((q, idx) => ({ ...q, order: idx + 1 }));
    setExamTitle('Đề thi mới từ Ngân hàng câu');
    setSubject('Toán');
    setGrade('THPTQG');
    setExamFormat(resolveExamFormat(undefined, reindexed));
    setQuestions(reindexed);
    setFilterType('all');
    setPreviewMathIds(reindexed.map((q) => q.id));
    setExpandedExplanationIds([]);
    setParseStatusMsg(
      `Đã nạp ${reindexed.length} câu hỏi từ Ngân hàng câu vào đề mới. Hãy đặt tên đề và bấm Xuất bản lên Kho đề chung (các câu sẽ tự động đánh dấu Đã sử dụng kèm địa chỉ đề này).`,
    );
    setErrorMsg(null);
    onClearImportedBankQuestions?.();
  }, [importedBankQuestions, onClearImportedBankQuestions]);

  const reindexQuestions = (list: ExamQuestion[]): ExamQuestion[] =>
    list.map((q, idx) => ({ ...q, order: idx + 1 }));

  const updateQuestion = (qId: string, updater: (q: ExamQuestion) => ExamQuestion) => {
    setQuestions((prev) => prev.map((q) => (q.id === qId ? updater(q) : q)));
  };

  const appendLatexSnippetToExplanation = (qId: string, snippet: string) => {
    updateQuestion(qId, (cur) => {
      const prev = cur.explanation || '';
      const sep = prev && !prev.endsWith(' ') && !prev.endsWith('\n') ? ' ' : '';
      return { ...cur, explanation: `${prev}${sep}${snippet}` };
    });
  };

  const handleAttachQuestionImages = async (qId: string, files: File[]) => {
    const valid = files.filter((f) => f.type.startsWith('image/'));
    if (valid.length === 0) {
      setErrorMsg('Vui lòng chọn tệp hình ảnh hợp lệ (PNG, JPG, WEBP...).');
      return;
    }
    const targetQ = questions.find((q) => q.id === qId);
    const existing = getQuestionImages(targetQ);
    const remaining = MAX_IMAGES_PER_FIELD - existing.length;
    if (remaining <= 0) {
      setErrorMsg(`Mỗi câu hỏi hỗ trợ tối đa ${MAX_IMAGES_PER_FIELD} ảnh.`);
      return;
    }
    const toProcess = valid.slice(0, remaining);
    setErrorMsg(
      valid.length > remaining
        ? `Chỉ thêm được ${remaining} ảnh nữa (tối đa ${MAX_IMAGES_PER_FIELD} ảnh/câu).`
        : null,
    );
    try {
      const targetMax =
        existing.length + toProcess.length >= 2
          ? MAX_MULTI_IMAGE_ITEM_CHARS
          : MAX_SINGLE_IMAGE_CHARS;
      const nextCompressed: string[] = [];
      for (const f of toProcess) {
        nextCompressed.push(await compressQuestionImage(f, targetMax));
      }
      updateQuestion(qId, (cur) => {
        const curList = getQuestionImages(cur);
        const merged = [...curList, ...nextCompressed].slice(0, MAX_IMAGES_PER_FIELD);
        return { ...cur, imageUrl: merged[0] || '', imageUrls: merged };
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể chèn ảnh cho câu hỏi.');
    }
  };

  const handleAttachExplanationImages = async (qId: string, files: File[]) => {
    const valid = files.filter((f) => f.type.startsWith('image/'));
    if (valid.length === 0) {
      setErrorMsg('Vui lòng chọn tệp hình ảnh hợp lệ (PNG, JPG, WEBP...).');
      return;
    }
    const targetQ = questions.find((q) => q.id === qId);
    const existing = getExplanationImages(targetQ);
    const remaining = MAX_IMAGES_PER_FIELD - existing.length;
    if (remaining <= 0) {
      setErrorMsg(`Mỗi lời giải hỗ trợ tối đa ${MAX_IMAGES_PER_FIELD} ảnh.`);
      return;
    }
    const toProcess = valid.slice(0, remaining);
    setErrorMsg(
      valid.length > remaining
        ? `Chỉ thêm được ${remaining} ảnh nữa (tối đa ${MAX_IMAGES_PER_FIELD} ảnh/lời giải).`
        : null,
    );
    try {
      const targetMax =
        existing.length + toProcess.length >= 2
          ? MAX_MULTI_IMAGE_ITEM_CHARS
          : MAX_SINGLE_IMAGE_CHARS;
      const nextCompressed: string[] = [];
      for (const f of toProcess) {
        nextCompressed.push(await compressQuestionImage(f, targetMax));
      }
      updateQuestion(qId, (cur) => {
        const curList = getExplanationImages(cur);
        const merged = [...curList, ...nextCompressed].slice(0, MAX_IMAGES_PER_FIELD);
        return {
          ...cur,
          explanationImageUrl: merged[0] || '',
          explanationImageUrls: merged,
        };
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể chèn ảnh cho lời giải.');
    }
  };

  const handleAttachOptionImage = async (
    qId: string,
    optKey: 'A' | 'B' | 'C' | 'D',
    file: File,
  ) => {
    if (!file.type.startsWith('image/')) {
      setErrorMsg(`Vui lòng chọn tệp hình ảnh hợp lệ cho đáp án ${optKey}.`);
      return;
    }
    setErrorMsg(null);
    try {
      const compressed = await compressOptionImage(file);
      updateQuestion(qId, (cur) => ({
        ...cur,
        options: cur.options.map((o) =>
          o.key === optKey ? { ...o, imageUrl: compressed } : o,
        ),
      }));
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : `Không thể chèn ảnh cho đáp án ${optKey}.`,
      );
    }
  };

  const fisherYatesShuffle = <T,>(items: T[]): T[] => {
    const arr = [...items];
    for (let i = arr.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  };

  const shuffleQuestionContent = (
    q: ExamQuestion,
    doMcq: boolean,
    doTf: boolean,
  ): ExamQuestion => {
    let next = q;
    if (q.type === 'mcq' && doMcq && q.options.length === 4) {
      const keys = ['A', 'B', 'C', 'D'] as const;
      const tagged = q.options.map((o) => ({
        text: o.text,
        imageUrl: o.imageUrl,
        wasCorrect: q.correctOption === o.key,
      }));
      const shuffled = fisherYatesShuffle(tagged);
      let newCorrect: 'A' | 'B' | 'C' | 'D' | '' = '';
      const newOptions = shuffled.map((item, idx) => {
        const key = keys[idx];
        if (item.wasCorrect) newCorrect = key;
        return item.imageUrl
          ? { key, text: item.text, imageUrl: item.imageUrl }
          : { key, text: item.text };
      });
      next = {
        ...next,
        options: newOptions,
        correctOption: newCorrect,
      };
    } else if (q.type === 'true_false' && doTf && q.statements.length === 4) {
      const ids = ['a', 'b', 'c', 'd'] as const;
      const shuffled = fisherYatesShuffle(q.statements).map((st, idx) => ({
        id: ids[idx],
        text: st.text,
        isTrue: st.isTrue,
      }));
      next = {
        ...next,
        statements: shuffled,
      };
    }
    return next;
  };

  const handleShuffleQuestions = () => {
    if (questions.length < 2 && !(questions.length === 1 && (shuffleMcqOptions || shuffleTfStatements))) {
      setErrorMsg('Cần ít nhất 2 câu hỏi để thực hiện trộn thứ tự câu.');
      return;
    }
    setErrorMsg(null);
    setPreShuffleSnapshot(
      questions.map((q) => ({
        ...q,
        options: q.options.map((o) => ({ ...o })),
        statements: q.statements.map((s) => ({ ...s })),
      })),
    );

    let ordered: ExamQuestion[];
    if (shuffleWithinParts) {
      const partI = fisherYatesShuffle(questions.filter((q) => q.part === 'I'));
      const partII = fisherYatesShuffle(questions.filter((q) => q.part === 'II'));
      const partIII = fisherYatesShuffle(questions.filter((q) => q.part === 'III'));
      const partTL = fisherYatesShuffle(
        questions.filter((q) => q.part === 'TL' || (q.part !== 'I' && q.part !== 'II' && q.part !== 'III')),
      );
      ordered = [...partI, ...partII, ...partIII, ...partTL];
    } else {
      ordered = fisherYatesShuffle(questions);
    }

    const updated = reindexQuestions(
      ordered.map((q) => shuffleQuestionContent(q, shuffleMcqOptions, shuffleTfStatements)),
    );
    setQuestions(updated);
    setSelectedIds([]);

    const details: string[] = [
      shuffleWithinParts ? 'giữ nguyên cấu trúc từng phần (I, II, III, TL)' : 'trộn tự do toàn đề',
    ];
    if (shuffleMcqOptions) details.push('đảo đáp án A/B/C/D & tự cập nhật đáp án đúng');
    if (shuffleTfStatements) details.push('đảo 4 ý a/b/c/d');
    const msg = `Đã trộn ngẫu nhiên ${updated.length} câu hỏi (${details.join(' · ')}).`;
    setShuffleStatus(msg);
    setParseStatusMsg(msg);
  };

  const handleUndoShuffle = () => {
    if (!preShuffleSnapshot) return;
    setQuestions(reindexQuestions(preShuffleSnapshot));
    setPreShuffleSnapshot(null);
    setSelectedIds([]);
    const msg = 'Đã khôi phục thứ tự câu hỏi và đáp án trước lần trộn vừa rồi.';
    setShuffleStatus(msg);
    setParseStatusMsg(msg);
  };

  const bumpSourceCode = (code: string): string => {
    const trimmed = code.trim();
    const match = trimmed.match(/^(.*?)(\d+)$/);
    if (match) {
      const prefix = match[1];
      const num = Number(match[2]) + 1;
      const padded = String(num).padStart(match[2].length, '0');
      return `${prefix}${padded}`;
    }
    return trimmed ? `${trimmed} - Trộn` : 'Mã đề trộn';
  };

  const handleForkAsNewShuffledExam = () => {
    if (!editingExam) return;
    onClearEditingExam?.();
    setSourceCode((prev) => bumpSourceCode(prev));
    setExamTitle((prev) =>
      prev.includes('(Bản trộn)') ? prev : `${prev.trim()} (Bản trộn)`,
    );
    setTeacherAnswerAsset(null);
    setTeacherAnswerRemoved(false);
    const msg =
      'Đã tách thành đề thi mới (giữ nguyên đề gốc). Bạn có thể kiểm tra Mã đề và bấm Lưu / Xuất bản đề mới.';
    setShuffleStatus(msg);
    setParseStatusMsg(msg);
  };

  const normalizeParsedIntoQuestions = (
    parsed: ParsedExamResponse,
    shouldAppend = false,
  ) => {
    const rawList = parsed.questions || [];
    const startOrder = shouldAppend ? questions.length : 0;
    const built: ExamQuestion[] = rawList.map((pq, i) => {
      const qType: QuestionType =
        pq.type === 'essay' || pq.part === 'TL'
          ? 'essay'
          : pq.type === 'true_false' || pq.part === 'II'
            ? 'true_false'
            : pq.type === 'short_answer' || pq.part === 'III'
              ? 'short_answer'
              : 'mcq';

      const qPart: ExamPart =
        qType === 'essay'
          ? 'TL'
          : qType === 'true_false'
            ? 'II'
            : qType === 'short_answer'
              ? 'III'
              : 'I';

      const options =
        qType === 'mcq'
          ? (['A', 'B', 'C', 'D'] as const).map((k) => {
              const found = pq.options?.find((o) => o.key === k);
              return { key: k, text: (found?.text || '').trim() };
            })
          : [];

      const statements =
        qType === 'true_false'
          ? (['a', 'b', 'c', 'd'] as const).map((id) => {
              const found = pq.statements?.find((s) => s.id === id);
              return {
                id,
                text: (found?.text || '').trim(),
                isTrue: Boolean(found?.isTrue),
              };
            })
          : [];

      const stem = (pq.stem || '').trim();
      const explanation = pq.explanation || '';
      const resolvedSubject = parsed.subject || subject;
      const resolvedTopic = getEffectiveQuestionTopic(
        { stem, options, statements, explanation, topic: pq.topic },
        resolvedSubject,
      );

      return {
        id: `q_${Date.now()}_${startOrder + i + 1}_${Math.random().toString(36).slice(2, 5)}`,
        order: startOrder + i + 1,
        part: qPart,
        type: qType,
        stem,
        options,
        correctOption: qType === 'mcq' ? (pq.correctOption as 'A' | 'B' | 'C' | 'D' | '') || '' : '',
        statements,
        shortAnswer: qType === 'short_answer' ? (pq.shortAnswer || '').slice(0, 4) : '',
        explanation,
        topic: resolvedTopic,
        points: qPart === 'II' || qPart === 'TL' ? 1.0 : qPart === 'III' ? 0.5 : 0.25,
        qualityWarning: pq.qualityWarning,
      };
    });

    if (!shouldAppend) {
      if (parsed.examTitle) setExamTitle(parsed.examTitle);
      if (parsed.subject && SUBJECT_OPTIONS.includes(parsed.subject)) setSubject(parsed.subject);
      if (parsed.grade && ['10', '11', '12', 'THPTQG'].includes(parsed.grade)) {
        setGrade(parsed.grade as ExamGrade);
      }
      if (parsed.durationMinutes && parsed.durationMinutes >= 5) {
        setDurationMinutes(parsed.durationMinutes);
      }
      setFilteredNoise(parsed.filteredNoise || []);
      setQuestions(built);
      setPreviewMathIds(built.map((b) => b.id));
    } else {
      setFilteredNoise((prev) => [...prev, ...(parsed.filteredNoise || [])]);
      setQuestions((prev) => reindexQuestions([...prev, ...built]));
      setPreviewMathIds((prev) => [...prev, ...built.map((b) => b.id)]);
    }
    setSelectedIds([]);
  };

  const handleCreateFromLatex = () => {
    if (!rawLatex.trim()) {
      setErrorMsg('Vui lòng dán mã nguồn LaTeX vào khung nhập liệu trước khi tạo câu hỏi.');
      return;
    }
    setErrorMsg(null);
    const parsed = parseLatexExamLocal(rawLatex, subject, grade, examFormat);
    if (parsed.questions.length === 0) {
      setErrorMsg(
        'Không tìm thấy câu hỏi dạng \\begin{ex}...\\end{ex}, \\begin{bt}...\\end{bt} hoặc Câu 1:, Bài 1:. Bấm "Nạp mẫu LaTeX" ngay dưới khung mã để xem cú pháp chuẩn.',
      );
      return;
    }
    const shouldAppend = appendOnParse && questions.length > 0;
    setPreShuffleSnapshot(null);
    setShuffleStatus(null);
    normalizeParsedIntoQuestions(parsed, shouldAppend);
    const detectedAnsCount = parsed.questions.filter(
      (q) =>
        Boolean(q.correctOption) ||
        Boolean(q.shortAnswer?.trim()) ||
        (q.type === 'true_false' && Boolean(q.statements?.some((s) => s.isTrue))),
    ).length;
    const detectedSolCount = parsed.questions.filter((q) => Boolean(q.explanation?.trim())).length;
    setParseStatusMsg(
      `${shouldAppend ? 'Đã nối thêm' : 'Đã tạo'} ${parsed.questions.length} câu hỏi theo form ${getExamFormatLabel(examFormat)} (đã nhận diện sẵn ${detectedAnsCount}/${parsed.questions.length} đáp án · ${detectedSolCount}/${parsed.questions.length} lời giải từ mã). Phần thêm/sửa đáp án và lời giải bên dưới chỉ là tùy chọn.`,
    );
  };

  const handleApplyAnswerKeyLocal = () => {
    if (questions.length === 0) {
      setErrorMsg('Hãy tạo câu hỏi từ mã LaTeX trước khi nạp đáp án.');
      return;
    }
    if (!answerKeyText.trim()) {
      setErrorMsg('Vui lòng dán nội dung bảng đáp án.');
      return;
    }
    setErrorMsg(null);
    const entries = parseAnswerKeyLocal(answerKeyText);
    if (entries.length === 0) {
      setAnswerKeyStatus(null);
      setErrorMsg(
        'Không nhận diện được cặp câu/đáp án. Hỗ trợ: 1.A 2.B · 1A 2B · bảng ngang Word/Excel (Câu 1 2 3 / Đáp án A B C) · ABCDABCD · PHẦN II 1. Đ-S-Đ-Đ · PHẦN III 1. -1,5.',
      );
      return;
    }
    const { updated, matchedCount } = applyAnswerKeyToQuestions(
      questions,
      entries,
      answerNumberingMode,
    );
    if (matchedCount === 0) {
      setAnswerKeyStatus(null);
      setErrorMsg(
        `Đã đọc được ${entries.length} mục đáp án nhưng không khớp được với câu hỏi nào trong đề hiện tại. Hãy thử đổi chế độ đánh số ("Theo từng Phần" hoặc "Liên tục") hoặc kiểm tra định dạng câu hỏi.`,
      );
      return;
    }
    setQuestions(updated);
    setAnswerKeyStatus(
      `Đã đọc ${entries.length} mục và cập nhật đáp án cho ${matchedCount}/${questions.length} câu hỏi.`,
    );
  };

  const handleApplyBulkSolutions = () => {
    if (questions.length === 0) {
      setErrorMsg('Hãy tạo câu hỏi trước khi gửi lời giải hàng loạt.');
      return;
    }
    if (!bulkSolutionsText.trim()) {
      setErrorMsg('Vui lòng dán danh sách lời giải LaTeX theo từng câu.');
      return;
    }
    setErrorMsg(null);
    const parsed = parseBulkLatexSolutions(bulkSolutionsText);
    if (parsed.length === 0) {
      setBulkSolutionsStatus(null);
      setErrorMsg(
        'Không nhận diện được lời giải theo từng câu. Hãy đánh dấu dạng "Câu 1: ...", "Bài 1: ..." hoặc các khối \\loigiai{...}.',
      );
      return;
    }

    const byOrder = new Map<number, string>();
    const byPartAndNum = new Map<string, string>();
    parsed.forEach((item) => {
      byOrder.set(item.questionNumber, item.explanation);
      if (item.part) {
        byPartAndNum.set(`${item.part}:${item.questionNumber}`, item.explanation);
      }
    });

    const partBuckets: Record<'I' | 'II' | 'III' | 'TL', ExamQuestion[]> = {
      I: questions.filter((q) => q.part === 'I'),
      II: questions.filter((q) => q.part === 'II'),
      III: questions.filter((q) => q.part === 'III'),
      TL: questions.filter((q) => q.part === 'TL' || q.type === 'essay'),
    };
    const indexInPartById = new Map<string, number>();
    (['I', 'II', 'III', 'TL'] as const).forEach((p) => {
      partBuckets[p].forEach((q, idx) => {
        indexInPartById.set(q.id, idx + 1);
      });
    });

    let matched = 0;
    const nextQuestions = questions.map((q) => {
      const normalizedPart: 'I' | 'II' | 'III' | 'TL' =
        q.part === 'TL' || q.type === 'essay' ? 'TL' : q.part;
      const partIdx = indexInPartById.get(q.id) || q.order;
      const hit =
        byPartAndNum.get(`${normalizedPart}:${partIdx}`) ??
        byPartAndNum.get(`${normalizedPart}:${q.order}`) ??
        byOrder.get(q.order);
      if (!hit) return q;
      matched += 1;
      return { ...q, explanation: hit };
    });

    if (matched === 0) {
      setBulkSolutionsStatus(null);
      setErrorMsg(
        `Đã tách được ${parsed.length} lời giải nhưng không khớp số thứ tự với ${questions.length} câu hỏi hiện có.`,
      );
      return;
    }

    setQuestions(nextQuestions);
    setExpandedExplanationIds(nextQuestions.map((q) => q.id));
    setBulkSolutionsStatus(
      `Đã gắn lời giải LaTeX cho ${matched}/${nextQuestions.length} câu hỏi.`,
    );
  };

  const handleUploadTeacherAnswerFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !adminFlag) return;
    if (!user) {
      onRequestSignIn();
      return;
    }
    setUploadingTeacherFile(true);
    setErrorMsg(null);
    try {
      const asset = await uploadTeacherAnswerFile(file, user.uid);
      setTeacherAnswerAsset(asset);
      setTeacherAnswerRemoved(false);
      setParseStatusMsg(
        `Đã chọn file đáp án giảng viên "${asset.fileName}" (sẽ được lưu riêng tư cho Admin khi bấm Lưu/Xuất bản đề).`,
      );
    } catch (err) {
      setErrorMsg(
        formatFirestoreUiError(err, 'Không thể tải lên file đáp án giảng viên.'),
      );
    } finally {
      setUploadingTeacherFile(false);
    }
  };

  const handleAttachTeacherAnswerUrl = () => {
    if (!adminFlag) return;
    const safeUrl = getSafeAnswerFileHref(teacherAnswerUrlInput);
    if (!safeUrl || teacherAnswerUrlInput.trim().startsWith('data:')) {
      setErrorMsg('Vui lòng nhập đường dẫn hợp lệ (bắt đầu bằng https:// hoặc http://).');
      return;
    }
    const lower = safeUrl.toLowerCase();
    const mime = lower.includes('.docx')
      ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      : lower.includes('.doc')
        ? 'application/msword'
        : 'application/pdf';
    const fileName =
      teacherAnswerNameInput.trim() ||
      (mime.includes('pdf')
        ? `Dap-an-giang-vien-${sourceCode || 'de-thi'}.pdf`
        : `Dap-an-giang-vien-${sourceCode || 'de-thi'}.docx`);

    setTeacherAnswerAsset({
      fileUrl: safeUrl,
      fileName: fileName.slice(0, 200),
      mimeType: mime,
    });
    setTeacherAnswerRemoved(false);
    setTeacherAnswerUrlInput('');
    setTeacherAnswerNameInput('');
    setErrorMsg(null);
    setParseStatusMsg(
      'Đã gắn đường dẫn file đáp án giảng viên (chỉ Admin xem thấy sau khi lưu đề).',
    );
  };

  const handleRemoveTeacherAnswerAsset = () => {
    setTeacherAnswerAsset(null);
    setTeacherAnswerRemoved(true);
  };

  const getQuestionIssues = (q: ExamQuestion): string[] => {
    const issues: string[] = [];
    const hasQImg = getQuestionImages(q).length > 0;
    if (!q.stem.trim() && !hasQImg) issues.push('Thiếu đề bài hoặc ảnh câu hỏi');
    if (q.type === 'mcq') {
      if (!hasQImg && q.options.some((o) => !o.text.trim() && !o.imageUrl)) {
        issues.push('Thiếu nội dung đáp án A/B/C/D');
      }
      if (!q.correctOption) issues.push('Chưa chọn đáp án đúng');
    } else if (q.type === 'true_false') {
      if (q.statements.length !== 4 || (!hasQImg && q.statements.some((s) => !s.text.trim()))) {
        issues.push('Đúng/Sai phải đủ 4 mệnh đề a, b, c, d');
      }
    } else if (q.type === 'short_answer') {
      if (!q.shortAnswer?.trim()) issues.push('Thiếu đáp án trả lời ngắn');
      else if (!isValidShortAnswerFormat(q.shortAnswer)) {
        issues.push('Đáp án ngắn tối đa 4 ký tự số/dấu');
      }
    }
    return issues;
  };

  const filteredQuestions = useMemo(() => {
    if (filterType === 'all') return questions;
    if (filterType === 'issues') return questions.filter((q) => getQuestionIssues(q).length > 0);
    return questions.filter((q) => q.part === filterType);
  }, [questions, filterType]);

  const issueCount = useMemo(
    () => questions.filter((q) => getQuestionIssues(q).length > 0).length,
    [questions],
  );

  const solvedCount = useMemo(
    () =>
      questions.filter((q) =>
        Boolean(q.explanation?.trim() || getExplanationImages(q).length > 0),
      ).length,
    [questions],
  );

  const handleAutoFilterBroken = () => {
    const removed: string[] = [];
    const kept = questions.filter((q) => {
      const hasQImg = getQuestionImages(q).length > 0;
      const broken =
        (!q.stem.trim() && !hasQImg) ||
        (q.type === 'mcq' && !hasQImg && q.options.every((o) => !o.text.trim() && !o.imageUrl));
      if (broken) {
        removed.push(`Tự lọc bỏ câu ${q.order}: thiếu nội dung hợp lệ`);
        return false;
      }
      return true;
    });
    if (removed.length > 0) {
      setFilteredNoise((prev) => [...prev, ...removed]);
      setQuestions(reindexQuestions(kept));
      setParseStatusMsg(`Đã tự động lọc bỏ ${removed.length} câu lỗi / rỗng.`);
    } else {
      setParseStatusMsg('Không có câu rỗng hoặc lỗi cấu trúc nặng để lọc bỏ.');
    }
  };

  const handleAutoTagAllQuestions = () => {
    if (questions.length === 0) return;
    setQuestions((prev) =>
      prev.map((q) => ({
        ...q,
        topic: getEffectiveQuestionTopic({ ...q, topic: '' }, subject),
      })),
    );
    setParseStatusMsg(
      `Đã tự động phân loại & gán nhãn chuyên đề (Hàm số, Oxyz, Tích phân, Xác suất...) cho ${questions.length} câu hỏi.`,
    );
  };

  const handleDeleteSelected = () => {
    if (selectedIds.length === 0) return;
    const kept = questions.filter((q) => !selectedIds.includes(q.id));
    setFilteredNoise((prev) => [
      ...prev,
      `Admin đã xóa thủ công ${selectedIds.length} câu hỏi.`,
    ]);
    setQuestions(reindexQuestions(kept));
    setSelectedIds([]);
  };

  const totalExamPoints = useMemo(
    () =>
      Number(
        questions
          .reduce((sum, q) => {
            const pts =
              q.type === 'essay' || q.part === 'TL'
                ? Number(q.points) > 0
                  ? Number(q.points)
                  : 1.0
                : getThpt2025MaxPoints(q.type);
            return sum + pts;
          }, 0)
          .toFixed(2),
      ),
    [questions],
  );

  const addBlankQuestion = (type: QuestionType) => {
    const part: ExamPart =
      type === 'essay'
        ? 'TL'
        : type === 'true_false'
          ? 'II'
          : type === 'short_answer'
            ? 'III'
            : 'I';
    const newQ: ExamQuestion = {
      id: `q_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      order: questions.length + 1,
      part,
      type,
      stem: '',
      options:
        type === 'mcq'
          ? [
              { key: 'A', text: '' },
              { key: 'B', text: '' },
              { key: 'C', text: '' },
              { key: 'D', text: '' },
            ]
          : [],
      correctOption: type === 'mcq' ? 'A' : '',
      statements:
        type === 'true_false'
          ? [
              { id: 'a', text: '', isTrue: true },
              { id: 'b', text: '', isTrue: true },
              { id: 'c', text: '', isTrue: false },
              { id: 'd', text: '', isTrue: false },
            ]
          : [],
      shortAnswer: '',
      explanation: '',
      points: part === 'II' || part === 'TL' ? 1.0 : part === 'III' ? 0.5 : 0.25,
    };
    setQuestions((prev) => [...prev, newQ]);
    setExpandedExplanationIds((prev) => [...prev, newQ.id]);
  };

  const changeQuestionType = (qId: string, newType: QuestionType) => {
    updateQuestion(qId, (q) => {
      const part: ExamPart =
        newType === 'essay'
          ? 'TL'
          : newType === 'true_false'
            ? 'II'
            : newType === 'short_answer'
              ? 'III'
              : 'I';
      return {
        ...q,
        type: newType,
        part,
        points: part === 'II' || part === 'TL' ? 1.0 : part === 'III' ? 0.5 : 0.25,
        options:
          newType === 'mcq'
            ? q.options.length === 4
              ? q.options
              : [
                  { key: 'A', text: '' },
                  { key: 'B', text: '' },
                  { key: 'C', text: '' },
                  { key: 'D', text: '' },
                ]
            : [],
        correctOption: newType === 'mcq' ? q.correctOption || 'A' : '',
        statements:
          newType === 'true_false'
            ? q.statements.length === 4
              ? q.statements
              : [
                  { id: 'a', text: '', isTrue: true },
                  { id: 'b', text: '', isTrue: true },
                  { id: 'c', text: '', isTrue: false },
                  { id: 'd', text: '', isTrue: false },
                ]
            : [],
        shortAnswer: newType === 'short_answer' ? q.shortAnswer || '' : '',
      };
    });
    if (newType === 'essay') {
      setExpandedExplanationIds((prev) => (prev.includes(qId) ? prev : [...prev, qId]));
    }
  };

  const handleSaveExam = async (saveAsPersonal: boolean) => {
    if (!user) {
      onRequestSignIn();
      return;
    }
    if (!examTitle.trim() || questions.length === 0) {
      setErrorMsg('Đề thi cần có tiêu đề và ít nhất 1 câu hỏi.');
      return;
    }

    setIsSaving(true);
    setErrorMsg(null);
    try {
      const normalizedQs = reindexQuestions(questions).map((q) => ({
        ...q,
        points:
          q.type === 'essay' || q.part === 'TL'
            ? Number(q.points) > 0
              ? Number(q.points)
              : 1.0
            : getThpt2025MaxPoints(q.type),
        topic: q.topic?.trim() || getEffectiveQuestionTopic(q, subject),
      }));
      const counts = buildExamSummaryCounts(normalizedQs);
      const effectiveFormat = examFormat;
      const examMetaPayload = {
        title: examTitle.trim(),
        subject,
        grade,
        sourceCode,
        examFormat: effectiveFormat,
        description:
          description.trim() ||
          `Đề ${subject} (${getExamFormatLabel(effectiveFormat)}) · ${formatExamStructureSummary({
            examFormat: effectiveFormat,
            ...counts,
          })}.`,
        durationMinutes:
          Number(durationMinutes) <= 0 ? 0 : Number(durationMinutes) || 90,
        status: saveAsPersonal ? ('published' as ExamStatus) : status,
        pdfUrl: editingExam?.exam.pdfUrl || '',
        pdfFileName: editingExam?.exam.pdfFileName || '',
        showScoreToStudent,
        ...counts,
      };

      const id = await saveExamWithQuestions({
        user,
        examId: editingExam?.exam.id,
        examMeta: examMetaPayload,
        questions: normalizedQs,
        saveAsPersonal,
      });

      if (adminFlag) {
        const savedExamRef = { id, isPersonal: saveAsPersonal, isSample: false };
        if (teacherAnswerAsset) {
          await saveTeacherAnswerAsset(user, savedExamRef, teacherAnswerAsset);
        } else if (teacherAnswerRemoved && editingExam) {
          await deleteTeacherAnswerAsset(user, savedExamRef).catch(() => undefined);
        }
      }

      const bankIds = normalizedQs
        .map((q) => q.sourceBankId)
        .filter((x): x is string => Boolean(x));
      if (bankIds.length > 0 && adminFlag) {
        await markBankQuestionsUsedInExam(user, bankIds, id).catch(() => undefined);
      }

      let regradeInfo: RegradeResultSummary | undefined;
      if (!saveAsPersonal && adminFlag) {
        regradeInfo = await syncAndRegradeExamAssignmentsAndSubmissions({
          user,
          sourceExamId: id,
          examMeta: examMetaPayload,
          questions: normalizedQs,
          previousQuestions: editingExam?.questions || [],
        });
      }

      onExamSaved(id, saveAsPersonal, regradeInfo);
    } catch (err) {
      setErrorMsg(formatFirestoreUiError(err, 'Lỗi khi lưu đề thi.'));
    } finally {
      setIsSaving(false);
    }
  };

  const handlePreviewExam = () => {
    if (questions.length === 0) {
      setErrorMsg('Cần ít nhất 1 câu hỏi để xem thử trong phòng thi.');
      return;
    }
    const counts = buildExamSummaryCounts(questions);
    const previewExam: Exam = {
      id: `preview_${Date.now()}`,
      title: examTitle.trim() || 'Đề thi xem trước',
      subject,
      grade,
      sourceCode,
      examFormat,
      durationMinutes:
        Number(durationMinutes) <= 0 ? 0 : Number(durationMinutes) || 90,
      status: 'draft',
      showScoreToStudent,
      ...counts,
      authorId: user?.uid || 'preview',
      isSample: true,
    };
    onPreviewInExamRoom(previewExam, reindexQuestions(questions));
  };

  const handleOpenCurrentDraftDetail = () => {
    if (!adminFlag || questions.length === 0) return;
    const normalizedQs = reindexQuestions(questions);
    const counts = buildExamSummaryCounts(normalizedQs);
    const targetExam: Exam = editingExam
      ? {
          ...editingExam.exam,
          title: examTitle.trim() || editingExam.exam.title,
          subject,
          grade,
          sourceCode,
          examFormat,
          durationMinutes:
            Number(durationMinutes) <= 0 ? 0 : Number(durationMinutes) || 90,
          status,
          showScoreToStudent,
          ...counts,
        }
      : {
          id: `draft_preview_${Date.now()}`,
          title: examTitle.trim() || 'Đề thi đang soạn',
          subject,
          grade,
          sourceCode,
          examFormat,
          durationMinutes:
            Number(durationMinutes) <= 0 ? 0 : Number(durationMinutes) || 90,
          status,
          showScoreToStudent,
          ...counts,
          authorId: user?.uid || 'admin',
          isSample: true,
        };
    setDetailModalExam({ exam: targetExam, questions: normalizedQs });
  };

  const jumpToQuestion = (qId: string) => {
    const el = document.getElementById(`studio-question-${qId}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  const formatCorrectAnswerLabel = (q: ExamQuestion): string => {
    if (q.type === 'mcq') return q.correctOption ? `Đáp án ${q.correctOption}` : 'Chưa chọn';
    if (q.type === 'true_false') {
      return q.statements.map((s) => `${s.id}:${s.isTrue ? 'Đ' : 'S'}`).join(' · ');
    }
    if (q.type === 'essay') {
      return q.explanation?.trim() || getExplanationImages(q).length > 0
        ? `Tự luận (${q.points}đ) · Đã có HD`
        : `Tự luận (${q.points}đ)`;
    }
    return q.shortAnswer?.trim() ? q.shortAnswer : 'Chưa nhập';
  };

  return (
    <div className="space-y-8">
      {/* Editing Existing Exam Banner */}
      {editingExam && (
        <div className="bg-blue-50/70 border border-blue-200 rounded-xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs sm:text-sm text-blue-950">
            <span className="font-semibold">Đang chỉnh sửa đề thi:</span>{' '}
            <span>{editingExam.exam.title}</span>
          </div>
          {onClearEditingExam && (
            <button
              type="button"
              onClick={() => {
                onClearEditingExam();
                setQuestions([]);
                setExpandedExplanationIds([]);
                setShowScoreToStudent(true);
                setTeacherAnswerAsset(null);
                setTeacherAnswerRemoved(false);
                setTeacherAnswerUrlInput('');
                setTeacherAnswerNameInput('');
                setExamTitle('Đề thi thử THPT Quốc Gia 2026 — Đề mới');
                setParseStatusMsg(null);
              }}
              className="px-3.5 py-1.5 rounded-lg bg-white border border-blue-200 text-xs font-semibold text-blue-800 hover:bg-blue-100 transition-colors whitespace-nowrap shrink-0"
            >
              Chuyển sang tạo đề mới
            </button>
          )}
        </div>
      )}

      {/* SECTION 1: Exam Metadata & LaTeX Source Input */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 sm:p-7 space-y-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-5 border-b border-slate-100">
          <div className="space-y-1">
            <div className="text-xs font-medium text-blue-700">
              {adminFlag
                ? 'Quản trị đề thi · Tạo đề & gửi lời giải LaTeX'
                : 'Kho đề cá nhân · Soạn đề thi bằng LaTeX'}
            </div>
            <h2 className="text-2xl font-display font-bold text-slate-900 text-balance">
              Soạn đề thi Toán bằng LaTeX
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {questions.length > 0 && (
              <>
                {adminFlag && (
                  <button
                    type="button"
                    onClick={handleOpenCurrentDraftDetail}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-blue-200 bg-blue-50/70 text-xs font-semibold text-blue-800 hover:bg-blue-100 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    Xem đề &amp; thông tin
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setPdfModalConfig({ open: true, includeAnswers: false })}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                >
                  <Printer className="w-3.5 h-3.5 text-blue-700" />
                  Xuất PDF đề
                </button>
                <button
                  type="button"
                  onClick={handlePreviewExam}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                >
                  <Play className="w-3.5 h-3.5 text-blue-700" />
                  Thi thử
                </button>
              </>
            )}
          </div>
        </div>

        {/* Clean Metadata Strip */}
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
            <div className="md:col-span-5 space-y-1.5">
              <label className="text-xs font-semibold text-slate-600">Tên đề thi</label>
              <input
                type="text"
                value={examTitle}
                onChange={(e) => setExamTitle(e.target.value)}
                className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <div className="md:col-span-2 space-y-1.5">
              <label className="text-xs font-semibold text-slate-600">Môn học</label>
              <select
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {SUBJECT_OPTIONS.map((sub) => (
                  <option key={sub} value={sub}>
                    {sub}
                  </option>
                ))}
              </select>
            </div>
            <div className="md:col-span-2 space-y-1.5">
              <label className="text-xs font-semibold text-slate-600">Khối / Kỳ thi</label>
              <select
                value={grade}
                onChange={(e) => setGrade(e.target.value as ExamGrade)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="THPTQG">Thi thử THPT QG</option>
                <option value="12">Lớp 12</option>
                <option value="11">Lớp 11</option>
                <option value="10">Lớp 10</option>
              </select>
            </div>
            <div className="md:col-span-1 space-y-1.5">
              <div className="flex items-center justify-between gap-1">
                <label className="text-xs font-semibold text-slate-600">Thời gian</label>
              </div>
              {durationMinutes <= 0 ? (
                <div className="w-full px-2.5 py-2 rounded-lg border border-blue-200 bg-blue-50 text-xs font-semibold text-blue-800 text-center">
                  ∞ Không giới hạn
                </div>
              ) : (
                <input
                  type="number"
                  min={5}
                  max={240}
                  value={durationMinutes}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    setDurationMinutes(val);
                    if (val > 0) setLastFiniteDuration(val);
                  }}
                  placeholder="Phút"
                  className="w-full px-2.5 py-2 rounded-lg border border-slate-300 text-sm font-mono-code tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              )}
              <label className="inline-flex items-center gap-1.5 cursor-pointer select-none text-[11px] text-slate-600 hover:text-slate-900">
                <input
                  type="checkbox"
                  checked={durationMinutes <= 0}
                  onChange={(e) => {
                    if (e.target.checked) {
                      if (durationMinutes > 0) setLastFiniteDuration(durationMinutes);
                      setDurationMinutes(0);
                    } else {
                      setDurationMinutes(lastFiniteDuration > 0 ? lastFiniteDuration : 90);
                    }
                  }}
                  className="w-3.5 h-3.5 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                />
                <span>Vô hạn</span>
              </label>
            </div>
            <div className="md:col-span-2 space-y-1.5">
              <label className="text-xs font-semibold text-slate-600">Mã đề</label>
              <input
                type="text"
                value={sourceCode}
                onChange={(e) => setSourceCode(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          {/* Exam Structure / Format Info */}
          <div className="space-y-2 pt-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-semibold text-slate-700">
                Cấu trúc / Form đề thi
              </label>
              <span className="text-xs text-slate-500">
                Áp dụng khi tách câu từ LaTeX, chấm điểm và xuất PDF
              </span>
            </div>
            {EXAM_FORMAT_OPTIONS.map((opt) => (
              <div
                key={opt.id}
                className="p-3.5 rounded-xl border border-blue-600 bg-blue-50/70 flex items-start justify-between gap-3"
              >
                <div>
                  <div className="text-xs sm:text-sm font-display font-bold text-blue-900">
                    {opt.label}
                  </div>
                  <p className="text-[11px] sm:text-xs text-slate-600 leading-snug mt-1">
                    {opt.description}
                  </p>
                </div>
                <CheckCircle2 className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
              </div>
            ))}
          </div>

          <label className="inline-flex items-center gap-2.5 cursor-pointer select-none text-xs text-slate-700 pt-1">
            <input
              type="checkbox"
              checked={showScoreToStudent}
              onChange={(e) => setShowScoreToStudent(e.target.checked)}
              className="w-4 h-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
            />
            <span className="font-medium text-slate-800">
              Cho phép học sinh xem điểm, đáp án đúng/sai và lời giải LaTeX ngay sau khi nộp bài
            </span>
          </label>

          {/* Admin-Only Teacher Answer Key Upload (PDF / Word) */}
          {adminFlag && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Lock className="w-4 h-4 text-amber-700 shrink-0" />
                  <div>
                    <div className="text-xs sm:text-sm font-display font-bold text-slate-900">
                      File đáp án cho Giảng viên (PDF / Word — nếu có)
                    </div>
                    <p className="text-[11px] text-amber-900">
                      Chỉ tài khoản Admin mới được phép xem và tải file này; học sinh hoàn toàn không thấy.
                    </p>
                  </div>
                </div>
                {loadingTeacherFile && (
                  <span className="text-[11px] text-slate-500">Đang tải file hiện có...</span>
                )}
              </div>

              {teacherAnswerAsset && getSafeAnswerFileHref(teacherAnswerAsset.fileUrl) ? (
                <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-lg border border-emerald-200 bg-white">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <FileText className="w-4 h-4 text-emerald-700 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900 truncate">
                        {teacherAnswerAsset.fileName}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {teacherAnswerAsset.mimeType.includes('pdf')
                          ? 'File PDF đáp án giảng viên'
                          : 'File Word đáp án giảng viên (.doc/.docx)'}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <a
                      href={getSafeAnswerFileHref(teacherAnswerAsset.fileUrl)!}
                      download={teacherAnswerAsset.fileName}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-blue-200 bg-blue-50 text-xs font-semibold text-blue-800 hover:bg-blue-100"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Tải xem
                    </a>
                    <button
                      type="button"
                      onClick={handleRemoveTeacherAnswerAsset}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-red-200 bg-white text-xs font-semibold text-red-700 hover:bg-red-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Gỡ file
                    </button>
                  </div>
                </div>
              ) : null}

              <div className="flex flex-col lg:flex-row lg:items-center gap-2.5">
                <label className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer transition-colors whitespace-nowrap shrink-0">
                  <Upload className="w-3.5 h-3.5 text-blue-700" />
                  <span>
                    {uploadingTeacherFile
                      ? 'Đang tải file...'
                      : teacherAnswerAsset
                        ? 'Thay file PDF / Word'
                        : 'Tải lên file PDF / Word (.pdf, .doc, .docx)'}
                  </span>
                  <input
                    type="file"
                    accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                    disabled={uploadingTeacherFile}
                    onChange={handleUploadTeacherAnswerFile}
                    className="hidden"
                  />
                </label>

                <span className="text-[11px] text-slate-500 hidden lg:inline">hoặc</span>

                <div className="flex-1 flex flex-col sm:flex-row gap-2">
                  <input
                    type="url"
                    value={teacherAnswerUrlInput}
                    onChange={(e) => setTeacherAnswerUrlInput(e.target.value)}
                    placeholder="Dán link Google Drive / file PDF hoặc Word (tùy chọn)..."
                    className="flex-1 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  <input
                    type="text"
                    value={teacherAnswerNameInput}
                    onChange={(e) => setTeacherAnswerNameInput(e.target.value)}
                    placeholder="Tên hiển thị"
                    className="sm:w-36 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  <button
                    type="button"
                    disabled={!teacherAnswerUrlInput.trim()}
                    onClick={handleAttachTeacherAnswerUrl}
                    className="inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap shrink-0"
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    Gắn link
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Hairline Divider + Pure LaTeX Input */}
        <div className="pt-5 border-t border-slate-100 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="text-xs font-semibold text-slate-700">
              Mã nguồn đề thi Form Tổng hợp LaTeX (\\begin&#123;ex&#125; \\choice / \\choiceTF / \\shortans &amp; \\begin&#123;bt&#125; tự luận)
            </label>
            <span className="text-xs text-slate-500">
              Có thể ghi sẵn đáp án (<span className="font-mono-code">\True</span>, <span className="font-mono-code">\shortans&#123;...&#125;</span>, <span className="font-mono-code">Đáp án:...</span>) &amp; lời giải (<span className="font-mono-code">\loigiai&#123;...&#125;</span>, <span className="font-mono-code">Lời giải:...</span>) ngay trong mã; phần bên dưới là tùy chọn.
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => wrapLatexSelection('textbf')}
                title="Bôi đậm chữ đang chọn (\\textbf{...})"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-800 hover:bg-slate-100 hover:border-slate-400 transition-colors"
              >
                <Bold className="w-3.5 h-3.5" />
                Đậm
              </button>
              <button
                type="button"
                onClick={() => wrapLatexSelection('textit')}
                title="In nghiêng chữ đang chọn (\\textit{...})"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium italic text-slate-800 hover:bg-slate-100 hover:border-slate-400 transition-colors"
              >
                <Italic className="w-3.5 h-3.5" />
                Nghiêng
              </button>
              <button
                type="button"
                onClick={() => wrapLatexSelection('underline')}
                title="Gạch chân chữ đang chọn (\\underline{...}) — bôi đen 1 hoặc nhiều ký tự"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium underline underline-offset-2 text-slate-800 hover:bg-slate-100 hover:border-slate-400 transition-colors"
              >
                <Underline className="w-3.5 h-3.5" />
                Gạch chân
              </button>
              <button
                type="button"
                onClick={() => insertLatexSnippet('_______')}
                title="Chèn chỗ trống điền từ (_______)"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-800 hover:bg-slate-100 hover:border-slate-400 transition-colors"
              >
                <span className="inline-block w-4 border-b-[1.5px] border-slate-800 translate-y-0.5" />
                Chỗ trống
              </button>
            </div>
            <span className="text-[11px] text-slate-500">
              Hỗ trợ <span className="font-mono-code">\textbf&#123;&#125;</span>, <span className="font-mono-code">\textit&#123;&#125;</span>, <span className="font-mono-code">\underline&#123;&#125;</span> và chỗ trống <span className="font-mono-code">_______</span>, <span className="font-mono-code">\_\_\_\_</span>, <span className="font-mono-code">\underline&#123;\hspace&#123;...&#125;&#125;</span>, <span className="font-mono-code">\rule&#123;...&#125;</span>.
            </span>
          </div>

          <textarea
            ref={latexTextareaRef}
            value={rawLatex}
            onChange={(e) => setRawLatex(e.target.value)}
            rows={10}
            placeholder="Dán mã LaTeX đề thi vào đây (hỗ trợ đoạn hướng dẫn \textbf{\textit{...}}, gạch chân từng chữ \underline{...}, Trắc nghiệm ABCD, Đúng/Sai, Trả lời ngắn và Tự luận \begin{bt}...\end{bt})..."
            className="w-full rounded-xl border border-slate-300 bg-slate-50/50 focus:bg-white p-4 font-mono-code text-xs sm:text-sm text-slate-800 leading-relaxed focus:outline-none focus:ring-2 focus:ring-blue-600 transition-colors"
          />

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={handleCreateFromLatex}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-blue-700 text-white text-xs sm:text-sm font-semibold hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0"
              >
                <Code2 className="w-4 h-4" />
                Tạo câu hỏi từ mã LaTeX
              </button>

              <button
                type="button"
                onClick={() => setRawLatex(SAMPLE_COMBINED_LATEX)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg border border-blue-200 bg-blue-50 text-xs sm:text-sm font-semibold text-blue-800 hover:bg-blue-100 transition-colors whitespace-nowrap shrink-0"
              >
                <Code2 className="w-4 h-4" />
                Nạp mẫu LaTeX (Form Tổng hợp)
              </button>

              {rawLatex.trim() && (
                <button
                  type="button"
                  onClick={() => setRawLatex('')}
                  className="px-3 py-2 rounded-lg text-xs font-medium text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors"
                >
                  Xóa khung mã
                </button>
              )}
            </div>

            {questions.length > 0 && (
              <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={appendOnParse}
                  onChange={(e) => setAppendOnParse(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                />
                <span>Thêm nối tiếp vào danh sách câu hỏi hiện tại</span>
              </label>
            )}
          </div>
        </div>

        {/* Clean Status & Error Feedback */}
        {errorMsg && (
          <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 flex items-start gap-2 overflow-hidden">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span className="min-w-0 flex-1 break-words leading-relaxed">{errorMsg}</span>
          </div>
        )}

        {parseStatusMsg && (
          <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" />
              <span>{parseStatusMsg}</span>
            </div>
            {filteredNoise.length > 0 && (
              <button
                type="button"
                onClick={() => setShowNoiseLog((v) => !v)}
                className="font-semibold underline hover:text-emerald-950"
              >
                {showNoiseLog
                  ? 'Ẩn danh sách đã lọc'
                  : `Xem ${filteredNoise.length} mục đã lọc`}
              </button>
            )}
          </div>
        )}

        {showNoiseLog && filteredNoise.length > 0 && (
          <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-2">
            <div className="text-xs font-semibold text-slate-700">
              Các phần khai báo LaTeX thừa đã được hệ thống tự động lọc:
            </div>
            <ul className="text-xs text-slate-600 space-y-1 max-h-36 overflow-y-auto list-disc pl-5">
              {filteredNoise.map((item, idx) => (
                <li key={idx}>{item}</li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* SECTION 2: Question Workbench & Per-Question LaTeX Solutions */}
      <section
        id="studio-workbench-section"
        className="bg-white border border-slate-200 rounded-xl p-6 sm:p-7 space-y-6"
      >
        {/* Workbench Top Row: Primary View Switch + Quick Importers */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-slate-100">
          <div className="flex flex-wrap items-center gap-3">
            {/* Primary 2-mode switcher */}
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setWorkbenchTab('questions')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  workbenchTab === 'questions'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <ListChecks className="w-3.5 h-3.5 text-blue-700" />
                Biên tập đề &amp; đáp án ({questions.length})
              </button>
              <button
                type="button"
                onClick={() => setWorkbenchTab('solutions')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  workbenchTab === 'solutions'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <BookOpen className="w-3.5 h-3.5 text-blue-700" />
                Gửi lời giải LaTeX từng câu ({solvedCount}/{questions.length})
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setShowShuffleDrawer((v) => !v);
                setShowAnswerKeyDrawer(false);
                setShowBulkSolutionDrawer(false);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                showShuffleDrawer
                  ? 'border-blue-600 bg-blue-700 text-white'
                  : 'border-blue-200 bg-blue-50/70 text-blue-800 hover:bg-blue-100'
              }`}
            >
              <Shuffle className="w-3.5 h-3.5" />
              Trộn câu
            </button>

            <button
              type="button"
              onClick={() => {
                setShowAnswerKeyDrawer((v) => !v);
                setShowBulkSolutionDrawer(false);
                setShowShuffleDrawer(false);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                showAnswerKeyDrawer
                  ? 'border-blue-300 bg-blue-50 text-blue-800'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <KeyRound className="w-3.5 h-3.5 text-blue-700" />
              Nạp bảng đáp án (tùy chọn)
            </button>

            <button
              type="button"
              onClick={() => {
                setShowBulkSolutionDrawer((v) => !v);
                setShowAnswerKeyDrawer(false);
                setShowShuffleDrawer(false);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                showBulkSolutionDrawer
                  ? 'border-blue-300 bg-blue-50 text-blue-800'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5 text-blue-700" />
              Dán hàng loạt lời giải (tùy chọn)
            </button>

            <button
              type="button"
              onClick={() => addBlankQuestion('mcq')}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              ABCD
            </button>
            <button
              type="button"
              onClick={() => addBlankQuestion('true_false')}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Đúng/Sai
            </button>
            <button
              type="button"
              onClick={() => addBlankQuestion('short_answer')}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Trả lời ngắn
            </button>
            <button
              type="button"
              onClick={() => addBlankQuestion('essay')}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-blue-200 bg-blue-50/70 text-xs font-semibold text-blue-800 hover:bg-blue-100 whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Tự luận
            </button>
          </div>
        </div>

        {/* Collapsible: Question Shuffle Mode Drawer */}
        {showShuffleDrawer && (
          <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-4 space-y-3.5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-display font-bold text-slate-900 flex items-center gap-1.5">
                  <Shuffle className="w-4 h-4 text-blue-700" />
                  Chế độ trộn các câu đã tạo ({questions.length} câu)
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  Xáo ngẫu nhiên thứ tự câu hỏi và tự động đánh số lại từ Câu 1 → Câu {questions.length || 'N'}. Lời giải và ảnh đính kèm đi theo từng câu.
                </p>
              </div>
              {editingExam && (
                <button
                  type="button"
                  onClick={handleForkAsNewShuffledExam}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-blue-300 bg-white text-xs font-semibold text-blue-800 hover:bg-blue-50 whitespace-nowrap shrink-0"
                  title="Giữ nguyên đề gốc và tách danh sách câu đã trộn thành một mã đề mới"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Tách thành mã đề mới (giữ đề gốc)
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <div className="bg-white rounded-lg border border-slate-200 p-3 space-y-2">
                <div className="font-semibold text-slate-800">Phạm vi trộn thứ tự câu</div>
                <label className="flex items-start gap-2 cursor-pointer select-none text-slate-700">
                  <input
                    type="radio"
                    name="shuffle-scope"
                    checked={shuffleWithinParts}
                    onChange={() => setShuffleWithinParts(true)}
                    className="mt-0.5 text-blue-700 focus:ring-blue-600"
                  />
                  <span>
                    <strong>Trộn trong từng phần (Khuyên dùng)</strong> — Giữ nguyên thứ tự Phần I → Phần II → Phần III → Tự luận, chỉ xáo câu bên trong mỗi phần.
                  </span>
                </label>
                <label className="flex items-start gap-2 cursor-pointer select-none text-slate-700">
                  <input
                    type="radio"
                    name="shuffle-scope"
                    checked={!shuffleWithinParts}
                    onChange={() => setShuffleWithinParts(false)}
                    className="mt-0.5 text-blue-700 focus:ring-blue-600"
                  />
                  <span>
                    <strong>Trộn tự do toàn bộ câu</strong> — Xáo ngẫu nhiên tất cả câu hỏi không phân biệt phần.
                  </span>
                </label>
              </div>

              <div className="bg-white rounded-lg border border-slate-200 p-3 space-y-2">
                <div className="font-semibold text-slate-800">Tùy chọn đảo phương án</div>
                <label className="flex items-start gap-2 cursor-pointer select-none text-slate-700">
                  <input
                    type="checkbox"
                    checked={shuffleMcqOptions}
                    onChange={(e) => setShuffleMcqOptions(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                  />
                  <span>
                    <strong>Trộn cả đáp án A, B, C, D</strong> — Đảo thứ tự 4 lựa chọn trắc nghiệm và tự động cập nhật lại đáp án đúng.
                  </span>
                </label>
                <label className="flex items-start gap-2 cursor-pointer select-none text-slate-700">
                  <input
                    type="checkbox"
                    checked={shuffleTfStatements}
                    onChange={(e) => setShuffleTfStatements(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                  />
                  <span>
                    <strong>Trộn 4 ý a, b, c, d (Đúng/Sai)</strong> — Đảo thứ tự 4 mệnh đề Đúng/Sai trong từng câu.
                  </span>
                </label>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={questions.length === 0}
                  onClick={handleShuffleQuestions}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 text-white text-xs font-semibold hover:bg-blue-800 disabled:opacity-40 whitespace-nowrap shrink-0"
                >
                  <Shuffle className="w-3.5 h-3.5" />
                  Thực hiện trộn câu ngay
                </button>
                {preShuffleSnapshot && (
                  <button
                    type="button"
                    onClick={handleUndoShuffle}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Hoàn tác lần trộn vừa rồi
                  </button>
                )}
              </div>

              {shuffleStatus && (
                <div className="text-xs font-medium text-emerald-700 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>{shuffleStatus}</span>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Collapsible: Quick Answer Key Drawer */}
        {showAnswerKeyDrawer && (
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-display font-bold text-slate-900">
                  Nạp bảng đáp án nhanh (Tùy chọn)
                </h3>
                <p className="text-xs text-slate-500">
                  Chỉ cần dùng nếu trong mã LaTeX ở trên chưa ghi sẵn đáp án (<span className="font-mono-code">\True</span> / <span className="font-mono-code">\shortans</span>). Hỗ trợ dán bảng đáp án từ Word/Excel (<span className="font-mono-code">1.A 2.B · 1A 2B · ABCDABCD</span>), Đúng/Sai (<span className="font-mono-code">1. Đ-S-Đ-Đ</span>) và Trả lời ngắn (<span className="font-mono-code">1. -1,5</span>).
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={answerNumberingMode}
                  onChange={(e) =>
                    setAnswerNumberingMode(
                      e.target.value as 'smart' | 'per_part' | 'continuous',
                    )
                  }
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700"
                >
                  <option value="smart">Khớp thông minh</option>
                  <option value="per_part">Đánh số theo từng Phần (I, II, III)</option>
                  <option value="continuous">Đánh số liên tục (Câu 1 → N)</option>
                </select>
                <button
                  type="button"
                  onClick={() =>
                    setAnswerKeyText(
                      `PHẦN I\n1.A 2.B 3.C 4.D\nPHẦN II\n1. Đ-S-Đ-Đ\n2. Đ S Đ S\nPHẦN III\n1. 12\n2. -1,5`,
                    )
                  }
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-100"
                >
                  Nạp mẫu đáp án
                </button>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-3 items-stretch">
              <textarea
                value={answerKeyText}
                onChange={(e) => setAnswerKeyText(e.target.value)}
                rows={4}
                placeholder={`Dán toàn bộ bảng đáp án vào đây (hỗ trợ cả copy từ Word/Excel/PDF):\nPHẦN I: 1.A 2.B 3.C hoặc A B C D...\nPHẦN II: 1. Đ-S-Đ-Đ hoặc 1 | Đ | S | Đ | Đ\nPHẦN III: 1. 12  2. -1,5`}
                className="flex-1 rounded-lg border border-slate-300 bg-white p-3 text-xs sm:text-sm font-mono-code text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              <button
                type="button"
                disabled={!answerKeyText.trim()}
                onClick={handleApplyAnswerKeyLocal}
                className="px-4 py-2 rounded-lg bg-blue-700 text-white text-xs font-semibold hover:bg-blue-800 disabled:opacity-40 whitespace-nowrap shrink-0"
              >
                Áp dụng đáp án
              </button>
            </div>

            {answerKeyStatus && (
              <div className="text-xs font-medium text-emerald-700 flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>{answerKeyStatus}</span>
              </div>
            )}
          </div>
        )}

        {/* Collapsible: Bulk LaTeX Solutions Drawer */}
        {showBulkSolutionDrawer && (
          <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-display font-bold text-slate-900">
                  Dán hàng loạt lời giải LaTeX (Tùy chọn)
                </h3>
                <p className="text-xs text-slate-600">
                  Chỉ cần dùng nếu bạn chưa đặt <span className="font-mono-code">\loigiai&#123;...&#125;</span> hoặc <span className="font-mono-code">Lời giải:...</span> trực tiếp trong mã tạo đề ở trên. Hỗ trợ <span className="font-mono-code">Câu 1: ... Câu 2: ...</span> hoặc các khối <span className="font-mono-code">\loigiai&#123;...&#125;</span>.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBulkSolutionsText(SAMPLE_BULK_SOLUTIONS_TEXT)}
                className="px-2.5 py-1.5 rounded-lg border border-blue-200 bg-white text-xs font-medium text-blue-800 hover:bg-blue-50"
              >
                Nạp mẫu lời giải
              </button>
            </div>

            <textarea
              value={bulkSolutionsText}
              onChange={(e) => setBulkSolutionsText(e.target.value)}
              rows={5}
              placeholder={`Câu 1: Ta có $y' = 3x^2 - 3 = 0 \\Leftrightarrow x = \\pm 1$...\nCâu 2: Áp dụng công thức tích phân...`}
              className="w-full rounded-lg border border-slate-300 bg-white p-3 text-xs sm:text-sm font-mono-code text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />

            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                disabled={!bulkSolutionsText.trim()}
                onClick={handleApplyBulkSolutions}
                className="px-4 py-2 rounded-lg bg-blue-700 text-white text-xs font-semibold hover:bg-blue-800 disabled:opacity-40 whitespace-nowrap shrink-0"
              >
                Áp dụng lời giải vào từng câu
              </button>
              {bulkSolutionsStatus && (
                <div className="text-xs font-medium text-emerald-700 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>{bulkSolutionsStatus}</span>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Filter Bar + Quick Jump Strip */}
        {questions.length > 0 && (
          <div className="space-y-3">
            {/* Score Summary & Format Conversion Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs">
              <div className="flex flex-wrap items-center gap-2 text-slate-700 tabular-nums">
                <span className="font-semibold text-slate-900">
                  {getExamFormatLabel(examFormat)}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Tổng điểm hiện tại:{' '}
                  <strong className="font-mono-code text-blue-700">{totalExamPoints}đ</strong>
                </span>
              </div>
              <div className="text-[11px] text-slate-600">
                Thang điểm: <strong>TN 0,25đ</strong> · <strong>TL ngắn 0,5đ</strong> ·{' '}
                <strong>Đúng/Sai 1đ</strong> (sai 1 ý -0,5 · sai 2 ý -0,75 · sai 3 ý -0,9 · sai 4 ý 0đ)
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto max-w-full">
                {(
                  [
                    { id: 'all', label: `Tất cả (${questions.length})`, show: true },
                    {
                      id: 'I',
                      label: `Trắc nghiệm ABCD (${questions.filter((q) => q.part === 'I').length})`,
                      show: true,
                    },
                    {
                      id: 'II',
                      label: `Đúng/Sai (${questions.filter((q) => q.part === 'II').length})`,
                      show: true,
                    },
                    {
                      id: 'III',
                      label: `Trả lời ngắn (${questions.filter((q) => q.part === 'III').length})`,
                      show: true,
                    },
                    {
                      id: 'TL',
                      label: `Tự luận (${questions.filter((q) => q.part === 'TL' || q.type === 'essay').length})`,
                      show: true,
                    },
                    { id: 'issues', label: `Cần rà soát (${issueCount})`, show: true },
                  ] as const
                )
                  .filter((tab) => tab.show)
                  .map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setFilterType(tab.id)}
                      className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        filterType === tab.id
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {workbenchTab === 'questions' && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        const allPreview = questions.every((q) => previewMathIds.includes(q.id));
                        setPreviewMathIds(allPreview ? [] : questions.map((q) => q.id));
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      {questions.every((q) => previewMathIds.includes(q.id))
                        ? 'Sửa mã tất cả câu'
                        : 'Xem công thức tất cả'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const allOpen = questions.every((q) =>
                          expandedExplanationIds.includes(q.id),
                        );
                        setExpandedExplanationIds(allOpen ? [] : questions.map((q) => q.id));
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                    >
                      <BookOpen className="w-3.5 h-3.5 text-blue-700" />
                      {questions.every((q) => expandedExplanationIds.includes(q.id))
                        ? 'Thu gọn ô lời giải'
                        : 'Mở tất cả ô lời giải'}
                    </button>
                    <button
                      type="button"
                      onClick={handleAutoTagAllQuestions}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                    >
                      <Tag className="w-3.5 h-3.5 text-blue-700" />
                      Gán nhãn tự động
                    </button>
                    <button
                      type="button"
                      onClick={handleAutoFilterBroken}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                    >
                      <Filter className="w-3.5 h-3.5" />
                      Lọc câu rỗng
                    </button>
                  </>
                )}

                {selectedIds.length > 0 && workbenchTab === 'questions' && (
                  <button
                    type="button"
                    onClick={handleDeleteSelected}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-700 whitespace-nowrap shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Xóa {selectedIds.length} câu
                  </button>
                )}
              </div>
            </div>

            {/* Quick Question Number + Answer Key Navigator Bar */}
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              <span className="text-xs font-medium text-slate-500 mr-1">
                Điều hướng &amp; đáp án:
              </span>
              {filteredQuestions.map((q) => {
                const hasSol = Boolean(
                  q.explanation?.trim() || getExplanationImages(q).length > 0,
                );
                const hasIssue = getQuestionIssues(q).length > 0;
                const compactAns = formatCompactAnswerKey(q, true);
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => jumpToQuestion(q.id)}
                    title={`Câu ${q.order} · Đáp án: ${formatCompactAnswerKey(q)}${hasSol ? ' · Đã có lời giải LaTeX' : ''}`}
                    className={`min-w-[44px] px-2 py-1 rounded-lg text-[11px] font-mono-code font-semibold tabular-nums border transition-colors flex flex-col items-center justify-center leading-tight ${
                      hasIssue
                        ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
                        : hasSol
                          ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                          : 'border-slate-200 bg-white text-slate-700 hover:border-blue-400 hover:text-blue-700'
                    }`}
                  >
                    <span className="text-[10px] opacity-70">{q.order}</span>
                    <span className="font-bold">{compactAns}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* EMPTY STATE */}
        {filteredQuestions.length === 0 ? (
          <div className="border border-dashed border-slate-300 rounded-xl p-12 text-center space-y-3">
            <Layers className="w-8 h-8 text-slate-400 mx-auto" />
            <div className="text-sm font-semibold text-slate-800">
              Chưa có câu hỏi nào trong trình biên tập
            </div>
            <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
              Dán mã LaTeX vào khung ở phần trên rồi bấm <strong>Tạo câu hỏi từ mã LaTeX</strong>, hoặc bấm <strong>Nạp mẫu LaTeX</strong> ngay dưới khung mã để bắt đầu.
            </p>
          </div>
        ) : workbenchTab === 'solutions' ? (
          /* TAB 2: DEDICATED PER-QUESTION LATEX SOLUTIONS WORKSPACE */
          <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden">
            {filteredQuestions.map((q) => (
              <div
                key={q.id}
                id={`studio-question-${q.id}`}
                className="p-5 sm:p-6 bg-white grid grid-cols-1 lg:grid-cols-12 gap-6 items-start"
              >
                {/* Left: Question Context & Answer Key Summary */}
                <div className="lg:col-span-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className="font-display font-bold text-sm text-slate-900 tabular-nums">
                        Câu {q.order}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-semibold text-blue-700">
                        {getEffectiveQuestionTopic(q, subject)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {q.type === 'mcq'
                          ? 'Trắc nghiệm ABCD'
                          : q.type === 'true_false'
                            ? 'Đúng / Sai'
                            : q.type === 'essay'
                              ? 'Tự luận'
                              : 'Trả lời ngắn'}
                      </span>
                    </div>
                    <span className="text-xs font-semibold text-emerald-700">
                      {formatCorrectAnswerLabel(q)}
                    </span>
                  </div>

                  <div className="text-sm text-slate-800 leading-relaxed bg-slate-50/70 rounded-lg p-3.5 border border-slate-200/80 space-y-3">
                    {q.stem.trim() ? (
                      <MathText text={q.stem} />
                    ) : (
                      <span className="text-slate-400 italic">Chưa nhập nội dung đề bài</span>
                    )}
                  </div>

                  <PasteImageField
                    label="Ảnh câu hỏi (nếu có)"
                    values={getQuestionImages(q)}
                    compact
                    onError={(msg) => setErrorMsg(msg)}
                    onChangeMany={(urls) =>
                      updateQuestion(q.id, (cur) => ({
                        ...cur,
                        imageUrl: urls[0] || '',
                        imageUrls: urls,
                      }))
                    }
                  />
                </div>

                {/* Right: Per-Question LaTeX Solution Input + Paste Image + Live KaTeX Preview */}
                <div className="lg:col-span-7 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-semibold text-slate-800">
                      Lời giải toán theo form LaTeX — Câu {q.order}
                    </label>
                    {(q.explanation?.trim() || getExplanationImages(q).length > 0) && (
                      <button
                        type="button"
                        onClick={() =>
                          updateQuestion(q.id, (cur) => ({
                            ...cur,
                            explanation: '',
                            explanationImageUrl: '',
                            explanationImageUrls: [],
                          }))
                        }
                        className="text-xs font-medium text-slate-500 hover:text-red-600"
                      >
                        Xóa lời giải
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1">
                    {LATEX_QUICK_SNIPPETS.map((item) => (
                      <button
                        key={item.label}
                        type="button"
                        onClick={() => appendLatexSnippetToExplanation(q.id, item.snippet)}
                        className="px-2 py-1 rounded border border-slate-200 bg-white text-[11px] font-mono-code text-slate-700 hover:border-blue-400 hover:text-blue-700 transition-colors"
                        title={`Chèn nhanh ${item.snippet}`}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>

                  <textarea
                    value={q.explanation || ''}
                    onChange={(e) =>
                      updateQuestion(q.id, (cur) => ({
                        ...cur,
                        explanation: e.target.value,
                      }))
                    }
                    onPaste={(e) => {
                      const files = extractPastedImageFiles(e);
                      if (files.length > 0) {
                        e.preventDefault();
                        e.stopPropagation();
                        void handleAttachExplanationImages(q.id, files);
                      }
                    }}
                    rows={4}
                    placeholder={`Nhập lời giải LaTeX cho Câu ${q.order} hoặc nhấn Ctrl+V để dán nhiều ảnh lời giải...`}
                    className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white font-mono-code text-xs sm:text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />

                  <PasteImageField
                    label="Ảnh đáp án / lời giải chi tiết (nếu có)"
                    values={getExplanationImages(q)}
                    compact
                    onError={(msg) => setErrorMsg(msg)}
                    onChangeMany={(urls) =>
                      updateQuestion(q.id, (cur) => ({
                        ...cur,
                        explanationImageUrl: urls[0] || '',
                        explanationImageUrls: urls,
                      }))
                    }
                  />

                  <div className="p-3.5 rounded-lg bg-slate-50/70 border border-slate-200 text-xs sm:text-sm text-slate-900 min-h-[68px] space-y-2">
                    <div className="text-[11px] font-medium text-slate-500">
                      Xem trước hiển thị toán học:
                    </div>
                    {q.explanation?.trim() ? (
                      <MathText text={q.explanation} />
                    ) : getExplanationImages(q).length === 0 ? (
                      <span className="text-slate-400 italic">
                        Công thức Toán sẽ hiển thị trực tiếp tại đây khi bạn nhập mã LaTeX ở trên.
                      </span>
                    ) : null}
                    {getExplanationImages(q).length > 0 && (
                      <div className="flex flex-wrap gap-2">
                        {getExplanationImages(q).map((imgUrl, idx) => (
                          <img
                            key={`${q.id}_solprev_${idx}`}
                            src={imgUrl}
                            alt={`Ảnh lời giải Câu ${q.order} (${idx + 1})`}
                            referrerPolicy="no-referrer"
                            className="max-h-48 w-auto max-w-full rounded border border-slate-200 bg-white object-contain"
                          />
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          /* TAB 1: CLEAN QUESTION & ANSWER EDITOR */
          <div className="space-y-5">
            {filteredQuestions.map((q) => {
              const issues = getQuestionIssues(q);
              const isSelected = selectedIds.includes(q.id);
              const showMathPreview = previewMathIds.includes(q.id);
              const showExplanation =
                expandedExplanationIds.includes(q.id) ||
                Boolean(q.explanation?.trim() || getExplanationImages(q).length > 0);

              return (
                <article
                  key={q.id}
                  id={`studio-question-${q.id}`}
                  onPaste={(e) => {
                    const files = extractPastedImageFiles(e);
                    if (files.length > 0) {
                      e.preventDefault();
                      void handleAttachQuestionImages(q.id, files);
                    }
                  }}
                  className={`border rounded-xl p-5 sm:p-6 space-y-4 transition-colors ${
                    issues.length > 0
                      ? 'border-amber-300 bg-amber-50/15'
                      : 'border-slate-200 bg-white'
                  }`}
                >
                  {/* Question Card Header */}
                  <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
                    <div className="flex flex-wrap items-center gap-3">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() =>
                          setSelectedIds((prev) =>
                            prev.includes(q.id)
                              ? prev.filter((id) => id !== q.id)
                              : [...prev, q.id],
                          )
                        }
                        className="w-4 h-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                      />
                      <span className="font-display font-bold text-slate-900 text-sm tabular-nums">
                        Câu {q.order}
                      </span>

                      <select
                        value={q.type}
                        onChange={(e) =>
                          changeQuestionType(q.id, e.target.value as QuestionType)
                        }
                        className="px-2.5 py-1 rounded-md border border-slate-200 bg-slate-50 text-xs font-medium text-slate-700"
                      >
                        <option value="mcq">Phần I · Trắc nghiệm ABCD</option>
                        <option value="true_false">Phần II · Đúng / Sai (4 ý)</option>
                        <option value="short_answer">Phần III · Trả lời ngắn</option>
                        <option value="essay">Phần Tự luận (TL)</option>
                      </select>

                      {q.type === 'essay' || q.part === 'TL' ? (
                        <label className="inline-flex items-center gap-1 text-xs text-slate-600">
                          <span>Điểm:</span>
                          <input
                            type="number"
                            min={0.1}
                            max={10}
                            step={0.25}
                            value={q.points}
                            onChange={(e) =>
                              updateQuestion(q.id, (cur) => ({
                                ...cur,
                                points: Math.max(0.1, Math.min(10, Number(e.target.value) || 0.25)),
                              }))
                            }
                            className="w-16 px-2 py-1 rounded-md border border-slate-200 bg-white font-mono-code text-xs font-semibold text-slate-900 tabular-nums"
                          />
                        </label>
                      ) : (
                        <span className="px-2 py-1 rounded-md bg-slate-100 border border-slate-200 font-mono-code text-[11px] font-semibold text-slate-700 tabular-nums whitespace-nowrap">
                          {getThpt2025MaxPoints(q.type)}đ
                        </span>
                      )}

                      <select
                        value={getEffectiveQuestionTopic(q, subject)}
                        onChange={(e) =>
                          updateQuestion(q.id, (cur) => ({
                            ...cur,
                            topic: e.target.value,
                          }))
                        }
                        aria-label={`Chủ đề Câu ${q.order}`}
                        className="px-2.5 py-1 rounded-md border border-blue-200 bg-blue-50/70 text-xs font-semibold text-blue-800"
                      >
                        {!MATH_TOPIC_TAGS.includes(
                          getEffectiveQuestionTopic(q, subject) as (typeof MATH_TOPIC_TAGS)[number],
                        ) && (
                          <option value={getEffectiveQuestionTopic(q, subject)}>
                            {getEffectiveQuestionTopic(q, subject)}
                          </option>
                        )}
                        {MATH_TOPIC_TAGS.map((tag) => (
                          <option key={tag} value={tag}>
                            {tag}
                          </option>
                        ))}
                      </select>

                      {issues.length > 0 && (
                        <span className="text-xs font-medium text-amber-800">
                          {issues.join(' · ')}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setPreviewMathIds((prev) =>
                            prev.includes(q.id)
                              ? prev.filter((id) => id !== q.id)
                              : [...prev, q.id],
                          )
                        }
                        className="px-2.5 py-1.5 rounded-md border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                      >
                        {showMathPreview ? 'Sửa mã LaTeX' : 'Xem công thức'}
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setExpandedExplanationIds((prev) =>
                            prev.includes(q.id)
                              ? prev.filter((id) => id !== q.id)
                              : [...prev, q.id],
                          )
                        }
                        className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                          q.explanation?.trim() || getExplanationImages(q).length > 0
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <BookOpen className="w-3.5 h-3.5" />
                        {q.explanation?.trim() || getExplanationImages(q).length > 0
                          ? 'Đã có lời giải'
                          : 'Gắn lời giải & ảnh'}
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setQuestions((prev) =>
                            reindexQuestions(prev.filter((item) => item.id !== q.id)),
                          )
                        }
                        className="p-1.5 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50"
                        title="Xóa câu hỏi này"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Stem */}
                  {showMathPreview ? (
                    <div className="p-3.5 rounded-lg bg-slate-50/70 border border-slate-200/80 text-sm text-slate-900 leading-relaxed">
                      <MathText text={q.stem} />
                    </div>
                  ) : (
                    <textarea
                      value={q.stem}
                      onChange={(e) =>
                        updateQuestion(q.id, (cur) => ({ ...cur, stem: e.target.value }))
                      }
                      onPaste={(e) => {
                        const files = extractPastedImageFiles(e);
                        if (files.length > 0) {
                          e.preventDefault();
                          e.stopPropagation();
                          void handleAttachQuestionImages(q.id, files);
                        }
                      }}
                      rows={2}
                      placeholder="Nhập nội dung câu hỏi (hỗ trợ công thức LaTeX $...$ và dán nhiều ảnh Ctrl+V)..."
                      className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 font-mono-code text-xs sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  )}

                  {/* Question Image Paste & Preview */}
                  <PasteImageField
                    label={`Ảnh minh họa câu hỏi ${q.order} (nếu có)`}
                    values={getQuestionImages(q)}
                    compact
                    onError={(msg) => setErrorMsg(msg)}
                    onChangeMany={(urls) =>
                      updateQuestion(q.id, (cur) => ({
                        ...cur,
                        imageUrl: urls[0] || '',
                        imageUrls: urls,
                      }))
                    }
                  />

                  {/* Type-specific strict form editor */}
                  {q.type === 'mcq' && (
                    <div className="space-y-2">
                      <p className="text-[11px] text-slate-500">
                        Mẹo: Bấm vào từng ô đáp án A/B/C/D rồi nhấn <span className="font-semibold text-slate-700">Ctrl+V</span> (hoặc bấm nút <span className="font-semibold text-slate-700">Dán ảnh</span>) để chèn hình minh họa riêng cho từng đáp án.
                      </p>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {q.options.map((opt) => {
                          const isCorrect = q.correctOption === opt.key;
                          return (
                            <div
                              key={opt.key}
                              onPaste={(e) => {
                                const file = extractPastedImageFiles(e)[0];
                                if (!file) return;
                                e.preventDefault();
                                e.stopPropagation();
                                void handleAttachOptionImage(q.id, opt.key, file);
                              }}
                              className={`p-2.5 rounded-lg border space-y-2 transition-colors focus-within:ring-2 focus-within:ring-blue-500/40 ${
                                isCorrect
                                  ? 'border-emerald-500 bg-emerald-50/40'
                                  : 'border-slate-200 bg-white'
                              }`}
                            >
                              <div className="flex items-center gap-2.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateQuestion(q.id, (cur) => ({
                                      ...cur,
                                      correctOption: opt.key,
                                    }))
                                  }
                                  className={`w-7 h-7 rounded-full text-xs font-bold flex items-center justify-center shrink-0 transition-colors ${
                                    isCorrect
                                      ? 'bg-emerald-600 text-white'
                                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                                  }`}
                                  title="Đánh dấu là đáp án đúng"
                                >
                                  {opt.key}
                                </button>
                                {showMathPreview ? (
                                  <div className="flex-1 text-sm text-slate-900 py-0.5 min-h-[24px] min-w-0">
                                    {opt.text ? (
                                      <MathText text={opt.text} />
                                    ) : opt.imageUrl ? (
                                      <span className="text-xs text-slate-500 italic">
                                        Đáp án bằng hình ảnh
                                      </span>
                                    ) : (
                                      <span className="text-slate-400 italic">
                                        Trống (bấm &quot;Sửa mã LaTeX&quot; để nhập)
                                      </span>
                                    )}
                                  </div>
                                ) : (
                                  <input
                                    type="text"
                                    value={opt.text}
                                    onChange={(e) =>
                                      updateQuestion(q.id, (cur) => ({
                                        ...cur,
                                        options: cur.options.map((o) =>
                                          o.key === opt.key ? { ...o, text: e.target.value } : o,
                                        ),
                                      }))
                                    }
                                    placeholder={`Nội dung đáp án ${opt.key} (Ctrl+V để dán ảnh)`}
                                    className="flex-1 min-w-0 text-sm text-slate-900 bg-transparent focus:outline-none"
                                  />
                                )}
                              </div>
                              <OptionImageControl
                                optionKey={opt.key}
                                value={opt.imageUrl}
                                readOnly={showMathPreview}
                                onError={(msg) => setErrorMsg(msg)}
                                onChange={(url) =>
                                  updateQuestion(q.id, (cur) => ({
                                    ...cur,
                                    options: cur.options.map((o) =>
                                      o.key === opt.key ? { ...o, imageUrl: url } : o,
                                    ),
                                  }))
                                }
                              />
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {q.type === 'true_false' && (
                    <div className="border border-slate-200 rounded-lg divide-y divide-slate-200">
                      {q.statements.map((st) => (
                        <div
                          key={st.id}
                          className="flex flex-col sm:flex-row sm:items-center gap-3 p-3"
                        >
                          <span className="font-mono-code text-xs font-bold text-blue-700 w-6 shrink-0">
                            {st.id})
                          </span>
                          {showMathPreview ? (
                            <div className="flex-1 text-sm text-slate-900">
                              {st.text ? (
                                <MathText text={st.text} />
                              ) : (
                                <span className="text-slate-400 italic">Chưa có nội dung</span>
                              )}
                            </div>
                          ) : (
                            <input
                              type="text"
                              value={st.text}
                              onChange={(e) =>
                                updateQuestion(q.id, (cur) => ({
                                  ...cur,
                                  statements: cur.statements.map((item) =>
                                    item.id === st.id ? { ...item, text: e.target.value } : item,
                                  ),
                                }))
                              }
                              placeholder={`Nội dung mệnh đề ${st.id})`}
                              className="flex-1 text-sm text-slate-900 border border-slate-200 rounded-md px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-blue-600"
                            />
                          )}
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                updateQuestion(q.id, (cur) => ({
                                  ...cur,
                                  statements: cur.statements.map((item) =>
                                    item.id === st.id ? { ...item, isTrue: true } : item,
                                  ),
                                }))
                              }
                              className={`px-3 py-1.5 rounded-md text-xs font-semibold border flex items-center gap-1 ${
                                st.isTrue
                                  ? 'bg-emerald-600 border-emerald-600 text-white'
                                  : 'bg-white border-slate-200 text-slate-600'
                              }`}
                            >
                              {st.isTrue && <Check className="w-3 h-3" />}
                              Đúng
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                updateQuestion(q.id, (cur) => ({
                                  ...cur,
                                  statements: cur.statements.map((item) =>
                                    item.id === st.id ? { ...item, isTrue: false } : item,
                                  ),
                                }))
                              }
                              className={`px-3 py-1.5 rounded-md text-xs font-semibold border flex items-center gap-1 ${
                                !st.isTrue
                                  ? 'bg-slate-900 border-slate-900 text-white'
                                  : 'bg-white border-slate-200 text-slate-600'
                              }`}
                            >
                              {!st.isTrue && <Check className="w-3 h-3" />}
                              Sai
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {q.type === 'short_answer' && (
                    <div className="flex flex-wrap items-center gap-4 pt-1">
                      <span className="text-xs font-semibold text-slate-700">
                        Đáp án chuẩn (tối đa 4 ký tự):
                      </span>
                      <input
                        type="text"
                        maxLength={4}
                        value={q.shortAnswer || ''}
                        onChange={(e) => {
                          const val = e.target.value.replace(/[^0-9.,-]/g, '').slice(0, 4);
                          updateQuestion(q.id, (cur) => ({ ...cur, shortAnswer: val }));
                        }}
                        placeholder="VD: -1,5"
                        className="w-32 px-3 py-1.5 rounded-md border border-slate-300 bg-white font-mono-code text-sm font-semibold text-slate-900"
                      />
                      <div className="flex items-center gap-1">
                        {[0, 1, 2, 3].map((slot) => (
                          <span
                            key={slot}
                            className="w-7 h-8 rounded border border-slate-300 bg-slate-50 font-mono-code text-xs font-semibold flex items-center justify-center text-slate-800"
                          >
                            {(q.shortAnswer || '')[slot] || '·'}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {q.type === 'essay' && (
                    <div className="rounded-lg border border-blue-100 bg-blue-50/50 px-3.5 py-2.5 text-xs text-blue-900 flex flex-wrap items-center justify-between gap-2">
                      <span>
                        Câu hỏi Tự luận ({q.points} điểm) — Học sinh sẽ nhập bài giải tự luận trực tiếp khi thi và đối chiếu với Hướng dẫn chấm bên dưới.
                      </span>
                    </div>
                  )}

                  {/* Per-Question LaTeX Solution & Image Section */}
                  {showExplanation && (
                    <div className="pt-4 border-t border-slate-100 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                          <BookOpen className="w-3.5 h-3.5 text-blue-700" />
                          <span>Lời giải chi tiết theo form LaTeX — Câu {q.order}</span>
                        </div>
                        {(q.explanation?.trim() || getExplanationImages(q).length > 0) && (
                          <button
                            type="button"
                            onClick={() =>
                              updateQuestion(q.id, (cur) => ({
                                ...cur,
                                explanation: '',
                                explanationImageUrl: '',
                                explanationImageUrls: [],
                              }))
                            }
                            className="text-xs font-medium text-slate-500 hover:text-red-600"
                          >
                            Xóa lời giải
                          </button>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1">
                        {LATEX_QUICK_SNIPPETS.map((item) => (
                          <button
                            key={item.label}
                            type="button"
                            onClick={() => appendLatexSnippetToExplanation(q.id, item.snippet)}
                            className="px-2 py-0.5 rounded border border-slate-200 bg-white text-[11px] font-mono-code text-slate-700 hover:border-blue-400 hover:text-blue-700 transition-colors"
                            title={`Chèn nhanh ${item.snippet}`}
                          >
                            {item.label}
                          </button>
                        ))}
                      </div>

                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                        <textarea
                          value={q.explanation || ''}
                          onChange={(e) =>
                            updateQuestion(q.id, (cur) => ({
                              ...cur,
                              explanation: e.target.value,
                            }))
                          }
                          onPaste={(e) => {
                            const files = extractPastedImageFiles(e);
                            if (files.length > 0) {
                              e.preventDefault();
                              e.stopPropagation();
                              void handleAttachExplanationImages(q.id, files);
                            }
                          }}
                          rows={3}
                          placeholder="Nhập lời giải chi tiết bằng LaTeX hoặc nhấn Ctrl+V để dán nhiều ảnh lời giải..."
                          className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white font-mono-code text-xs sm:text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
                        />

                        <div className="p-3 rounded-lg bg-slate-50/70 border border-slate-200 text-xs sm:text-sm text-slate-800 min-h-[84px] space-y-2">
                          <div className="text-[11px] font-medium text-slate-500">
                            Xem trước hiển thị công thức:
                          </div>
                          {q.explanation?.trim() ? (
                            <MathText text={q.explanation} />
                          ) : getExplanationImages(q).length === 0 ? (
                            <span className="text-slate-400 italic">
                              Nhập mã LaTeX ở bên trái để xem trước công thức hiển thị cho học sinh.
                            </span>
                          ) : null}
                          {getExplanationImages(q).length > 0 && (
                            <div className="flex flex-wrap gap-2">
                              {getExplanationImages(q).map((imgUrl, idx) => (
                                <img
                                  key={`${q.id}_exp_${idx}`}
                                  src={imgUrl}
                                  alt={`Ảnh lời giải Câu ${q.order} (${idx + 1})`}
                                  referrerPolicy="no-referrer"
                                  className="max-h-40 w-auto max-w-full rounded border border-slate-200 bg-white object-contain"
                                />
                              ))}
                            </div>
                          )}
                        </div>
                      </div>

                      <PasteImageField
                        label="Ảnh đáp án / lời giải chi tiết (nếu có)"
                        values={getExplanationImages(q)}
                        compact
                        onError={(msg) => setErrorMsg(msg)}
                        onChangeMany={(urls) =>
                          updateQuestion(q.id, (cur) => ({
                            ...cur,
                            explanationImageUrl: urls[0] || '',
                            explanationImageUrls: urls,
                          }))
                        }
                      />
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}

        {/* Save & Export Footer */}
        <div className="pt-5 border-t border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div className="text-xs text-slate-500">
            {adminFlag
              ? 'Lưu & xuất bản đề thi lên hệ thống (tự động đồng bộ và chấm lại điểm bài đã nộp nếu sửa đáp án).'
              : 'Lưu đề thi vào kho đề cá nhân của bạn để luyện tập bất kỳ lúc nào.'}
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            {questions.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => setPdfModalConfig({ open: true, includeAnswers: false })}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg border border-slate-200 bg-white text-xs sm:text-sm font-semibold text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                >
                  <Printer className="w-4 h-4 text-blue-700" />
                  PDF Học sinh
                </button>
                <button
                  type="button"
                  onClick={() => setPdfModalConfig({ open: true, includeAnswers: true })}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg border border-slate-200 bg-white text-xs sm:text-sm font-semibold text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                >
                  <FileText className="w-4 h-4 text-blue-700" />
                  PDF Giảng viên
                </button>
              </>
            )}
            {adminFlag && (
              <>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as ExamStatus)}
                  className="px-3 py-2.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700"
                >
                  <option value="published">Công khai (Published)</option>
                  <option value="draft">Bản nháp (Draft)</option>
                </select>
                <button
                  type="button"
                  disabled={isSaving || questions.length === 0}
                  onClick={() => handleSaveExam(false)}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-blue-700 text-white text-xs sm:text-sm font-semibold hover:bg-blue-800 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
                >
                  <Save className="w-4 h-4" />
                  {isSaving
                    ? 'Đang lưu...'
                    : editingExam && !editingExam.exam.isPersonal
                      ? 'Cập nhật đề thi'
                      : 'Xuất bản lên Kho đề chung'}
                </button>
              </>
            )}

            <button
              type="button"
              disabled={isSaving || questions.length === 0}
              onClick={() => handleSaveExam(true)}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs sm:text-sm font-semibold disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 ${
                adminFlag
                  ? 'border border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
                  : 'bg-blue-700 text-white hover:bg-blue-800'
              }`}
            >
              <Save className="w-4 h-4" />
              {user
                ? editingExam && editingExam.exam.isPersonal
                  ? 'Cập nhật đề cá nhân'
                  : 'Lưu vào Kho đề cá nhân'
                : 'Đăng nhập để lưu đề'}
            </button>
          </div>
        </div>
      </section>

      {/* SECTION 3: Created Exams List with Per-Exam Quick Answer Key Navigator */}
      {managedExams.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-xl p-6 sm:p-7 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
            <div className="space-y-1">
              <h3 className="text-lg font-display font-bold text-slate-900">
                Đề thi đã tạo ({managedExams.length})
              </h3>
              <p className="text-xs text-slate-500">
                Bấm vào ô <strong>Đáp án</strong> ở từng đề để xem nhanh đáp án toàn bộ các câu theo dạng bảng điều hướng.
              </p>
            </div>
          </div>

          <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden">
            {managedExams.map((ex) => {
              const isOpen = expandedAnswerExamIds.includes(ex.id);
              const isLoading = loadingAnswerExamId === ex.id;
              const qs = cachedExamQuestions[ex.id];
              const loadErr = answerLoadError[ex.id];

              return (
                <div key={ex.id} className="bg-white p-4 sm:p-5 space-y-4">
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 tabular-nums">
                        <span className="font-semibold text-blue-700">{ex.subject}</span>
                        <span aria-hidden="true">·</span>
                        <span>{getGradeLabel(ex.grade)}</span>
                        <span aria-hidden="true">·</span>
                        <span>{getExamFormatLabel(resolveExamFormat(ex))}</span>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          {formatDurationLabel(ex.durationMinutes)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{formatExamStructureSummary(ex)}</span>
                        {ex.isPersonal && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>Đề cá nhân</span>
                          </>
                        )}
                        {ex.status === 'draft' && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-amber-700 font-medium">Bản nháp</span>
                          </>
                        )}
                      </div>
                      <div className="text-sm sm:text-base font-display font-bold text-slate-900">
                        {ex.title}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {adminFlag && (
                        <button
                          type="button"
                          disabled={loadingDetailExamId === ex.id}
                          onClick={() => handleOpenManagedExamDetail(ex)}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-blue-200 bg-blue-50/70 text-xs font-semibold text-blue-800 hover:bg-blue-100 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                          title="Xem toàn bộ nội dung đề, lời giải, thống kê và file đáp án Giảng viên"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>
                            {loadingDetailExamId === ex.id ? 'Đang mở...' : 'Xem đề & Thông tin'}
                          </span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => handleToggleManagedExamAnswers(ex)}
                        className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                          isOpen
                            ? 'border-blue-600 bg-blue-700 text-white'
                            : 'border-emerald-200 bg-emerald-50/70 text-emerald-800 hover:bg-emerald-100'
                        }`}
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                        <span>Đáp án</span>
                        {isOpen ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                      </button>

                      {onEditExistingExam && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setPendingShuffleExamId(ex.id);
                              onEditExistingExam(ex);
                              window.scrollTo({ top: 0, behavior: 'smooth' });
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-blue-200 bg-white text-xs font-semibold text-blue-800 hover:bg-blue-50 transition-colors whitespace-nowrap shrink-0"
                            title="Mở đề này vào trình biên tập với chế độ Trộn câu"
                          >
                            <Shuffle className="w-3.5 h-3.5" />
                            Trộn đề
                          </button>
                          <button
                            type="button"
                            onClick={() => onEditExistingExam(ex)}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                          >
                            <Pencil className="w-3.5 h-3.5 text-blue-700" />
                            Sửa đề
                          </button>
                        </>
                      )}

                      {onDeleteExistingExam && !ex.isSample && (
                        <button
                          type="button"
                          onClick={() => onDeleteExistingExam(ex)}
                          className="p-2 rounded-lg border border-slate-200 text-slate-400 hover:text-red-600 hover:border-red-200 hover:bg-red-50 transition-colors"
                          title="Xóa đề thi"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>

                  {isOpen && (
                    <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                      {isLoading ? (
                        <div className="text-xs text-slate-500 py-2">
                          Đang tải bảng đáp án...
                        </div>
                      ) : loadErr ? (
                        <div className="text-xs text-red-600">{loadErr}</div>
                      ) : qs ? (
                        <ExamAnswerKeyGrid questions={qs} compact />
                      ) : null}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {pdfModalConfig.open && questions.length > 0 && (
        <ExamPdfPrintModal
          examTitle={examTitle.trim() || 'Đề thi thử THPT Quốc Gia'}
          subject={subject}
          grade={grade}
          examFormat={examFormat}
          sourceCode={sourceCode}
          durationMinutes={
            Number(durationMinutes) <= 0 ? 0 : Number(durationMinutes) || 90
          }
          questions={reindexQuestions(questions)}
          allowIncludeAnswers={true}
          initialIncludeAnswers={pdfModalConfig.includeAnswers}
          onClose={() => setPdfModalConfig((prev) => ({ ...prev, open: false }))}
        />
      )}

      {detailModalExam && adminFlag && (
        <AdminExamDetailModal
          exam={detailModalExam.exam}
          questions={detailModalExam.questions}
          user={user}
          onClose={() => setDetailModalExam(null)}
          onEditExam={
            onEditExistingExam
              ? (target) => {
                  setDetailModalExam(null);
                  if (!target.isSample) onEditExistingExam(target);
                }
              : undefined
          }
          onPreviewInExamRoom={onPreviewInExamRoom}
          onTeacherAssetChanged={(examId, asset) => {
            if (editingExam?.exam.id === examId) {
              setTeacherAnswerAsset(asset);
              setTeacherAnswerRemoved(!asset);
            }
          }}
        />
      )}
    </div>
  );
};
