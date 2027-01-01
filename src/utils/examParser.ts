import * as pdfjsLib from 'pdfjs-dist';
import type {
  Exam,
  ExamFormat,
  ExamGrade,
  ExamGradingResult,
  ExamQuestion,
  FigureBox,
  McqOption,
  ParsedExamResponse,
  QuestionGradeResult,
  StudentAnswersMap,
  TrueFalseStatement,
  UploadedExamPage,
} from '../types/exam';

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url,
).toString();

export function getSafePdfHref(rawUrl?: string | null): string | null {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^data:application\/pdf(?:;[^,]*)?;base64,[A-Za-z0-9+/=\s]+$/i.test(trimmed)) {
    return trimmed;
  }
  return null;
}

export function getSafeAnswerFileHref(rawUrl?: string | null): string | null {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (
    /^data:(?:application\/(?:pdf|msword|vnd\.openxmlformats-officedocument\.wordprocessingml\.document|octet-stream))(?:;[^,]*)?;base64,[A-Za-z0-9+/=\s]+$/i.test(
      trimmed,
    )
  ) {
    return trimmed;
  }
  return null;
}

export function normalizeShortAnswer(value: string | undefined): string {
  if (!value) return '';
  return value.trim().replace(/,/g, '.').replace(/\s+/g, '');
}

export function isValidShortAnswerFormat(value: string): boolean {
  if (!value) return true;
  if (value.length > 4) return false;
  return /^-?[\d.,]{1,4}$/.test(value);
}

export function cleanOptionPrefix(text: string): string {
  return text
    .replace(/^\s*(?:\*{0,2})[A-D](?:\*{0,2})\s*[.:)\]]\s*(?=\s|[$\\(\-\d])/, '')
    .trim();
}

export function cleanStatementPrefix(text: string): string {
  return text
    .replace(/^\s*(?:\*{0,2})[a-d](?:\*{0,2})\s*[.)\]]\s+/, '')
    .trim();
}

export function cleanStemPrefix(text: string): string {
  return text
    .replace(/^\s*(?:\*{0,2})(?:Câu|Bài)\s*\d{1,3}(?:\*{0,2})\s*[.:)\-]?\s*/i, '')
    .trim();
}

export const EXAM_FORMAT_OPTIONS: Array<{
  id: ExamFormat;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  {
    id: 'mixed',
    label: 'Form Tổng hợp (Trắc nghiệm, Đúng/Sai, Trả lời ngắn, Tự luận)',
    shortLabel: 'Form Tổng hợp',
    description:
      'Trắc nghiệm ABCD (0,25đ/câu) · Trả lời ngắn (0,5đ/câu) · Đúng/Sai (1đ: sai 1 ý -0,5 · sai 2 ý -0,75 · sai 3 ý -0,9 · sai 4 ý 0đ) · Tự luận.',
  },
];

export function resolveExamFormat(
  exam?: Partial<Exam>,
  questions?: ExamQuestion[],
): ExamFormat {
  if (
    exam?.examFormat === 'thpt_2025' ||
    exam?.examFormat === 'full_mcq' ||
    exam?.examFormat === 'full_essay' ||
    exam?.examFormat === 'mixed'
  ) {
    return exam.examFormat;
  }

  if (questions && questions.length > 0) {
    return 'mixed';
  }

  return 'mixed';
}

export function getExamFormatLabel(_format: ExamFormat): string {
  return 'Form Tổng hợp';
}

export function formatDurationLabel(durationMinutes?: number): string {
  const mins = Number(durationMinutes ?? 0);
  if (!Number.isFinite(mins) || mins <= 0) {
    return 'Không giới hạn';
  }
  return `${mins} phút`;
}

export function formatExamStructureSummary(exam: Partial<Exam>): string {
  const p1 = exam.part1Count || 0;
  const p2 = exam.part2Count || 0;
  const p3 = exam.part3Count || 0;
  const tl = exam.essayCount || 0;
  const total = exam.totalQuestions ?? p1 + p2 + p3 + tl;

  const parts: string[] = [];
  if (p1 > 0) parts.push(`I:${p1}`);
  if (p2 > 0) parts.push(`II:${p2}`);
  if (p3 > 0) parts.push(`III:${p3}`);
  if (tl > 0) parts.push(`TL:${tl}`);
  return parts.length > 0 ? `${total} câu (${parts.join(' · ')})` : `${total} câu`;
}

export function getThpt2025MaxPoints(type: ExamQuestion['type']): number {
  if (type === 'true_false') return 1.0;
  if (type === 'short_answer') return 0.5;
  if (type === 'essay') return 1.0;
  return 0.25;
}

export function gradeExam(
  questions: ExamQuestion[],
  answers: StudentAnswersMap,
  examFormat?: ExamFormat,
): ExamGradingResult {
  const effectiveFormat = resolveExamFormat(
    examFormat ? { examFormat } : undefined,
    questions,
  );
  let part1Score = 0;
  let part2Score = 0;
  let part3Score = 0;
  let essayCount = 0;
  let essayMaxScore = 0;
  let objectiveMaxScore = 0;
  let maxScore = 0;
  let correctCount = 0;
  const perQuestion: Record<string, QuestionGradeResult> = {};

  for (const q of questions) {
    const ans = answers[q.id] || {};
    const defaultPts = getThpt2025MaxPoints(q.type);
    const customPts = typeof q.points === 'number' && q.points > 0 ? q.points : defaultPts;
    const qMax = q.type === 'essay' || q.part === 'TL' ? customPts : defaultPts;
    maxScore += qMax;

    if (q.type === 'essay' || q.part === 'TL') {
      essayCount += 1;
      essayMaxScore += qMax;
      perQuestion[q.id] = {
        questionId: q.id,
        order: q.order,
        part: q.part,
        type: 'essay',
        earnedPoints: 0,
        maxPoints: qMax,
        isCorrect: false,
      };
    } else if (q.type === 'mcq') {
      objectiveMaxScore += qMax;
      const isCorrect =
        Boolean(q.correctOption) &&
        Boolean(ans.mcqChoice) &&
        ans.mcqChoice === q.correctOption;
      const earned = isCorrect ? qMax : 0;
      part1Score += earned;
      if (isCorrect) correctCount += 1;
      perQuestion[q.id] = {
        questionId: q.id,
        order: q.order,
        part: q.part,
        type: q.type,
        earnedPoints: earned,
        maxPoints: qMax,
        isCorrect,
      };
    } else if (q.type === 'true_false') {
      objectiveMaxScore += qMax;
      let subCorrect = 0;
      const tfChoices = ans.tfChoices || {};
      const totalStatements = Math.min(4, q.statements.length || 4);
      for (const st of q.statements.slice(0, 4)) {
        if (typeof tfChoices[st.id] === 'boolean' && tfChoices[st.id] === st.isTrue) {
          subCorrect += 1;
        }
      }
      const wrongSubCount = Math.max(0, totalStatements - subCorrect);
      const ratioByWrongCount: Record<number, number> = {
        0: 1.0,
        1: 0.5,
        2: 0.25,
        3: 0.1,
        4: 0,
      };
      const earned = Number((qMax * (ratioByWrongCount[wrongSubCount] ?? 0)).toFixed(4));
      const isCorrect = wrongSubCount === 0;
      part2Score += earned;
      if (isCorrect) correctCount += 1;
      perQuestion[q.id] = {
        questionId: q.id,
        order: q.order,
        part: q.part,
        type: q.type,
        earnedPoints: earned,
        maxPoints: qMax,
        isCorrect,
        tfCorrectSubCount: subCorrect,
        tfWrongSubCount: wrongSubCount,
      };
    } else {
      objectiveMaxScore += qMax;
      const expected = normalizeShortAnswer(q.shortAnswer);
      const actual = normalizeShortAnswer(ans.shortInput);
      const isCorrect = Boolean(expected) && actual === expected;
      const earned = isCorrect ? qMax : 0;
      part3Score += earned;
      if (isCorrect) correctCount += 1;
      perQuestion[q.id] = {
        questionId: q.id,
        order: q.order,
        part: q.part,
        type: q.type,
        earnedPoints: earned,
        maxPoints: qMax,
        isCorrect,
      };
    }
  }

  const totalScore = Number((part1Score + part2Score + part3Score).toFixed(2));
  const boundedMaxScore = Number(Math.max(1, Math.min(100, maxScore)).toFixed(2));
  return {
    totalScore,
    maxScore: boundedMaxScore,
    part1Score: Number(part1Score.toFixed(2)),
    part2Score: Number(part2Score.toFixed(2)),
    part3Score: Number(part3Score.toFixed(2)),
    essayCount,
    essayMaxScore: Number(essayMaxScore.toFixed(2)),
    objectiveMaxScore: Number(objectiveMaxScore.toFixed(2)),
    correctCount,
    totalCount: questions.length,
    perQuestion,
  };
}

function computeMathRanges(src: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  let i = 0;
  while (i < src.length) {
    if (src[i] === '\\' && i + 1 < src.length && src[i + 1] === '$') {
      i += 2;
      continue;
    }
    if (src[i] === '$' && src[i + 1] === '$') {
      const closeIdx = src.indexOf('$$', i + 2);
      if (closeIdx !== -1) {
        ranges.push([i, closeIdx + 2]);
        i = closeIdx + 2;
        continue;
      }
    }
    if (src[i] === '$') {
      let j = i + 1;
      let found = -1;
      while (j < src.length) {
        if (src[j] === '\\' && j + 1 < src.length) {
          j += 2;
          continue;
        }
        if (src[j] === '$') {
          found = j;
          break;
        }
        j++;
      }
      if (found !== -1) {
        ranges.push([i, found + 1]);
        i = found + 1;
        continue;
      }
    }
    i++;
  }
  return ranges;
}

function isOffsetInRanges(offset: number, ranges: Array<[number, number]>): boolean {
  for (const [start, end] of ranges) {
    if (offset >= start && offset < end) return true;
    if (start > offset) break;
  }
  return false;
}

/**
 * Find the last valid ordered quartet of A., B., C., D. markers in a question block,
 * ignoring false hits inside math expressions ($...$) or Vietnamese geometry text like "điểm A.", "đỉnh B.", "tại C.", "S.ABCD".
 */
function findOrderedMcqOptions(chunk: string): {
  stemEndIndex: number;
  options: McqOption[];
} | null {
  const mathRanges = computeMathRanges(chunk);
  const markerRegex =
    /(?:^|\n|[ \t]+|(?<=[.?!;:,)$}]))([A-D])\s*[.)](?=\s|\$|\\|\d|-|\()/g;
  const candidates: Array<{ key: 'A' | 'B' | 'C' | 'D'; index: number; endIndex: number }> = [];

  const geometryWordBefore =
    /(?:điểm|đỉnh|tại|đoạn|cạnh|góc|tâm|đường|mặt|qua|từ|đến|chóp|vuông|hình|chữ|tam\s+giác|tứ\s+giác|tập|nhóm|chất|câu|mục|loại|phương\s+án|tìm|gọi|lấy|cho|là|với|bằng|của|theo|trên|trong|ngoài)\s*$/i;
  const singleUpperPointBefore = /(?:^|[\s.(])(?:[A-Z]|S\.)\s*$/;

  let m: RegExpExecArray | null;
  while ((m = markerRegex.exec(chunk)) !== null) {
    const markerOffset = m.index + m[0].indexOf(m[1]);
    if (isOffsetInRanges(markerOffset, mathRanges)) {
      continue;
    }
    const key = m[1] as 'A' | 'B' | 'C' | 'D';
    const before = chunk.slice(Math.max(0, markerOffset - 28), markerOffset);
    const isStartOfLine = markerOffset === 0 || chunk[markerOffset - 1] === '\n';
    const precededByTwoSpaces = /[ \t]{2,}$/.test(before);
    const precededByMathClose = /\$\s*$/.test(before);
    const precededByAmpereUnit = key === 'A' && /\d\s+$/.test(before);
    if (
      !isStartOfLine &&
      !precededByTwoSpaces &&
      !precededByMathClose &&
      (precededByAmpereUnit ||
        geometryWordBefore.test(before) ||
        singleUpperPointBefore.test(before))
    ) {
      continue;
    }
    candidates.push({
      key,
      index: markerOffset,
      endIndex: m.index + m[0].length,
    });
  }

  // Pick the latest ordered A < B < C < D sequence
  const dCands = candidates.filter((c) => c.key === 'D').reverse();
  for (const d of dCands) {
    const c = [...candidates]
      .reverse()
      .find((item) => item.key === 'C' && item.index < d.index);
    if (!c) continue;
    const b = [...candidates]
      .reverse()
      .find((item) => item.key === 'B' && item.index < c.index);
    if (!b) continue;
    const a = [...candidates]
      .reverse()
      .find((item) => item.key === 'A' && item.index < b.index);
    if (!a) continue;

    const options: McqOption[] = [
      { key: 'A', text: cleanOptionPrefix(chunk.slice(a.endIndex, b.index)) },
      { key: 'B', text: cleanOptionPrefix(chunk.slice(b.endIndex, c.index)) },
      { key: 'C', text: cleanOptionPrefix(chunk.slice(c.endIndex, d.index)) },
      { key: 'D', text: cleanOptionPrefix(chunk.slice(d.endIndex)) },
    ];
    return { stemEndIndex: a.index, options };
  }

  return null;
}

/**
 * Find ordered a), b), c), d) statements for True/False Part II questions.
 */
function findOrderedTrueFalseStatements(chunk: string): {
  stemEndIndex: number;
  statements: Array<{ id: 'a' | 'b' | 'c' | 'd'; text: string }>;
} | null {
  const tfRegex = /(?:^|\n|\s)([a-d])\s*[.)]\s+/g;
  const candidates: Array<{ id: 'a' | 'b' | 'c' | 'd'; index: number; endIndex: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = tfRegex.exec(chunk)) !== null) {
    const offset = m.index + m[0].indexOf(m[1]);
    candidates.push({
      id: m[1] as 'a' | 'b' | 'c' | 'd',
      index: offset,
      endIndex: m.index + m[0].length,
    });
  }

  const dCands = candidates.filter((c) => c.id === 'd').reverse();
  for (const d of dCands) {
    const c = [...candidates]
      .reverse()
      .find((item) => item.id === 'c' && item.index < d.index);
    if (!c) continue;
    const b = [...candidates]
      .reverse()
      .find((item) => item.id === 'b' && item.index < c.index);
    if (!b) continue;
    const a = [...candidates]
      .reverse()
      .find((item) => item.id === 'a' && item.index < b.index);
    if (!a) continue;

    return {
      stemEndIndex: a.index,
      statements: [
        { id: 'a', text: cleanStatementPrefix(chunk.slice(a.endIndex, b.index)) },
        { id: 'b', text: cleanStatementPrefix(chunk.slice(b.endIndex, c.index)) },
        { id: 'c', text: cleanStatementPrefix(chunk.slice(c.endIndex, d.index)) },
        { id: 'd', text: cleanStatementPrefix(chunk.slice(d.endIndex)) },
      ],
    };
  }
  return null;
}

