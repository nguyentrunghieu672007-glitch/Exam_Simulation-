import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CircleDashed,
  Code2,
  FilePlus2,
  Layers,
  MapPin,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Save,
  Search,
  Tag,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  deleteBankQuestion,
  fetchBankQuestions,
  fetchExamQuestions,
  saveBankQuestions,
  updateBankQuestion,
} from '../services/firestoreService';
import type {
  BankQuestionRecord,
  Exam,
  ExamPart,
  ExamQuestion,
  QuestionType,
} from '../types/exam';
import {
  compressOptionImage,
  compressQuestionImage,
  getEffectiveQuestionTopic,
  isValidShortAnswerFormat,
  MATH_TOPIC_TAGS,
  parseLatexExamLocal,
} from '../utils/examParser';
import { MathText } from './MathText';
import { extractPastedImageFile, OptionImageControl, PasteImageField } from './PasteImageField';

interface QuestionBankViewProps {
  exams: Exam[];
  user: User | null;
  isAdmin: boolean;
  onStartDrillExam: (title: string, subject: string, questions: ExamQuestion[]) => void;
  onOpenExamInStudio?: (exam: Exam, questions: ExamQuestion[]) => void;
  onCreateExamFromQuestions?: (questions: ExamQuestion[]) => void;
}

interface UsageAddress {
  exam: Exam;
  order?: number;
}

interface BankQuestionItem {
  uid: string;
  isStandalone: boolean;
  bankRecordId?: string;
  sourceExam?: Exam;
  question: ExamQuestion;
  topicTag: string;
  sourceNote?: string;
  usageAddresses: UsageAddress[];
  isUsed: boolean;
}

interface DraftBankQuestion {
  tempId: string;
  part: ExamPart;
  type: QuestionType;
  stem: string;
  imageUrl?: string;
  options: Array<{ key: 'A' | 'B' | 'C' | 'D'; text: string; imageUrl?: string }>;
  correctOption: 'A' | 'B' | 'C' | 'D' | '';
  statements: Array<{ id: 'a' | 'b' | 'c' | 'd'; text: string; isTrue: boolean }>;
  shortAnswer: string;
  explanation: string;
  explanationImageUrl?: string;
  topic: string;
  sourceNote: string;
}

const CORE_MATH_TAGS = ['Hàm số', 'Oxyz', 'Tích phân', 'Xác suất'] as const;
const PAGE_SIZE = 30;

const BANK_LATEX_SNIPPETS: Array<{ label: string; snippet: string }> = [
  { label: '$...$', snippet: '$ $' },
  { label: '$$...$$', snippet: '\n$$\n\n$$' },
  { label: 'Phân số', snippet: '\\dfrac{a}{b}' },
  { label: 'Căn', snippet: '\\sqrt{}' },
  { label: 'Tích phân', snippet: '\\int_{a}^{b} f(x)\\,dx' },
  { label: '⇔', snippet: '\\Leftrightarrow ' },
  { label: '⇒', snippet: '\\Rightarrow ' },
  { label: 'ℝ', snippet: '\\mathbb{R}' },
];

const SAMPLE_STANDALONE_LATEX = `\\begin{ex}
Tìm giá trị cực đại của hàm số $y = x^3 - 3x + 2$.
\\choice
{$4$}
{$0$}
{$2$}
{$-2$}
\\end{ex}

\\begin{ex}
Trong không gian $Oxyz$, cho mặt cầu $(S): (x-1)^2 + (y+2)^2 + z^2 = 9$. Tìm tọa độ tâm $I$ và bán kính $R$ của $(S)$.
\\choice
{$I(1;-2;0),\\ R=3$}
{$I(-1;2;0),\\ R=3$}
{$I(1;-2;0),\\ R=9$}
{$I(-1;2;0),\\ R=9$}
\\end{ex}`;

