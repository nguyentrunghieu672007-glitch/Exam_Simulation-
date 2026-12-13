import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  CheckCircle2,
  ClipboardPaste,
  Code2,
  Crop,
  FileText,
  Filter,
  ImagePlus,
  KeyRound,
  Layers,
  Play,
  Plus,
  Printer,
  Save,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import { isUserAdmin } from '../firebase';
import { saveExamWithQuestions, uploadExamPdfFile } from '../services/firestoreService';
import type {
  Exam,
  ExamGrade,
  ExamPart,
  ExamQuestion,
  ExamStatus,
  ParsedExamResponse,
  QuestionType,
  UploadedExamPage,
} from '../types/exam';
import {
  applyAnswerKeyToQuestions,
  buildExamSummaryCounts,
  compressQuestionImage,
  cropFigureFromPage,
  filesToExamPages,
  getSafePdfHref,
  isValidShortAnswerFormat,
  parseAnswerKeyLocal,
  parseLatexExamLocal,
  smartParseRawTextLocal,
  type ParsedAnswerKeyEntry,
} from '../utils/examParser';
import { ExamPdfPrintModal } from './ExamPdfPrintModal';
import { FigureCropModal } from './FigureCropModal';
import { MathText } from './MathText';

interface AdminExamStudioProps {
  user: User | null;
  editingExam?: { exam: Exam; questions: ExamQuestion[] } | null;
  onClearEditingExam?: () => void;
  onRequestSignIn: () => void;
  onExamSaved: (examId: string, isPersonal: boolean) => void;
  onPreviewInExamRoom: (exam: Exam, questions: ExamQuestion[]) => void;
}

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

const SAMPLE_MESSY_EXAM_TEXT = `SỞ GIÁO DỤC VÀ ĐÀO TẠO HÀ NỘI
KỲ THI THỬ TỐT NGHIỆP THPT NĂM 2026
Môn thi: TOÁN - Mã đề 108
Thời gian làm bài: 90 phút, không kể thời gian phát đề
Họ và tên thí sinh: ............................................. Số báo danh: .....................
Trang 1/3

PHẦN I. Câu trắc nghiệm nhiều phương án lựa chọn.
Câu 1. Cho hàm số $y = x^3 - 3x + 2$. Điểm cực đại của hàm số là:
A. $x = -1$
B. $x = 1$
C. $x = 0$
D. $x = 2$

Câu 2. Trong không gian $Oxyz$, cho mặt cầu $(S): (x-1)^2 + (y+2)^2 + z^2 = 9$. Bán kính của mặt cầu $(S)$ bằng:
A. $9$
B. $3$
C. $6$
D. $\\sqrt{3}$

Câu 2. Trong không gian $Oxyz$, cho mặt cầu $(S): (x-1)^2 + (y+2)^2 + z^2 = 9$. Bán kính của mặt cầu $(S)$ bằng:
A. $9$
B. $3$
C. $6$
D. $\\sqrt{3}$

PHẦN II. Câu trắc nghiệm đúng sai.
Câu 3. Cho hàm số $f(x) = \\dfrac{2x-1}{x+1}$. Xét tính đúng sai của các mệnh đề sau:
a) Tập xác định của hàm số là $D = \\mathbb{R} \\setminus \\{-1\\}$.
b) Đồ thị hàm số có tiệm cận ngang là đường thẳng $y = 2$.
c) Hàm số nghịch biến trên từng khoảng xác định.
d) Giao điểm của đồ thị với trục tung là điểm $M(0; 1)$.

PHẦN III. Câu trắc nghiệm trả lời ngắn.
Câu 4. Một vật chuyển động với vận tốc $v(t) = 3t^2 + 2t$ (m/s). Tính quãng đường vật đi được trong khoảng thời gian từ $t = 0$ đến $t = 2$ giây. Đáp số: 12

Trang 2/3
--- HẾT ---
Thí sinh không được sử dụng tài liệu. Giám thị không giải thích gì thêm.

BẢNG ĐÁP ÁN
1.A  2.B  3.ĐĐSS  4.12`;