function extractInlineSolutionFromBlock(raw: string): {
  explanation: string;
  cleanedSrc: string;
} {
  let working = raw;
  const extractedParts: string[] = [];

  // 1. \loigiai{...}, \huongdan{...}, \hd{...}, \solution{...}
  let guard = 0;
  while (guard < 5) {
    guard++;
    const cmd = extractCommandArgs(
      working,
      ['loigiai', 'LoiGiai', 'huongdan', 'hd', 'solution'],
      1,
    );
    if (!cmd) break;
    const cleaned = normalizeLatexFragment(
      cmd.args[0]
        .replace(/\\begin\{tikzpicture\}[\s\S]*?\\end\{tikzpicture\}/gi, '')
        .replace(/\\includegraphics(?:\[[^\]]*\])?\{[^}]*\}/gi, ''),
    );
    if (cleaned) extractedParts.push(cleaned);
    working = cmd.cleanedSrc;
  }

  // 2. \begin{loigiai}...\end{loigiai}, \begin{solution}...\end{solution}, \begin{huongdan}...\end{huongdan}
  working = working.replace(
    /\\begin\{(loigiai|solution|huongdan|proof)\}([\s\S]*?)\\end\{\1\}/gi,
    (_m, _env: string, body: string) => {
      const cleaned = normalizeLatexFragment(
        body
          .replace(/\\begin\{tikzpicture\}[\s\S]*?\\end\{tikzpicture\}/gi, '')
          .replace(/\\includegraphics(?:\[[^\]]*\])?\{[^}]*\}/gi, ''),
      );
      if (cleaned) extractedParts.push(cleaned);
      return '\n';
    },
  );

  // 3. Inline text label: "Lời giải:", "Lời giải chi tiết:", "Hướng dẫn giải:", "Hướng dẫn chấm:", "HD:", "Giải:"
  if (extractedParts.length === 0) {
    const inlineSolRegex =
      /(?:^|\n)\s*(?:\*{0,2})(?:(?:Lời\s*giải(?:\s*chi\s*tiết)?|Hướng\s*dẫn(?:\s*giải|\s*chấm)?|Giải\s*chi\s*tiết|HDG?)\s*[:.]|Giải\s*:)(?:\*{0,2})\s*([\s\S]+)$/i;
    const match = inlineSolRegex.exec(working);
    if (match && match.index !== undefined) {
      const cleaned = normalizeLatexFragment(
        match[1]
          .replace(/\\begin\{tikzpicture\}[\s\S]*?\\end\{tikzpicture\}/gi, '')
          .replace(/\\includegraphics(?:\[[^\]]*\])?\{[^}]*\}/gi, ''),
      );
      if (cleaned) extractedParts.push(cleaned);
      working = working.slice(0, match.index).trim();
    }
  }

  return {
    explanation: extractedParts.join('\n\n').trim(),
    cleanedSrc: working.trim(),
  };
}

function cleanShortAnswerValue(raw: string): string {
  return raw
    .replace(/\\(?:text|mathrm|mathbf)\{([^}]*)\}/g, '$1')
    .replace(/\$+/g, '')
    .replace(/[–—−]/g, '-')
    .replace(/[^0-9.,-]/g, '')
    .slice(0, 4);
}

function extractInlineAnswerHints(
  rawBlock: string,
  explanation = '',
): {
  mcqOption?: 'A' | 'B' | 'C' | 'D';
  tfBooleans?: [boolean, boolean, boolean, boolean];
  shortAnswer?: string;
  cleanedSrc: string;
} {
  let working = rawBlock;
  let mcqOption: 'A' | 'B' | 'C' | 'D' | undefined;
  let tfBooleans: [boolean, boolean, boolean, boolean] | undefined;
  let shortAnswer: string | undefined;

  const parseGenericToken = (tokenRaw: string) => {
    const token = tokenRaw.trim();
    if (!token) return;
    const tf = parseTfSequenceToken(token);
    if (tf && !tfBooleans) {
      tfBooleans = tf;
      return;
    }
    const mcqMatch = token.match(/^\(?([A-D])\)?\.?$/i);
    if (mcqMatch && !mcqOption) {
      mcqOption = mcqMatch[1].toUpperCase() as 'A' | 'B' | 'C' | 'D';
      return;
    }
    const shortClean = cleanShortAnswerValue(token);
    if (shortClean && /^-?\d+(?:[.,]\d+)?$/.test(shortClean) && !shortAnswer) {
      shortAnswer = shortClean;
    }
  };

  // 1. LaTeX commands: \shortans{...}, \shortanswer{...}, \dapso{...}, \kq{...}, \dap{...}, \dapan{...}, \key{...}, \chon{...}
  const shortCmd = extractCommandArgs(working, ['shortans', 'shortanswer', 'dapso', 'kq'], 1);
  if (shortCmd) {
    const cleanedShort = cleanShortAnswerValue(shortCmd.args[0]);
    if (cleanedShort) shortAnswer = cleanedShort;
    working = shortCmd.cleanedSrc;
  }

  const keyCmd = extractCommandArgs(working, ['dap', 'dapan', 'key', 'chon'], 1);
  if (keyCmd) {
    parseGenericToken(keyCmd.args[0]);
    working = keyCmd.cleanedSrc;
  }

  // 2. Standalone inline answer lines inside question block (strip from stem/options)
  // Verbose TF: "Đáp án: a) Đúng, b) Sai, c) Đúng, d) Sai" or standalone "a) Đúng ... d) Sai"
  const verboseTfLineRegex =
    /(?:^|\n)\s*(?:\*{0,2})(?:Đáp\s*án(?:\s*đúng)?\s*[:\-]?\s*)?a\s*[.):\-]?\s*(Đúng|Sai|[ĐSTF])(?![a-zA-Z0-9À-ỹ])[\s,;|/]*b\s*[.):\-]?\s*(Đúng|Sai|[ĐSTF])(?![a-zA-Z0-9À-ỹ])[\s,;|/]*c\s*[.):\-]?\s*(Đúng|Sai|[ĐSTF])(?![a-zA-Z0-9À-ỹ])[\s,;|/]*d\s*[.):\-]?\s*(Đúng|Sai|[ĐSTF])(?![a-zA-Z0-9À-ỹ])\s*(?:\*{0,2})(?=\n|$)/gi;
  working = working.replace(
    verboseTfLineRegex,
    (_m, v1: string, v2: string, v3: string, v4: string) => {
      if (!tfBooleans) {
        tfBooleans = [
          parseTfBooleanToken(v1),
          parseTfBooleanToken(v2),
          parseTfBooleanToken(v3),
          parseTfBooleanToken(v4),
        ];
      }
      return '\n';
    },
  );

  // Compact line: "Đáp án: A", "Đáp án đúng: B", "Chọn C", "Đáp số: -1,5", "ĐS: 12", "Đáp án: Đ-S-Đ-Đ"
  const standaloneAnsLineRegex =
    /(?:^|\n)\s*(?:\*{0,2})(?:Đáp\s*(?:án|số)(?:\s*đúng)?(?:\s*là)?|Trả\s*lời|Chọn(?:\s*đáp\s*án)?|ĐA|ĐS|Key)\s*[:=\-]?\s*(?:\*{0,2})\s*([^\n]+?)\s*(?:\*{0,2})\s*(?=\n|$)/gi;
  working = working.replace(standaloneAnsLineRegex, (full, rhs: string) => {
    const trimmedRhs = rhs.trim();
    const tf = parseTfSequenceToken(trimmedRhs);
    if (tf && !tfBooleans) {
      tfBooleans = tf;
      return '\n';
    }
    const mcq = trimmedRhs.match(/^(?:đáp\s*án\s*)?\(?([A-D])\)?\.?$/i);
    if (mcq && !mcqOption) {
      mcqOption = mcq[1].toUpperCase() as 'A' | 'B' | 'C' | 'D';
      return '\n';
    }
    const numMatch = trimmedRhs.match(/^\$?(-?\d+(?:[.,]\d+)?)\$?\.?$/);
    if (numMatch && !shortAnswer) {
      shortAnswer = normalizeShortNumberToken(numMatch[1]);
      return '\n';
    }
    return full;
  });

  // 3. Fallback inference from explanation text (non-destructive, never strips explanation)
  if (explanation) {
    if (!tfBooleans) {
      const expTfVerbose = explanation.match(
        /a\s*[.):\-]?\s*(Đúng|Sai|[ĐSTF])(?![a-zA-Z0-9À-ỹ])[\s,;|/]*b\s*[.):\-]?\s*(Đúng|Sai|[ĐSTF])(?![a-zA-Z0-9À-ỹ])[\s,;|/]*c\s*[.):\-]?\s*(Đúng|Sai|[ĐSTF])(?![a-zA-Z0-9À-ỹ])[\s,;|/]*d\s*[.):\-]?\s*(Đúng|Sai|[ĐSTF])(?![a-zA-Z0-9À-ỹ])/i,
      );
      if (expTfVerbose) {
        tfBooleans = [
          parseTfBooleanToken(expTfVerbose[1]),
          parseTfBooleanToken(expTfVerbose[2]),
          parseTfBooleanToken(expTfVerbose[3]),
          parseTfBooleanToken(expTfVerbose[4]),
        ];
      } else {
        const expTfCompact = explanation.match(
          /(?:đáp\s*án|kết\s*quả|vậy)\s*[:\-]?\s*((?:Đúng|Sai|[ĐSTF])(?:\s*[-,;/|]\s*(?:Đúng|Sai|[ĐSTF])){3}|[ĐSTF]{4})(?![a-zA-Z0-9À-ỹ])/i,
        );
        if (expTfCompact) {
          const parsedTf = parseTfSequenceToken(expTfCompact[1]);
          if (parsedTf) tfBooleans = parsedTf;
        }
      }
    }
    if (!mcqOption) {
      const expMcq = explanation.match(
        /(?:đáp\s*án(?:\s*đúng)?(?:\s*là)?\s*[:\-]?|(?:vậy\s+)?chọn(?:\s*đáp\s*án)?(?:\s*đúng)?(?:\s*là)?)\s*\*{0,2}\(?([A-D])\)?(?![a-zA-Z0-9À-ỹ])/i,
      );
      if (expMcq) {
        mcqOption = expMcq[1].toUpperCase() as 'A' | 'B' | 'C' | 'D';
      }
    }
    if (!shortAnswer) {
      const expShort = explanation.match(
        /(?:đáp\s*(?:án|số)|kết\s*quả|trả\s*lời|ĐS)\s*[:=\-]?\s*\$?(-?\d+(?:[.,]\d+)?)\$?(?![a-zA-Z0-9À-ỹ])/i,
      );
      if (expShort) {
        shortAnswer = normalizeShortNumberToken(expShort[1]);
      }
    }
  }

  return {
    mcqOption,
    tfBooleans,
    shortAnswer,
    cleanedSrc: working.trim(),
  };
}