function normalizeStemFingerprint(stem: string): string {
  return (stem || '')
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/[.,;:!?'"`~()[\]{}]/g, '')
    .trim();
}

function createEmptyDraft(type: QuestionType = 'mcq'): DraftBankQuestion {
  const part: ExamPart =
    type === 'true_false'
      ? 'II'
      : type === 'short_answer'
        ? 'III'
        : type === 'essay'
          ? 'TL'
          : 'I';
  return {
    tempId: `draft_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    part,
    type,
    stem: '',
    imageUrl: '',
    options: [
      { key: 'A', text: '' },
      { key: 'B', text: '' },
      { key: 'C', text: '' },
      { key: 'D', text: '' },
    ],
    correctOption: 'A',
    statements: [
      { id: 'a', text: '', isTrue: true },
      { id: 'b', text: '', isTrue: true },
      { id: 'c', text: '', isTrue: false },
      { id: 'd', text: '', isTrue: false },
    ],
    shortAnswer: '',
    explanation: '',
    explanationImageUrl: '',
    topic: 'Hàm số',
    sourceNote: '',
  };
}

export const QuestionBankView: React.FC<QuestionBankViewProps> = ({
  exams,
  user,
  isAdmin,
  onStartDrillExam,
  onOpenExamInStudio,
  onCreateExamFromQuestions,
}) => {
  const [questionsByExamId, setQuestionsByExamId] = useState<Record<string, ExamQuestion[]>>({});
  const [standaloneQuestions, setStandaloneQuestions] = useState<BankQuestionRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [refreshNonce, setRefreshNonce] = useState(0);

  const [selectedTopic, setSelectedTopic] = useState<string>('Tất cả');
  const [selectedUsageFilter, setSelectedUsageFilter] = useState<'all' | 'unused' | 'used'>('all');
  const [selectedExamId, setSelectedExamId] = useState<string>('all');
  const [selectedType, setSelectedType] = useState<
    'all' | 'mcq' | 'true_false' | 'short_answer' | 'essay'
  >('all');
  const [onlyWithSolution, setOnlyWithSolution] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedIds, setExpandedIds] = useState<string[]>([]);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  // Admin selection for creating a new exam
  const [selectedUids, setSelectedUids] = useState<string[]>([]);

  // Standalone upload drawer state
  const [showUploadPanel, setShowUploadPanel] = useState(false);
  const [uploadMode, setUploadMode] = useState<'latex' | 'manual'>('latex');
  const [rawLatexInput, setRawLatexInput] = useState('');
  const [batchSourceNote, setBatchSourceNote] = useState('');
  const [draftBatch, setDraftBatch] = useState<DraftBankQuestion[]>([]);
  const [manualDraft, setManualDraft] = useState<DraftBankQuestion>(() => createEmptyDraft('mcq'));
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);
  const [savingUpload, setSavingUpload] = useState(false);
  const [updatingBankId, setUpdatingBankId] = useState<string | null>(null);

  const examsSignature = useMemo(
    () =>
      exams
        .map((e) => `${e.id}:${e.totalQuestions || 0}:${e.isPersonal ? 1 : 0}`)
        .join('|'),
    [exams],
  );

  const loadAllBankData = useCallback(async () => {
    setLoading(true);
    try {
      const nextMap: Record<string, ExamQuestion[]> = {};
      const batchSize = 6;
      const bankPromise = fetchBankQuestions(user).catch((err) => {
        console.error('Failed to load standalone questionBank:', err);
        return [] as BankQuestionRecord[];
      });

      for (let i = 0; i < exams.length; i += batchSize) {
        const batch = exams.slice(i, i + batchSize);
        const settled = await Promise.allSettled(
          batch.map(async (ex) => {
            const qs = await fetchExamQuestions(ex, user?.uid);
            return { examId: ex.id, qs };
          }),
        );
        for (const res of settled) {
          if (res.status === 'fulfilled') {
            nextMap[res.value.examId] = res.value.qs;
          }
        }
      }

      const bankItems = await bankPromise;
      setQuestionsByExamId(nextMap);
      setStandaloneQuestions(bankItems);
    } finally {
      setLoading(false);
    }
  }, [exams, user]);

  useEffect(() => {
    void loadAllBankData();
  }, [examsSignature, user?.uid, refreshNonce, loadAllBankData]);

  // Build maps of exam usages by sourceBankId & normalized stem fingerprint
  const { examById, usagesByBankId, usagesByFingerprint } = useMemo(() => {
    const byId = new Map<string, Exam>();
    const byBankId = new Map<string, UsageAddress[]>();
    const byFp = new Map<string, UsageAddress[]>();

    for (const exam of exams) {
      byId.set(exam.id, exam);
      const qs = questionsByExamId[exam.id] || exam.questions || [];
      for (const q of qs) {
        if (q.sourceBankId) {
          const list = byBankId.get(q.sourceBankId) || [];
          if (!list.some((u) => u.exam.id === exam.id)) {
            list.push({ exam, order: q.order });
            byBankId.set(q.sourceBankId, list);
          }
        }
        const fp = normalizeStemFingerprint(q.stem);
        if (fp) {
          const list = byFp.get(fp) || [];
          if (!list.some((u) => u.exam.id === exam.id)) {
            list.push({ exam, order: q.order });
            byFp.set(fp, list);
          }
        }
      }
    }

    return { examById: byId, usagesByBankId: byBankId, usagesByFingerprint: byFp };
  }, [exams, questionsByExamId]);

  const allItems = useMemo<BankQuestionItem[]>(() => {
    const list: BankQuestionItem[] = [];
    const coveredExamQuestionKeys = new Set<string>();

    // 1. Standalone questions from questionBank collection
    for (const rec of standaloneQuestions) {
      const addrMap = new Map<string, UsageAddress>();

      // Explicit usedInExamIds stored on the bank doc
      for (const exId of rec.usedInExamIds || []) {
        const foundExam = examById.get(exId);
        if (foundExam) {
          addrMap.set(foundExam.id, { exam: foundExam });
        }
      }
      // sourceBankId references found inside exam questions
      for (const u of usagesByBankId.get(rec.id) || []) {
        addrMap.set(u.exam.id, u);
        if (u.order) coveredExamQuestionKeys.add(`${u.exam.id}__${u.order}`);
      }
      // Stem fingerprint matches across all exams
      const fp = normalizeStemFingerprint(rec.stem);
      if (fp) {
        for (const u of usagesByFingerprint.get(fp) || []) {
          if (!addrMap.has(u.exam.id)) {
            addrMap.set(u.exam.id, u);
          }
          if (u.order) coveredExamQuestionKeys.add(`${u.exam.id}__${u.order}`);
        }
      }

      const usageAddresses = Array.from(addrMap.values());
      const asExamQ: ExamQuestion = {
        id: rec.id,
        order: 1,
        part: rec.part,
        type: rec.type,
        stem: rec.stem,
        imageUrl: rec.imageUrl,
        options: rec.options || [],
        correctOption: rec.correctOption || '',
        statements: rec.statements || [],
        shortAnswer: rec.shortAnswer || '',
        explanation: rec.explanation || '',
        explanationImageUrl: rec.explanationImageUrl,
        points: rec.part === 'II' || rec.part === 'TL' ? 1.0 : rec.part === 'III' ? 0.5 : 0.25,
        topic: rec.topic,
        sourceBankId: rec.id,
        authorId: rec.authorId,
      };
      const topicTag = getEffectiveQuestionTopic(asExamQ, 'Toán');

      list.push({
        uid: `bank__${rec.id}`,
        isStandalone: true,
        bankRecordId: rec.id,
        question: asExamQ,
        topicTag,
        sourceNote: rec.sourceNote,
        usageAddresses,
        isUsed: usageAddresses.length > 0,
      });
    }

    // 2. Questions extracted from exams (skip exact ones already merged into standalone entries)
    for (const exam of exams) {
      const qs = questionsByExamId[exam.id] || exam.questions || [];
      for (const q of qs) {
        if (coveredExamQuestionKeys.has(`${exam.id}__${q.order}`)) {
          continue;
        }
        const addrMap = new Map<string, UsageAddress>();
        addrMap.set(exam.id, { exam, order: q.order });

        const fp = normalizeStemFingerprint(q.stem);
        if (fp) {
          for (const u of usagesByFingerprint.get(fp) || []) {
            if (!addrMap.has(u.exam.id)) {
              addrMap.set(u.exam.id, u);
            }
          }
        }

        const usageAddresses = Array.from(addrMap.values());
        const topicTag = getEffectiveQuestionTopic(q, exam.subject);
        list.push({
          uid: `${exam.id}__${q.id}__${q.order}`,
          isStandalone: false,
          sourceExam: exam,
          question: q,
          topicTag,
          usageAddresses,
          isUsed: true,
        });
      }
    }

    return list;
  }, [standaloneQuestions, exams, questionsByExamId, examById, usagesByBankId, usagesByFingerprint]);

  const topicCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const core of CORE_MATH_TAGS) {
      map.set(core, 0);
    }
    for (const item of allItems) {
      map.set(item.topicTag, (map.get(item.topicTag) || 0) + 1);
    }
    return map;
  }, [allItems]);

  const orderedTopicTabs = useMemo(() => {
    const tabs: string[] = ['Tất cả', ...CORE_MATH_TAGS];
    for (const tag of MATH_TOPIC_TAGS) {
      if (!tabs.includes(tag) && (topicCounts.get(tag) || 0) > 0) {
        tabs.push(tag);
      }
    }
    for (const [tag, count] of topicCounts.entries()) {
      if (!tabs.includes(tag) && count > 0) {
        tabs.push(tag);
      }
    }
    return tabs;
  }, [topicCounts]);

  const unusedTotal = useMemo(
    () => allItems.filter((i) => !i.isUsed).length,
    [allItems],
  );
  const usedTotal = useMemo(
    () => allItems.filter((i) => i.isUsed).length,
    [allItems],
  );

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allItems.filter((item) => {
      if (selectedTopic !== 'Tất cả' && item.topicTag !== selectedTopic) return false;
      if (selectedUsageFilter === 'unused' && item.isUsed) return false;
      if (selectedUsageFilter === 'used' && !item.isUsed) return false;
      if (selectedExamId === 'standalone' && !item.isStandalone) return false;
      if (
        selectedExamId !== 'all' &&
        selectedExamId !== 'standalone' &&
        !item.usageAddresses.some((u) => u.exam.id === selectedExamId)
      ) {
        return false;
      }
      if (selectedType !== 'all' && item.question.type !== selectedType) return false;
      if (
        onlyWithSolution &&
        !item.question.explanation?.trim() &&
        !item.question.explanationImageUrl
      ) {
        return false;
      }
      if (q) {
        const inStem = item.question.stem.toLowerCase().includes(q);
        const inTopic = item.topicTag.toLowerCase().includes(q);
        const inExam = item.usageAddresses.some((u) =>
          u.exam.title.toLowerCase().includes(q),
        );
        const inSourceNote = (item.sourceNote || '').toLowerCase().includes(q);
        const inChoices = item.question.options.some((o) => o.text.toLowerCase().includes(q));
        const inStatements = item.question.statements.some((s) =>
          s.text.toLowerCase().includes(q),
        );
        if (!inStem && !inTopic && !inExam && !inSourceNote && !inChoices && !inStatements) {
          return false;
        }
      }
      return true;
    });
  }, [
    allItems,
    selectedTopic,
    selectedUsageFilter,
    selectedExamId,
    selectedType,
    onlyWithSolution,
    searchQuery,
  ]);

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [
    selectedTopic,
    selectedUsageFilter,
    selectedExamId,
    selectedType,
    onlyWithSolution,
    searchQuery,
  ]);

  const visibleItems = useMemo(
    () => filteredItems.slice(0, visibleCount),
    [filteredItems, visibleCount],
  );

  const solvedTotal = useMemo(
    () =>
      allItems.filter((i) =>
        Boolean(i.question.explanation?.trim() || i.question.explanationImageUrl),
      ).length,
    [allItems],
  );

  const toggleExpand = (uid: string) => {
    setExpandedIds((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid],
    );
  };

  const toggleSelectItem = (uid: string) => {
    setSelectedUids((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid],
    );
  };

  const handleSelectVisibleUnused = () => {
    const unusedUids = filteredItems.filter((i) => !i.isUsed).map((i) => i.uid);
    if (unusedUids.length === 0) return;
    setSelectedUids((prev) => Array.from(new Set([...prev, ...unusedUids])));
  };

  const handleCreateNewExamFromSelection = () => {
    if (!onCreateExamFromQuestions || selectedUids.length === 0) return;
    const selectedSet = new Set(selectedUids);
    const chosen = allItems
      .filter((item) => selectedSet.has(item.uid))
      .map((item, idx) => ({
        ...item.question,
        id: `q_${Date.now()}_${idx + 1}_${Math.random().toString(36).slice(2, 5)}`,
        order: idx + 1,
        topic: item.topicTag,
        sourceBankId: item.bankRecordId || item.question.sourceBankId,
      }));
    if (chosen.length === 0) return;
    setSelectedUids([]);
    onCreateExamFromQuestions(chosen);
  };

  const handlePracticeFiltered = () => {
    if (filteredItems.length === 0) return;
    const picked = filteredItems.slice(0, 30).map((item, idx) => ({
      ...item.question,
      id: `bank_${idx + 1}_${item.question.id}`,
      order: idx + 1,
      topic: item.topicTag,
    }));
    const topicSuffix = selectedTopic !== 'Tất cả' ? ` — Chủ đề ${selectedTopic}` : '';
    onStartDrillExam(
      `Luyện tập Ngân hàng câu hỏi${topicSuffix} (${picked.length} câu)`,
      picked[0]?.topic || 'Toán',
      picked,
    );
  };

  // ==========================================
  // STANDALONE QUESTION UPLOAD HANDLERS
  // ==========================================

  const handleParseStandaloneLatex = () => {
    setUploadError(null);
    setUploadStatus(null);
    if (!rawLatexInput.trim()) {
      setUploadError('Vui lòng dán mã LaTeX của các câu hỏi lẻ vào khung bên trên.');
      return;
    }
    const parsed = parseLatexExamLocal(rawLatexInput, 'Toán', 'THPTQG');
    if (parsed.questions.length === 0) {
      setUploadError(
        'Không tìm thấy câu hỏi dạng \\begin{ex}...\\end{ex} hoặc cấu trúc câu hỏi hợp lệ.',
      );
      return;
    }
    const built: DraftBankQuestion[] = parsed.questions.map((pq, idx) => {
      const qType: QuestionType =
        pq.type === 'true_false' || pq.part === 'II'
          ? 'true_false'
          : pq.type === 'short_answer' || pq.part === 'III'
            ? 'short_answer'
            : pq.type === 'essay' || pq.part === 'TL'
              ? 'essay'
              : 'mcq';
      const qPart: ExamPart =
        qType === 'true_false'
          ? 'II'
          : qType === 'short_answer'
            ? 'III'
            : qType === 'essay'
              ? 'TL'
              : 'I';
      const options = (['A', 'B', 'C', 'D'] as const).map((k) => {
        const found = pq.options?.find((o) => o.key === k);
        return { key: k, text: (found?.text || '').trim() };
      });
      const statements = (['a', 'b', 'c', 'd'] as const).map((id) => {
        const found = pq.statements?.find((s) => s.id === id);
        return { id, text: (found?.text || '').trim(), isTrue: Boolean(found?.isTrue) };
      });
      const stem = (pq.stem || '').trim();
      const explanation = (pq.explanation || '').trim();
      const topic = getEffectiveQuestionTopic(
        { stem, options, statements, explanation, topic: pq.topic },
        'Toán',
      );
      return {
        tempId: `draft_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
        part: qPart,
        type: qType,
        stem,
        imageUrl: '',
        options,
        correctOption:
          qType === 'mcq' ? ((pq.correctOption as 'A' | 'B' | 'C' | 'D' | '') || 'A') : '',
        statements,
        shortAnswer: qType === 'short_answer' ? (pq.shortAnswer || '').slice(0, 4) : '',
        explanation,
        explanationImageUrl: '',
        topic,
        sourceNote: batchSourceNote.trim(),
      };
    });
    setDraftBatch(built);
    setUploadStatus(
      `Đã tách được ${built.length} câu hỏi lẻ và tự động gán nhãn chuyên đề. Kiểm tra lại đáp án/ảnh rồi bấm Lưu vào Ngân hàng câu.`,
    );
  };

  const handleUploadTexFileToBank = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setUploadError(null);
    const texFiles = Array.from(files).filter((f) => /\.tex$/i.test(f.name));
    if (texFiles.length === 0) {
      setUploadError('Vui lòng chọn tệp mã nguồn LaTeX định dạng .tex.');
      e.target.value = '';
      return;
    }
    try {
      const contents = await Promise.all(texFiles.map((f) => f.text()));
      setRawLatexInput((prev) => (prev.trim() ? `${prev}\n\n${contents.join('\n\n')}` : contents.join('\n\n')));
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Không thể đọc tệp .tex.');
    } finally {
      e.target.value = '';
    }
  };

  const handleAttachDraftImage = async (
    file: File,
    onDone: (dataUrl: string) => void,
  ) => {
    if (!file.type.startsWith('image/')) {
      setUploadError('Vui lòng chọn tệp hình ảnh hợp lệ (PNG, JPG, WEBP...).');
      return;
    }
    setUploadError(null);
    try {
      const compressed = await compressQuestionImage(file);
      onDone(compressed);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Không thể nén ảnh minh họa.');
    }
  };

  const validateDrafts = (items: DraftBankQuestion[]): string | null => {
    for (let i = 0; i < items.length; i++) {
      const d = items[i];
      if (!d.stem.trim() && !d.imageUrl) {
        return `Câu #${i + 1} đang thiếu đề bài hoặc ảnh câu hỏi.`;
      }
      if (d.type === 'mcq' && !d.correctOption) {
        return `Câu #${i + 1} chưa chọn đáp án đúng (A/B/C/D).`;
      }
      if (d.type === 'short_answer' && d.shortAnswer.trim() && !isValidShortAnswerFormat(d.shortAnswer)) {
        return `Câu #${i + 1} có đáp án trả lời ngắn không hợp lệ (tối đa 4 ký tự số/dấu).`;
      }
    }
    return null;
  };

  const handleSaveDraftsToBank = async (itemsToSave: DraftBankQuestion[], isSingleManual = false) => {
    if (!user || !isAdmin) {
      setUploadError('Vui lòng đăng nhập bằng tài khoản Admin để tải câu hỏi lên ngân hàng.');
      return;
    }
    if (itemsToSave.length === 0) {
      setUploadError('Chưa có câu hỏi nào để lưu.');
      return;
    }
    const validationErr = validateDrafts(itemsToSave);
    if (validationErr) {
      setUploadError(validationErr);
      return;
    }

    setSavingUpload(true);
    setUploadError(null);
    try {
      const payload = itemsToSave.map((d) => ({
        part: d.part,
        type: d.type,
        stem: d.stem.trim() || (d.imageUrl ? 'Xem nội dung câu hỏi trong hình đính kèm.' : ''),
        imageUrl: d.imageUrl || undefined,
        options: d.type === 'mcq' ? d.options : [],
        correctOption: d.type === 'mcq' ? d.correctOption : '',
        statements: d.type === 'true_false' ? d.statements : [],
        shortAnswer: d.type === 'short_answer' ? d.shortAnswer.trim() : '',
        explanation: d.explanation.trim(),
        explanationImageUrl: d.explanationImageUrl || undefined,
        topic: d.topic || 'Chuyên đề khác',
        sourceNote: (d.sourceNote || batchSourceNote).trim() || undefined,
        usedInExamIds: [],
      }));

      const saved = await saveBankQuestions(user, payload);
      setStandaloneQuestions((prev) => [...saved, ...prev]);

      if (isSingleManual) {
        setManualDraft(createEmptyDraft(manualDraft.type));
      } else {
        setDraftBatch([]);
        setRawLatexInput('');
      }
      setSelectedUsageFilter('unused');
      setUploadStatus(
        `Đã lưu ${saved.length} câu hỏi lẻ lên Ngân hàng câu với trạng thái "Chưa sử dụng".`,
      );
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Không thể lưu câu hỏi lên Firebase.');
    } finally {
      setSavingUpload(false);
    }
  };

  const handleChangeStandaloneTopic = async (bankId: string, newTopic: string) => {
    if (!user || !isAdmin) return;
    setUpdatingBankId(bankId);
    try {
      await updateBankQuestion(user, bankId, { topic: newTopic });
      setStandaloneQuestions((prev) =>
        prev.map((q) => (q.id === bankId ? { ...q, topic: newTopic } : q)),
      );
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Không thể cập nhật nhãn chuyên đề.');
    } finally {
      setUpdatingBankId(null);
    }
  };

  const handleDeleteStandalone = async (bankId: string) => {
    if (!user || !isAdmin) return;
    setUpdatingBankId(bankId);
    try {
      await deleteBankQuestion(user, bankId);
      setStandaloneQuestions((prev) => prev.filter((q) => q.id !== bankId));
      setSelectedUids((prev) => prev.filter((u) => u !== `bank__${bankId}`));
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Không thể xóa câu hỏi lẻ.');
    } finally {
      setUpdatingBankId(null);
    }
  };

  const formatTypeLabel = (type: ExamQuestion['type']) => {
    if (type === 'true_false') return 'Phần II · Đúng/Sai';
    if (type === 'short_answer') return 'Phần III · Trả lời ngắn';
    if (type === 'essay') return 'Phần Tự luận (TL)';
    return 'Phần I · ABCD';
  };

  const formatCorrectAnswer = (q: ExamQuestion) => {
    if (q.type === 'mcq') return q.correctOption || 'Chưa cập nhật';
    if (q.type === 'true_false') {
      return q.statements.map((s) => `${s.id}) ${s.isTrue ? 'Đúng' : 'Sai'}`).join(' · ');
    }
    if (q.type === 'essay' || q.part === 'TL') return 'Tự luận (Xem hướng dẫn giải)';
    return q.shortAnswer?.trim() || 'Chưa cập nhật';
  };

  return (
    <div className="space-y-6">
      {/* Header Section */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 sm:p-7 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="text-xs font-medium text-blue-700 flex items-center gap-1.5">
            <Tag className="w-3.5 h-3.5" />
            Tổng hợp câu hỏi từ đề &amp; câu lẻ · Theo dõi đề đã sử dụng
          </div>
          <h1 className="text-2xl sm:text-3xl font-display font-bold text-slate-900 text-balance">
            Ngân hàng câu hỏi phân loại tự động
          </h1>
          <p className="text-sm text-slate-600 max-w-2xl">
            Quản lý cả câu hỏi trích xuất từ đề thi lẫn câu đơn lẻ tải lên; tự động gắn nhãn chuyên đề
            (Hàm số, Oxyz, Tích phân, Xác suất...) và đánh dấu rõ trạng thái đã sử dụng kèm địa chỉ đề để phân loại vào đề mới.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {isAdmin && (
            <button
              type="button"
              onClick={() => {
                setShowUploadPanel((v) => !v);
                setUploadError(null);
                setUploadStatus(null);
              }}
              className={`inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg border text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                showUploadPanel
                  ? 'border-blue-600 bg-blue-50 text-blue-800'
                  : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
              }`}
            >
              <Upload className="w-4 h-4 text-blue-700" />
              {showUploadPanel ? 'Đóng khung tải câu lẻ' : 'Tải câu lẻ lên ngân hàng'}
            </button>
          )}

          <button
            type="button"
            disabled={loading}
            onClick={() => setRefreshNonce((n) => n + 1)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg border border-slate-200 bg-white text-xs sm:text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-4 h-4 text-blue-700 ${loading ? 'animate-spin' : ''}`} />
            Làm mới
          </button>

          <button
            type="button"
            disabled={filteredItems.length === 0}
            onClick={handlePracticeFiltered}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-blue-700 text-white text-xs sm:text-sm font-semibold hover:bg-blue-800 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
          >
            <Play className="w-4 h-4" />
            Luyện tập ({Math.min(filteredItems.length, 30)} câu)
          </button>
        </div>
      </section>

      {/* Admin Standalone Question Uploader Panel */}
      {isAdmin && showUploadPanel && (
        <section className="bg-white border border-blue-200 rounded-xl p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
            <div className="space-y-1">
              <h2 className="text-lg font-display font-bold text-slate-900">
                Tải câu hỏi đơn lẻ lên Ngân hàng câu
              </h2>
              <p className="text-xs text-slate-500">
                Câu hỏi tải lên sẽ có nhãn <strong>Chưa sử dụng</strong> và tự động chuyển thành <strong>Đã sử dụng</strong> kèm địa chỉ đề khi bạn đưa vào đề thi.
              </p>
            </div>

            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg shrink-0">
              <button
                type="button"
                onClick={() => {
                  setUploadMode('latex');
                  setUploadError(null);
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  uploadMode === 'latex'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Code2 className="w-3.5 h-3.5 text-blue-700" />
                Dán LaTeX (1 hoặc nhiều câu)
              </button>
              <button
                type="button"
                onClick={() => {
                  setUploadMode('manual');
                  setUploadError(null);
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  uploadMode === 'manual'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Plus className="w-3.5 h-3.5 text-blue-700" />
                Nhập nhanh 1 câu
              </button>
            </div>
          </div>

          {uploadError && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{uploadError}</span>
            </div>
          )}

          {uploadStatus && (
            <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" />
              <span>{uploadStatus}</span>
            </div>
          )}

          {uploadMode === 'latex' ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                <div className="md:col-span-6 space-y-1">
                  <label className="text-xs font-semibold text-slate-600">
                    Ghi chú nguồn câu hỏi (tùy chọn)
                  </label>
                  <input
                    type="text"
                    value={batchSourceNote}
                    onChange={(e) => setBatchSourceNote(e.target.value)}
                    placeholder="VD: Sưu tầm chuyên đề Oxyz, Đề Sở 2026..."
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div className="md:col-span-6 flex flex-wrap items-center justify-start md:justify-end gap-2">
                  <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0">
                    <Upload className="w-3.5 h-3.5 text-blue-700" />
                    <span>Nạp file .tex</span>
                    <input
                      type="file"
                      accept=".tex"
                      multiple
                      onChange={handleUploadTexFileToBank}
                      className="hidden"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => setRawLatexInput(SAMPLE_STANDALONE_LATEX)}
                    className="px-3 py-2 rounded-lg border border-blue-200 bg-blue-50 text-xs font-semibold text-blue-800 hover:bg-blue-100 whitespace-nowrap shrink-0"
                  >
                    Nạp mẫu 2 câu
                  </button>
                </div>
              </div>

              <textarea
                value={rawLatexInput}
                onChange={(e) => setRawLatexInput(e.target.value)}
                rows={6}
                placeholder="Dán 1 hoặc nhiều câu hỏi LaTeX (\begin{ex}...\end{ex} hoặc tự luận \begin{bt}...\end{bt})..."
                className="w-full rounded-xl border border-slate-300 bg-slate-50/50 focus:bg-white p-3.5 font-mono-code text-xs sm:text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />

              <div className="flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={handleParseStandaloneLatex}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-slate-900 text-white text-xs sm:text-sm font-semibold hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
                >
                  <Code2 className="w-4 h-4" />
                  Tách câu hỏi &amp; Gán nhãn tự động
                </button>

                {draftBatch.length > 0 && (
                  <button
                    type="button"
                    disabled={savingUpload}
                    onClick={() => void handleSaveDraftsToBank(draftBatch, false)}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-blue-700 text-white text-xs sm:text-sm font-semibold hover:bg-blue-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Save className="w-4 h-4" />
                    {savingUpload
                      ? 'Đang lưu...'
                      : `Lưu ${draftBatch.length} câu lên Ngân hàng câu`}
                  </button>
                )}
              </div>

              {draftBatch.length > 0 && (
                <div className="space-y-3 pt-3 border-t border-slate-100">
                  {draftBatch.map((draft, idx) => (
                    <div
                      key={draft.tempId}
                      onPaste={(e) => {
                        const items = e.clipboardData?.items;
                        if (!items) return;
                        for (const item of Array.from(items)) {
                          if (item.type.startsWith('image/')) {
                            const file = item.getAsFile();
                            if (file) {
                              e.preventDefault();
                              void handleAttachDraftImage(file, (url) =>
                                setDraftBatch((prev) =>
                                  prev.map((d) =>
                                    d.tempId === draft.tempId ? { ...d, imageUrl: url } : d,
                                  ),
                                ),
                              );
                              break;
                            }
                          }
                        }
                      }}
                      className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-bold text-slate-900 tabular-nums">
                            Câu mới #{idx + 1}
                          </span>
                          <select
                            value={draft.topic}
                            onChange={(e) =>
                              setDraftBatch((prev) =>
                                prev.map((d) =>
                                  d.tempId === draft.tempId ? { ...d, topic: e.target.value } : d,
                                ),
                              )
                            }
                            className="px-2.5 py-1 rounded-md border border-blue-200 bg-blue-50 text-xs font-semibold text-blue-800"
                          >
                            {MATH_TOPIC_TAGS.map((tag) => (
                              <option key={tag} value={tag}>
                                {tag}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              setDraftBatch((prev) => prev.filter((d) => d.tempId !== draft.tempId))
                            }
                            className="p-1 text-slate-400 hover:text-red-600"
                            title="Bỏ câu này"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      <div className="text-sm text-slate-900 bg-white border border-slate-200 rounded-lg p-3 space-y-2.5">
                        <MathText text={draft.stem} />

                        {draft.type === 'mcq' &&
                          draft.options.some((o) => o.text.trim() || o.imageUrl) && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-slate-100 text-xs">
                              {draft.options.map((opt) => (
                                <div
                                  key={opt.key}
                                  className={`flex items-start gap-1.5 px-2.5 py-1.5 rounded border ${
                                    draft.correctOption === opt.key
                                      ? 'border-emerald-300 bg-emerald-50/60 text-emerald-950'
                                      : 'border-slate-200 bg-slate-50/50 text-slate-700'
                                  }`}
                                >
                                  <span className="font-bold shrink-0">{opt.key}.</span>
                                  <div className="min-w-0 flex-1 space-y-1">
                                    {opt.text ? (
                                      <MathText text={opt.text} />
                                    ) : !opt.imageUrl ? (
                                      <span>—</span>
                                    ) : null}
                                    {opt.imageUrl && (
                                      <img
                                        src={opt.imageUrl}
                                        alt={`Đáp án ${opt.key}`}
                                        referrerPolicy="no-referrer"
                                        className="max-h-28 w-auto max-w-full rounded border border-slate-200 bg-white object-contain"
                                      />
                                    )}
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}

                        {draft.type === 'true_false' && draft.statements.some((s) => s.text.trim()) && (
                          <div className="space-y-1 pt-2 border-t border-slate-100 text-xs">
                            {draft.statements.map((st) => (
                              <div
                                key={st.id}
                                className="flex items-start gap-2 px-2.5 py-1.5 rounded border border-slate-200 bg-slate-50/50 text-slate-700"
                              >
                                <span className="font-mono-code font-bold text-blue-700 shrink-0">
                                  {st.id})
                                </span>
                                <div className="min-w-0 flex-1">
                                  <MathText text={st.text || '—'} />
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      <PasteImageField
                        label="Ảnh câu hỏi (nếu có)"
                        value={draft.imageUrl}
                        compact
                        onError={(msg) => setUploadError(msg)}
                        onChange={(url) =>
                          setDraftBatch((prev) =>
                            prev.map((d) =>
                              d.tempId === draft.tempId ? { ...d, imageUrl: url } : d,
                            ),
                          )
                        }
                      />

                      {/* Answer & Detailed LaTeX Solution Block */}
                      <div className="pt-3 border-t border-slate-200/80 space-y-3">
                        <div className="flex flex-wrap items-center gap-3">
                          {draft.type === 'mcq' && (
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-xs font-semibold text-slate-700">
                                Đáp án đúng:
                              </span>
                              {(['A', 'B', 'C', 'D'] as const).map((k) => (
                                <button
                                  key={k}
                                  type="button"
                                  onClick={() =>
                                    setDraftBatch((prev) =>
                                      prev.map((d) =>
                                        d.tempId === draft.tempId ? { ...d, correctOption: k } : d,
                                      ),
                                    )
                                  }
                                  className={`px-3 py-1 rounded-md text-xs font-bold border transition-colors ${
                                    draft.correctOption === k
                                      ? 'bg-emerald-600 border-emerald-600 text-white'
                                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                                  }`}
                                >
                                  {k}
                                </button>
                              ))}
                            </div>
                          )}

                          {draft.type === 'true_false' && (
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-xs font-semibold text-slate-700">
                                Đáp án Đúng/Sai:
                              </span>
                              {draft.statements.map((st) => (
                                <button
                                  key={st.id}
                                  type="button"
                                  onClick={() =>
                                    setDraftBatch((prev) =>
                                      prev.map((d) =>
                                        d.tempId === draft.tempId
                                          ? {
                                              ...d,
                                              statements: d.statements.map((s) =>
                                                s.id === st.id ? { ...s, isTrue: !s.isTrue } : s,
                                              ),
                                            }
                                          : d,
                                      ),
                                    )
                                  }
                                  className={`px-2.5 py-1 rounded border text-xs font-mono-code font-semibold ${
                                    st.isTrue
                                      ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                                      : 'border-slate-300 bg-white text-slate-700'
                                  }`}
                                >
                                  {st.id}) {st.isTrue ? 'Đúng' : 'Sai'}
                                </button>
                              ))}
                            </div>
                          )}

                          {draft.type === 'short_answer' && (
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-semibold text-slate-700">
                                Đáp án trả lời ngắn:
                              </span>
                              <input
                                type="text"
                                maxLength={4}
                                value={draft.shortAnswer}
                                onChange={(e) => {
                                  const val = e.target.value
                                    .replace(/[^0-9.,-]/g, '')
                                    .slice(0, 4);
                                  setDraftBatch((prev) =>
                                    prev.map((d) =>
                                      d.tempId === draft.tempId ? { ...d, shortAnswer: val } : d,
                                    ),
                                  );
                                }}
                                placeholder="VD: -1,5"
                                className="w-28 px-2.5 py-1 rounded border border-slate-300 bg-white font-mono-code text-xs"
                              />
                            </div>
                          )}
                        </div>

                        <div className="space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <label className="text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5">
                              <BookOpen className="w-3.5 h-3.5 text-blue-700" />
                              <span>Lời giải chi tiết — điền mã LaTeX (nếu có)</span>
                            </label>
                            <div className="flex flex-wrap items-center gap-1">
                              {BANK_LATEX_SNIPPETS.map((item) => (
                                <button
                                  key={item.label}
                                  type="button"
                                  onClick={() =>
                                    setDraftBatch((prev) =>
                                      prev.map((d) => {
                                        if (d.tempId !== draft.tempId) return d;
                                        const cur = d.explanation || '';
                                        const sep =
                                          cur && !cur.endsWith(' ') && !cur.endsWith('\n')
                                            ? ' '
                                            : '';
                                        return { ...d, explanation: `${cur}${sep}${item.snippet}` };
                                      }),
                                    )
                                  }
                                  className="px-1.5 py-0.5 rounded border border-slate-200 bg-white text-[11px] font-mono-code text-slate-700 hover:border-blue-400 hover:text-blue-700"
                                >
                                  {item.label}
                                </button>
                              ))}
                            </div>
                          </div>

                          <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
                            <textarea
                              value={draft.explanation}
                              onChange={(e) =>
                                setDraftBatch((prev) =>
                                  prev.map((d) =>
                                    d.tempId === draft.tempId
                                      ? { ...d, explanation: e.target.value }
                                      : d,
                                  ),
                                )
                              }
                              onPaste={(e) => {
                                const file = extractPastedImageFile(e);
                                if (!file) return;
                                e.preventDefault();
                                e.stopPropagation();
                                void handleAttachDraftImage(file, (url) =>
                                  setDraftBatch((prev) =>
                                    prev.map((d) =>
                                      d.tempId === draft.tempId
                                        ? { ...d, explanationImageUrl: url }
                                        : d,
                                    ),
                                  ),
                                );
                              }}
                              rows={3}
                              placeholder="Điền lời giải chi tiết bằng mã LaTeX (nếu có) hoặc nhấn Ctrl+V để dán ảnh lời giải..."
                              className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white font-mono-code text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
                            />
                            <div className="p-2.5 rounded-lg bg-white border border-slate-200 text-xs text-slate-800 min-h-[76px] space-y-2">
                              <div className="text-[11px] font-medium text-slate-400">
                                Xem trước lời giải:
                              </div>
                              {draft.explanation.trim() ? (
                                <MathText text={draft.explanation} />
                              ) : !draft.explanationImageUrl ? (
                                <span className="text-slate-400 italic block">
                                  Chưa có lời giải (có thể nhập LaTeX hoặc dán ảnh bên dưới).
                                </span>
                              ) : null}
                              {draft.explanationImageUrl && (
                                <img
                                  src={draft.explanationImageUrl}
                                  alt={`Ảnh lời giải câu mới ${idx + 1}`}
                                  className="max-h-36 rounded border border-slate-200 bg-white object-contain"
                                />
                              )}
                            </div>
                          </div>

                          <PasteImageField
                            label="Ảnh đáp án / lời giải chi tiết (nếu có)"
                            value={draft.explanationImageUrl}
                            compact
                            onError={(msg) => setUploadError(msg)}
                            onChange={(url) =>
                              setDraftBatch((prev) =>
                                prev.map((d) =>
                                  d.tempId === draft.tempId
                                    ? { ...d, explanationImageUrl: url }
                                    : d,
                                ),
                              )
                            }
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            /* Manual Single Question Form */
            <div
              className="space-y-4"
              onPaste={(e) => {
                const items = e.clipboardData?.items;
                if (!items) return;
                for (const item of Array.from(items)) {
                  if (item.type.startsWith('image/')) {
                    const file = item.getAsFile();
                    if (file) {
                      e.preventDefault();
                      void handleAttachDraftImage(file, (url) =>
                        setManualDraft((prev) => ({ ...prev, imageUrl: url })),
                      );
                      break;
                    }
                  }
                }
              }}
            >
              <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                <div className="md:col-span-4 space-y-1">
                  <label className="text-xs font-semibold text-slate-600">Dạng câu hỏi</label>
                  <select
                    value={manualDraft.type}
                    onChange={(e) => {
                      const nextType = e.target.value as QuestionType;
                      const nextPart: ExamPart =
                        nextType === 'true_false'
                          ? 'II'
                          : nextType === 'short_answer'
                            ? 'III'
                            : nextType === 'essay'
                              ? 'TL'
                              : 'I';
                      setManualDraft((prev) => ({
                        ...prev,
                        type: nextType,
                        part: nextPart,
                        correctOption: nextType === 'mcq' ? prev.correctOption || 'A' : '',
                      }));
                    }}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs sm:text-sm text-slate-900"
                  >
                    <option value="mcq">Phần I · Trắc nghiệm ABCD</option>
                    <option value="true_false">Phần II · Đúng / Sai (4 ý)</option>
                    <option value="short_answer">Phần III · Trả lời ngắn</option>
                    <option value="essay">Phần Tự luận (TL)</option>
                  </select>
                </div>

                <div className="md:col-span-4 space-y-1">
                  <label className="text-xs font-semibold text-slate-600">Nhãn chuyên đề</label>
                  <select
                    value={manualDraft.topic}
                    onChange={(e) =>
                      setManualDraft((prev) => ({ ...prev, topic: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-lg border border-blue-200 bg-blue-50/70 text-xs sm:text-sm font-semibold text-blue-900"
                  >
                    {MATH_TOPIC_TAGS.map((tag) => (
                      <option key={tag} value={tag}>
                        {tag}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="md:col-span-4 space-y-1">
                  <label className="text-xs font-semibold text-slate-600">
                    Ghi chú nguồn (tùy chọn)
                  </label>
                  <input
                    type="text"
                    value={manualDraft.sourceNote}
                    onChange={(e) =>
                      setManualDraft((prev) => ({ ...prev, sourceNote: e.target.value }))
                    }
                    placeholder="VD: Câu vận dụng cao tự soạn"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs sm:text-sm text-slate-900"
                  />
                </div>
              </div>

              <div className="space-y-2.5">
                <label className="text-xs font-semibold text-slate-600 block">
                  Đề bài (hỗ trợ LaTeX $...$ và dán trực tiếp ảnh Ctrl+V)
                </label>
                <textarea
                  value={manualDraft.stem}
                  onChange={(e) =>
                    setManualDraft((prev) => ({ ...prev, stem: e.target.value }))
                  }
                  onPaste={(e) => {
                    const file = extractPastedImageFile(e);
                    if (!file) return;
                    e.preventDefault();
                    e.stopPropagation();
                    void handleAttachDraftImage(file, (url) =>
                      setManualDraft((prev) => ({ ...prev, imageUrl: url })),
                    );
                  }}
                  rows={3}
                  placeholder="VD: Cho hàm số $y = x^3 - 3x + 2$. Số điểm cực trị của hàm số là... (hoặc nhấn Ctrl+V để dán ảnh câu hỏi)"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 font-mono-code text-xs sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />

                <PasteImageField
                  label="Ảnh minh họa câu hỏi (nếu có)"
                  value={manualDraft.imageUrl}
                  onError={(msg) => setUploadError(msg)}
                  onChange={(url) =>
                    setManualDraft((prev) => ({ ...prev, imageUrl: url }))
                  }
                />
              </div>

              {manualDraft.type === 'mcq' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {manualDraft.options.map((opt) => {
                    const isCorrect = manualDraft.correctOption === opt.key;
                    return (
                      <div
                        key={opt.key}
                        onPaste={(e) => {
                          const file = extractPastedImageFile(e);
                          if (!file) return;
                          e.preventDefault();
                          e.stopPropagation();
                          void compressOptionImage(file).then((compressed) => {
                            setManualDraft((prev) => ({
                              ...prev,
                              options: prev.options.map((o) =>
                                o.key === opt.key ? { ...o, imageUrl: compressed } : o,
                              ),
                            }));
                          });
                        }}
                        className={`p-2 rounded-lg border space-y-1.5 ${
                          isCorrect
                            ? 'border-emerald-500 bg-emerald-50/40'
                            : 'border-slate-200 bg-white'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              setManualDraft((prev) => ({ ...prev, correctOption: opt.key }))
                            }
                            className={`w-7 h-7 rounded-full text-xs font-bold shrink-0 ${
                              isCorrect
                                ? 'bg-emerald-600 text-white'
                                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                            }`}
                          >
                            {opt.key}
                          </button>
                          <input
                            type="text"
                            value={opt.text}
                            onChange={(e) =>
                              setManualDraft((prev) => ({
                                ...prev,
                                options: prev.options.map((o) =>
                                  o.key === opt.key ? { ...o, text: e.target.value } : o,
                                ),
                              }))
                            }
                            placeholder={`Đáp án ${opt.key} (Ctrl+V để dán ảnh)`}
                            className="flex-1 min-w-0 text-xs sm:text-sm text-slate-900 bg-transparent focus:outline-none"
                          />
                        </div>
                        <OptionImageControl
                          optionKey={opt.key}
                          value={opt.imageUrl}
                          onChange={(url) =>
                            setManualDraft((prev) => ({
                              ...prev,
                              options: prev.options.map((o) =>
                                o.key === opt.key ? { ...o, imageUrl: url } : o,
                              ),
                            }))
                          }
                        />
                      </div>
                    );
                  })}
                </div>
              )}

              {manualDraft.type === 'true_false' && (
                <div className="space-y-2">
                  {manualDraft.statements.map((st) => (
                    <div key={st.id} className="flex items-center gap-2">
                      <span className="font-mono-code text-xs font-bold text-blue-700 w-6">
                        {st.id})
                      </span>
                      <input
                        type="text"
                        value={st.text}
                        onChange={(e) =>
                          setManualDraft((prev) => ({
                            ...prev,
                            statements: prev.statements.map((s) =>
                              s.id === st.id ? { ...s, text: e.target.value } : s,
                            ),
                          }))
                        }
                        placeholder={`Nội dung mệnh đề ${st.id})`}
                        className="flex-1 px-3 py-1.5 rounded-md border border-slate-200 text-xs sm:text-sm"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setManualDraft((prev) => ({
                            ...prev,
                            statements: prev.statements.map((s) =>
                              s.id === st.id ? { ...s, isTrue: !s.isTrue } : s,
                            ),
                          }))
                        }
                        className={`px-3 py-1.5 rounded-md text-xs font-semibold border whitespace-nowrap ${
                          st.isTrue
                            ? 'bg-emerald-600 border-emerald-600 text-white'
                            : 'bg-slate-900 border-slate-900 text-white'
                        }`}
                      >
                        {st.isTrue ? 'Đúng' : 'Sai'}
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {manualDraft.type === 'short_answer' && (
                <div className="flex items-center gap-3">
                  <span className="text-xs font-semibold text-slate-700">
                    Đáp án chuẩn (tối đa 4 ký tự):
                  </span>
                  <input
                    type="text"
                    maxLength={4}
                    value={manualDraft.shortAnswer}
                    onChange={(e) => {
                      const val = e.target.value.replace(/[^0-9.,-]/g, '').slice(0, 4);
                      setManualDraft((prev) => ({ ...prev, shortAnswer: val }));
                    }}
                    placeholder="VD: -1,5"
                    className="w-32 px-3 py-1.5 rounded-md border border-slate-300 font-mono-code text-sm"
                  />
                </div>
              )}

              {manualDraft.type === 'essay' && (
                <div className="p-3 rounded-lg bg-blue-50/60 border border-blue-200 text-xs text-blue-900">
                  Câu tự luận không dùng đáp án A/B/C/D; hãy nhập hướng dẫn chấm / lời giải chi tiết bằng LaTeX hoặc dán ảnh bên dưới.
                </div>
              )}

              {/* Detailed LaTeX Solution Section */}
              <div className="pt-3 border-t border-slate-100 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5">
                    <BookOpen className="w-3.5 h-3.5 text-blue-700" />
                    <span>Lời giải chi tiết — điền mã LaTeX (nếu có)</span>
                  </label>
                  <div className="flex flex-wrap items-center gap-1">
                    {BANK_LATEX_SNIPPETS.map((item) => (
                      <button
                        key={item.label}
                        type="button"
                        onClick={() =>
                          setManualDraft((prev) => {
                            const cur = prev.explanation || '';
                            const sep =
                              cur && !cur.endsWith(' ') && !cur.endsWith('\n') ? ' ' : '';
                            return { ...prev, explanation: `${cur}${sep}${item.snippet}` };
                          })
                        }
                        className="px-2 py-0.5 rounded border border-slate-200 bg-white text-[11px] font-mono-code text-slate-700 hover:border-blue-400 hover:text-blue-700"
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                  <textarea
                    value={manualDraft.explanation}
                    onChange={(e) =>
                      setManualDraft((prev) => ({ ...prev, explanation: e.target.value }))
                    }
                    onPaste={(e) => {
                      const file = extractPastedImageFile(e);
                      if (!file) return;
                      e.preventDefault();
                      e.stopPropagation();
                      void handleAttachDraftImage(file, (url) =>
                        setManualDraft((prev) => ({ ...prev, explanationImageUrl: url })),
                      );
                    }}
                    rows={3}
                    placeholder="Điền lời giải chi tiết bằng mã LaTeX (nếu có) hoặc nhấn Ctrl+V để dán ảnh lời giải..."
                    className="w-full px-3.5 py-2 rounded-lg border border-slate-300 font-mono-code text-xs sm:text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />

                  <div className="p-3 rounded-lg bg-slate-50/70 border border-slate-200 text-xs sm:text-sm text-slate-800 min-h-[84px] space-y-2">
                    <div className="text-[11px] font-medium text-slate-500">
                      Xem trước lời giải:
                    </div>
                    {manualDraft.explanation.trim() ? (
                      <MathText text={manualDraft.explanation} />
                    ) : !manualDraft.explanationImageUrl ? (
                      <span className="text-slate-400 italic block">
                        Nhập mã LaTeX ở bên trái hoặc dán ảnh lời giải bên dưới (có thể bỏ trống nếu không có).
                      </span>
                    ) : null}
                    {manualDraft.explanationImageUrl && (
                      <img
                        src={manualDraft.explanationImageUrl}
                        alt="Ảnh lời giải chi tiết"
                        className="max-h-44 rounded border border-slate-200 bg-white object-contain"
                      />
                    )}
                  </div>
                </div>

                <PasteImageField
                  label="Ảnh đáp án / lời giải chi tiết (nếu có)"
                  value={manualDraft.explanationImageUrl}
                  onError={(msg) => setUploadError(msg)}
                  onChange={(url) =>
                    setManualDraft((prev) => ({ ...prev, explanationImageUrl: url }))
                  }
                />
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={savingUpload}
                  onClick={() => void handleSaveDraftsToBank([manualDraft], true)}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-blue-700 text-white text-xs sm:text-sm font-semibold hover:bg-blue-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                >
                  <Save className="w-4 h-4" />
                  {savingUpload ? 'Đang lưu...' : 'Lưu câu hỏi lên Ngân hàng'}
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Summary KPI Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Tổng câu trong ngân hàng</div>
          <div className="text-2xl font-display font-bold text-slate-900 tabular-nums mt-1">
            {allItems.length}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Chưa sử dụng (Sẵn sàng)</div>
          <div className="text-2xl font-display font-bold text-amber-700 tabular-nums mt-1">
            {unusedTotal}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Đã sử dụng trong đề</div>
          <div className="text-2xl font-display font-bold text-emerald-700 tabular-nums mt-1">
            {usedTotal}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Câu có lời giải LaTeX</div>
          <div className="text-2xl font-display font-bold text-blue-700 tabular-nums mt-1">
            {solvedTotal}
          </div>
        </div>
      </section>

      {/* Filter Bar */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          {/* Usage Status Segmented Tabs */}
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start">
            {(
              [
                { id: 'all', label: `Tất cả (${allItems.length})` },
                { id: 'unused', label: `Chưa sử dụng (${unusedTotal})` },
                { id: 'used', label: `Đã sử dụng (${usedTotal})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSelectedUsageFilter(tab.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                  selectedUsageFilter === tab.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Admin Quick Pick Toolbar for Building a New Exam */}
          {isAdmin && onCreateExamFromQuestions && (
            <div className="flex flex-wrap items-center gap-2">
              {unusedTotal > 0 && (
                <button
                  type="button"
                  onClick={handleSelectVisibleUnused}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  Chọn các câu chưa dùng
                </button>
              )}
              {selectedUids.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={handleCreateNewExamFromSelection}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-blue-700 text-white text-xs font-semibold hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0"
                  >
                    <FilePlus2 className="w-3.5 h-3.5" />
                    Đưa {selectedUids.length} câu vào đề mới
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedUids([])}
                    className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-500 hover:text-slate-800"
                  >
                    Bỏ chọn
                  </button>
                </>
              )}
            </div>
          )}
        </div>

        {/* Topic Tag Selector */}
        <div className="space-y-2 pt-3 border-t border-slate-100">
          <div className="text-xs font-semibold text-slate-600">
            Lọc theo nhãn chuyên đề tự động:
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {orderedTopicTabs.map((tag) => {
              const count = tag === 'Tất cả' ? allItems.length : topicCounts.get(tag) || 0;
              const active = selectedTopic === tag;
              return (
                <button
                  key={tag}
                  type="button"
                  onClick={() => setSelectedTopic(tag)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 tabular-nums border ${
                    active
                      ? 'bg-slate-900 border-slate-900 text-white'
                      : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <span>{tag}</span>
                  <span
                    className={`text-[11px] font-mono-code ${
                      active ? 'text-slate-300' : 'text-slate-500'
                    }`}
                  >
                    ({count})
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Secondary Filters & Search */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 pt-3 border-t border-slate-100 items-center">
          <div className="md:col-span-4">
            <select
              value={selectedExamId}
              onChange={(e) => setSelectedExamId(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs sm:text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="all">Tất cả nguồn câu hỏi ({allItems.length} câu)</option>
              <option value="standalone">
                Câu đơn lẻ đã tải lên ({standaloneQuestions.length} câu)
              </option>
              {exams.map((ex) => {
                const cnt = (questionsByExamId[ex.id] || ex.questions || []).length;
                return (
                  <option key={ex.id} value={ex.id}>
                    {ex.title} ({cnt} câu)
                  </option>
                );
              })}
            </select>
          </div>

          <div className="md:col-span-3">
            <select
              value={selectedType}
              onChange={(e) =>
                setSelectedType(
                  e.target.value as 'all' | 'mcq' | 'true_false' | 'short_answer' | 'essay',
                )
              }
              className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs sm:text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="all">Mọi dạng thức câu hỏi</option>
              <option value="mcq">Phần I · Trắc nghiệm ABCD</option>
              <option value="true_false">Phần II · Đúng / Sai</option>
              <option value="short_answer">Phần III · Trả lời ngắn</option>
              <option value="essay">Phần Tự luận (TL)</option>
            </select>
          </div>

          <div className="md:col-span-3 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm công thức, tên đề, ghi chú..."
              className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-200 bg-white text-xs sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div className="md:col-span-2 flex items-center justify-start md:justify-end">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer select-none whitespace-nowrap">
              <input
                type="checkbox"
                checked={onlyWithSolution}
                onChange={(e) => setOnlyWithSolution(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
              />
              <span>Có lời giải</span>
            </label>
          </div>
        </div>
      </section>

      {/* Questions Catalog List */}
      {loading && allItems.length === 0 ? (
        <div className="space-y-4">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className="bg-white border border-slate-200 rounded-xl p-6 h-36 animate-pulse"
            />
          ))}
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center space-y-3">
          <Layers className="w-8 h-8 text-slate-400 mx-auto" />
          <div className="text-base font-display font-bold text-slate-900">
            Không có câu hỏi nào khớp bộ lọc hiện tại
          </div>
          <p className="text-sm text-slate-500 max-w-md mx-auto">
            Hãy thử chuyển bộ lọc về &quot;Tất cả&quot; hoặc tải thêm câu hỏi lẻ lên Ngân hàng câu.
          </p>
        </div>
      ) : (
        <section className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200 overflow-hidden">
          {visibleItems.map((item, idx) => {
            const q = item.question;
            const isExpanded = expandedIds.includes(item.uid);
            const isSelected = selectedUids.includes(item.uid);
            const hasExplanation = Boolean(
              q.explanation?.trim() || q.explanationImageUrl,
            );

            return (
              <article
                key={item.uid}
                className={`p-5 sm:p-6 space-y-3.5 transition-colors ${
                  isSelected ? 'bg-blue-50/30' : 'bg-white'
                }`}
              >
                {/* Row 1: Primary Metadata + Actions (Zero-Pill Policy) */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    {isAdmin && onCreateExamFromQuestions && (
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleSelectItem(item.uid)}
                        aria-label={`Chọn câu #${idx + 1} để đưa vào đề mới`}
                        className="w-4 h-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600 mr-0.5"
                      />
                    )}
                    <span className="font-display font-bold text-sm text-slate-900 tabular-nums">
                      #{idx + 1}
                    </span>
                    <span aria-hidden="true">·</span>

                    {isAdmin && item.isStandalone && item.bankRecordId ? (
                      <select
                        value={item.topicTag}
                        disabled={updatingBankId === item.bankRecordId}
                        onChange={(e) =>
                          void handleChangeStandaloneTopic(item.bankRecordId!, e.target.value)
                        }
                        aria-label="Đổi nhãn chuyên đề"
                        className="px-2 py-0.5 rounded border border-blue-200 bg-blue-50/70 text-xs font-semibold text-blue-800"
                      >
                        {!MATH_TOPIC_TAGS.includes(
                          item.topicTag as (typeof MATH_TOPIC_TAGS)[number],
                        ) && <option value={item.topicTag}>{item.topicTag}</option>}
                        {MATH_TOPIC_TAGS.map((tag) => (
                          <option key={tag} value={tag}>
                            {tag}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="font-semibold text-blue-700">{item.topicTag}</span>
                    )}

                    <span aria-hidden="true">·</span>
                    <span>{formatTypeLabel(q.type)}</span>
                    {item.isStandalone && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-slate-600 font-medium">
                          Câu lẻ tải lên{item.sourceNote ? ` (${item.sourceNote})` : ''}
                        </span>
                      </>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {isAdmin && item.sourceExam && !item.sourceExam.isSample && onOpenExamInStudio && (
                      <button
                        type="button"
                        onClick={() =>
                          onOpenExamInStudio(
                            item.sourceExam!,
                            questionsByExamId[item.sourceExam!.id] ||
                              item.sourceExam!.questions ||
                              [],
                          )
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                      >
                        <Pencil className="w-3.5 h-3.5 text-blue-700" />
                        Sửa đề gốc
                      </button>
                    )}

                    {isAdmin && item.isStandalone && item.bankRecordId && (
                      <button
                        type="button"
                        disabled={updatingBankId === item.bankRecordId}
                        onClick={() => void handleDeleteStandalone(item.bankRecordId!)}
                        className="p-1.5 rounded-lg border border-slate-200 text-slate-400 hover:text-red-600 hover:border-red-200 hover:bg-red-50 transition-colors"
                        title="Xóa câu lẻ khỏi ngân hàng"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => toggleExpand(item.uid)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                        isExpanded
                          ? 'border-blue-300 bg-blue-50 text-blue-800'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <BookOpen className="w-3.5 h-3.5 text-blue-700" />
                      <span>{isExpanded ? 'Ẩn đáp án' : 'Xem đáp án & lời giải'}</span>
                      {isExpanded ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                {/* Row 2: Explicit Usage Tag & Exam Address Strip */}
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs py-2 px-3 rounded-lg border border-slate-200/80 bg-slate-50/70">
                  {item.isUsed ? (
                    <>
                      <span className="inline-flex items-center gap-1 font-semibold text-emerald-800 shrink-0">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" />
                        Đã sử dụng ({item.usageAddresses.length} đề)
                      </span>
                      <span className="text-slate-300" aria-hidden="true">
                        ·
                      </span>
                      <span className="inline-flex items-center gap-1 text-slate-500 shrink-0">
                        <MapPin className="w-3 h-3 text-slate-400" />
                        Địa chỉ đề:
                      </span>
                      {item.usageAddresses.map((addr, addrIdx) => {
                        const canOpenInStudio =
                          isAdmin && !addr.exam.isSample && Boolean(onOpenExamInStudio);
                        const addressText = `${addr.exam.title}${
                          addr.exam.sourceCode ? ` · ${addr.exam.sourceCode}` : ''
                        }${addr.order ? ` · Câu ${addr.order}` : ''}`;

                        return (
                          <React.Fragment key={`${addr.exam.id}_${addr.order || 0}`}>
                            {addrIdx > 0 && (
                              <span className="text-slate-300" aria-hidden="true">
                                /
                              </span>
                            )}
                            {canOpenInStudio ? (
                              <button
                                type="button"
                                onClick={() =>
                                  onOpenExamInStudio!(
                                    addr.exam,
                                    questionsByExamId[addr.exam.id] ||
                                      addr.exam.questions ||
                                      [],
                                  )
                                }
                                className="font-medium text-blue-700 hover:underline text-left"
                                title="Bấm để mở đề thi này trong Quản trị đề"
                              >
                                {addressText}
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setSelectedExamId(addr.exam.id)}
                                className="font-medium text-slate-700 hover:text-blue-700 hover:underline text-left"
                                title="Lọc các câu hỏi thuộc đề này"
                              >
                                {addressText}
                              </button>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </>
                  ) : (
                    <>
                      <span className="inline-flex items-center gap-1 font-semibold text-amber-800 shrink-0">
                        <CircleDashed className="w-3.5 h-3.5 text-amber-700" />
                        Chưa sử dụng
                      </span>
                      <span className="text-slate-300" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-slate-600">
                        Chưa nằm trong đề nào — Có thể tích chọn để đưa vào đề mới
                      </span>
                    </>
                  )}
                </div>

                {/* Question Stem */}
                <div className="text-sm sm:text-[15px] text-slate-900 leading-relaxed">
                  <MathText text={q.stem} />
                </div>

                {q.imageUrl && (
                  <div className="max-w-md border border-slate-200 rounded-lg overflow-hidden bg-slate-50">
                    <img
                      src={q.imageUrl}
                      alt={`Hình minh họa câu hỏi`}
                      className="w-full h-auto object-contain max-h-60 mx-auto"
                    />
                  </div>
                )}

                {/* Options / Statements Preview */}
                {q.type === 'mcq' && q.options.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-sm">
                    {q.options.map((opt) => {
                      const highlightCorrect = isExpanded && q.correctOption === opt.key;
                      return (
                        <div
                          key={opt.key}
                          className={`flex items-start gap-2 px-3 py-2 rounded-lg border ${
                            highlightCorrect
                              ? 'border-emerald-500 bg-emerald-50/50 text-slate-900'
                              : 'border-slate-200 bg-slate-50/50 text-slate-800'
                          }`}
                        >
                          <span
                            className={`font-bold text-xs mt-0.5 shrink-0 ${
                              highlightCorrect ? 'text-emerald-700' : 'text-slate-600'
                            }`}
                          >
                            {opt.key}.
                          </span>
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

                {q.type === 'true_false' && q.statements.length > 0 && (
                  <div className="space-y-1.5 text-sm">
                    {q.statements.map((st) => (
                      <div
                        key={st.id}
                        className="flex items-start justify-between gap-3 px-3 py-2 rounded-lg border border-slate-200 bg-slate-50/50"
                      >
                        <div className="flex items-start gap-2 flex-1 min-w-0 text-slate-800">
                          <span className="font-mono-code text-xs font-bold text-blue-700 mt-0.5 shrink-0">
                            {st.id})
                          </span>
                          <div className="flex-1 min-w-0">
                            <MathText text={st.text} />
                          </div>
                        </div>
                        {isExpanded && (
                          <span
                            className={`text-xs font-semibold shrink-0 inline-flex items-center gap-1 ${
                              st.isTrue ? 'text-emerald-700' : 'text-slate-600'
                            }`}
                          >
                            {st.isTrue && <Check className="w-3 h-3" />}
                            {st.isTrue ? 'Đúng' : 'Sai'}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {/* Expanded Answer & LaTeX Solution */}
                {isExpanded && (
                  <div className="pt-3 border-t border-slate-100 space-y-2 text-xs sm:text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-slate-700">Đáp án chuẩn:</span>
                      <span className="font-mono-code font-bold text-emerald-700">
                        {formatCorrectAnswer(q)}
                      </span>
                    </div>

                    {hasExplanation ? (
                      <div className="text-slate-800 leading-relaxed bg-slate-50/70 border border-slate-200 rounded-lg p-3.5 space-y-2.5">
                        <div className="text-xs font-semibold text-blue-700">
                          Lời giải chi tiết:
                        </div>
                        {q.explanation?.trim() && <MathText text={q.explanation} />}
                        {q.explanationImageUrl && (
                          <img
                            src={q.explanationImageUrl}
                            alt="Ảnh lời giải chi tiết"
                            className="max-h-72 rounded border border-slate-200 bg-white object-contain"
                          />
                        )}
                      </div>
                    ) : (
                      <div className="text-xs text-slate-500 italic">
                        Câu hỏi này chưa có lời giải chi tiết.
                      </div>
                    )}
                  </div>
                )}
              </article>
            );
          })}

          {visibleCount < filteredItems.length && (
            <div className="p-5 bg-slate-50/50 flex items-center justify-between gap-4">
              <span className="text-xs text-slate-500 tabular-nums">
                Đang hiển thị {visibleItems.length} / {filteredItems.length} câu hỏi
              </span>
              <button
                type="button"
                onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
                className="px-4 py-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
              >
                Xem thêm câu hỏi
              </button>
            </div>
          )}
        </section>
      )}
    </div>
  );
};