const SAMPLE_LATEX_EXAM_TEXT = `% Mẫu đề LaTeX (hỗ trợ chuẩn ex_test & LaTeX phổ thông)
\\begin{ex}
Cho hàm số $y = \\dfrac{2x-1}{x+1}$. Tiệm cận đứng của đồ thị hàm số là đường thẳng có phương trình:
\\choice
{\\True $x = -1$}
{$x = 2$}
{$y = 2$}
{$y = -1$}
\\loigiai{Nghiệm của mẫu thức $x + 1 = 0 \\Leftrightarrow x = -1$ là tiệm cận đứng của đồ thị hàm số.}
\\end{ex}

\\begin{ex}
\\immini{
Cho hình chóp $S.ABCD$ có đáy $ABCD$ là hình vuông cạnh $a$, $SA \\perp (ABCD)$ và $SA = a\\sqrt{3}$. Xét tính đúng sai của các mệnh đề sau:
}{
\\begin{tikzpicture}
% Hình vẽ minh họa (có thể dán ảnh chụp hình vào câu này)
\\end{tikzpicture}
}
\\choiceTF
{\\True $BC \\perp (SAB)$}
{\\True Thể tích khối chóp $S.ABCD$ bằng $\\dfrac{a^3\\sqrt{3}}{3}$}
{Góc giữa $SC$ và mặt phẳng $(ABCD)$ bằng $45^\\circ$}
{Khoảng cách từ $A$ đến mặt phẳng $(SBC)$ bằng $\\dfrac{a}{2}$}
\\end{ex}

\\begin{ex}
Tính tích phân $I = \\int_0^2 (3x^2 + 2x)\\,dx$.
\\shortans{$12$}
\\loigiai{$I = \\left.(x^3 + x^2)\\right|_0^2 = 8 + 4 = 12$.}
\\end{ex}`;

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
  onClearEditingExam,
  onRequestSignIn,
  onExamSaved,
  onPreviewInExamRoom,
}) => {
  const adminFlag = isUserAdmin(user);

  const [rawText, setRawText] = useState('');
  const [pages, setPages] = useState<UploadedExamPage[]>([]);
  const [filteredNoise, setFilteredNoise] = useState<string[]>([]);
  const [showNoiseLog, setShowNoiseLog] = useState(false);

  const [examTitle, setExamTitle] = useState('Đề thi thử THPT Quốc Gia 2026 — Đề mới');
  const [subject, setSubject] = useState('Toán');
  const [grade, setGrade] = useState<ExamGrade>('THPTQG');
  const [sourceCode, setSourceCode] = useState('Mã đề 101');
  const [description, setDescription] = useState('');
  const [durationMinutes, setDurationMinutes] = useState(90);
  const [status, setStatus] = useState<ExamStatus>('published');
  const [pdfUrl, setPdfUrl] = useState('');
  const [pdfFileName, setPdfFileName] = useState('');
  const [uploadingPdf, setUploadingPdf] = useState(false);
  const [showScoreToStudent, setShowScoreToStudent] = useState(true);

  const [questions, setQuestions] = useState<ExamQuestion[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [filterType, setFilterType] = useState<'all' | 'I' | 'II' | 'III' | 'issues'>('all');
  const [previewMathIds, setPreviewMathIds] = useState<string[]>([]);

  const [isParsing, setIsParsing] = useState(false);
  const [isCroppingFigures, setIsCroppingFigures] = useState(false);
  const [appendOnParse, setAppendOnParse] = useState(false);
  const [expandedExplanationIds, setExpandedExplanationIds] = useState<string[]>([]);
  const [parseStatusMsg, setParseStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [cropTargetQuestionId, setCropTargetQuestionId] = useState<string | null>(null);
  const [pdfModalConfig, setPdfModalConfig] = useState<{
    open: boolean;
    includeAnswers: boolean;
  }>({ open: false, includeAnswers: false });

  // Answer Key Importer State
  const [answerKeyText, setAnswerKeyText] = useState('');
  const [answerKeyPages, setAnswerKeyPages] = useState<UploadedExamPage[]>([]);
  const [answerNumberingMode, setAnswerNumberingMode] = useState<
    'smart' | 'per_part' | 'continuous'
  >('smart');
  const [isParsingAnswerKey, setIsParsingAnswerKey] = useState(false);
  const [answerKeyStatus, setAnswerKeyStatus] = useState<string | null>(null);

  useEffect(() => {
    if (!editingExam) return;
    const { exam: ex, questions: qs } = editingExam;
    setExamTitle(ex.title);
    setSubject(ex.subject);
    setGrade(ex.grade);
    setSourceCode(ex.sourceCode || '');
    setDescription(ex.description || '');
    setDurationMinutes(ex.durationMinutes || 90);
    setStatus(ex.status || 'published');
    setPdfUrl(ex.pdfUrl || '');
    setPdfFileName(ex.pdfFileName || '');
    setShowScoreToStudent(ex.showScoreToStudent !== false);
    setQuestions(qs);
    setExpandedExplanationIds(qs.map((q) => q.id));
    setParseStatusMsg(
      `Đã mở đề "${ex.title}" (${qs.length} câu). Bạn có thể gắn hoặc chỉnh sửa lời giải LaTeX cho từng câu rồi lưu cập nhật.`,
    );
    setErrorMsg(null);
  }, [editingExam]);

  const handleAttachPdfFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      setErrorMsg('Vui lòng chọn tệp định dạng .pdf.');
      return;
    }
    setErrorMsg(null);
    setUploadingPdf(true);
    try {
      const uid = user?.uid || 'local';
      const uploaded = await uploadExamPdfFile(file, uid);
      setPdfUrl(uploaded.pdfUrl);
      setPdfFileName(uploaded.pdfFileName);
      setParseStatusMsg(`Đã đính kèm file PDF "${uploaded.pdfFileName}" để học sinh tải trước khi làm bài.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể đính kèm file PDF.');
    } finally {
      setUploadingPdf(false);
    }
  };

  const appendLatexSnippetToExplanation = (qId: string, snippet: string) => {
    updateQuestion(qId, (cur) => {
      const prev = cur.explanation || '';
      const sep = prev && !prev.endsWith(' ') && !prev.endsWith('\n') ? ' ' : '';
      return { ...cur, explanation: `${prev}${sep}${snippet}` };
    });
  };

  const extractClipboardImageFiles = (e: React.ClipboardEvent): File[] => {
    const files: File[] = [];
    const items = e.clipboardData?.items;
    if (items) {
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.kind === 'file' && item.type.startsWith('image/')) {
          const f = item.getAsFile();
          if (f) files.push(f);
        }
      }
    }
    if (files.length === 0 && e.clipboardData?.files) {
      for (let i = 0; i < e.clipboardData.files.length; i++) {
        const f = e.clipboardData.files[i];
        if (f.type.startsWith('image/')) files.push(f);
      }
    }
    return files;
  };

  const handlePasteExamImage = async (e: React.ClipboardEvent) => {
    const imgFiles = extractClipboardImageFiles(e);
    if (imgFiles.length === 0) return;
    e.preventDefault();
    setErrorMsg(null);
    setParseStatusMsg('Đang xử lý ảnh đề thi vừa dán...');
    try {
      const converted = await filesToExamPages(imgFiles);
      setPages((prev) => [
        ...prev,
        ...converted.map((p, idx) => ({
          ...p,
          pageIndex: prev.length + idx,
          label: `Ảnh dán #${prev.length + idx + 1}`,
        })),
      ]);
      setParseStatusMsg(`Đã dán trực tiếp ${converted.length} ảnh đề thi vào danh sách.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể đọc ảnh từ clipboard.');
      setParseStatusMsg(null);
    }
  };

  const handleRemoveExamPage = (pageIndex: number) => {
    setPages((prev) =>
      prev
        .filter((p) => p.pageIndex !== pageIndex)
        .map((p, idx) => ({ ...p, pageIndex: idx })),
    );
  };

  const handleUploadAnswerKeyPages = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setErrorMsg(null);
    try {
      const converted = await filesToExamPages(files);
      setAnswerKeyPages((prev) => [
        ...prev,
        ...converted.map((p, idx) => ({ ...p, pageIndex: prev.length + idx })),
      ]);
      setAnswerKeyStatus(`Đã nạp thêm ${converted.length} trang ảnh/PDF bảng đáp án.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể đọc tệp đáp án.');
    } finally {
      e.target.value = '';
    }
  };

  const handlePasteAnswerKeyImage = async (e: React.ClipboardEvent) => {
    const imgFiles = extractClipboardImageFiles(e);
    if (imgFiles.length === 0) return;
    e.preventDefault();
    setErrorMsg(null);
    try {
      const converted = await filesToExamPages(imgFiles);
      setAnswerKeyPages((prev) => [
        ...prev,
        ...converted.map((p, idx) => ({
          ...p,
          pageIndex: prev.length + idx,
          label: `Ảnh đáp án #${prev.length + idx + 1}`,
        })),
      ]);
      setAnswerKeyStatus(
        `Đã dán trực tiếp ${converted.length} ảnh bảng đáp án từ clipboard. Bấm "Đọc bằng AI" để nạp.`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể đọc ảnh đáp án từ clipboard.');
    }
  };

  const handleRemoveAnswerKeyPage = (pageIndex: number) => {
    setAnswerKeyPages((prev) =>
      prev
        .filter((p) => p.pageIndex !== pageIndex)
        .map((p, idx) => ({ ...p, pageIndex: idx })),
    );
  };

  const handleApplyAnswerKeyLocal = () => {
    if (questions.length === 0) {
      setErrorMsg('Hãy tách hoặc thêm câu hỏi trước khi nạp đáp án.');
      return;
    }
    if (!answerKeyText.trim()) {
      setErrorMsg('Vui lòng dán nội dung bảng đáp án.');
      return;
    }
    setErrorMsg(null);
    const entries = parseAnswerKeyLocal(answerKeyText);
    if (entries.length === 0) {
      setErrorMsg('Không nhận diện được cặp câu/đáp án từ văn bản. Thử bấm "Đọc bảng đáp án bằng AI".');
      return;
    }
    const { updated, matchedCount } = applyAnswerKeyToQuestions(
      questions,
      entries,
      answerNumberingMode,
    );
    setQuestions(updated);
    setAnswerKeyStatus(
      `Đã khớp và cập nhật đáp án cho ${matchedCount}/${questions.length} câu hỏi.`,
    );
  };

  const handleApplyAnswerKeyAi = async () => {
    if (questions.length === 0) {
      setErrorMsg('Hãy tách hoặc thêm câu hỏi trước khi nạp đáp án.');
      return;
    }
    if (!answerKeyText.trim() && answerKeyPages.length === 0) {
      setErrorMsg('Vui lòng dán văn bản hoặc tải ảnh/PDF bảng đáp án.');
      return;
    }
    setIsParsingAnswerKey(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/parse-answer-key', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rawText: answerKeyText.trim() || undefined,
          pages: answerKeyPages.map((p) => ({
            pageIndex: p.pageIndex,
            mimeType: p.mimeType,
            dataBase64: p.aiBase64 || p.base64,
          })),
          partCounts: {
            part1: questions.filter((q) => q.part === 'I').length,
            part2: questions.filter((q) => q.part === 'II').length,
            part3: questions.filter((q) => q.part === 'III').length,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể đọc bảng đáp án.');

      const entries: ParsedAnswerKeyEntry[] = (data.entries || []).map(
        (item: {
          part?: string;
          questionNumber?: number;
          mcqOption?: string;
          tfBooleans?: boolean[];
          shortAnswer?: string;
        }) => ({
          part:
            item.part === 'I' || item.part === 'II' || item.part === 'III'
              ? item.part
              : 'AUTO',
          questionNumber: Number(item.questionNumber || 0),
          mcqOption: ['A', 'B', 'C', 'D'].includes((item.mcqOption || '').toUpperCase())
            ? (item.mcqOption!.toUpperCase() as 'A' | 'B' | 'C' | 'D')
            : undefined,
          tfBooleans:
            Array.isArray(item.tfBooleans) && item.tfBooleans.length === 4
              ? ([
                  Boolean(item.tfBooleans[0]),
                  Boolean(item.tfBooleans[1]),
                  Boolean(item.tfBooleans[2]),
                  Boolean(item.tfBooleans[3]),
                ] as [boolean, boolean, boolean, boolean])
              : undefined,
          shortAnswer: item.shortAnswer ? String(item.shortAnswer).slice(0, 4) : undefined,
        }),
      );

      const { updated, matchedCount } = applyAnswerKeyToQuestions(
        questions,
        entries,
        answerNumberingMode,
      );
      setQuestions(updated);
      setAnswerKeyStatus(
        `AI đã đọc và nạp đáp án cho ${matchedCount}/${questions.length} câu hỏi${
          data.detectedExamCode ? ` (${data.detectedExamCode})` : ''
        }.`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Lỗi đọc bảng đáp án.');
    } finally {
      setIsParsingAnswerKey(false);
    }
  };

  const handleUploadPages = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setErrorMsg(null);

    const fileArr = Array.from(files);
    const texFiles = fileArr.filter((f) => /\.(tex|txt)$/i.test(f.name));
    const mediaFiles = fileArr.filter((f) => !/\.(tex|txt)$/i.test(f.name));

    try {
      if (texFiles.length > 0) {
        const contents = await Promise.all(texFiles.map((f) => f.text()));
        const joined = contents.join('\n\n');
        setRawText((prev) => (prev.trim() ? `${prev}\n\n${joined}` : joined));
      }

      if (mediaFiles.length > 0) {
        setParseStatusMsg('Đang xử lý ảnh / chuyển trang PDF...');
        const firstPdf = mediaFiles.find(
          (f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf'),
        );
        if (firstPdf && !pdfUrl && firstPdf.size <= 550 * 1024) {
          const uploaded = await uploadExamPdfFile(firstPdf, user?.uid || 'local').catch(
            () => null,
          );
          if (uploaded) {
            setPdfUrl(uploaded.pdfUrl);
            setPdfFileName(uploaded.pdfFileName);
          }
        }
        const converted = await filesToExamPages(mediaFiles);
        setPages((prev) => [
          ...prev,
          ...converted.map((p, idx) => ({ ...p, pageIndex: prev.length + idx })),
        ]);
        setParseStatusMsg(
          `Đã nạp ${converted.length} trang đề thi${texFiles.length > 0 ? ` và ${texFiles.length} file LaTeX` : ''} sẵn sàng tách câu & cắt hình.`,
        );
      } else if (texFiles.length > 0) {
        setParseStatusMsg(
          `Đã nạp ${texFiles.length} file LaTeX (.tex/.txt) vào khung văn bản. Bấm "Tạo câu từ mẫu LaTeX" để dựng câu hỏi.`,
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể đọc tệp đã chọn.');
      setParseStatusMsg(null);
    } finally {
      e.target.value = '';
    }
  };

  const normalizeParsedIntoQuestions = async (
    parsed: ParsedExamResponse,
    uploadedPages: UploadedExamPage[],
    shouldAppend = false,
  ) => {
    const rawList = parsed.questions || [];
    const croppedResults = await Promise.all(
      rawList.map(async (pq) => {
        let croppedUrl = pq.imageUrl;
        let resolvedPageIdx = pq.figurePageIndex;
        const resolvedBox = pq.figureBox;

        if (!croppedUrl && pq.hasFigure && resolvedBox && uploadedPages.length > 0) {
          const idx =
            uploadedPages.length === 1
              ? 0
              : Math.max(0, Math.min(uploadedPages.length - 1, resolvedPageIdx ?? 0));
          resolvedPageIdx = idx;
          const targetPage = uploadedPages[idx];
          if (targetPage) {
            try {
              croppedUrl = await cropFigureFromPage(targetPage.dataUrl, resolvedBox);
            } catch {
              // Leave empty for manual crop if automatic box fails
            }
          }
        }
        return { croppedUrl, resolvedPageIdx, resolvedBox };
      }),
    );

    const startOrder = shouldAppend ? questions.length : 0;
    const built: ExamQuestion[] = rawList.map((pq, i) => {
      const { croppedUrl, resolvedPageIdx, resolvedBox } = croppedResults[i];
      const qType: QuestionType =
        pq.type === 'true_false' || pq.part === 'II'
          ? 'true_false'
          : pq.type === 'short_answer' || pq.part === 'III'
            ? 'short_answer'
            : 'mcq';

      const qPart: ExamPart =
        qType === 'true_false' ? 'II' : qType === 'short_answer' ? 'III' : 'I';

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

      return {
        id: `q_${Date.now()}_${startOrder + i + 1}_${Math.random().toString(36).slice(2, 5)}`,
        order: startOrder + i + 1,
        part: qPart,
        type: qType,
        stem: (pq.stem || '').trim(),
        imageUrl: croppedUrl,
        figurePageIndex: resolvedPageIdx,
        figureBox: resolvedBox,
        options,
        correctOption: qType === 'mcq' ? (pq.correctOption as 'A' | 'B' | 'C' | 'D' | '') || '' : '',
        statements,
        shortAnswer: qType === 'short_answer' ? (pq.shortAnswer || '').slice(0, 4) : '',
        explanation: pq.explanation || '',
        topic: pq.topic || '',
        points: qPart === 'II' ? 1.0 : qPart === 'III' ? 0.5 : 0.25,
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

  const handleInstantLocalParse = async () => {
    if (!rawText.trim()) {
      setErrorMsg('Vui lòng dán nội dung văn bản đề thi để tách lọc nhanh.');
      return;
    }
    setErrorMsg(null);
    const parsed = smartParseRawTextLocal(rawText, subject, grade);
    await normalizeParsedIntoQuestions(parsed, pages, appendOnParse && questions.length > 0);
    setParseStatusMsg(
      `${appendOnParse && questions.length > 0 ? 'Đã thêm' : 'Đã tách được'} ${parsed.questions.length} câu hỏi và tự lọc bỏ ${parsed.filteredNoise.length} dòng tiêu đề/nhiễu/trùng.${
        pages.length > 0 ? ' Bấm "Cắt hình tự động (Nhanh)" bên dưới để AI tự cắt hình từ các trang ảnh.' : ''
      }`,
    );
  };

  const handleCreateFromLatex = async () => {
    if (!rawText.trim()) {
      setErrorMsg('Vui lòng dán mã nguồn / mẫu đề LaTeX vào ô văn bản phía trên trước.');
      return;
    }
    setErrorMsg(null);
    const parsed = parseLatexExamLocal(rawText, subject, grade);
    if (parsed.questions.length === 0) {
      setErrorMsg(
        'Không tìm thấy câu hỏi dạng \\begin{ex}...\\end{ex} hoặc Câu 1... trong nội dung LaTeX. Hãy kiểm tra lại hoặc thử nút "Tách câu & Cắt hình bằng AI".',
      );
      return;
    }
    const shouldAppend = appendOnParse && questions.length > 0;
    await normalizeParsedIntoQuestions(parsed, pages, shouldAppend);
    const figHintCount = parsed.questions.filter((q) => q.hasFigure).length;
    setParseStatusMsg(
      `${shouldAppend ? 'Đã nối thêm' : 'Đã tạo'} ${parsed.questions.length} câu hỏi từ mẫu LaTeX (giữ nguyên công thức Toán & đáp án \\True).${
        figHintCount > 0
          ? ` Có ${figHintCount} câu cần hình minh họa — bạn có thể Ctrl+V dán ảnh trực tiếp vào từng câu hoặc bấm cắt hình.`
          : ''
      }`,
    );
  };

  const runConcurrentBatches = async <T, R>(
    items: T[],
    concurrency: number,
    worker: (item: T, idx: number) => Promise<R>,
  ): Promise<R[]> => {
    const results: R[] = new Array(items.length);
    let cursor = 0;
    const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
      while (true) {
        const current = cursor++;
        if (current >= items.length) break;
        results[current] = await worker(items[current], current);
      }
    });
    await Promise.all(runners);
    return results;
  };

  const handleAiParse = async () => {
    if (!rawText.trim() && pages.length === 0) {
      setErrorMsg('Hãy dán văn bản đề thi hoặc tải lên ảnh/PDF trang đề trước.');
      return;
    }
    setIsParsing(true);
    setErrorMsg(null);
    const startedAt = performance.now();

    try {
      const targetPages = pages.slice(0, 12);
      const useParallelBatches = !rawText.trim() && targetPages.length > 2;

      if (!useParallelBatches) {
        setParseStatusMsg('AI tốc độ cao đang đọc đề, chuẩn hóa công thức & cắt hình...');
        const res = await fetch('/api/parse-exam', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            rawText: rawText.trim() || undefined,
            totalPages: targetPages.length,
            pages: targetPages.map((p) => ({
              pageIndex: p.pageIndex,
              mimeType: p.mimeType,
              dataBase64: p.aiBase64 || p.base64,
            })),
            subjectHint: subject,
            gradeHint: grade,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Không thể tách đề bằng AI.');
        }
        await normalizeParsedIntoQuestions(data as ParsedExamResponse, pages);
        const sec = ((performance.now() - startedAt) / 1000).toFixed(1);
        setParseStatusMsg(
          `Hoàn tất trong ${sec}s: trích xuất ${(data.questions || []).length} câu hỏi, lọc bỏ ${(data.filteredNoise || []).length} mục nhiễu & tự động cắt hình.`,
        );
      } else {
        // Split into 2-page chunks and run up to 3 chunks in parallel for fast multi-page PDF/image parsing
        const batches: UploadedExamPage[][] = [];
        for (let i = 0; i < targetPages.length; i += 2) {
          batches.push(targetPages.slice(i, i + 2));
        }
        let completedPages = 0;
        setParseStatusMsg(
          `Đang xử lý song song ${targetPages.length} trang đề thi (0/${targetPages.length} trang)...`,
        );

        const batchResponses = await runConcurrentBatches(batches, 3, async (batch) => {
          const res = await fetch('/api/parse-exam', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              totalPages: targetPages.length,
              pages: batch.map((p) => ({
                pageIndex: p.pageIndex,
                mimeType: p.mimeType,
                dataBase64: p.aiBase64 || p.base64,
              })),
              subjectHint: subject,
              gradeHint: grade,
            }),
          });
          const data = await res.json();
          if (!res.ok) {
            throw new Error(data.error || 'Không thể tách đề bằng AI.');
          }
          completedPages += batch.length;
          setParseStatusMsg(
            `Đang xử lý song song ${targetPages.length} trang (${completedPages}/${targetPages.length} trang)...`,
          );
          return data as ParsedExamResponse;
        });

        const mergedQuestions: ParsedExamResponse['questions'] = [];
        const mergedNoise = new Set<string>();
        const seenStems = new Set<string>();

        for (const br of batchResponses) {
          for (const n of br.filteredNoise || []) {
            if (n.trim()) mergedNoise.add(n.trim());
          }
          for (const q of br.questions || []) {
            const stemKey = (q.stem || '').trim().toLowerCase().slice(0, 75);
            if (stemKey && seenStems.has(stemKey)) continue;
            if (stemKey) seenStems.add(stemKey);
            mergedQuestions.push(q);
          }
        }

        const firstMeta = batchResponses[0];
        const mergedResponse: ParsedExamResponse = {
          examTitle: firstMeta?.examTitle || examTitle,
          subject: firstMeta?.subject || subject,
          grade: firstMeta?.grade || grade,
          durationMinutes: firstMeta?.durationMinutes || durationMinutes,
          filteredNoise: Array.from(mergedNoise),
          questions: mergedQuestions,
        };

        await normalizeParsedIntoQuestions(mergedResponse, pages);
        const sec = ((performance.now() - startedAt) / 1000).toFixed(1);
        setParseStatusMsg(
          `Hoàn tất trong ${sec}s (${targetPages.length} trang): tách ${mergedQuestions.length} câu hỏi & tự động cắt hình.`,
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Lỗi phân tích AI.');
      setParseStatusMsg(null);
    } finally {
      setIsParsing(false);
    }
  };

  const handleFastAutoCropFigures = async () => {
    if (pages.length === 0 || questions.length === 0) {
      setErrorMsg('Cần có cả danh sách câu hỏi và ảnh/PDF trang đề để cắt hình.');
      return;
    }
    setIsCroppingFigures(true);
    setErrorMsg(null);
    const startedAt = performance.now();
    setParseStatusMsg('AI đang định vị nhanh vùng hình vẽ trên các trang đề...');

    try {
      const targetPages = pages.slice(0, 12);
      const batches: UploadedExamPage[][] = [];
      for (let i = 0; i < targetPages.length; i += 3) {
        batches.push(targetPages.slice(i, i + 3));
      }

      const qPayload = questions.map((q) => ({ order: q.order, stem: q.stem }));
      const batchResults = await runConcurrentBatches(batches, 3, async (batch) => {
        const res = await fetch('/api/detect-figures', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            questions: qPayload,
            totalPages: targetPages.length,
            pages: batch.map((p) => ({
              pageIndex: p.pageIndex,
              mimeType: p.mimeType,
              dataBase64: p.aiBase64 || p.base64,
            })),
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Không thể định vị hình ảnh.');
        return (data.detections || []) as Array<{
          questionOrder: number;
          hasFigure: boolean;
          figurePageIndex?: number;
          figureBox?: { ymin: number; xmin: number; ymax: number; xmax: number };
        }>;
      });

      const detectionByOrder = new Map<
        number,
        { pageIdx: number; box: { ymin: number; xmin: number; ymax: number; xmax: number } }
      >();
      for (const list of batchResults) {
        for (const d of list) {
          if (d.hasFigure && d.figureBox && !detectionByOrder.has(d.questionOrder)) {
            const idx = Math.max(
              0,
              Math.min(pages.length - 1, d.figurePageIndex ?? 0),
            );
            detectionByOrder.set(d.questionOrder, { pageIdx: idx, box: d.figureBox });
          }
        }
      }

      const cropEntries = await Promise.all(
        Array.from(detectionByOrder.entries()).map(async ([order, info]) => {
          const targetPage = pages[info.pageIdx];
          if (!targetPage) return null;
          try {
            const croppedUrl = await cropFigureFromPage(targetPage.dataUrl, info.box);
            return { order, croppedUrl, pageIdx: info.pageIdx, box: info.box };
          } catch {
            return null;
          }
        }),
      );

      const croppedMap = new Map(
        cropEntries
          .filter((e): e is NonNullable<typeof e> => Boolean(e))
          .map((e) => [e.order, e]),
      );

      if (croppedMap.size > 0) {
        setQuestions((prev) =>
          prev.map((q) => {
            const hit = croppedMap.get(q.order);
            if (!hit) return q;
            return {
              ...q,
              imageUrl: hit.croppedUrl,
              figurePageIndex: hit.pageIdx,
              figureBox: hit.box,
            };
          }),
        );
      }

      const sec = ((performance.now() - startedAt) / 1000).toFixed(1);
      setParseStatusMsg(
        `Đã tự động cắt & gắn ${croppedMap.size} hình minh họa trong ${sec}s.`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Lỗi cắt hình tự động.');
    } finally {
      setIsCroppingFigures(false);
    }
  };

  const getQuestionIssues = (q: ExamQuestion): string[] => {
    const issues: string[] = [];
    if (!q.stem.trim()) issues.push('Thiếu đề bài');
    if (q.type === 'mcq') {
      if (q.options.some((o) => !o.text.trim())) issues.push('Thiếu nội dung đáp án A/B/C/D');
      if (!q.correctOption) issues.push('Chưa chọn đáp án đúng');
    } else if (q.type === 'true_false') {
      if (q.statements.length !== 4 || q.statements.some((s) => !s.text.trim())) {
        issues.push('Đúng/Sai phải đủ 4 mệnh đề a, b, c, d');
      }
    } else {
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

  const reindexQuestions = (list: ExamQuestion[]): ExamQuestion[] =>
    list.map((q, idx) => ({ ...q, order: idx + 1 }));

  const handleAutoFilterBroken = () => {
    const removed: string[] = [];
    const kept = questions.filter((q) => {
      const broken = !q.stem.trim() || (q.type === 'mcq' && q.options.every((o) => !o.text.trim()));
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

  const handleDeleteSelected = () => {
    if (selectedIds.length === 0) return;
    const kept = questions.filter((q) => !selectedIds.includes(q.id));
    setFilteredNoise((prev) => [
      ...prev,
      `Admin đã lọc bỏ thủ công ${selectedIds.length} câu hỏi.`,
    ]);
    setQuestions(reindexQuestions(kept));
    setSelectedIds([]);
  };

  const addBlankQuestion = (type: QuestionType) => {
    const part: ExamPart = type === 'true_false' ? 'II' : type === 'short_answer' ? 'III' : 'I';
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
      points: part === 'II' ? 1.0 : part === 'III' ? 0.5 : 0.25,
    };
    setQuestions((prev) => [...prev, newQ]);
  };

  const updateQuestion = (qId: string, updater: (q: ExamQuestion) => ExamQuestion) => {
    setQuestions((prev) => prev.map((q) => (q.id === qId ? updater(q) : q)));
  };

  const changeQuestionType = (qId: string, newType: QuestionType) => {
    updateQuestion(qId, (q) => {
      const part: ExamPart =
        newType === 'true_false' ? 'II' : newType === 'short_answer' ? 'III' : 'I';
      return {
        ...q,
        type: newType,
        part,
        points: part === 'II' ? 1.0 : part === 'III' ? 0.5 : 0.25,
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
  };

  const handleUploadSingleQuestionImage = async (
    qId: string,
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await compressQuestionImage(file);
      updateQuestion(qId, (q) => ({
        ...q,
        imageUrl: dataUrl,
        figureBox: undefined,
        figurePageIndex: undefined,
        qualityWarning: undefined,
      }));
    } catch {
      setErrorMsg('Không thể tải hình minh họa cho câu hỏi.');
    } finally {
      e.target.value = '';
    }
  };

  const handlePasteQuestionImage = async (qId: string, e: React.ClipboardEvent) => {
    const imgFiles = extractClipboardImageFiles(e);
    if (imgFiles.length === 0) return;
    e.preventDefault();
    e.stopPropagation();
    setErrorMsg(null);
    try {
      const dataUrl = await compressQuestionImage(imgFiles[0]);
      updateQuestion(qId, (q) => ({
        ...q,
        imageUrl: dataUrl,
        figureBox: undefined,
        figurePageIndex: undefined,
        qualityWarning: undefined,
      }));
      setParseStatusMsg('Đã dán ảnh trực tiếp vào câu hỏi.');
    } catch {
      setErrorMsg('Không thể xử lý ảnh vừa dán vào câu hỏi.');
    }
  };

  const handlePasteQuestionImageFromClipboardApi = async (qId: string) => {
    setErrorMsg(null);
    try {
      if (!navigator.clipboard || !navigator.clipboard.read) {
        setErrorMsg('Trình duyệt chưa hỗ trợ nút đọc Clipboard — hãy click vào khung dán ảnh của câu hỏi và nhấn Ctrl+V.');
        return;
      }
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const imgType = item.types.find((t) => t.startsWith('image/'));
        if (imgType) {
          const blob = await item.getType(imgType);
          const file = new File([blob], 'pasted-figure.png', { type: imgType });
          const dataUrl = await compressQuestionImage(file);
          updateQuestion(qId, (q) => ({
            ...q,
            imageUrl: dataUrl,
            figureBox: undefined,
            figurePageIndex: undefined,
            qualityWarning: undefined,
          }));
          setParseStatusMsg('Đã dán ảnh từ clipboard vào câu hỏi.');
          return;
        }
      }
      setErrorMsg('Trong clipboard hiện không có hình ảnh. Hãy chụp/sao chép ảnh rồi thử lại.');
    } catch {
      setErrorMsg('Hãy click vào ô "Dán ảnh trực tiếp (Ctrl+V)" trên câu hỏi và nhấn Ctrl+V (hoặc Cmd+V).');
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

    const trimmedPdf = pdfUrl.trim();
    if (trimmedPdf && !getSafePdfHref(trimmedPdf)) {
      setErrorMsg('Đường dẫn PDF cần bắt đầu bằng https://, http:// hoặc tải file .pdf hợp lệ.');
      return;
    }

    setIsSaving(true);
    setErrorMsg(null);
    try {
      const counts = buildExamSummaryCounts(questions);
      const id = await saveExamWithQuestions({
        user,
        examId: editingExam?.exam.id,
        examMeta: {
          title: examTitle.trim(),
          subject,
          grade,
          sourceCode,
          description: description.trim() || `Đề ${subject} gồm ${counts.totalQuestions} câu chuẩn cấu trúc 3 phần.`,
          durationMinutes: Number(durationMinutes) || 90,
          status: saveAsPersonal ? 'published' : status,
          pdfUrl: trimmedPdf || '',
          pdfFileName: pdfFileName.trim() || (trimmedPdf ? 'de-thi.pdf' : ''),
          showScoreToStudent,
          ...counts,
        },
        questions: reindexQuestions(questions),
        saveAsPersonal,
      });
      onExamSaved(id, saveAsPersonal);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Lỗi khi lưu đề thi.');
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
      durationMinutes: Number(durationMinutes) || 90,
      status: 'draft',
      pdfUrl: pdfUrl.trim() || undefined,
      pdfFileName: pdfFileName.trim() || undefined,
      showScoreToStudent,
      ...counts,
      authorId: user?.uid || 'preview',
      isSample: true,
    };
    onPreviewInExamRoom(previewExam, reindexQuestions(questions));
  };

  return (
    <div className="space-y-6">
      {/* Editing Existing Exam Banner */}
      {editingExam && (
        <div className="bg-blue-50 border border-blue-200 rounded-xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs sm:text-sm text-blue-900">
            <strong>Đang chỉnh sửa &amp; gắn lời giải LaTeX:</strong> {editingExam.exam.title}
          </div>
          {onClearEditingExam && (
            <button
              type="button"
              onClick={() => {
                onClearEditingExam();
                setQuestions([]);
                setExpandedExplanationIds([]);
                setPdfUrl('');
                setPdfFileName('');
                setShowScoreToStudent(true);
                setExamTitle('Đề thi thử THPT Quốc Gia 2026 — Đề mới');
                setParseStatusMsg(null);
              }}
              className="px-3 py-1.5 rounded-lg bg-white border border-blue-200 text-xs font-semibold text-blue-800 hover:bg-blue-100"
            >
              Chuyển sang tạo đề mới
            </button>
          )}
        </div>
      )}

      {/* Studio Header */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-100">
          <div>
            <div className="text-xs font-medium text-blue-700 mb-1">
              {adminFlag
                ? 'Quyền Quản trị viên · Xuất bản đề chính thức lên hệ thống'
                : 'Trình soạn & Tách lọc đề thông minh · Lưu vào kho đề cá nhân'}
            </div>
            <h2 className="text-2xl font-display font-bold text-slate-900">
              Nhập đề, tự lọc nhiễu &amp; cắt hình từ đề bài
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setRawText(SAMPLE_MESSY_EXAM_TEXT)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <FileText className="w-3.5 h-3.5" />
              Nạp đề mẫu lộn xộn
            </button>
            <button
              type="button"
              onClick={() => setRawText(SAMPLE_LATEX_EXAM_TEXT)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-blue-200 bg-blue-50 text-xs font-medium text-blue-700 hover:bg-blue-100 whitespace-nowrap shrink-0"
            >
              <Code2 className="w-3.5 h-3.5" />
              Nạp mẫu LaTeX (.tex)
            </button>
            {questions.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => setPdfModalConfig({ open: true, includeAnswers: false })}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-blue-200 bg-blue-50 text-xs font-semibold text-blue-800 hover:bg-blue-100 whitespace-nowrap shrink-0"
                  title="Tổng hợp toàn bộ câu hỏi hiện tại thành file PDF A4 để học sinh hoặc giảng viên in ra"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Xuất / In PDF đề
                </button>
                <button
                  type="button"
                  onClick={handlePreviewExam}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  <Play className="w-3.5 h-3.5 text-blue-700" />
                  Thi thử ngay
                </button>
              </>
            )}
          </div>
        </div>

        {/* Two-Column Input: Upload Pages/PDF + Paste Raw Exam Text */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Upload Images / PDF */}
          <div
            className="lg:col-span-5 flex flex-col gap-3"
            onPaste={handlePasteExamImage}
          >
            <label className="text-xs font-semibold text-slate-700">
              1. Tải ảnh đề thi, PDF, file .tex hoặc Ctrl+V dán ảnh
            </label>
            <label
              tabIndex={0}
              className="border-2 border-dashed border-slate-300 hover:border-blue-500 focus:outline-none focus:border-blue-600 rounded-xl p-5 bg-slate-50/70 cursor-pointer transition-colors flex flex-col items-center justify-center text-center gap-2 min-h-[140px]"
            >
              <Upload className="w-6 h-6 text-blue-700" />
              <div className="text-sm font-medium text-slate-800">
                Chọn PDF, ảnh trang đề, file .tex hoặc Ctrl+V
              </div>
              <span className="text-xs text-slate-500">
                Hỗ trợ tách từ ảnh đề, file LaTeX (.tex) và khoanh cắt hình minh họa
              </span>
              <input
                type="file"
                accept="application/pdf,image/*,.tex,.txt"
                multiple
                onChange={handleUploadPages}
                className="hidden"
              />
            </label>

            {pages.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs text-slate-600">
                  <span>Đã nạp {pages.length} trang</span>
                  <button
                    type="button"
                    onClick={() => setPages([])}
                    className="text-red-600 hover:underline font-medium"
                  >
                    Xóa tất cả trang
                  </button>
                </div>
                <div className="flex gap-2.5 overflow-x-auto pb-1 pt-1">
                  {pages.map((p) => (
                    <div
                      key={p.pageIndex}
                      className="relative shrink-0 w-20 border border-slate-200 rounded-lg overflow-hidden bg-white group"
                    >
                      <button
                        type="button"
                        onClick={() => handleRemoveExamPage(p.pageIndex)}
                        title={`Xóa trang ${p.pageIndex + 1}`}
                        className="absolute top-1 right-1 z-10 w-5 h-5 rounded-full bg-slate-900/75 text-white hover:bg-red-600 flex items-center justify-center transition-colors"
                      >
                        <X className="w-3 h-3" />
                      </button>
                      <img
                        src={p.dataUrl}
                        alt={p.label}
                        className="w-20 h-24 object-cover"
                      />
                      <div className="px-1.5 py-1 text-[10px] text-slate-600 truncate">
                        Trang {p.pageIndex + 1}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Paste Raw Messy Text / LaTeX */}
          <div className="lg:col-span-7 flex flex-col gap-3">
            <label className="text-xs font-semibold text-slate-700">
              2. Dán văn bản đề thi, mã nguồn LaTeX (\begin&#123;ex&#125;...) hoặc ảnh (Ctrl+V)
            </label>
            <textarea
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              onPaste={handlePasteExamImage}
              rows={7}
              placeholder="Dán đề Word/PDF, dán mẫu đề LaTeX (\begin{ex}...\choice...\end{ex}), hoặc nhấn Ctrl+V dán trực tiếp ảnh chụp đề thi..."
              className="w-full rounded-xl border border-slate-300 bg-white p-3.5 text-sm text-slate-800 leading-relaxed focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={isParsing}
                  onClick={handleCreateFromLatex}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-blue-200 bg-blue-50 text-xs font-semibold text-blue-800 hover:bg-blue-100 transition-colors whitespace-nowrap shrink-0"
                >
                  <Code2 className="w-4 h-4 text-blue-700" />
                  Tạo câu từ mẫu LaTeX
                </button>
                <button
                  type="button"
                  disabled={isParsing}
                  onClick={handleInstantLocalParse}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                >
                  <Wand2 className="w-4 h-4 text-slate-700" />
                  Tách lọc nhanh (Tức thì)
                </button>
                <button
                  type="button"
                  disabled={isParsing}
                  onClick={handleAiParse}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 text-white text-xs font-semibold hover:bg-blue-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                >
                  <Sparkles className="w-4 h-4" />
                  {isParsing ? 'AI đang tách lọc đề...' : 'Tách câu & Cắt hình bằng AI'}
                </button>
              </div>
              {questions.length > 0 && (
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={appendOnParse}
                    onChange={(e) => setAppendOnParse(e.target.checked)}
                    className="w-3.5 h-3.5 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                  />
                  <span>Thêm nối tiếp vào đề hiện tại</span>
                </label>
              )}
            </div>
          </div>
        </div>

        {/* Feedback & Noise Log */}
        {errorMsg && (
          <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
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
                  : `Xem ${filteredNoise.length} mục nhiễu/trùng đã lọc bỏ`}
              </button>
            )}
          </div>
        )}

        {showNoiseLog && filteredNoise.length > 0 && (
          <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-2">
            <div className="text-xs font-semibold text-slate-700">
              Các tiêu đề thừa, watermark hoặc câu trùng đã được hệ thống tự động lọc bỏ:
            </div>
            <ul className="text-xs text-slate-600 space-y-1 max-h-40 overflow-y-auto list-disc pl-5">
              {filteredNoise.map((item, idx) => (
                <li key={idx}>{item}</li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* Exam Metadata & Question Workbench */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 pb-5 border-b border-slate-100">
          <div className="md:col-span-5 space-y-1.5">
            <label className="text-xs font-semibold text-slate-600">Tên đề thi</label>
            <input
              type="text"
              value={examTitle}
              onChange={(e) => setExamTitle(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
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
            <label className="text-xs font-semibold text-slate-600">Phút</label>
            <input
              type="number"
              min={5}
              max={240}
              value={durationMinutes}
              onChange={(e) => setDurationMinutes(Number(e.target.value))}
              className="w-full px-2.5 py-2 rounded-lg border border-slate-300 text-sm font-mono-code text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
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

        {/* Attached PDF for Pre-Exam Download & Student Score Visibility */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 p-4 rounded-xl bg-slate-50 border border-slate-200">
          <div className="lg:col-span-8 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5 text-blue-700" />
                <span>File PDF đề thi / tài liệu cho học sinh tải ở đầu bài (tùy chọn)</span>
              </label>
              {pdfUrl && (
                <button
                  type="button"
                  onClick={() => {
                    setPdfUrl('');
                    setPdfFileName('');
                  }}
                  className="text-xs font-medium text-red-600 hover:underline"
                >
                  Gỡ file PDF
                </button>
              )}
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={pdfUrl.startsWith('data:') ? '' : pdfUrl}
                onChange={(e) => {
                  setPdfUrl(e.target.value);
                  if (!pdfFileName && e.target.value.trim()) {
                    setPdfFileName('de-thi.pdf');
                  }
                }}
                placeholder={
                  pdfUrl.startsWith('data:')
                    ? `Đã đính kèm file: ${pdfFileName || 'de-thi.pdf'}`
                    : 'Dán link PDF (Google Drive / URL trực tiếp) hoặc tải file .pdf bên cạnh...'
                }
                disabled={pdfUrl.startsWith('data:')}
                className="flex-1 px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs sm:text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600 disabled:bg-emerald-50 disabled:text-emerald-800 disabled:font-medium"
              />
              <label className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg border border-blue-200 bg-blue-50 text-xs font-semibold text-blue-800 hover:bg-blue-100 cursor-pointer whitespace-nowrap shrink-0">
                <Upload className="w-3.5 h-3.5" />
                <span>{uploadingPdf ? 'Đang tải PDF...' : 'Chọn file PDF'}</span>
                <input
                  type="file"
                  accept="application/pdf,.pdf"
                  disabled={uploadingPdf}
                  onChange={handleAttachPdfFile}
                  className="hidden"
                />
              </label>
            </div>

            {getSafePdfHref(pdfUrl) && (
              <div className="flex flex-wrap items-center gap-3 text-xs text-emerald-700">
                <span className="font-medium">
                  Đã gắn PDF: {pdfFileName || 'de-thi.pdf'}
                </span>
                <a
                  href={getSafePdfHref(pdfUrl)!}
                  download={pdfFileName || 'de-thi.pdf'}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold text-blue-700 hover:underline"
                >
                  Kiểm tra tải thử PDF
                </a>
              </div>
            )}
          </div>

          <div className="lg:col-span-4 flex flex-col justify-center gap-2 lg:border-l lg:border-slate-200 lg:pl-4">
            <label className="flex items-start gap-2.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={showScoreToStudent}
                onChange={(e) => setShowScoreToStudent(e.target.checked)}
                className="mt-0.5 w-4 h-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
              />
              <div className="space-y-0.5">
                <div className="text-xs font-semibold text-slate-900">
                  Hiện điểm cho học sinh khi làm xong
                </div>
                <p className="text-[11px] text-slate-500 leading-snug">
                  {showScoreToStudent
                    ? 'Học sinh xem được tổng điểm, đáp án đúng/sai và lời giải ngay sau khi nộp bài.'
                    : 'Ẩn điểm và đáp án khỏi học sinh; chỉ Admin xem được chi tiết từng câu.'}
                </p>
              </div>
            </label>
          </div>
        </div>

        {/* Dedicated Answer Key Importer */}
        <div
          className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-4"
          onPaste={handlePasteAnswerKeyImage}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-blue-700" />
              <div>
                <h3 className="text-sm font-display font-bold text-slate-900">
                  Nạp bảng đáp án cho đề này
                </h3>
                <p className="text-xs text-slate-500">
                  Dán chữ đáp án, dán trực tiếp ảnh chụp bảng đáp án (Ctrl+V) hoặc tải ảnh/PDF để tự động điền vào các câu hỏi.
                </p>
              </div>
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
                title="Cách đánh số câu trong bảng đáp án"
              >
                <option value="smart">Khớp thông minh (Tự nhận diện)</option>
                <option value="per_part">Đánh số lại theo từng Phần (I, II, III)</option>
                <option value="continuous">Đánh số liên tục (Câu 1 → N)</option>
              </select>

              <button
                type="button"
                onClick={() =>
                  setAnswerKeyText(
                    `PHẦN I\n1.A 2.B 3.C 4.D\nPHẦN II\n1. Đ-S-Đ-Đ\n2. ĐĐSS\nPHẦN III\n1. 12\n2. -1,5`,
                  )
                }
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-100"
              >
                Nạp mẫu đáp án
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-stretch">
            <div className="lg:col-span-8">
              <textarea
                value={answerKeyText}
                onChange={(e) => setAnswerKeyText(e.target.value)}
                onPaste={handlePasteAnswerKeyImage}
                rows={3}
                placeholder="Dán chữ đáp án (1.A 2.B · 1. Đ-S-Đ-Đ · -1,5) hoặc nhấn Ctrl+V dán trực tiếp ảnh bảng đáp án vào đây..."
                className="w-full h-full rounded-lg border border-slate-300 bg-white p-3 text-xs sm:text-sm font-mono-code text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <div className="lg:col-span-4 flex flex-col justify-between gap-2">
              <label
                tabIndex={0}
                className="flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-dashed border-slate-300 bg-white hover:border-blue-500 focus:outline-none focus:border-blue-600 cursor-pointer text-xs font-medium text-slate-700"
              >
                <Upload className="w-3.5 h-3.5 text-blue-700" />
                <span>
                  {answerKeyPages.length > 0
                    ? `Thêm ảnh/PDF (${answerKeyPages.length} đã nạp)`
                    : 'Tải ảnh / PDF hoặc Ctrl+V'}
                </span>
                <input
                  type="file"
                  accept="application/pdf,image/*"
                  multiple
                  onChange={handleUploadAnswerKeyPages}
                  className="hidden"
                />
              </label>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isParsingAnswerKey || !answerKeyText.trim()}
                  onClick={handleApplyAnswerKeyLocal}
                  className="flex-1 px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-40 whitespace-nowrap"
                >
                  Áp dụng nhanh
                </button>
                <button
                  type="button"
                  disabled={
                    isParsingAnswerKey || (!answerKeyText.trim() && answerKeyPages.length === 0)
                  }
                  onClick={handleApplyAnswerKeyAi}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-blue-700 text-white text-xs font-semibold hover:bg-blue-800 disabled:opacity-40 whitespace-nowrap"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  {isParsingAnswerKey ? 'Đang đọc...' : 'Đọc bằng AI'}
                </button>
              </div>
            </div>
          </div>

          {answerKeyPages.length > 0 && (
            <div className="space-y-2 pt-1">
              <div className="flex items-center justify-between text-xs text-slate-600">
                <span>Ảnh bảng đáp án đã nạp ({answerKeyPages.length} trang)</span>
                <button
                  type="button"
                  onClick={() => setAnswerKeyPages([])}
                  className="text-red-600 hover:underline font-medium"
                >
                  Xóa tất cả ảnh đáp án
                </button>
              </div>
              <div className="flex gap-2.5 overflow-x-auto pb-1">
                {answerKeyPages.map((p) => (
                  <div
                    key={p.pageIndex}
                    className="relative shrink-0 w-20 border border-slate-200 rounded-lg overflow-hidden bg-white"
                  >
                    <button
                      type="button"
                      onClick={() => handleRemoveAnswerKeyPage(p.pageIndex)}
                      title={`Xóa ảnh đáp án ${p.pageIndex + 1}`}
                      className="absolute top-1 right-1 z-10 w-5 h-5 rounded-full bg-slate-900/75 text-white hover:bg-red-600 flex items-center justify-center transition-colors"
                    >
                      <X className="w-3 h-3" />
                    </button>
                    <img
                      src={p.dataUrl}
                      alt={p.label}
                      className="w-20 h-24 object-cover"
                    />
                    <div className="px-1.5 py-1 text-[10px] text-slate-600 truncate">
                      Đáp án {p.pageIndex + 1}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {answerKeyStatus && (
            <div className="text-xs font-medium text-emerald-700 flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span>{answerKeyStatus}</span>
            </div>
          )}
        </div>

        {/* Question Filter & Quality Control Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(
                [
                  { id: 'all', label: `Tất cả (${questions.length})` },
                  {
                    id: 'I',
                    label: `Phần I ABCD (${questions.filter((q) => q.part === 'I').length})`,
                  },
                  {
                    id: 'II',
                    label: `Phần II Đ/S (${questions.filter((q) => q.part === 'II').length})`,
                  },
                  {
                    id: 'III',
                    label: `Phần III Ngắn (${questions.filter((q) => q.part === 'III').length})`,
                  },
                  { id: 'issues', label: `Cần rà soát (${issueCount})` },
                ] as const
              ).map((tab) => (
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
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {questions.length > 0 && pages.length > 0 && (
              <button
                type="button"
                disabled={isCroppingFigures || isParsing}
                onClick={handleFastAutoCropFigures}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-blue-200 bg-blue-50 text-xs font-semibold text-blue-700 hover:bg-blue-100 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Crop className="w-3.5 h-3.5" />
                {isCroppingFigures ? 'Đang cắt hình...' : 'Cắt hình tự động (Nhanh)'}
              </button>
            )}
            {questions.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => setPdfModalConfig({ open: true, includeAnswers: false })}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 whitespace-nowrap shrink-0"
                  title="Tổng hợp file PDF đề thi (chỉ đề bài) cho học sinh in"
                >
                  <Printer className="w-3.5 h-3.5" />
                  PDF Học sinh
                </button>
                <button
                  type="button"
                  onClick={() => setPdfModalConfig({ open: true, includeAnswers: true })}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-blue-200 bg-blue-50 text-xs font-semibold text-blue-800 hover:bg-blue-100 whitespace-nowrap shrink-0"
                  title="Tổng hợp file PDF đề thi kèm đáp án & lời giải chi tiết cho giảng viên"
                >
                  <FileText className="w-3.5 h-3.5" />
                  PDF Giảng viên (kèm đáp án)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const allOpen = questions.every((q) => expandedExplanationIds.includes(q.id));
                    setExpandedExplanationIds(allOpen ? [] : questions.map((q) => q.id));
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-blue-200 bg-blue-50 text-xs font-semibold text-blue-700 hover:bg-blue-100 whitespace-nowrap shrink-0"
                >
                  <BookOpen className="w-3.5 h-3.5" />
                  {questions.every((q) => expandedExplanationIds.includes(q.id))
                    ? 'Thu gọn ô lời giải'
                    : `Gắn lời giải LaTeX (${questions.filter((q) => Boolean(q.explanation?.trim())).length}/${questions.length})`}
                </button>
              </>
            )}
            {questions.length > 0 && (
              <button
                type="button"
                onClick={handleAutoFilterBroken}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <Filter className="w-3.5 h-3.5" />
                Tự lọc câu rỗng
              </button>
            )}
            {selectedIds.length > 0 && (
              <button
                type="button"
                onClick={handleDeleteSelected}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-700 whitespace-nowrap shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Xóa {selectedIds.length} câu đã chọn
              </button>
            )}

            <button
              type="button"
              onClick={() => addBlankQuestion('mcq')}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              ABCD
            </button>
            <button
              type="button"
              onClick={() => addBlankQuestion('true_false')}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Đúng/Sai
            </button>
            <button
              type="button"
              onClick={() => addBlankQuestion('short_answer')}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Trả lời ngắn
            </button>
          </div>
        </div>

        {/* Questions List */}
        {filteredQuestions.length === 0 ? (
          <div className="border border-dashed border-slate-300 rounded-xl p-10 text-center space-y-3">
            <Layers className="w-8 h-8 text-slate-400 mx-auto" />
            <div className="text-sm font-semibold text-slate-800">
              Chưa có câu hỏi nào trong trình biên tập
            </div>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Hãy tải file PDF/ảnh đề thi hoặc dán văn bản ở trên rồi bấm Tách câu, hoặc bấm &quot;Nạp đề mẫu lộn xộn&quot; để kiểm tra khả năng tự lọc và chuẩn hóa 3 dạng câu hỏi.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {filteredQuestions.map((q) => {
              const issues = getQuestionIssues(q);
              const isSelected = selectedIds.includes(q.id);
              const showMathPreview = previewMathIds.includes(q.id);
              const showExplanation =
                expandedExplanationIds.includes(q.id) || Boolean(q.explanation?.trim());

              return (
                <div
                  key={q.id}
                  onPaste={(e) => handlePasteQuestionImage(q.id, e)}
                  className={`border rounded-xl p-5 space-y-4 transition-colors ${
                    issues.length > 0
                      ? 'border-amber-300 bg-amber-50/20'
                      : 'border-slate-200 bg-white'
                  }`}
                >
                  {/* Question Card Header */}
                  <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
                    <div className="flex items-center gap-3">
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
                        className="px-2.5 py-1 rounded-md border border-slate-200 text-xs font-medium text-slate-600 hover:bg-slate-50"
                      >
                        {showMathPreview ? 'Sửa văn bản' : 'Xem công thức'}
                      </button>

                      <button
                        type="button"
                        onClick={() => handlePasteQuestionImageFromClipboardApi(q.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-emerald-200 bg-emerald-50 text-xs font-medium text-emerald-800 hover:bg-emerald-100"
                        title="Dán ảnh đang có trong clipboard vào câu này"
                      >
                        <ClipboardPaste className="w-3.5 h-3.5" />
                        Dán ảnh
                      </button>

                      {(pages.length > 0 || q.imageUrl) && (
                        <button
                          type="button"
                          onClick={() => setCropTargetQuestionId(q.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-blue-200 bg-blue-50 text-xs font-medium text-blue-700 hover:bg-blue-100"
                        >
                          <Crop className="w-3.5 h-3.5" />
                          {q.imageUrl ? 'Cắt / Chỉnh ảnh' : 'Cắt hình từ đề'}
                        </button>
                      )}

                      <label className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer">
                        <ImagePlus className="w-3.5 h-3.5" />
                        Ảnh riêng
                        <input
                          type="file"
                          accept="image/*"
                          onChange={(e) => handleUploadSingleQuestionImage(q.id, e)}
                          className="hidden"
                        />
                      </label>

                      <button
                        type="button"
                        onClick={() =>
                          setExpandedExplanationIds((prev) =>
                            prev.includes(q.id)
                              ? prev.filter((id) => id !== q.id)
                              : [...prev, q.id],
                          )
                        }
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-xs font-medium transition-colors ${
                          q.explanation?.trim()
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        <BookOpen className="w-3.5 h-3.5" />
                        {q.explanation?.trim() ? 'Đã gắn lời giải' : 'Gắn lời giải LaTeX'}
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
                    <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-sm text-slate-900">
                      <MathText text={q.stem} />
                    </div>
                  ) : (
                    <textarea
                      value={q.stem}
                      onChange={(e) =>
                        updateQuestion(q.id, (cur) => ({ ...cur, stem: e.target.value }))
                      }
                      rows={2}
                      placeholder="Nhập nội dung câu hỏi (hỗ trợ LaTeX $...$, hoặc nhấn Ctrl+V dán ảnh minh họa)..."
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  )}

                  {/* Per-Question Diagram Preview + Direct Clipboard Image Paste Zone */}
                  {q.imageUrl ? (
                    <div className="flex flex-wrap items-start justify-between gap-4 p-3 rounded-lg bg-slate-50 border border-slate-200">
                      <div className="flex items-start gap-4">
                        <img
                          src={q.imageUrl}
                          alt={`Hình câu ${q.order}`}
                          className="max-h-44 rounded border border-slate-200 bg-white object-contain"
                        />
                        <div className="space-y-2">
                          <div
                            tabIndex={0}
                            onPaste={(e) => handlePasteQuestionImage(q.id, e)}
                            className="px-3 py-1.5 rounded-md border border-dashed border-slate-300 bg-white text-xs text-slate-600 cursor-pointer focus:outline-none focus:border-blue-600 focus:ring-1 focus:ring-blue-600"
                          >
                            Click vào đây &amp; nhấn Ctrl+V để thay bằng ảnh khác
                          </div>
                          <div className="flex flex-wrap items-center gap-3">
                            <button
                              type="button"
                              onClick={() => setCropTargetQuestionId(q.id)}
                              className="text-xs font-semibold text-blue-700 hover:underline"
                            >
                              Cắt / Chỉnh lại ảnh này
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                updateQuestion(q.id, (cur) => ({
                                  ...cur,
                                  imageUrl: undefined,
                                  figureBox: undefined,
                                  figurePageIndex: undefined,
                                }))
                              }
                              className="text-xs font-medium text-red-600 hover:underline"
                            >
                              Gỡ hình
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div
                      tabIndex={0}
                      onPaste={(e) => handlePasteQuestionImage(q.id, e)}
                      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg border border-dashed border-slate-300 bg-slate-50/70 text-xs text-slate-600 cursor-pointer hover:border-blue-400 focus:outline-none focus:border-blue-600 focus:bg-blue-50/30 transition-colors"
                    >
                      <span className="flex items-center gap-2">
                        <ClipboardPaste className="w-3.5 h-3.5 text-slate-500" />
                        <span>
                          Click vào ô này rồi nhấn <strong>Ctrl+V</strong> để dán ảnh trực tiếp cho Câu {q.order}
                        </span>
                      </span>
                      {q.qualityWarning && (
                        <span className="text-amber-700 font-medium">{q.qualityWarning}</span>
                      )}
                    </div>
                  )}

                  {/* Type-specific strict form editor */}
                  {q.type === 'mcq' && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {q.options.map((opt) => {
                        const isCorrect = q.correctOption === opt.key;
                        return (
                          <div
                            key={opt.key}
                            className={`flex items-center gap-2.5 p-2.5 rounded-lg border ${
                              isCorrect
                                ? 'border-emerald-500 bg-emerald-50/40'
                                : 'border-slate-200 bg-white'
                            }`}
                          >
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
                              <div className="flex-1 text-sm text-slate-900 py-0.5 min-h-[24px]">
                                {opt.text ? (
                                  <MathText text={opt.text} />
                                ) : (
                                  <span className="text-slate-400 italic">
                                    Trống (bấm &quot;Sửa văn bản&quot; để nhập)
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
                                placeholder={`Nội dung đáp án ${opt.key}`}
                                className="flex-1 text-sm text-slate-900 bg-transparent focus:outline-none"
                              />
                            )}
                          </div>
                        );
                      })}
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
                    <div className="flex flex-wrap items-center gap-4 p-3 rounded-lg bg-slate-50 border border-slate-200">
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
                            className="w-7 h-8 rounded border border-slate-300 bg-white font-mono-code text-xs font-semibold flex items-center justify-center text-slate-800"
                          >
                            {(q.shortAnswer || '')[slot] || '·'}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                  {showExplanation && (
                    <div className="rounded-xl border border-blue-200 bg-blue-50/30 p-3.5 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-blue-900">
                          <BookOpen className="w-3.5 h-3.5 text-blue-700" />
                          <span>Lời giải chi tiết bằng mã LaTeX (hiển thị sau khi học sinh nộp bài)</span>
                        </div>
                        {q.explanation?.trim() && (
                          <button
                            type="button"
                            onClick={() =>
                              updateQuestion(q.id, (cur) => ({ ...cur, explanation: '' }))
                            }
                            className="text-[11px] font-medium text-slate-500 hover:text-red-600"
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
                          rows={4}
                          placeholder="Nhập lời giải chi tiết bằng LaTeX. Ví dụ: Ta có $y' = 3x^2 - 3 = 0 \\Leftrightarrow x = \\pm 1$..."
                          className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white font-mono-code text-xs sm:text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
                        />

                        <div className="p-3 rounded-lg bg-white border border-slate-200 text-xs sm:text-sm text-slate-800 min-h-[100px]">
                          <div className="text-[11px] font-semibold text-slate-400 mb-1.5">
                            Xem trước hiển thị công thức:
                          </div>
                          {q.explanation?.trim() ? (
                            <MathText text={q.explanation} />
                          ) : (
                            <span className="text-slate-400 italic">
                              Nhập mã LaTeX ở bên trái để xem trước công thức hiển thị cho học sinh.
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Save Actions Footer */}
        <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-4">
          <div className="text-xs text-slate-500">
            {adminFlag
              ? 'Tài khoản Quản trị viên: Bạn có thể xuất bản lên thư viện đề chung hoặc lưu riêng.'
              : 'Lưu đề thi vào kho đề cá nhân của bạn để luyện thi bất kỳ lúc nào.'}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {questions.length > 0 && (
              <button
                type="button"
                onClick={() => setPdfModalConfig({ open: true, includeAnswers: false })}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white text-xs sm:text-sm font-semibold text-slate-800 hover:bg-slate-50 transition-colors"
              >
                <Printer className="w-4 h-4 text-blue-700" />
                Tổng hợp &amp; In PDF đề
              </button>
            )}
            {adminFlag && (
              <>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as ExamStatus)}
                  className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700"
                >
                  <option value="published">Công khai (Published)</option>
                  <option value="draft">Bản nháp (Draft)</option>
                </select>
                <button
                  type="button"
                  disabled={isSaving || questions.length === 0}
                  onClick={() => handleSaveExam(false)}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-blue-700 text-white text-sm font-semibold hover:bg-blue-800 disabled:opacity-40 transition-colors"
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
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-semibold disabled:opacity-40 transition-colors ${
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

      {/* Interactive Figure Crop Modal (supports both uploaded pages & cropping a question's own pasted image) */}
      {cropTargetQuestionId && (() => {
        const targetQ = questions.find((item) => item.id === cropTargetQuestionId);
        if (!targetQ) return null;
        const ownPage: UploadedExamPage[] = targetQ.imageUrl
          ? [
              {
                pageIndex: 0,
                label: `Ảnh hiện tại · Câu ${targetQ.order}`,
                dataUrl: targetQ.imageUrl,
                base64: targetQ.imageUrl.split(',')[1] || '',
                mimeType: 'image/jpeg',
                width: 840,
                height: 840,
              },
            ]
          : [];

        const useOwnFirst = Boolean(targetQ.imageUrl && !targetQ.figureBox);
        const modalPages: UploadedExamPage[] = useOwnFirst
          ? [
              ...ownPage,
              ...pages.map((p, idx) => ({ ...p, pageIndex: idx + 1 })),
            ]
          : pages.length > 0
            ? pages
            : ownPage;

        if (modalPages.length === 0) return null;

        return (
          <FigureCropModal
            pages={modalPages}
            initialPageIndex={useOwnFirst ? 0 : (targetQ.figurePageIndex ?? 0)}
            initialBox={useOwnFirst ? undefined : targetQ.figureBox}
            onClose={() => setCropTargetQuestionId(null)}
            onCropConfirm={(croppedUrl, pageIdx, box) => {
              const isFromPages = !(useOwnFirst && pageIdx === 0) && pages.length > 0;
              const resolvedPageIdx = isFromPages
                ? useOwnFirst
                  ? pageIdx - 1
                  : pageIdx
                : undefined;
              updateQuestion(cropTargetQuestionId, (q) => ({
                ...q,
                imageUrl: croppedUrl,
                figurePageIndex: resolvedPageIdx,
                figureBox: isFromPages ? box : undefined,
                qualityWarning: undefined,
              }));
              setCropTargetQuestionId(null);
            }}
          />
        );
      })()}

      {pdfModalConfig.open && questions.length > 0 && (
        <ExamPdfPrintModal
          examTitle={examTitle.trim() || 'Đề thi thử THPT Quốc Gia'}
          subject={subject}
          grade={grade}
          sourceCode={sourceCode}
          durationMinutes={Number(durationMinutes) || 90}
          questions={reindexQuestions(questions)}
          allowIncludeAnswers={true}
          initialIncludeAnswers={pdfModalConfig.includeAnswers}
          onClose={() => setPdfModalConfig((prev) => ({ ...prev, open: false }))}
        />
      )}
    </div>
  );
};