export function smartParseRawTextLocal(
  rawText: string,
  subjectHint = 'Toán',
  gradeHint: ExamGrade = 'THPTQG',
  examFormat: ExamFormat = 'thpt_2025',
): ParsedExamResponse {
  const lines = rawText.replace(/\r\n/g, '\n').split('\n');
  const filteredNoise: string[] = [];
  const cleanedLines: string[] = [];

  const noisePatterns = [
    /^\s*SỞ\s+GIÁO\s+DỤC/i,
    /^\s*BỘ\s+GIÁO\s+DỤC/i,
    /^\s*TRƯỜNG\s+THPT/i,
    /^\s*KỲ\s+THI\s+/i,
    /^\s*ĐỀ\s+(THI\s+)?CHÍNH\s+THỨC/i,
    /^\s*ĐỀ\s+MINH\s+HỌA/i,
    /^\s*Thời\s+gian\s+làm\s+bài/i,
    /^\s*Họ\s*(và|,)?\s*tên\s+thí\s+sinh/i,
    /^\s*Số\s+báo\s+danh/i,
    /^\s*Mã\s+đề\s*(thi)?\s*[:\-]?\s*\d+/i,
    /^\s*Trang\s+\d+\s*(\/\s*\d+)?\s*$/i,
    /^\s*-{2,}\s*HẾT\s*-{2,}\s*$/i,
    /^\s*Thí\s+sinh\s+không\s+được\s+sử\s+dụng/i,
    /^\s*Giám\s+thị\s+không\s+giải\s+thích/i,
    /^\s*={3,}\s*$/,
  ];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      cleanedLines.push('');
      continue;
    }
    if (noisePatterns.some((rx) => rx.test(trimmed))) {
      filteredNoise.push(trimmed);
      continue;
    }
    cleanedLines.push(line);
  }

  const normalizedText = cleanedLines.join('\n');

  // Parse answer key block at bottom if present
  const answerKeyMap: Record<number, string> = {};
  const keyMatch = normalizedText.match(/(?:^|\n)\s*(?:BẢNG\s+ĐÁP\s+ÁN|ĐÁP\s+ÁN)\b[\s\S]*$/i);
  let bodyText = normalizedText;
  if (keyMatch && keyMatch.index !== undefined) {
    const keySection = keyMatch[0];
    bodyText = normalizedText.slice(0, keyMatch.index);
    const pairRegex =
      /(?:Câu\s*)?(\d{1,3})\s*[.:]\s*([A-D]|(?:[ĐSTF][-\s,/]*){4}|-?[\d.,]{1,4})/gi;
    let m: RegExpExecArray | null;
    while ((m = pairRegex.exec(keySection)) !== null) {
      answerKeyMap[Number(m[1])] = m[2].trim();
    }
  }

  // Track current part from headings (including PHẦN IV / PHẦN TỰ LUẬN)
  const partMarkers: Array<{ index: number; part: 'I' | 'II' | 'III' | 'TL' }> = [];
  const partRegex = /(?:PHẦN\s+(IV|I{1,3})\b|(?:PHẦN|MỤC)\s+TỰ\s+LUẬN\b|^\s*TỰ\s+LUẬN\s*[:.]?\s*$)/gim;
  let pm: RegExpExecArray | null;
  while ((pm = partRegex.exec(bodyText)) !== null) {
    const token = (pm[1] || '').toUpperCase();
    const mappedPart: 'I' | 'II' | 'III' | 'TL' =
      token === 'I' || token === 'II' || token === 'III' ? token : 'TL';
    partMarkers.push({ index: pm.index, part: mappedPart });
  }

  const questionChunks: Array<{ num: number; text: string; part: 'I' | 'II' | 'III' | 'TL' }> = [];
  const qHeaderRegex = /(?:^|\n)\s*(?:\*{0,2})(?:Câu|Bài)\s+(\d{1,3})(?:\*{0,2})\s*[.:)]\s*/gi;
  const matches: Array<{ index: number; endIndex: number; num: number }> = [];
  let qm: RegExpExecArray | null;
  while ((qm = qHeaderRegex.exec(bodyText)) !== null) {
    matches.push({
      index: qm.index,
      endIndex: qm.index + qm[0].length,
      num: Number(qm[1]),
    });
  }

  for (let i = 0; i < matches.length; i++) {
    const cur = matches[i];
    const nextStart = i + 1 < matches.length ? matches[i + 1].index : bodyText.length;
    const chunkText = bodyText
      .slice(cur.endIndex, nextStart)
      .replace(/(?:PHẦN|MỤC)\s+(?:IV|I{1,3}|TỰ\s+LUẬN)[^\n]*/gi, '')
      .trim();

    let detectedPart: 'I' | 'II' | 'III' | 'TL' =
      examFormat === 'full_essay' ? 'TL' : 'I';
    for (const marker of partMarkers) {
      if (marker.index <= cur.index) {
        detectedPart = marker.part;
      }
    }
    questionChunks.push({ num: cur.num, text: chunkText, part: detectedPart });
  }

  const questions: ParsedExamResponse['questions'] = [];

  for (const chunk of questionChunks) {
    const rawChunk = chunk.text;
    if (!rawChunk) continue;

    // Extract inline solution & inline answer hints BEFORE splitting choices/statements
    const solExtracted = extractInlineSolutionFromBlock(rawChunk);
    const explanation = solExtracted.explanation;
    const ansHints = extractInlineAnswerHints(solExtracted.cleanedSrc, explanation);
    const cleanChunk = ansHints.cleanedSrc;

    if (examFormat === 'full_essay' || chunk.part === 'TL') {
      const stem = cleanStemPrefix(cleanChunk);

      questions.push({
        order: questions.length + 1,
        part: 'TL',
        type: 'essay',
        stem,
        options: [],
        statements: [],
        explanation,
        topic: classifyQuestionTopic(stem, '', explanation, subjectHint),
        hasFigure: /(hình\s*(vẽ|bên|sau|\d)|đồ\s*thị|bảng\s*biến\s*thiên)/i.test(stem),
      });
      continue;
    }

    const tfParsed = findOrderedTrueFalseStatements(cleanChunk);
    const mcqParsed = findOrderedMcqOptions(cleanChunk);

    if ((chunk.part === 'II' || (tfParsed && !mcqParsed)) && examFormat !== 'full_mcq') {
      const stem = cleanStemPrefix(
        tfParsed ? cleanChunk.slice(0, tfParsed.stemEndIndex) : cleanChunk,
      );

      const keyStr = (answerKeyMap[chunk.num] || '').toUpperCase().replace(/[^ĐSTF]/g, '');
      const statements: TrueFalseStatement[] = (['a', 'b', 'c', 'd'] as const).map(
        (id, idx) => {
          const rawSt = tfParsed?.statements.find((s) => s.id === id)?.text || '';
          const hasTrueTag = /\\(?:True|Dung)(?![a-zA-Z])/i.test(rawSt);
          const text = rawSt.replace(/\\(?:True|Dung)(?![a-zA-Z])/gi, '').trim();
          const ch = keyStr[idx];
          const isTrue = hasTrueTag
            ? true
            : ansHints.tfBooleans
              ? ansHints.tfBooleans[idx]
              : ch === 'Đ' || ch === 'T';
          return { id, text, isTrue };
        },
      );

      const missingCount = statements.filter((s) => !s.text).length;
      const statementsText = statements.map((s) => s.text).join(' ');
      questions.push({
        order: questions.length + 1,
        part: 'II',
        type: 'true_false',
        stem,
        options: [],
        statements,
        explanation,
        topic: classifyQuestionTopic(stem, statementsText, explanation, subjectHint),
        hasFigure: /(hình\s*(vẽ|bên|sau|\d)|đồ\s*thị|bảng\s*biến\s*thiên)/i.test(stem),
        qualityWarning:
          missingCount > 0 ? `Thiếu ${missingCount} mệnh đề Đúng/Sai` : undefined,
      });
    } else if (mcqParsed && chunk.part !== 'III') {
      const stem = cleanStemPrefix(cleanChunk.slice(0, mcqParsed.stemEndIndex));

      let inlineCorrectOption: 'A' | 'B' | 'C' | 'D' | '' = '';
      const cleanedOptions = mcqParsed.options.map((o) => {
        if (/\\(?:True|Dung)(?![a-zA-Z])/i.test(o.text)) {
          inlineCorrectOption = o.key;
        }
        return {
          key: o.key,
          text: o.text.replace(/\\(?:True|Dung)(?![a-zA-Z])/gi, '').trim(),
        };
      });

      const rawAns = (answerKeyMap[chunk.num] || '').toUpperCase();
      const mapOption = (['A', 'B', 'C', 'D'].includes(rawAns) ? rawAns : '') as
        | 'A'
        | 'B'
        | 'C'
        | 'D'
        | '';
      const correctOption = inlineCorrectOption || ansHints.mcqOption || mapOption;

      const missingOpts = cleanedOptions.filter((o) => !o.text).length;
      const optionsText = cleanedOptions.map((o) => o.text).join(' ');
      questions.push({
        order: questions.length + 1,
        part: 'I',
        type: 'mcq',
        stem,
        options: cleanedOptions,
        correctOption,
        statements: [],
        explanation,
        topic: classifyQuestionTopic(stem, optionsText, explanation, subjectHint),
        hasFigure: /(hình\s*(vẽ|bên|sau|\d)|đồ\s*thị|bảng\s*biến\s*thiên)/i.test(stem),
        qualityWarning:
          missingOpts > 0
            ? `Thiếu ${missingOpts} đáp án A/B/C/D`
            : !correctOption
              ? 'Chưa có đáp án đúng'
              : undefined,
      });
    } else if (examFormat === 'full_mcq') {
      const stem = cleanStemPrefix(cleanChunk);
      const rawAns = (answerKeyMap[chunk.num] || '').toUpperCase();
      const mapOption = (['A', 'B', 'C', 'D'].includes(rawAns) ? rawAns : '') as
        | 'A'
        | 'B'
        | 'C'
        | 'D'
        | '';
      const correctOption = ansHints.mcqOption || mapOption;
      questions.push({
        order: questions.length + 1,
        part: 'I',
        type: 'mcq',
        stem,
        options: [
          { key: 'A', text: '' },
          { key: 'B', text: '' },
          { key: 'C', text: '' },
          { key: 'D', text: '' },
        ],
        correctOption,
        statements: [],
        explanation,
        topic: classifyQuestionTopic(stem, '', explanation, subjectHint),
        hasFigure: /(hình\s*(vẽ|bên|sau|\d)|đồ\s*thị|bảng\s*biến\s*thiên)/i.test(stem),
        qualityWarning: 'Thiếu 4 đáp án A/B/C/D',
      });
    } else {
      // Short answer (Phần III)
      const stem = cleanStemPrefix(cleanChunk);
      const shortAnswer = (ansHints.shortAnswer || answerKeyMap[chunk.num] || '').slice(0, 4);

      questions.push({
        order: questions.length + 1,
        part: 'III',
        type: 'short_answer',
        stem,
        options: [],
        statements: [],
        shortAnswer,
        explanation,
        topic: classifyQuestionTopic(stem, '', explanation, subjectHint),
        hasFigure: /(hình\s*(vẽ|bên|sau|\d)|đồ\s*thị|bảng\s*biến\s*thiên)/i.test(stem),
        qualityWarning: !shortAnswer ? 'Chưa có đáp án trả lời ngắn' : undefined,
      });
    }
  }

  return {
    examTitle: `Đề kiểm tra ${subjectHint} — Tách lọc tự động`,
    subject: subjectHint,
    grade: gradeHint,
    durationMinutes: 90,
    filteredNoise,
    questions,
  };
}

function createDownscaledAiBase64(
  sourceCanvas: HTMLCanvasElement,
  maxDim = 1152,
  quality = 0.76,
): string {
  const longest = Math.max(sourceCanvas.width, sourceCanvas.height);
  if (longest <= maxDim) {
    return sourceCanvas.toDataURL('image/jpeg', quality).split(',')[1] || '';
  }
  const scale = maxDim / longest;
  const aiCanvas = document.createElement('canvas');
  aiCanvas.width = Math.round(sourceCanvas.width * scale);
  aiCanvas.height = Math.round(sourceCanvas.height * scale);
  const aiCtx = aiCanvas.getContext('2d');
  if (!aiCtx) {
    return sourceCanvas.toDataURL('image/jpeg', quality).split(',')[1] || '';
  }
  aiCtx.fillStyle = '#ffffff';
  aiCtx.fillRect(0, 0, aiCanvas.width, aiCanvas.height);
  aiCtx.drawImage(sourceCanvas, 0, 0, aiCanvas.width, aiCanvas.height);
  return aiCanvas.toDataURL('image/jpeg', quality).split(',')[1] || '';
}

/**
 * Convert uploaded image files or multi-page PDF files into crisp local JPEG page canvases
 * for accurate cropping plus lightweight aiBase64 payloads for fast Gemini Vision inference.
 */
export async function filesToExamPages(files: FileList | File[]): Promise<UploadedExamPage[]> {
  const pages: UploadedExamPage[] = [];
  const fileArray = Array.from(files);

  for (const file of fileArray) {
    if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
      const arrayBuffer = await file.arrayBuffer();
      const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
      const maxPages = Math.min(pdf.numPages, 12);
      for (let pageNum = 1; pageNum <= maxPages; pageNum++) {
        const page = await pdf.getPage(pageNum);
        const viewport = page.getViewport({ scale: 1.8 });
        const canvas = document.createElement('canvas');
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) continue;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvas, canvasContext: ctx, viewport }).promise;
        const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
        const base64 = dataUrl.split(',')[1] || '';
        const aiBase64 = createDownscaledAiBase64(canvas);
        pages.push({
          pageIndex: pages.length,
          label: `${file.name} · Trang ${pageNum}`,
          dataUrl,
          base64,
          aiBase64,
          mimeType: 'image/jpeg',
          width: canvas.width,
          height: canvas.height,
        });
      }
    } else if (file.type.startsWith('image/')) {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Không thể đọc ảnh'));
        reader.readAsDataURL(file);
      });
      const img = await loadImage(dataUrl);
      const maxDim = 1800;
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      }
      const compressed = canvas.toDataURL('image/jpeg', 0.88);
      const base64 = compressed.split(',')[1] || '';
      const aiBase64 = createDownscaledAiBase64(canvas);
      pages.push({
        pageIndex: pages.length,
        label: file.name,
        dataUrl: compressed,
        base64,
        aiBase64,
        mimeType: 'image/jpeg',
        width: canvas.width,
        height: canvas.height,
      });
    }
  }
  return pages;
}

const decodedImageCache = new Map<string, Promise<HTMLImageElement>>();

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = (e) => reject(e);
    img.src = src;
  });
}

function loadImageCached(src: string): Promise<HTMLImageElement> {
  const existing = decodedImageCache.get(src);
  if (existing) return existing;
  if (decodedImageCache.size >= 16) {
    const firstKey = decodedImageCache.keys().next().value;
    if (firstKey) decodedImageCache.delete(firstKey);
  }
  const promise = loadImage(src).catch((err) => {
    decodedImageCache.delete(src);
    throw err;
  });
  decodedImageCache.set(src, promise);
  return promise;
}

/**
 * Crop a figure region { ymin, xmin, ymax, xmax } (0..1000 normalized) from an uploaded exam page
 * and compress it cleanly to stay safely under Firestore document size limits.
 */
export async function cropFigureFromPage(
  pageDataUrl: string,
  box: FigureBox,
): Promise<string> {
  const img = await loadImageCached(pageDataUrl);

  const ymin = Math.max(0, Math.min(990, box.ymin));
  const xmin = Math.max(0, Math.min(990, box.xmin));
  const ymax = Math.max(ymin + 10, Math.min(1000, box.ymax));
  const xmax = Math.max(xmin + 10, Math.min(1000, box.xmax));

  // Small safety margin (1.2% of image dimensions) so vertex labels/axis arrows aren't clipped
  const padX = Math.round(img.width * 0.012);
  const padY = Math.round(img.height * 0.012);

  const sx = Math.max(0, Math.floor((xmin / 1000) * img.width) - padX);
  const sy = Math.max(0, Math.floor((ymin / 1000) * img.height) - padY);
  const ex = Math.min(img.width, Math.ceil((xmax / 1000) * img.width) + padX);
  const ey = Math.min(img.height, Math.ceil((ymax / 1000) * img.height) + padY);

  const sw = Math.max(24, ex - sx);
  const sh = Math.max(24, ey - sy);

  const maxOutWidth = 840;
  const scale = Math.min(1, maxOutWidth / sw);

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(sw * scale);
  canvas.height = Math.round(sh * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) return pageDataUrl;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.88);
}

export async function compressQuestionImage(
  file: File,
  maxChars = 340000,
): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Không thể đọc hình ảnh'));
    reader.readAsDataURL(file);
  });
  const img = await loadImage(dataUrl);
  let maxDim = maxChars <= 180000 ? 740 : 840;
  for (const quality of [0.86, 0.72, 0.58, 0.46]) {
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return dataUrl;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const out = canvas.toDataURL('image/jpeg', quality);
    if (out.length <= maxChars) return out;
    maxDim = Math.round(maxDim * 0.8);
  }
  const fallbackScale = Math.min(1, 520 / Math.max(img.width, img.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.width * fallbackScale));
  canvas.height = Math.max(1, Math.round(img.height * fallbackScale));
  const ctx = canvas.getContext('2d');
  if (!ctx) return dataUrl;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.44);
}

/**
 * Compresses an MCQ option image (A/B/C/D) tightly so up to 4 option images
 * plus stem/explanation images stay safely under Firestore's 1 MB document limit.
 */
export async function compressOptionImage(file: File): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Không thể đọc hình ảnh'));
    reader.readAsDataURL(file);
  });
  const img = await loadImage(dataUrl);
  let maxDim = 520;
  for (const quality of [0.82, 0.68, 0.54]) {
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return dataUrl;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const out = canvas.toDataURL('image/jpeg', quality);
    if (out.length <= 95000) return out;
    maxDim = Math.round(maxDim * 0.8);
  }
  const fallbackScale = Math.min(1, 360 / Math.max(img.width, img.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.width * fallbackScale));
  canvas.height = Math.max(1, Math.round(img.height * fallbackScale));
  const ctx = canvas.getContext('2d');
  if (!ctx) return dataUrl;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.48);
}

export function buildExamSummaryCounts(questions: ExamQuestion[]) {
  const part1Count = questions.filter((q) => q.part === 'I').length;
  const part2Count = questions.filter((q) => q.part === 'II').length;
  const part3Count = questions.filter((q) => q.part === 'III').length;
  const essayCount = questions.filter((q) => q.part === 'TL' || q.type === 'essay').length;
  return {
    totalQuestions: questions.length,
    part1Count,
    part2Count,
    part3Count,
    essayCount,
  };
}

export function getGradeLabel(grade: Exam['grade']): string {
  switch (grade) {
    case '10':
      return 'Lớp 10';
    case '11':
      return 'Lớp 11';
    case '12':
      return 'Lớp 12';
    case 'THPTQG':
      return 'Thi thử THPT QG';
    default:
      return grade;
  }
}

export interface ParsedAnswerKeyEntry {
  part: 'I' | 'II' | 'III' | 'AUTO';
  questionNumber: number;
  mcqOption?: 'A' | 'B' | 'C' | 'D';
  tfBooleans?: [boolean, boolean, boolean, boolean];
  shortAnswer?: string;
}

function parseTfBooleanToken(raw: string): boolean {
  const upper = raw.trim().toUpperCase();
  return upper.startsWith('Đ') || upper.startsWith('D') || upper.startsWith('T');
}

function parseTfSequenceToken(raw: string): [boolean, boolean, boolean, boolean] | null {
  const normalized = raw
    .replace(/đúng/gi, 'Đ')
    .replace(/sai/gi, 'S')
    .replace(/\btrue\b/gi, 'T')
    .replace(/\bfalse\b/gi, 'F')
    .toUpperCase();

  // Strip optional a), b), c), d) prefixes if written like "a-Đ b-S c-Đ d-S"
  const withoutSubLabels = normalized.replace(/(?:^|[\s,;|/])[A-D]\s*[.):\-]?\s*(?=[ĐSTF])/g, ' ');
  const chars = withoutSubLabels.replace(/[^ĐSTF]/g, '');
  if (chars.length !== 4) return null;
  return [
    chars[0] === 'Đ' || chars[0] === 'T',
    chars[1] === 'Đ' || chars[1] === 'T',
    chars[2] === 'Đ' || chars[2] === 'T',
    chars[3] === 'Đ' || chars[3] === 'T',
  ];
}

function normalizeShortNumberToken(raw: string): string {
  return raw
    .replace(/[–—−]/g, '-')
    .replace(/\s+/g, '')
    .slice(0, 4);
}

/**
 * Parse raw pasted answer key text locally in all common Vietnamese formats:
 * - "1.A 2.B 3.C" or "1A 2B 3C" or "1/A 2/B" or "Câu 1: Đáp án A"
 * - Word / Excel / PDF tables ("Câu  1  2  3\nĐáp án  A  B  C" or "1\tA")
 * - Pure unnumbered MCQ answer lists ("A B C D A B C D" or "ABCDABCD")
 * - "PHẦN I ... PHẦN II: Câu 1: Đ-S-Đ-Đ / Đ S Đ S / Đúng-Sai-Đúng-Đúng ... PHẦN III: Câu 1: -1,5"
 * - Multiline or single-line verbose Part II ("1: a) Đúng, b) Sai, c) Đúng, d) Sai")
 */
export function parseAnswerKeyLocal(rawText: string): ParsedAnswerKeyEntry[] {
  const entries: ParsedAnswerKeyEntry[] = [];
  const text = rawText
    .replace(/\r\n/g, '\n')
    .replace(/\u00A0/g, ' ')
    .replace(/[–—−]/g, '-');

  // Split into sections if PHẦN I / II / III / IV / TỰ LUẬN headings exist
  const sectionRegex =
    /(?:^|\n|\s)(?:(?:PHẦN|Phần)\s*(IV|I{1,3}|[1-4])(?![a-zA-Z0-9À-ỹ])|(?:PHẦN|Phần)\s+TỰ\s+LUẬN\b)/g;
  const markers: Array<{ index: number; part: 'I' | 'II' | 'III' | 'TL' }> = [];
  let sm: RegExpExecArray | null;
  while ((sm = sectionRegex.exec(text)) !== null) {
    const rawToken = (sm[1] || '').toUpperCase();
    const mappedPart: 'I' | 'II' | 'III' | 'TL' =
      rawToken === 'I' || rawToken === '1'
        ? 'I'
        : rawToken === 'II' || rawToken === '2'
          ? 'II'
          : rawToken === 'III' || rawToken === '3'
            ? 'III'
            : 'TL';
    markers.push({ index: sm.index, part: mappedPart });
  }

  const slices: Array<{ part: 'I' | 'II' | 'III' | 'TL' | 'AUTO'; content: string }> = [];
  if (markers.length === 0) {
    slices.push({ part: 'AUTO', content: text });
  } else {
    if (markers[0].index > 0) {
      slices.push({ part: 'AUTO', content: text.slice(0, markers[0].index) });
    }
    for (let i = 0; i < markers.length; i++) {
      const start = markers[i].index;
      const end = i + 1 < markers.length ? markers[i + 1].index : text.length;
      slices.push({ part: markers[i].part, content: text.slice(start, end) });
    }
  }

  for (const slice of slices) {
    if (slice.part === 'TL') continue;
    const sectionPart: 'AUTO' | 'I' | 'II' | 'III' = slice.part;
    let working = slice.content;
    const sliceEntries: ParsedAnswerKeyEntry[] = [];

    // 1. Verbose a) Đúng/Đ, b) Sai/S, c) ..., d) ... per Câu X (safe across multiline & notes)
    const tfVerboseRegex =
      /(?:^|\n|\s)(?:Câu\s*)?(\d{1,3})\s*(?:[.:)\-|]\s*|\s*\n\s*)a\s*[.):\-]?\s*(Đúng|Sai|[ĐSTF])(?![a-zA-Z0-9À-ỹ])[\s\S]{0,160}?b\s*[.):\-]?\s*(Đúng|Sai|[ĐSTF])(?![a-zA-Z0-9À-ỹ])[\s\S]{0,160}?c\s*[.):\-]?\s*(Đúng|Sai|[ĐSTF])(?![a-zA-Z0-9À-ỹ])[\s\S]{0,160}?d\s*[.):\-]?\s*(Đúng|Sai|[ĐSTF])(?![a-zA-Z0-9À-ỹ])/gi;
    working = working.replace(
      tfVerboseRegex,
      (_full, numStr: string, v1: string, v2: string, v3: string, v4: string) => {
        const num = Number(numStr);
        if (num >= 1 && num <= 200) {
          sliceEntries.push({
            part: sectionPart === 'AUTO' ? 'II' : sectionPart,
            questionNumber: num,
            tfBooleans: [
              parseTfBooleanToken(v1),
              parseTfBooleanToken(v2),
              parseTfBooleanToken(v3),
              parseTfBooleanToken(v4),
            ],
          });
        }
        return '\n';
      },
    );

    // 2. Horizontal tabular blocks copied from Word / Excel / PDF:
    //    Line 1: "Câu  1   2   3   4   5..."
    //    Line 2: "Đáp án  A   B   C   D   A..."
    const lines = working.split('\n');
    const consumedLines = new Set<number>();

    const extractTableCells = (line: string, isHeader: boolean): string[] => {
      let cleaned = line.trim();
      if (isHeader) {
        cleaned = cleaned.replace(
          /^(?:Câu(?:\s*hỏi)?|STT|Mã\s*câu|Bài)\s*[:|\-]?\s*/i,
          '',
        );
      } else {
        cleaned = cleaned.replace(
          /^(?:Đáp\s*án|ĐA|Key|Trả\s*lời|KQ)\s*[:|\-]?\s*/i,
          '',
        );
      }
      if (cleaned.includes('\t') || cleaned.includes('|')) {
        return cleaned
          .split(/[\t|]+/)
          .map((t) => t.trim())
          .filter(Boolean);
      }
      return cleaned.split(/\s+/).filter(Boolean);
    };

    for (let i = 0; i < lines.length - 1; i++) {
      if (consumedLines.has(i)) continue;
      const rawLine = lines[i].trim();
      if (!rawLine) continue;

      const numTokens = extractTableCells(rawLine, true);
      if (
        numTokens.length >= 2 &&
        numTokens.every((t) => /^(?:Câu\s*)?\d{1,3}[.:)]?$/i.test(t))
      ) {
        let j = i + 1;
        while (j < lines.length && !lines[j].trim()) j++;
        if (j < lines.length && !consumedLines.has(j)) {
          const ansTokens = extractTableCells(lines[j].trim(), false);
          if (ansTokens.length >= 2 && ansTokens.length === numTokens.length) {
            let matchedRow = false;
            for (let k = 0; k < numTokens.length; k++) {
              const num = Number(numTokens[k].replace(/\D/g, ''));
              const ansTok = ansTokens[k];
              if (!num || num > 200) continue;

              const tf = parseTfSequenceToken(ansTok);
              if (tf) {
                sliceEntries.push({
                  part: sectionPart === 'AUTO' ? 'II' : sectionPart,
                  questionNumber: num,
                  tfBooleans: tf,
                });
                matchedRow = true;
              } else if (/^[A-D]$/i.test(ansTok)) {
                sliceEntries.push({
                  part: sectionPart === 'AUTO' ? 'I' : sectionPart,
                  questionNumber: num,
                  mcqOption: ansTok.toUpperCase() as 'A' | 'B' | 'C' | 'D',
                });
                matchedRow = true;
              } else if (/^-?\d+(?:[.,]\d+)?$/.test(ansTok)) {
                sliceEntries.push({
                  part: sectionPart === 'AUTO' ? 'III' : sectionPart,
                  questionNumber: num,
                  shortAnswer: normalizeShortNumberToken(ansTok),
                });
                matchedRow = true;
              }
            }
            if (matchedRow) {
              consumedLines.add(i);
              consumedLines.add(j);
            }
          }
        }
      }
    }

    working = lines
      .filter((_line, idx) => !consumedLines.has(idx))
      .join('\n');

    // 3. Pipe/Tab row TF format like "Câu 1 | Đ | S | Đ | Đ" or "1\tĐ\tS\tĐ\tS"
    const tabularTfRowRegex =
      /(?:^|\n)\s*(?:Câu\s*)?(\d{1,3})\s*(?:[.:)\-|\t]+|\s+)\s*(Đúng|Sai|[ĐSTF])\s*[|\t/\-,;\s]+\s*(Đúng|Sai|[ĐSTF])\s*[|\t/\-,;\s]+\s*(Đúng|Sai|[ĐSTF])\s*[|\t/\-,;\s]+\s*(Đúng|Sai|[ĐSTF])\s*(?=$|\n|[;|])/gi;
    working = working.replace(
      tabularTfRowRegex,
      (_full, numStr: string, v1: string, v2: string, v3: string, v4: string) => {
        const num = Number(numStr);
        if (num >= 1 && num <= 200) {
          sliceEntries.push({
            part: sectionPart === 'AUTO' ? 'II' : sectionPart,
            questionNumber: num,
            tfBooleans: [
              parseTfBooleanToken(v1),
              parseTfBooleanToken(v2),
              parseTfBooleanToken(v3),
              parseTfBooleanToken(v4),
            ],
          });
        }
        return '\n';
      },
    );

    // 4. Compact & delimited pairs:
    //    - TF: "1. Đ-S-Đ-Đ", "1: ĐĐSS", "1. Đ S Đ S", "1. Đúng - Sai - Đúng - Sai"
    //    - MCQ: "1.A", "1A", "1/A", "Câu 1: Đáp án A", "1 - C"
    //    - Short Answer: "1. -1,5", "1: 2025", "Câu 1 -1,5", "1\t-1,5" (requires explicit delimiter or "Câu" prefix so stray numbers don't pair together)
    const tfPattern =
      '(?:(?:Đúng|Sai|[ĐSTF])(?:\\s*[-,;/|\\s]\\s*(?:Đúng|Sai|[ĐSTF])){3}|[ĐSTF]{4})(?![a-zA-Z0-9À-ỹ])';
    const pairRegex = new RegExp(
      `(?:^|[\\s,;|])(?:(Câu\\s*)|)(\\d{1,3})(?:` +
        `\\s*(?:[.:)\\-/|\\t]\\s*|\\s+)(?:Đáp\\s*án\\s*[:\\-]?\\s*|Chọn\\s*)?(${tfPattern})` +
        `|\\s*(?:[.:)\\-/|\\t]\\s*|\\s+)?(?:Đáp\\s*án\\s*[:\\-]?\\s*|Chọn\\s*)?([A-D])(?![a-zA-Z0-9À-ỹ)])` +
        `|(?:\\s*[.:)\\-/|\\t]\\s*|(?<=Câu\\s*\\d{1,3})\\s+)(?:Đáp\\s*án\\s*[:\\-]?\\s*|ĐS\\s*[:=]?\\s*)?(-?\\d+(?:[.,]\\d+)?)(?![a-zA-Z0-9À-ỹ])` +
        `)`,
      'gi',
    );

    let pm: RegExpExecArray | null;
    while ((pm = pairRegex.exec(working)) !== null) {
      const hasCauPrefix = Boolean(pm[1]);
      const num = Number(pm[2]);
      if (!num || num > 200) continue;

      if (pm[3]) {
        const tf = parseTfSequenceToken(pm[3]);
        if (tf) {
          sliceEntries.push({
            part: slice.part === 'AUTO' ? 'II' : slice.part,
            questionNumber: num,
            tfBooleans: tf,
          });
        }
      } else if (pm[4]) {
        const rawOpt = pm[4];
        // Ignore lowercase a-d if inside Part II (likely leftover statement letter)
        if (slice.part === 'II' && rawOpt === rawOpt.toLowerCase()) continue;
        sliceEntries.push({
          part: slice.part === 'AUTO' ? 'I' : slice.part,
          questionNumber: num,
          mcqOption: rawOpt.toUpperCase() as 'A' | 'B' | 'C' | 'D',
        });
      } else if (pm[5]) {
        // Guard against matching a standalone "Câu 1" or header without numeric answer unless there was delimiter or Câu prefix
        if (!hasCauPrefix && !/[.:)\-/|\t]/.test(pm[0])) continue;
        sliceEntries.push({
          part: slice.part === 'AUTO' ? 'III' : slice.part,
          questionNumber: num,
          shortAnswer: normalizeShortNumberToken(pm[5]),
        });
      }
    }

    // 5. Fallback for unnumbered answer streams (e.g., "A B C D A B C D" or "ABCDABCD" or "Đ-S-Đ-S ...")
    if (sliceEntries.length === 0) {
      const bodyOnly = working
        .replace(/(?:PHẦN|Phần)\s*(?:I{1,3}|[1-3])[^\n]*/g, ' ')
        .replace(/(?:ĐÁP\s*ÁN|BẢNG\s*ĐÁP\s*ÁN|KEY)\s*[:\-]?/gi, ' ')
        .trim();

      if (slice.part === 'II') {
        const lineCandidates = bodyOnly
          .split(/\n+/)
          .map((l) => l.trim())
          .filter(Boolean);
        lineCandidates.forEach((line, idx) => {
          const tf = parseTfSequenceToken(line);
          if (tf) {
            sliceEntries.push({
              part: 'II',
              questionNumber: idx + 1,
              tfBooleans: tf,
            });
          }
        });
      } else if (slice.part === 'I' || slice.part === 'AUTO') {
        const stripped = bodyOnly.replace(/[\s,;|./\-]+/g, '').toUpperCase();
        if (stripped.length >= 2 && stripped.length <= 120 && /^[A-D]+$/.test(stripped)) {
          for (let idx = 0; idx < stripped.length; idx++) {
            sliceEntries.push({
              part: 'I',
              questionNumber: idx + 1,
              mcqOption: stripped[idx] as 'A' | 'B' | 'C' | 'D',
            });
          }
        }
      }
    }

    entries.push(...sliceEntries);
  }

  return entries;
}

export function applyAnswerKeyToQuestions(
  questions: ExamQuestion[],
  entries: ParsedAnswerKeyEntry[],
  numberingMode: 'smart' | 'continuous' | 'per_part' = 'smart',
): { updated: ExamQuestion[]; matchedCount: number } {
  const part1 = questions.filter((q) => q.part === 'I');
  const part2 = questions.filter((q) => q.part === 'II');
  const part3 = questions.filter((q) => q.part === 'III');

  // Detect per-part continuous numbering automatically in 'smart' mode
  // (e.g., Phần II questions have orders 13..16 and pasted key also says "13. Đ-S-Đ-Đ")
  const detectSectionUsesContinuous = (
    partKey: 'I' | 'II' | 'III',
    partList: ExamQuestion[],
  ): boolean => {
    if (partList.length === 0) return false;
    const minOrder = Math.min(...partList.map((q) => q.order));
    const maxOrder = Math.max(...partList.map((q) => q.order));
    if (minOrder <= 1) return false;
    const nums = entries
      .filter((e) => e.part === partKey)
      .map((e) => e.questionNumber);
    if (nums.length === 0) return false;
    const minEntry = Math.min(...nums);
    const maxEntry = Math.max(...nums);
    return minEntry >= minOrder && maxEntry <= maxOrder;
  };

  const part2UsesContinuous = detectSectionUsesContinuous('II', part2);
  const part3UsesContinuous = detectSectionUsesContinuous('III', part3);

  const updates = new Map<string, Partial<ExamQuestion>>();

  for (const entry of entries) {
    let target: ExamQuestion | undefined;

    if (numberingMode === 'continuous') {
      target = questions.find((q) => q.order === entry.questionNumber);
    } else if (numberingMode === 'per_part') {
      if (entry.part === 'I' || entry.mcqOption) {
        target = part1[entry.questionNumber - 1];
      } else if (entry.part === 'II' || entry.tfBooleans) {
        target = part2[entry.questionNumber - 1];
      } else if (entry.part === 'III' || entry.shortAnswer !== undefined) {
        target = part3[entry.questionNumber - 1];
      }
    } else {
      // 'smart': Prefer detected continuous-vs-per_part matching cleanly
      if (entry.part === 'I') {
        target =
          part1[entry.questionNumber - 1] ||
          questions.find((q) => q.order === entry.questionNumber && q.type === 'mcq');
      } else if (entry.part === 'II') {
        target = part2UsesContinuous
          ? questions.find((q) => q.order === entry.questionNumber && q.type === 'true_false')
          : part2[entry.questionNumber - 1] ||
            questions.find((q) => q.order === entry.questionNumber && q.type === 'true_false');
      } else if (entry.part === 'III') {
        target = part3UsesContinuous
          ? questions.find((q) => q.order === entry.questionNumber && q.type === 'short_answer')
          : part3[entry.questionNumber - 1] ||
            questions.find((q) => q.order === entry.questionNumber && q.type === 'short_answer');
      } else {
        const byOrder = questions.find((q) => q.order === entry.questionNumber);
        if (
          byOrder &&
          ((entry.mcqOption && byOrder.type === 'mcq') ||
            (entry.tfBooleans && byOrder.type === 'true_false') ||
            (entry.shortAnswer !== undefined && byOrder.type === 'short_answer'))
        ) {
          target = byOrder;
        } else if (entry.mcqOption) {
          target = part1[entry.questionNumber - 1];
        } else if (entry.tfBooleans) {
          target = part2[entry.questionNumber - 1];
        } else if (entry.shortAnswer !== undefined) {
          target = part3[entry.questionNumber - 1];
        }
      }
    }

    if (!target) continue;

    if (target.type === 'mcq' && entry.mcqOption) {
      updates.set(target.id, { correctOption: entry.mcqOption });
    } else if (target.type === 'true_false' && entry.tfBooleans?.length === 4) {
      updates.set(target.id, {
        statements: target.statements.map((st, idx) => ({
          ...st,
          isTrue: Boolean(entry.tfBooleans?.[idx]),
        })),
      });
    } else if (target.type === 'short_answer' && entry.shortAnswer !== undefined) {
      updates.set(target.id, { shortAnswer: entry.shortAnswer.slice(0, 4) });
    }
  }

  const updated = questions.map((q) => {
    const patch = updates.get(q.id);
    if (!patch) return q;
    return { ...q, ...patch, qualityWarning: undefined };
  });

  return { updated, matchedCount: updates.size };
}

interface BraceReadResult {
  content: string;
  endIndex: number;
}

function readOptionalBracketArg(src: string, startIdx: number): number {
  let i = startIdx;
  while (i < src.length && /\s/.test(src[i])) i++;
  if (src[i] !== '[') return i;
  let depth = 0;
  while (i < src.length) {
    if (src[i] === '\\' && i + 1 < src.length) {
      i += 2;
      continue;
    }
    if (src[i] === '[') depth++;
    else if (src[i] === ']') {
      depth--;
      if (depth === 0) return i + 1;
    }
    i++;
  }
  return startIdx;
}

function readBalancedBraces(src: string, startIdx: number): BraceReadResult | null {
  let i = startIdx;
  while (i < src.length && /\s/.test(src[i])) i++;
  if (src[i] !== '{') return null;

  let depth = 0;
  const contentStart = i + 1;
  while (i < src.length) {
    if (src[i] === '\\' && i + 1 < src.length) {
      i += 2;
      continue;
    }
    if (src[i] === '{') {
      depth++;
    } else if (src[i] === '}') {
      depth--;
      if (depth === 0) {
        return {
          content: src.slice(contentStart, i),
          endIndex: i + 1,
        };
      }
    }
    i++;
  }
  return null;
}

function stripLatexComments(src: string): string {
  return src
    .split('\n')
    .map((line) => {
      let out = '';
      for (let i = 0; i < line.length; i++) {
        if (line[i] === '%' && (i === 0 || line[i - 1] !== '\\')) {
          break;
        }
        out += line[i];
      }
      return out;
    })
    .join('\n');
}

function unwrapSimpleTextCommand(src: string, cmd: string): string {
  let result = src;
  const needle = `\\${cmd}`;
  let searchFrom = 0;
  while (true) {
    const idx = result.indexOf(needle, searchFrom);
    if (idx === -1) break;
    const afterCmd = result[idx + needle.length];
    if (afterCmd && /[a-zA-Z]/.test(afterCmd)) {
      searchFrom = idx + needle.length;
      continue;
    }
    const arg = readBalancedBraces(result, idx + needle.length);
    if (!arg) {
      searchFrom = idx + needle.length;
      continue;
    }
    result = result.slice(0, idx) + arg.content + result.slice(arg.endIndex);
    searchFrom = idx;
  }
  return result;
}

function unwrapLegacySwitchCommands(src: string): string {
  // Convert legacy {\bf ...}, {\it ...}, {\em ...} into modern commands and unwrap {\rm ...}, {\sf ...}, {\sc ...}
  let result = src;
  const switchRx = /\{\s*\\(bf|bfseries|it|itshape|em|rm|sf|sc)\b\s*/;
  let safety = 0;
  while (safety < 200) {
    safety++;
    const match = switchRx.exec(result);
    if (!match) break;
    const startBrace = match.index;
    const read = readBalancedBraces(result, startBrace);
    if (!read) break;
    const cmd = match[1];
    const innerCleaned = read.content.replace(
      /^\s*\\(?:bf|bfseries|it|itshape|em|rm|sf|sc)\b\s*/,
      '',
    );
    let replacement = innerCleaned;
    if (cmd === 'bf' || cmd === 'bfseries') {
      replacement = `\\textbf{${innerCleaned}}`;
    } else if (cmd === 'it' || cmd === 'itshape' || cmd === 'em') {
      replacement = `\\textit{${innerCleaned}}`;
    }
    result = result.slice(0, startBrace) + replacement + result.slice(read.endIndex);
  }
  return result;
}

function unwrapTwoArgTextCommand(src: string, cmd: string): string {
  let result = src;
  const needle = `\\${cmd}`;
  let searchFrom = 0;
  while (true) {
    const idx = result.indexOf(needle, searchFrom);
    if (idx === -1) break;
    const afterCmd = result[idx + needle.length];
    if (afterCmd && /[a-zA-Z]/.test(afterCmd)) {
      searchFrom = idx + needle.length;
      continue;
    }
    const arg1 = readBalancedBraces(result, idx + needle.length);
    if (!arg1) {
      searchFrom = idx + needle.length;
      continue;
    }
    const arg2 = readBalancedBraces(result, arg1.endIndex);
    if (!arg2) {
      searchFrom = idx + needle.length;
      continue;
    }
    result = result.slice(0, idx) + arg2.content + result.slice(arg2.endIndex);
    searchFrom = idx;
  }
  return result;
}

function blankLengthToUnderscores(rawLen?: string): string {
  if (!rawLen) return '_______';
  const m = rawLen.trim().match(/^([\d.]+)\s*(cm|mm|em|ex|pt|in)$/i);
  if (!m) return '_______';
  const val = parseFloat(m[1]);
  const unit = m[2].toLowerCase();
  let cm = 1.8;
  if (unit === 'cm') cm = val;
  else if (unit === 'mm') cm = val * 0.1;
  else if (unit === 'in') cm = val * 2.54;
  else if (unit === 'em') cm = val * 0.42;
  else if (unit === 'ex') cm = val * 0.22;
  else if (unit === 'pt') cm = val * 0.035;
  const count = Math.min(16, Math.max(5, Math.round(cm * 4)));
  return '_'.repeat(count);
}

function normalizeTextOnlySegment(segment: string): string {
  let s = segment
    // Normalize LaTeX fill-in-the-blank patterns BEFORE stripping \hspace/\quad/\qquad/~
    .replace(
      /\\underline\{\s*(?:\\hspace\*?\{([^}]*)\}|\\qquad|\\quad|~|\s)*\}/g,
      (_m, len: string | undefined) => blankLengthToUnderscores(len),
    )
    .replace(
      /\\rule(?:\[[^\]]*\])?\{([^}]*)\}\{[^}]*\}/g,
      (_m, len: string) => blankLengthToUnderscores(len),
    )
    .replace(/\\hrulefill(?![a-zA-Z])/g, '_______')
    .replace(/\\dotfill(?![a-zA-Z])/g, '_______')
    // Unescape LaTeX underscores outside math (e.g. \_\_\_\_\_\_\_ -> _______)
    .replace(/\\_/g, '_')
    .replace(/~/g, ' ')
    .replace(/\\qquad\b/g, '  ')
    .replace(/\\quad\b/g, '  ')
    .replace(/\\noindent\b/g, '')
    .replace(/\\allowdisplaybreaks\b/g, '')
    .replace(/\\newline\b/g, '\n')
    .replace(/\\par\b/g, '\n')
    .replace(/\\hfill\b/g, ' ')
    .replace(/\\vspace\*?\{[^}]*\}/g, '')
    .replace(/\\hspace\*?\{[^}]*\}/g, '  ')
    .replace(/\\\\(?:\[[^\]]*\])?/g, '\n')
    .replace(/\\textcircled\{([^}]*)\}/g, '$1')
    .replace(/\\begin\{center\}([\s\S]*?)\\end\{center\}/g, '$1')
    .replace(/\\begin\{flushleft\}([\s\S]*?)\\end\{flushleft\}/g, '$1')
    .replace(/\\begin\{multicols\}\{\d+\}/g, '')
    .replace(/\\end\{multicols\}/g, '');

  s = unwrapTwoArgTextCommand(s, 'textcolor');
  for (const cmd of [
    'textrm',
    'textsf',
    'textsc',
    'texttt',
    'mbox',
  ]) {
    s = unwrapSimpleTextCommand(s, cmd);
  }
  s = unwrapLegacySwitchCommands(s);
  return s;
}

function stripOuterFormattingTags(line: string): string {
  return line
    .replace(/\\(?:textbf|textit|emph|underline)\{/g, '')
    .replace(/\}/g, '')
    .trim();
}

function extractLeadingInstructionText(gap: string): string {
  if (!gap.trim()) return '';
  const normalized = normalizeLatexFragment(
    gap
      .replace(/\\(?:section|subsection|subsubsection)\*?\{([^}]*)\}/gi, '\n$1\n')
      .replace(/\\(?:newpage|clearpage|pagebreak|centering|noindent)\b/gi, ''),
  );
  if (!normalized) return '';

  const keptLines = normalized
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => {
      if (!line) return false;
      const plain = stripOuterFormattingTags(line);
      // Skip bare PHẦN I / II / III / IV / TỰ LUẬN marker lines
      if (/^(?:PHẦN|Phần)\s+(?:IV|I{1,3}|TỰ\s+LUẬN)\s*[.:–—-]?\s*$/i.test(plain)) {
        return false;
      }
      return true;
    });

  return keptLines.join('\n').trim();
}

function convertLatexListChoices(src: string, preferTrueFalse = false): string {
  return src.replace(
    /\\begin\{(enumerate|tasks)\}(?:\[([^\]]*)\]|\((\d+)\))?([\s\S]*?)\\end\{\1\}/gi,
    (_m, envName: string, optBracket: string | undefined, _cols, body: string) => {
      const isTf =
        preferTrueFalse ||
        (optBracket ? /[a-d]\s*[.)]/i.test(optBracket) : false);
      const splitTokens = body.split(/\\(?:item|task)(?![a-zA-Z])/);
      const items = splitTokens
        .slice(1)
        .map((t) => t.trim())
        .filter(Boolean);
      if (items.length === 0) return body;
      const labels = isTf ? ['a)', 'b)', 'c)', 'd)'] : ['A.', 'B.', 'C.', 'D.'];
      return (
        '\n' +
        items
          .map((itemText, idx) => {
            const label = labels[idx] || (envName === 'tasks' ? `${idx + 1}.` : `${idx + 1}.`);
            return `${label} ${itemText}`;
          })
          .join('\n')
      );
    },
  );
}

function normalizeLatexFragment(raw: string): string {
  // First normalize block/inline math delimiters across the whole string
  const delimiterNormalized = raw
    .replace(/\\\[([\s\S]*?)\\\]/g, (_m, inner) => `$$${inner}$$`)
    .replace(/\\\(([\s\S]*?)\\\)/g, (_m, inner) => `$${inner}$`)
    .replace(
      /\\begin\{align\*?\}([\s\S]*?)\\end\{align\*?\}/g,
      (_m, inner) => `$$\\begin{aligned}${inner}\\end{aligned}$$`,
    )
    .replace(
      /\\begin\{eqnarray\*?\}([\s\S]*?)\\end\{eqnarray\*?\}/g,
      (_m, inner) => `$$\\begin{aligned}${inner}\\end{aligned}$$`,
    );

  // Split by math delimiters so we NEVER strip \textbf / \underline / \quad / \\ inside $...$ or $$...$$
  const mathRanges = computeMathRanges(delimiterNormalized);
  let out = '';
  let cursor = 0;

  for (const [start, end] of mathRanges) {
    if (start > cursor) {
      out += normalizeTextOnlySegment(delimiterNormalized.slice(cursor, start));
    }
    out += delimiterNormalized.slice(start, end);
    cursor = end;
  }
  if (cursor < delimiterNormalized.length) {
    out += normalizeTextOnlySegment(delimiterNormalized.slice(cursor));
  }

  return out.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

function extractCommandArgs(
  src: string,
  commandNames: string[],
  argCount: number,
): { args: string[]; cleanedSrc: string } | null {
  for (const cmd of commandNames) {
    const regex = new RegExp(`\\\\${cmd}(?![a-zA-Z])`);
    const match = regex.exec(src);
    if (!match) continue;

    let cursor = match.index + match[0].length;
    cursor = readOptionalBracketArg(src, cursor);
    const args: string[] = [];
    let valid = true;

    for (let k = 0; k < argCount; k++) {
      const read = readBalancedBraces(src, cursor);
      if (!read) {
        valid = false;
        break;
      }
      args.push(read.content);
      cursor = read.endIndex;
    }

    if (valid) {
      const cleanedSrc = (src.slice(0, match.index) + '\n' + src.slice(cursor)).trim();
      return { args, cleanedSrc };
    }
  }
  return null;
}

/**
 * Parse a pasted LaTeX exam source (.tex / ex_test \begin{ex}...\end{ex} or mixed LaTeX text)
 * into clean GDPT 2018 structured questions with math formatting preserved.
 */
export function parseLatexExamLocal(
  rawLatex: string,
  subjectHint = 'Toán',
  gradeHint: ExamGrade = 'THPTQG',
  examFormat: ExamFormat = 'thpt_2025',
): ParsedExamResponse {
  const filteredNoise: string[] = [];
  let source = stripLatexComments(rawLatex.replace(/\r\n/g, '\n'));

  // Strip LaTeX preamble if full document was pasted
  const beginDocIdx = source.indexOf('\\begin{document}');
  if (beginDocIdx !== -1) {
    filteredNoise.push('Đã lọc phần khai báo LaTeX (\\documentclass / \\usepackage preamble)');
    source = source.slice(beginDocIdx + '\\begin{document}'.length);
  }
  const endDocIdx = source.indexOf('\\end{document}');
  if (endDocIdx !== -1) {
    source = source.slice(0, endDocIdx);
  }

  // Detect ex_test question environments: \begin{ex}...\end{ex} or \begin{bt}...\end{bt} or \begin{cau}...\end{cau}
  const exEnvRegex = /\\begin\{(ex|bt|cau)\}([\s\S]*?)\\end\{\1\}/gi;
  const exMatches: Array<{ index: number; endIndex: number; env: string; body: string }> = [];
  let em: RegExpExecArray | null;
  while ((em = exEnvRegex.exec(source)) !== null) {
    exMatches.push({
      index: em.index,
      endIndex: em.index + em[0].length,
      env: em[1].toLowerCase(),
      body: em[2],
    });
  }

  // If no \begin{ex} blocks, clean LaTeX wrappers and delegate to smartParseRawTextLocal
  if (exMatches.length === 0) {
    const withConvertedLists = convertLatexListChoices(source);
    const cleaned = normalizeLatexFragment(
      withConvertedLists
        .replace(/\\begin\{tikzpicture\}[\s\S]*?\\end\{tikzpicture\}/gi, ' [Hình vẽ minh họa] ')
        .replace(/\\includegraphics(?:\[[^\]]*\])?\{[^}]*\}/gi, ' [Hình vẽ minh họa] ')
        .replace(/\\(?:section|subsection|subsubsection)\*?\{([^}]*)\}/gi, '\n$1\n'),
    );
    const fallback = smartParseRawTextLocal(cleaned, subjectHint, gradeHint, examFormat);
    return {
      ...fallback,
      examTitle: `Đề ${subjectHint} — Tạo từ mẫu LaTeX`,
      filteredNoise: [...filteredNoise, ...fallback.filteredNoise],
    };
  }

  // Track PHẦN I / II / III / IV / TỰ LUẬN markers
  const partMarkers: Array<{ index: number; part: 'I' | 'II' | 'III' | 'TL' }> = [];
  const partRegex = /(?:(?:PHẦN|Phần)\s+(IV|I{1,3})\b|(?:PHẦN|Phần)\s+TỰ\s+LUẬN\b)/g;
  let pm: RegExpExecArray | null;
  while ((pm = partRegex.exec(source)) !== null) {
    const token = (pm[1] || '').toUpperCase();
    const mappedPart: 'I' | 'II' | 'III' | 'TL' =
      token === 'I' || token === 'II' || token === 'III' ? token : 'TL';
    partMarkers.push({ index: pm.index, part: mappedPart });
  }

  const questions: ParsedExamResponse['questions'] = [];
  let prevEnd = 0;

  for (const item of exMatches) {
    const leadingText = extractLeadingInstructionText(source.slice(prevEnd, item.index));
    prevEnd = item.endIndex;
    const withLeading = (stem: string) =>
      leadingText ? (stem ? `${leadingText}\n${stem}` : leadingText) : stem;

    let block = item.body;
    let detectedPart: 'I' | 'II' | 'III' | 'TL' | undefined =
      examFormat === 'full_essay' ? 'TL' : undefined;
    for (const m of partMarkers) {
      if (m.index <= item.index) detectedPart = m.part;
    }

    // 1. Extract inline solution (\loigiai{...}, \huongdan{...}, \begin{loigiai}, "Lời giải: ...", ...)
    const solExtracted = extractInlineSolutionFromBlock(block);
    const explanation = solExtracted.explanation;
    block = solExtracted.cleanedSrc;

    // Extract inline answer markers (\shortans{...}, \dapso{...}, \dap{...}, "Đáp án: ...", or inferred from explanation)
    const ansHints = extractInlineAnswerHints(block, explanation);
    block = ansHints.cleanedSrc;

    // 2. Detect TikZ / includegraphics figures
    let hasFigure =
      /\\begin\{tikzpicture\}|\\includegraphics|\\tkzTabInit/i.test(block);

    // 3. Unwrap \immini{stem+choices}{figure}
    const immini = extractCommandArgs(block, ['immini', 'imminiL', 'imminiR'], 2);
    if (immini) {
      if (/tikzpicture|includegraphics|tkzTab/i.test(immini.args[1])) {
        hasFigure = true;
      }
      block = (immini.args[0] + '\n' + immini.cleanedSrc).trim();
    }

    // Remove raw TikZ / graphics code from stem text
    block = block
      .replace(/\\begin\{tikzpicture\}[\s\S]*?\\end\{tikzpicture\}/gi, '')
      .replace(/\\includegraphics(?:\[[^\]]*\])?\{[^}]*\}/gi, '')
      .replace(/\\begin\{center\}[\s\S]*?\\tkzTabInit[\s\S]*?\\end\{center\}/gi, '');

    // 4. Extract \choiceTF / \choiceTFt (Part II True/False)
    const tfCmd = extractCommandArgs(block, ['choiceTF', 'choiceTFt', 'choiceTFp'], 4);
    if (tfCmd) {
      const stem = withLeading(cleanStemPrefix(normalizeLatexFragment(tfCmd.cleanedSrc)));

      const statements: TrueFalseStatement[] = (['a', 'b', 'c', 'd'] as const).map((id, i) => {
        const rawOpt = tfCmd.args[i] || '';
        const hasInlineTrue = /\\(?:True|Dung)(?![a-zA-Z])/i.test(rawOpt);
        const isTrue = hasInlineTrue || Boolean(ansHints.tfBooleans?.[i]);
        const text = cleanStatementPrefix(
          normalizeLatexFragment(rawOpt.replace(/\\(?:True|Dung)(?![a-zA-Z])/gi, '')),
        );
        return { id, text, isTrue };
      });

      const statementsText = statements.map((s) => s.text).join(' ');
      questions.push({
        order: questions.length + 1,
        part: 'II',
        type: 'true_false',
        stem,
        options: [],
        statements,
        explanation,
        topic: classifyQuestionTopic(stem, statementsText, explanation, subjectHint),
        hasFigure: hasFigure || /(hình\s*(vẽ|bên|sau)|đồ\s*thị|bảng\s*biến\s*thiên)/i.test(stem),
      });
      continue;
    }

    // 5. Extract \choice (Part I MCQ)
    const mcqCmd = extractCommandArgs(block, ['choice', 'Choice', 'motcot', 'haicot', 'boncot'], 4);
    if (mcqCmd) {
      const stem = withLeading(cleanStemPrefix(normalizeLatexFragment(mcqCmd.cleanedSrc)));

      let correctOption: 'A' | 'B' | 'C' | 'D' | '' = '';
      const keys = ['A', 'B', 'C', 'D'] as const;
      const options: McqOption[] = keys.map((key, i) => {
        const rawOpt = mcqCmd.args[i] || '';
        if (/\\(?:True|Dung)(?![a-zA-Z])/i.test(rawOpt)) {
          correctOption = key;
        }
        const text = cleanOptionPrefix(
          normalizeLatexFragment(rawOpt.replace(/\\(?:True|Dung)(?![a-zA-Z])/gi, '')),
        );
        return { key, text };
      });
      if (!correctOption && ansHints.mcqOption) {
        correctOption = ansHints.mcqOption;
      }

      const optionsText = options.map((o) => o.text).join(' ');
      questions.push({
        order: questions.length + 1,
        part: 'I',
        type: 'mcq',
        stem,
        options,
        correctOption,
        statements: [],
        explanation,
        topic: classifyQuestionTopic(stem, optionsText, explanation, subjectHint),
        hasFigure: hasFigure || /(hình\s*(vẽ|bên|sau)|đồ\s*thị|bảng\s*biến\s*thiên)/i.test(stem),
      });
      continue;
    }

    // 6. Extract \shortans / \dapso / Phần III Short Answer
    if (ansHints.shortAnswer || detectedPart === 'III') {
      const shortAnswer = (ansHints.shortAnswer || '').slice(0, 4);
      const stem = withLeading(cleanStemPrefix(normalizeLatexFragment(block)));

      questions.push({
        order: questions.length + 1,
        part: 'III',
        type: 'short_answer',
        stem,
        options: [],
        statements: [],
        shortAnswer,
        explanation,
        topic: classifyQuestionTopic(stem, '', explanation, subjectHint),
        hasFigure: hasFigure || /(hình\s*(vẽ|bên|sau)|đồ\s*thị|bảng\s*biến\s*thiên)/i.test(stem),
      });
      continue;
    }

    // 7. Fallback inside \begin{ex}: check enumerate/tasks or plain text A/B/C/D or a/b/c/d
    const normalizedBlock = normalizeLatexFragment(
      convertLatexListChoices(block, detectedPart === 'II'),
    );
    const tfFallback = findOrderedTrueFalseStatements(normalizedBlock);
    const mcqFallback = findOrderedMcqOptions(normalizedBlock);

    if (detectedPart === 'II' && examFormat !== 'full_mcq' && examFormat !== 'full_essay') {
      const stem = withLeading(
        cleanStemPrefix(
          tfFallback ? normalizedBlock.slice(0, tfFallback.stemEndIndex) : normalizedBlock,
        ),
      );
      const statements = (['a', 'b', 'c', 'd'] as const).map((id, idx) => {
        const rawSt = tfFallback?.statements.find((s) => s.id === id)?.text || '';
        const hasTrueTag = /\\(?:True|Dung)(?![a-zA-Z])/i.test(rawSt);
        return {
          id,
          text: rawSt.replace(/\\(?:True|Dung)(?![a-zA-Z])/gi, '').trim(),
          isTrue: hasTrueTag || Boolean(ansHints.tfBooleans?.[idx]),
        };
      });
      questions.push({
        order: questions.length + 1,
        part: 'II',
        type: 'true_false',
        stem,
        options: [],
        statements,
        explanation,
        topic: classifyQuestionTopic(
          stem,
          statements.map((s) => s.text).join(' '),
          explanation,
          subjectHint,
        ),
        hasFigure: hasFigure || /(hình\s*(vẽ|bên|sau)|đồ\s*thị|bảng\s*biến\s*thiên)/i.test(stem),
      });
    } else if (tfFallback && !mcqFallback && examFormat !== 'full_mcq' && examFormat !== 'full_essay') {
      const stem = withLeading(
        cleanStemPrefix(normalizedBlock.slice(0, tfFallback.stemEndIndex)),
      );
      const statements = (['a', 'b', 'c', 'd'] as const).map((id, idx) => {
        const rawSt = tfFallback.statements.find((s) => s.id === id)?.text || '';
        const hasTrueTag = /\\(?:True|Dung)(?![a-zA-Z])/i.test(rawSt);
        return {
          id,
          text: rawSt.replace(/\\(?:True|Dung)(?![a-zA-Z])/gi, '').trim(),
          isTrue: hasTrueTag || Boolean(ansHints.tfBooleans?.[idx]),
        };
      });
      questions.push({
        order: questions.length + 1,
        part: 'II',
        type: 'true_false',
        stem,
        options: [],
        statements,
        explanation,
        topic: classifyQuestionTopic(
          stem,
          statements.map((s) => s.text).join(' '),
          explanation,
          subjectHint,
        ),
        hasFigure: hasFigure || /(hình\s*(vẽ|bên|sau)|đồ\s*thị|bảng\s*biến\s*thiên)/i.test(stem),
      });
    } else if (mcqFallback && examFormat !== 'full_essay' && detectedPart !== 'TL') {
      const stem = withLeading(
        cleanStemPrefix(normalizedBlock.slice(0, mcqFallback.stemEndIndex)),
      );
      let fallbackCorrect: 'A' | 'B' | 'C' | 'D' | '' = '';
      const cleanedOpts = mcqFallback.options.map((o) => {
        if (/\\(?:True|Dung)(?![a-zA-Z])/i.test(o.text)) {
          fallbackCorrect = o.key;
        }
        return {
          key: o.key,
          text: o.text.replace(/\\(?:True|Dung)(?![a-zA-Z])/gi, '').trim(),
        };
      });
      questions.push({
        order: questions.length + 1,
        part: 'I',
        type: 'mcq',
        stem,
        options: cleanedOpts,
        correctOption: fallbackCorrect || ansHints.mcqOption || '',
        statements: [],
        explanation,
        topic: classifyQuestionTopic(
          stem,
          cleanedOpts.map((o) => o.text).join(' '),
          explanation,
          subjectHint,
        ),
        hasFigure: hasFigure || /(hình\s*(vẽ|bên|sau)|đồ\s*thị|bảng\s*biến\s*thiên)/i.test(stem),
      });
    } else if (
      examFormat === 'full_essay' ||
      detectedPart === 'TL' ||
      (examFormat === 'mixed' && item.env === 'bt')
    ) {
      const stem = withLeading(cleanStemPrefix(normalizedBlock));
      questions.push({
        order: questions.length + 1,
        part: 'TL',
        type: 'essay',
        stem,
        options: [],
        statements: [],
        explanation,
        topic: classifyQuestionTopic(stem, '', explanation, subjectHint),
        hasFigure: hasFigure || /(hình\s*(vẽ|bên|sau)|đồ\s*thị|bảng\s*biến\s*thiên)/i.test(stem),
      });
    } else if (examFormat === 'full_mcq') {
      const stem = withLeading(cleanStemPrefix(normalizedBlock));
      questions.push({
        order: questions.length + 1,
        part: 'I',
        type: 'mcq',
        stem,
        options: [
          { key: 'A', text: '' },
          { key: 'B', text: '' },
          { key: 'C', text: '' },
          { key: 'D', text: '' },
        ],
        correctOption: ansHints.mcqOption || '',
        statements: [],
        explanation,
        topic: classifyQuestionTopic(stem, '', explanation, subjectHint),
        hasFigure: hasFigure || /(hình\s*(vẽ|bên|sau)|đồ\s*thị|bảng\s*biến\s*thiên)/i.test(stem),
        qualityWarning: 'Thiếu 4 đáp án A/B/C/D',
      });
    } else {
      const stem = withLeading(cleanStemPrefix(normalizedBlock));
      questions.push({
        order: questions.length + 1,
        part: 'III',
        type: 'short_answer',
        stem,
        options: [],
        statements: [],
        shortAnswer: (ansHints.shortAnswer || '').slice(0, 4),
        explanation,
        topic: classifyQuestionTopic(stem, '', explanation, subjectHint),
        hasFigure: hasFigure || /(hình\s*(vẽ|bên|sau)|đồ\s*thị|bảng\s*biến\s*thiên)/i.test(stem),
      });
    }
  }

  // If a trailing BẢNG ĐÁP ÁN / ĐÁP ÁN section exists after the last \end{ex}, fill any missing answers
  const lastBlockEnd = exMatches[exMatches.length - 1]?.endIndex ?? 0;
  const trailingText = source.slice(lastBlockEnd);
  const trailingKeyMatch = trailingText.match(/(?:^|\n)\s*(?:\\section\*?\{[^}]*ĐÁP\s*ÁN[^}]*\}|(?:BẢNG\s+)?ĐÁP\s+ÁN\b)[\s\S]*$/i);
  if (trailingKeyMatch) {
    const keyEntries = parseAnswerKeyLocal(trailingKeyMatch[0]);
    if (keyEntries.length > 0) {
      const byPartAndNum = new Map<string, ParsedAnswerKeyEntry>();
      const byGlobalNum = new Map<number, ParsedAnswerKeyEntry>();
      for (const entry of keyEntries) {
        if (entry.part !== 'AUTO') {
          byPartAndNum.set(`${entry.part}:${entry.questionNumber}`, entry);
        }
        if (!byGlobalNum.has(entry.questionNumber)) {
          byGlobalNum.set(entry.questionNumber, entry);
        }
      }
      const partCounters: Record<'I' | 'II' | 'III' | 'TL', number> = {
        I: 0,
        II: 0,
        III: 0,
        TL: 0,
      };
      questions.forEach((q, idx) => {
        partCounters[q.part] += 1;
        const partNum = partCounters[q.part];
        const hit =
          (q.part !== 'TL' ? byPartAndNum.get(`${q.part}:${partNum}`) : undefined) ??
          byGlobalNum.get(idx + 1);
        if (!hit) return;
        if (q.type === 'mcq' && !q.correctOption && hit.mcqOption) {
          q.correctOption = hit.mcqOption;
        } else if (
          q.type === 'true_false' &&
          hit.tfBooleans &&
          q.statements.every((s) => !s.isTrue)
        ) {
          q.statements = q.statements.map((s, sIdx) => ({
            ...s,
            isTrue: Boolean(hit.tfBooleans?.[sIdx]),
          }));
        } else if (q.type === 'short_answer' && !q.shortAnswer && hit.shortAnswer) {
          q.shortAnswer = hit.shortAnswer.slice(0, 4);
        }
      });
    }
  }

  return {
    examTitle: `Đề ${subjectHint} — Tạo từ mẫu LaTeX`,
    subject: subjectHint,
    grade: gradeHint,
    durationMinutes: 90,
    filteredNoise,
    questions,
  };
}

export interface ParsedBulkSolutionEntry {
  questionNumber: number;
  part?: 'I' | 'II' | 'III' | 'TL';
  explanation: string;
}

/**
 * Parse a bulk LaTeX solutions block into per-question solutions.
 * Supports:
 * - Optional PHẦN I / PHẦN II / PHẦN III / PHẦN TỰ LUẬN section headers
 * - "Câu 1: ..." / "Lời giải Câu 1: ..." / "HD Câu 1: ..." / "Bài 1: ..."
 * - "1. ..." / "1) ..." at line start (when Câu/Bài headers are absent)
 * - Repeated "\loigiai{...}" blocks (mapped 1 -> N)
 */
export function parseBulkLatexSolutions(rawText: string): ParsedBulkSolutionEntry[] {
  const source = stripLatexComments(rawText.replace(/\r\n/g, '\n')).trim();
  if (!source) return [];

  const partMarkers: Array<{ index: number; part: 'I' | 'II' | 'III' | 'TL' }> = [];
  const partRegex = /(?:^|\n)\s*(?:PHẦN|Phần)\s+(IV|I{1,3}|[1-4]|TỰ\s+LUẬN)\b[^\n]*/gi;
  let pm: RegExpExecArray | null;
  while ((pm = partRegex.exec(source)) !== null) {
    const tok = (pm[1] || '').toUpperCase();
    const mapped: 'I' | 'II' | 'III' | 'TL' =
      tok === 'I' || tok === '1'
        ? 'I'
        : tok === 'II' || tok === '2'
          ? 'II'
          : tok === 'III' || tok === '3'
            ? 'III'
            : 'TL';
    partMarkers.push({ index: pm.index, part: mapped });
  }

  // Prefer explicit Câu/Bài headers first so numbered sub-steps like "1. Trường hợp 1" inside a solution don't break it
  const explicitCauRegex =
    /(?:^|\n)\s*(?:\*{0,2})(?:(?:Lời\s*giải|Hướng\s*dẫn(?:\s*giải)?|Giải|HD)\s+)?(?:Câu|Bài)\s+(\d{1,3})(?:\*{0,2})\s*(?:[.:)\-]\s*)?/gi;
  const fallbackNumRegex =
    /(?:^|\n)\s*(?:\*{0,2})(\d{1,3})\s*[.:)](?:\*{0,2})\s*(?:[.:)\-]\s*)?/g;

  const markers: Array<{
    num: number;
    part?: 'I' | 'II' | 'III' | 'TL';
    index: number;
    endIndex: number;
  }> = [];

  const resolvePartAt = (idx: number): 'I' | 'II' | 'III' | 'TL' | undefined => {
    let found: 'I' | 'II' | 'III' | 'TL' | undefined;
    for (const m of partMarkers) {
      if (m.index <= idx) found = m.part;
    }
    return found;
  };

  let m: RegExpExecArray | null;
  while ((m = explicitCauRegex.exec(source)) !== null) {
    const num = Number(m[1]);
    if (num >= 1 && num <= 200) {
      markers.push({
        num,
        part: resolvePartAt(m.index),
        index: m.index,
        endIndex: m.index + m[0].length,
      });
    }
  }

  if (markers.length === 0) {
    while ((m = fallbackNumRegex.exec(source)) !== null) {
      const num = Number(m[1]);
      if (num >= 1 && num <= 200) {
        markers.push({
          num,
          part: resolvePartAt(m.index),
          index: m.index,
          endIndex: m.index + m[0].length,
        });
      }
    }
  }

  if (markers.length > 0) {
    const entries: ParsedBulkSolutionEntry[] = [];
    for (let i = 0; i < markers.length; i++) {
      const cur = markers[i];
      const nextStart = i + 1 < markers.length ? markers[i + 1].index : source.length;
      let chunk = source
        .slice(cur.endIndex, nextStart)
        .replace(/(?:^|\n)\s*(?:PHẦN|Phần)\s+(?:IV|I{1,3}|[1-4]|TỰ\s+LUẬN)[^\n]*/gi, '')
        .trim();
      const lg = extractCommandArgs(chunk, ['loigiai'], 1);
      if (lg) {
        chunk = lg.args[0].trim();
      }
      const cleaned = normalizeLatexFragment(
        chunk
          .replace(/\\begin\{tikzpicture\}[\s\S]*?\\end\{tikzpicture\}/gi, '')
          .replace(/\\includegraphics(?:\[[^\]]*\])?\{[^}]*\}/gi, ''),
      );
      if (cleaned) {
        entries.push({
          questionNumber: cur.num,
          part: cur.part,
          explanation: cleaned,
        });
      }
    }
    if (entries.length > 0) return entries;
  }

  // Strategy 2: Sequential \loigiai{...} blocks
  const seqEntries: ParsedBulkSolutionEntry[] = [];
  let cursor = 0;
  let seqNum = 1;
  while (cursor < source.length) {
    const idx = source.indexOf('\\loigiai', cursor);
    if (idx === -1) break;
    const afterCmd = source[idx + '\\loigiai'.length];
    if (afterCmd && /[a-zA-Z]/.test(afterCmd)) {
      cursor = idx + '\\loigiai'.length;
      continue;
    }
    const read = readBalancedBraces(source, idx + '\\loigiai'.length);
    if (!read) break;
    const cleaned = normalizeLatexFragment(
      read.content
        .replace(/\\begin\{tikzpicture\}[\s\S]*?\\end\{tikzpicture\}/gi, '')
        .replace(/\\includegraphics(?:\[[^\]]*\])?\{[^}]*\}/gi, ''),
    );
    if (cleaned) {
      seqEntries.push({
        questionNumber: seqNum++,
        part: resolvePartAt(idx),
        explanation: cleaned,
      });
    }
    cursor = read.endIndex;
  }
  return seqEntries;
}

export const MATH_TOPIC_TAGS = [
  'Hàm số',
  'Oxyz',
  'Tích phân',
  'Xác suất',
  'Mũ - Logarit',
  'Hình học không gian',
  'Thống kê',
  'Dãy số & Lượng giác',
  'Chuyên đề khác',
] as const;

export type MathTopicTag = (typeof MATH_TOPIC_TAGS)[number];

interface TopicRule {
  tag: MathTopicTag;
  patterns: Array<{ rx: RegExp; weight: number }>;
}

const MATH_TOPIC_RULES: TopicRule[] = [
  {
    tag: 'Oxyz',
    patterns: [
      { rx: /\bOxyz\b/i, weight: 8 },
      { rx: /hệ\s*(?:trục\s*)?tọa\s*độ\s*\$?\s*Oxyz/i, weight: 8 },
      { rx: /vectơ\s*(?:pháp\s*tuyến|chỉ\s*phương)/i, weight: 6 },
      { rx: /tích\s*có\s*hướng/i, weight: 6 },
      { rx: /phương\s*trình\s*(?:mặt\s*cầu|mặt\s*phẳng|đường\s*thẳng)/i, weight: 5 },
      { rx: /mặt\s*cầu\s*\(?\s*S\s*\)?/i, weight: 5 },
      { rx: /\(\s*-?\d+(?:[.,]\d+)?\s*;\s*-?\d+(?:[.,]\d+)?\s*;\s*-?\d+(?:[.,]\d+)?\s*\)/, weight: 6 },
      { rx: /\\(?:vec|overrightarrow)\{[A-Za-z]+\}/, weight: 3 },
      { rx: /\d*x\s*[+-]\s*\d*y\s*[+-]\s*\d*z/, weight: 5 },
    ],
  },
  {
    tag: 'Tích phân',
    patterns: [
      { rx: /tích\s*phân/i, weight: 7 },
      { rx: /nguyên\s*hàm/i, weight: 7 },
      { rx: /\\int(?![a-zA-Z])/, weight: 8 },
      { rx: /diện\s*tích\s*hình\s*phẳng/i, weight: 7 },
      { rx: /thể\s*tích\s*khối\s*tròn\s*xoay/i, weight: 7 },
      { rx: /quay\s*quanh\s*trục\s*Ox/i, weight: 6 },
      { rx: /F\s*\(\s*x\s*\).*?nguyên\s*hàm/i, weight: 6 },
      { rx: /(?:\\,|\\s)\s*d[xt]\b/, weight: 3 },
    ],
  },
  {
    tag: 'Xác suất',
    patterns: [
      { rx: /xác\s*suất/i, weight: 8 },
      { rx: /biến\s*cố/i, weight: 6 },
      { rx: /không\s*gian\s*mẫu/i, weight: 6 },
      { rx: /xác\s*suất\s*có\s*điều\s*kiện|Bayes/i, weight: 7 },
      { rx: /P\s*\(\s*[A-Z]\s*(?:\|\s*[A-Z])?\s*\)/, weight: 5 },
      { rx: /(?:lấy|chọn|rút)\s*ngẫu\s*nhiên/i, weight: 6 },
      { rx: /gieo\s*(?:xúc\s*xắc|súc\s*sắc|đồng\s*xu)/i, weight: 6 },
      { rx: /(?:viên\s*bi|tổ\s*hợp|chỉnh\s*hợp|hoán\s*vị)/i, weight: 4 },
      { rx: /[CA]_\{\d+\}\^\{?\d+\}?|[CA]_\d+\^\d+/, weight: 4 },
    ],
  },
  {
    tag: 'Hàm số',
    patterns: [
      { rx: /cực\s*(?:trị|đại|tiểu)/i, weight: 6 },
      { rx: /(?:đồng\s*biến|nghịch\s*biến|đơn\s*điệu)/i, weight: 6 },
      { rx: /tiệm\s*cận/i, weight: 7 },
      { rx: /bảng\s*biến\s*thiên/i, weight: 6 },
      { rx: /(?:giá\s*trị\s*(?:lớn|nhỏ)\s*nhất|GTLN|GTNN)/i, weight: 5 },
      { rx: /tiếp\s*tuyến|tương\s*giao/i, weight: 5 },
      { rx: /đồ\s*thị\s*(?:của\s*)?hàm\s*số/i, weight: 5 },
      { rx: /hàm\s*số/i, weight: 4 },
      { rx: /đạo\s*hàm|f'\s*\(\s*x\s*\)|y'\s*=/i, weight: 5 },
      { rx: /\\lim_\{/, weight: 4 },
    ],
  },
  {
    tag: 'Mũ - Logarit',
    patterns: [
      { rx: /logarit/i, weight: 7 },
      { rx: /\\(?:log|ln)(?![a-zA-Z])/, weight: 7 },
      { rx: /hàm\s*số\s*mũ/i, weight: 6 },
      { rx: /(?:bất\s*)?phương\s*trình\s*mũ/i, weight: 6 },
      { rx: /lãi\s*suất|lãi\s*kép/i, weight: 6 },
      { rx: /\b(?:e|[2-9]|10)\^\{?[a-zA-Z]?x/, weight: 4 },
    ],
  },
  {
    tag: 'Hình học không gian',
    patterns: [
      { rx: /(?:hình|khối)\s*chóp/i, weight: 6 },
      { rx: /(?:hình|khối)\s*lăng\s*trụ/i, weight: 6 },
      { rx: /tứ\s*diện/i, weight: 6 },
      { rx: /thể\s*tích\s*khối\s*(?:chóp|lăng\s*trụ|tứ\s*diện|nón|trụ|cầu|đa\s*diện)/i, weight: 6 },
      { rx: /góc\s*nhị\s*diện|góc\s*giữa\s*đường\s*thẳng\s*và\s*mặt\s*phẳng/i, weight: 6 },
      { rx: /\\perp\s*\([A-Z]{3,4}\)/, weight: 5 },
      { rx: /hình\s*(?:nón|trụ|hộp|lập\s*phương)/i, weight: 5 },
    ],
  },
  {
    tag: 'Thống kê',
    patterns: [
      { rx: /mẫu\s*số\s*liệu(?:\s*ghép\s*nhóm)?/i, weight: 7 },
      { rx: /phương\s*sai|độ\s*lệch\s*chuẩn/i, weight: 7 },
      { rx: /tứ\s*phân\s*vị|khoảng\s*tứ\s*phân\s*vị/i, weight: 7 },
      { rx: /trung\s*vị|khoảng\s*biến\s*thiên|mốt\s*của\s*mẫu/i, weight: 6 },
    ],
  },
  {
    tag: 'Dãy số & Lượng giác',
    patterns: [
      { rx: /cấp\s*số\s*(?:cộng|nhân)/i, weight: 7 },
      { rx: /công\s*sai|công\s*bội/i, weight: 6 },
      { rx: /dãy\s*số/i, weight: 5 },
      { rx: /phương\s*trình\s*lượng\s*giác/i, weight: 7 },
      { rx: /\\(?:sin|cos|tan|cot)(?![a-zA-Z])/, weight: 4 },
    ],
  },
];

export function classifyQuestionTopic(
  stem: string,
  extraText = '',
  explanation = '',
  subject = 'Toán',
): string {
  const stemSrc = stem || '';
  const tailSrc = `${extraText || ''} ${explanation || ''}`;

  let bestTag: MathTopicTag | null = null;
  let bestScore = 0;

  for (const rule of MATH_TOPIC_RULES) {
    let score = 0;
    for (const pat of rule.patterns) {
      if (pat.rx.test(stemSrc)) score += pat.weight * 2;
      else if (pat.rx.test(tailSrc)) score += pat.weight;
    }
    if (score > bestScore) {
      bestScore = score;
      bestTag = rule.tag;
    }
  }

  if (bestTag && bestScore >= 4) {
    return bestTag;
  }

  if (subject && subject !== 'Toán' && subject !== 'Tổng hợp') {
    return subject;
  }

  return 'Chuyên đề khác';
}

export function normalizeTopicTag(rawTopic?: string, subject = 'Toán'): string | null {
  const trimmed = (rawTopic || '').trim();
  if (!trimmed) return null;

  const lower = trimmed.toLowerCase();
  if ((MATH_TOPIC_TAGS as readonly string[]).includes(trimmed)) {
    return trimmed;
  }

  // Canonicalize legacy/synonym tags when working with Toán or universal topics
  if (/oxyz/i.test(lower)) return 'Oxyz';
  if (/tích\s*phân|nguyên\s*hàm/i.test(lower)) return 'Tích phân';
  if (/xác\s*suất|tổ\s*hợp/i.test(lower)) return 'Xác suất';
  if (
    /hàm\s*số|đạo\s*hàm|cực\s*trị|tiệm\s*cận|lớn\s*nhất|nhỏ\s*nhất|biến\s*thiên/i.test(lower)
  ) {
    return 'Hàm số';
  }
  if (/mũ|logarit/i.test(lower)) return 'Mũ - Logarit';
  if (/không\s*gian|đa\s*diện|khối\s*chóp|lăng\s*trụ/i.test(lower)) return 'Hình học không gian';
  if (/thống\s*kê|số\s*liệu|phương\s*sai|tứ\s*phân\s*vị/i.test(lower)) return 'Thống kê';
  if (/cấp\s*số|dãy\s*số|lượng\s*giác/i.test(lower)) return 'Dãy số & Lượng giác';

  if (subject && subject !== 'Toán' && subject !== 'Tổng hợp') {
    return trimmed;
  }
  return trimmed;
}

export function getEffectiveQuestionTopic(
  question: Pick<ExamQuestion, 'stem' | 'options' | 'statements' | 'explanation' | 'topic'>,
  subject = 'Toán',
): string {
  const normalizedExisting = normalizeTopicTag(question.topic, subject);
  if (normalizedExisting) return normalizedExisting;

  const extraText = [
    ...(question.options || []).map((o) => o.text),
    ...(question.statements || []).map((s) => s.text),
  ].join(' ');

  return classifyQuestionTopic(question.stem, extraText, question.explanation || '', subject);
}



