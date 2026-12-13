import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function normalizeMathString(str: string): string {
  if (!str) return '';
  return str
    .replace(/\\\[([\s\S]*?)\\\]/g, (_m, inner) => `$$${inner}$$`)
    .replace(/\\\(([\s\S]*?)\\\)/g, (_m, inner) => `$${inner}$`)
    .trim();
}

function stripStemPrefix(stem: string): string {
  return normalizeMathString(
    stem.replace(/^\s*(?:\*{0,2})(?:Câu|Bài)\s*\d{1,3}(?:\*{0,2})\s*[.:)\-]?\s*/i, ''),
  );
}

function stripOptionPrefix(text: string): string {
  return normalizeMathString(
    text.replace(/^\s*(?:\*{0,2})[A-D](?:\*{0,2})\s*[.:)\]]\s*(?=\s|[$\\(\-\d])/, ''),
  );
}

function stripStatementPrefix(text: string): string {
  return normalizeMathString(
    text.replace(/^\s*(?:\*{0,2})[a-d](?:\*{0,2})\s*[.)\]]\s+/, ''),
  );
}

interface RawParsedQuestion {
  order?: number;
  part?: string;
  type?: string;
  stem?: string;
  hasFigure?: boolean;
  figurePageIndex?: number;
  figureBox?: { ymin?: number; xmin?: number; ymax?: number; xmax?: number };
  options?: Array<{ key?: string; text?: string }>;
  correctOption?: string;
  statements?: Array<{ id?: string; text?: string; isTrue?: boolean }>;
  shortAnswer?: string;
  explanation?: string;
  topic?: string;
  qualityWarning?: string;
}

function validateFigureBox(
  rawBox: { ymin?: number; xmin?: number; ymax?: number; xmax?: number } | undefined,
  rawPageIndex: number | undefined,
  totalPageCount: number,
): {
  hasFigure: boolean;
  figurePageIndex?: number;
  figureBox?: { ymin: number; xmin: number; ymax: number; xmax: number };
} {
  if (!rawBox || totalPageCount <= 0) {
    return { hasFigure: false };
  }
  const ymin = Number(rawBox.ymin ?? 0);
  const xmin = Number(rawBox.xmin ?? 0);
  const ymax = Number(rawBox.ymax ?? 0);
  const xmax = Number(rawBox.xmax ?? 0);

  const validDims =
    Number.isFinite(ymin) &&
    Number.isFinite(xmin) &&
    Number.isFinite(ymax) &&
    Number.isFinite(xmax) &&
    ymax - ymin >= 25 &&
    xmax - xmin >= 25 &&
    ymin >= 0 &&
    xmin >= 0 &&
    ymax <= 1000 &&
    xmax <= 1000;

  if (!validDims) {
    return { hasFigure: false };
  }

  const rawPage = Number(rawPageIndex ?? 0);
  const figurePageIndex =
    totalPageCount === 1
      ? 0
      : Math.max(0, Math.min(totalPageCount - 1, Number.isFinite(rawPage) ? Math.round(rawPage) : 0));

  return {
    hasFigure: true,
    figurePageIndex,
    figureBox: {
      ymin: Math.round(ymin),
      xmin: Math.round(xmin),
      ymax: Math.round(ymax),
      xmax: Math.round(xmax),
    },
  };
}

function sanitizeParsedExam(
  parsed: {
    examTitle?: string;
    subject?: string;
    grade?: string;
    durationMinutes?: number;
    filteredNoise?: string[];
    questions?: RawParsedQuestion[];
  },
  totalPageCount: number,
  fallbackPageIndex = 0,
) {
  const cleanedQuestions = (parsed.questions || [])
    .map((q, idx) => {
      const qType =
        q.type === 'true_false' || q.part === 'II'
          ? 'true_false'
          : q.type === 'short_answer' || q.part === 'III'
            ? 'short_answer'
            : 'mcq';

      const qPart = qType === 'true_false' ? 'II' : qType === 'short_answer' ? 'III' : 'I';
      const stem = stripStemPrefix(q.stem || '');

      const options =
        qType === 'mcq'
          ? (['A', 'B', 'C', 'D'] as const).map((k) => {
              const found = (q.options || []).find(
                (o) => (o.key || '').toUpperCase() === k,
              );
              return {
                key: k,
                text: stripOptionPrefix(found?.text || ''),
              };
            })
          : [];

      const statements =
        qType === 'true_false'
          ? (['a', 'b', 'c', 'd'] as const).map((id) => {
              const found = (q.statements || []).find(
                (s) => (s.id || '').toLowerCase() === id,
              );
              return {
                id,
                text: stripStatementPrefix(found?.text || ''),
                isTrue: Boolean(found?.isTrue),
              };
            })
          : [];

      const validatedFig = q.hasFigure
        ? validateFigureBox(
            q.figureBox,
            q.figurePageIndex ?? fallbackPageIndex,
            totalPageCount,
          )
        : { hasFigure: false };
      const hasFigure = validatedFig.hasFigure;
      const figurePageIndex = validatedFig.figurePageIndex;
      const figureBox = validatedFig.figureBox;

      const rawCorrect = (q.correctOption || '').trim().toUpperCase();
      const correctOption = ['A', 'B', 'C', 'D'].includes(rawCorrect) ? rawCorrect : '';

      return {
        order: idx + 1,
        part: qPart,
        type: qType,
        stem,
        hasFigure,
        figurePageIndex,
        figureBox,
        options,
        correctOption,
        statements,
        shortAnswer:
          qType === 'short_answer'
            ? (q.shortAnswer || '').replace(/[^0-9.,-]/g, '').slice(0, 4)
            : '',
        explanation: normalizeMathString(q.explanation || ''),
        topic: (q.topic || '').trim(),
        qualityWarning: q.qualityWarning || '',
      };
    })
    .filter((q) => q.stem.length > 0);

  return {
    examTitle: parsed.examTitle || 'Đề thi mới',
    subject: parsed.subject || 'Toán',
    grade: ['10', '11', '12', 'THPTQG'].includes(parsed.grade || '')
      ? parsed.grade
      : 'THPTQG',
    durationMinutes: parsed.durationMinutes || 90,
    filteredNoise: parsed.filteredNoise || [],
    questions: cleanedQuestions,
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '45mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.post('/api/parse-exam', async (req, res) => {
    try {
      const { rawText, pages, totalPages, subjectHint, gradeHint } = req.body as {
        rawText?: string;
        pages?: Array<{ pageIndex: number; mimeType: string; dataBase64: string }>;
        totalPages?: number;
        subjectHint?: string;
        gradeHint?: string;
      };

      const hasText = typeof rawText === 'string' && rawText.trim().length > 0;
      const hasPages = Array.isArray(pages) && pages.length > 0;

      if (!hasText && !hasPages) {
        res.status(400).json({ error: 'Vui lòng nhập nội dung đề hoặc tải lên ảnh / PDF đề thi.' });
        return;
      }

      const ai = getGeminiClient();

      const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
      const slicedPages = hasPages && pages ? pages.slice(0, 12) : [];
      const maxKnownIndex = slicedPages.reduce((acc, p) => Math.max(acc, p.pageIndex), -1);
      const effectiveTotalPages = Math.max(
        slicedPages.length,
        Number(totalPages || 0),
        maxKnownIndex + 1,
      );
      const firstPageIndex = slicedPages[0]?.pageIndex ?? 0;

      if (slicedPages.length > 0) {
        for (const page of slicedPages) {
          parts.push({
            text: `=== TRANG PAGE_INDEX = ${page.pageIndex} ===`,
          });
          parts.push({
            inlineData: {
              mimeType: page.mimeType || 'image/jpeg',
              data: page.dataBase64,
            },
          });
        }
      }

      const instructionPrompt = `Số hóa đề thi THPT (GDPT 2018) sang JSON nhanh và chính xác:
1. LỌC NHIỄU: Bỏ tiêu đề Sở/Trường, "Trang X/Y", "Mã đề", "Họ tên/SBD", watermark, "--- HẾT ---". Ghi ngắn gọn tối đa 6 mục chính đã bỏ vào "filteredNoise".
2. ĐỌC & TOÁN LATEX: Nếu 2 cột, đọc hết cột trái rồi sang cột phải. Mọi công thức toán/lý/hóa bọc bằng $...$ (ví dụ $\\dfrac{a\\sqrt{2}}{3}$, $\\int_0^1 f(x)\\,dx$). Không dùng \\(...\\) hay \\[...\\].
3. 3 DẠNG CÂU HỎI:
   - Phần I ("part":"I","type":"mcq"): "stem" chỉ gồm đề bài (không kèm "Câu X.", không gồm A/B/C/D; không nhầm "điểm A.", "S.ABCD" là đáp án). "options" gồm đủ 4 mục key "A","B","C","D" đã bỏ tiền tố "A.", "B."... "correctOption" nếu đề có sẵn đáp án, ngược lại "".
   - Phần II ("part":"II","type":"true_false"): "statements" đủ 4 ý "a","b","c","d" đã bỏ tiền tố "a)".
   - Phần III ("part":"III","type":"short_answer"): "shortAnswer" tối đa 4 ký tự số/dấu (VD "-1,5"), ngược lại "".
4. ĐỊNH VỊ HÌNH ("figureBox"): Chỉ đặt "hasFigure": true nếu câu có hình vẽ/đồ thị/bảng biến thiên/sơ đồ. Điền "figurePageIndex" đúng bằng PAGE_INDEX của trang chứa hình và "figureBox": { ymin, xmin, ymax, xmax } trên thang 0..1000 bao trọn hình + chữ nhãn đỉnh/trục (không dính chữ Câu hỏi hay A,B,C,D).
5. Gợi ý: Môn="${subjectHint || 'Toán'}", Khối="${gradeHint || 'THPTQG'}".
${hasText ? `\nVĂN BẢN THÔ:\n${rawText}` : ''}`;

      parts.push({ text: instructionPrompt });

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: { parts },
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          systemInstruction:
            'Công cụ OCR đề thi toán học tốc độ cao. Trả JSON đúng schema, công thức bọc $...$, không sinh lời giải dài dòng, figureBox {ymin,xmin,ymax,xmax} chuẩn 0..1000.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              examTitle: { type: Type.STRING },
              subject: { type: Type.STRING },
              grade: { type: Type.STRING },
              durationMinutes: { type: Type.INTEGER },
              filteredNoise: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              questions: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    order: { type: Type.INTEGER },
                    part: { type: Type.STRING },
                    type: { type: Type.STRING },
                    stem: { type: Type.STRING },
                    hasFigure: { type: Type.BOOLEAN },
                    figurePageIndex: { type: Type.INTEGER },
                    figureBox: {
                      type: Type.OBJECT,
                      properties: {
                        ymin: { type: Type.INTEGER },
                        xmin: { type: Type.INTEGER },
                        ymax: { type: Type.INTEGER },
                        xmax: { type: Type.INTEGER },
                      },
                    },
                    options: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          key: { type: Type.STRING },
                          text: { type: Type.STRING },
                        },
                      },
                    },
                    correctOption: { type: Type.STRING },
                    statements: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          id: { type: Type.STRING },
                          text: { type: Type.STRING },
                          isTrue: { type: Type.BOOLEAN },
                        },
                      },
                    },
                    shortAnswer: { type: Type.STRING },
                  },
                },
              },
            },
          },
        },
      });

      const rawJson = (response.text ?? '{}').trim();
      const parsed = JSON.parse(rawJson);
      const sanitized = sanitizeParsedExam(parsed, effectiveTotalPages, firstPageIndex);
      res.json(sanitized);
    } catch (error) {
      console.error('Error parsing exam with Gemini:', error);
      const message =
        error instanceof Error ? error.message : 'Không thể phân tích đề thi lúc này.';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/detect-figures', async (req, res) => {
    try {
      const { questions, pages, totalPages } = req.body as {
        questions?: Array<{ order: number; stem: string }>;
        pages?: Array<{ pageIndex: number; mimeType: string; dataBase64: string }>;
        totalPages?: number;
      };

      if (!Array.isArray(pages) || pages.length === 0) {
        res.status(400).json({ error: 'Vui lòng tải lên ít nhất 1 trang ảnh/PDF đề thi.' });
        return;
      }
      if (!Array.isArray(questions) || questions.length === 0) {
        res.status(400).json({ error: 'Chưa có danh sách câu hỏi để khớp hình.' });
        return;
      }

      const ai = getGeminiClient();
      const slicedPages = pages.slice(0, 12);
      const maxKnownIndex = slicedPages.reduce((acc, p) => Math.max(acc, p.pageIndex), -1);
      const effectiveTotalPages = Math.max(
        slicedPages.length,
        Number(totalPages || 0),
        maxKnownIndex + 1,
      );
      const firstPageIndex = slicedPages[0]?.pageIndex ?? 0;

      const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
      for (const page of slicedPages) {
        parts.push({ text: `=== PAGE_INDEX = ${page.pageIndex} ===` });
        parts.push({
          inlineData: {
            mimeType: page.mimeType || 'image/jpeg',
            data: page.dataBase64,
          },
        });
      }

      const questionSummaries = questions
        .map((q) => `Câu ${q.order}: ${(q.stem || '').slice(0, 120)}`)
        .join('\n');

      parts.push({
        text: `Tìm hình vẽ, đồ thị, bảng biến thiên hoặc sơ đồ trên các trang đề ở trên và ghép đúng với danh sách câu hỏi sau.
CHỈ trả về những câu thực sự có hình minh họa trên các trang đang xem ("hasFigure": true).
- "questionOrder": số thứ tự câu tương ứng.
- "figurePageIndex": PAGE_INDEX (0-based) của trang chứa hình.
- "figureBox": { ymin, xmin, ymax, xmax } thang 0..1000 bao trọn hình + chữ nhãn đỉnh/trục, không cắt dính chữ "Câu X" hay đáp án A, B, C, D.

DANH SÁCH CÂU HỎI:
${questionSummaries}`,
      });

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: { parts },
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          systemInstruction:
            'Chỉ xác định tọa độ figureBox {ymin,xmin,ymax,xmax} (0..1000) cho các câu có hình vẽ. Không lặp lại nội dung đề bài.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              detections: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    questionOrder: { type: Type.INTEGER },
                    hasFigure: { type: Type.BOOLEAN },
                    figurePageIndex: { type: Type.INTEGER },
                    figureBox: {
                      type: Type.OBJECT,
                      properties: {
                        ymin: { type: Type.INTEGER },
                        xmin: { type: Type.INTEGER },
                        ymax: { type: Type.INTEGER },
                        xmax: { type: Type.INTEGER },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      });

      const rawJson = (response.text ?? '{}').trim();
      const parsed = JSON.parse(rawJson) as {
        detections?: Array<{
          questionOrder?: number;
          hasFigure?: boolean;
          figurePageIndex?: number;
          figureBox?: { ymin?: number; xmin?: number; ymax?: number; xmax?: number };
        }>;
      };

      const detections = (parsed.detections || [])
        .filter((d) => d.hasFigure && d.questionOrder)
        .map((d) => {
          const validated = validateFigureBox(
            d.figureBox,
            d.figurePageIndex ?? firstPageIndex,
            effectiveTotalPages,
          );
          return {
            questionOrder: Number(d.questionOrder),
            ...validated,
          };
        })
        .filter((d) => d.hasFigure && d.figureBox);

      res.json({ detections });
    } catch (error) {
      console.error('Error detecting figures:', error);
      const message = error instanceof Error ? error.message : 'Không thể định vị hình ảnh.';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/parse-answer-key', async (req, res) => {
    try {
      const { rawText, pages, partCounts } = req.body as {
        rawText?: string;
        pages?: Array<{ pageIndex: number; mimeType: string; dataBase64: string }>;
        partCounts?: { part1: number; part2: number; part3: number };
      };

      const hasText = typeof rawText === 'string' && rawText.trim().length > 0;
      const hasPages = Array.isArray(pages) && pages.length > 0;

      if (!hasText && !hasPages) {
        res.status(400).json({ error: 'Vui lòng dán bảng đáp án hoặc tải ảnh/PDF đáp án.' });
        return;
      }

      const ai = getGeminiClient();
      const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];

      if (hasPages && pages) {
        for (const page of pages.slice(0, 6)) {
          parts.push({
            inlineData: {
              mimeType: page.mimeType || 'image/jpeg',
              data: page.dataBase64,
            },
          });
        }
      }

      const prompt = `Hãy trích xuất chính xác BẢNG ĐÁP ÁN đề thi THPT từ nội dung/hình ảnh được cung cấp.
Cấu trúc đề hiện tại (tham khảo): Phần I có ${partCounts?.part1 ?? 0} câu ABCD, Phần II có ${partCounts?.part2 ?? 0} câu Đúng/Sai, Phần III có ${partCounts?.part3 ?? 0} câu Trả lời ngắn.

Quy tắc trả về JSON:
- Mỗi phần tử trong "entries" là đáp án của 1 câu hỏi:
  * "part": "I" (ABCD), "II" (Đúng/Sai), "III" (Trả lời ngắn), hoặc "AUTO" nếu bảng đáp án đánh số liên tục không chia phần.
  * "questionNumber": số thứ tự câu ghi trên bảng đáp án (1, 2, 3...).
  * Nếu là câu Phần I ABCD: điền "mcqOption" là "A" | "B" | "C" | "D".
  * Nếu là câu Phần II Đúng/Sai: điền "tfBooleans" gồm đúng 4 giá trị boolean [a, b, c, d] (Đúng/Đ/T -> true, Sai/S/F -> false).
  * Nếu là câu Phần III Trả lời ngắn: điền "shortAnswer" tối đa 4 ký tự (ví dụ "-1,5", "24", "0.75").
- Nếu bảng đáp án có nhiều mã đề, ưu tiên đọc mã đề đầu tiên hoặc mã đề được nêu rõ trong văn bản.

${hasText ? `NỘI DUNG BẢNG ĐÁP ÁN:\n${rawText}` : 'Hãy đọc toàn bộ bảng đáp án từ các ảnh trang đáp án ở trên.'}`;

      parts.push({ text: prompt });

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: { parts },
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          systemInstruction: 'Trích xuất bảng đáp án chuẩn xác theo JSON schema, không bỏ sót câu nào.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              detectedExamCode: { type: Type.STRING },
              entries: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    part: { type: Type.STRING },
                    questionNumber: { type: Type.INTEGER },
                    mcqOption: { type: Type.STRING },
                    tfBooleans: {
                      type: Type.ARRAY,
                      items: { type: Type.BOOLEAN },
                    },
                    shortAnswer: { type: Type.STRING },
                  },
                },
              },
            },
          },
        },
      });

      const rawJson = (response.text ?? '{}').trim();
      res.json(JSON.parse(rawJson));
    } catch (error) {
      console.error('Error parsing answer key:', error);
      const message =
        error instanceof Error ? error.message : 'Không thể đọc bảng đáp án.';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/explain-question', async (req, res) => {
    try {
      const { stem, type, options, statements, shortAnswer, subject } = req.body as {
        stem: string;
        type: string;
        options?: Array<{ key: string; text: string }>;
        statements?: Array<{ id: string; text: string; isTrue: boolean }>;
        shortAnswer?: string;
        subject?: string;
      };

      if (!stem) {
        res.status(400).json({ error: 'Thiếu nội dung câu hỏi.' });
        return;
      }

      const ai = getGeminiClient();
      const prompt = `Hãy viết lời giải ngắn gọn, rõ ràng, chuẩn sư phạm tiếng Việt (dùng LaTeX $...$ nếu cần) cho câu hỏi môn ${subject || 'THPT'} sau:
Đề bài: ${stem}
Dạng câu hỏi: ${type}
${options?.length ? `Các lựa chọn: ${options.map((o) => `${o.key}. ${o.text}`).join(' | ')}` : ''}
${statements?.length ? `Các mệnh đề:\n${statements.map((s) => `${s.id}) ${s.text} (${s.isTrue ? 'Đúng' : 'Sai'})`).join('\n')}` : ''}
${shortAnswer ? `Đáp án trả lời ngắn: ${shortAnswer}` : ''}`;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          systemInstruction:
            'Viết lời giải súc tích theo từng bước, nêu đáp án chốt cuối cùng.',
        },
      });

      res.json({ explanation: normalizeMathString(response.text ?? '') });
    } catch (error) {
      console.error('Error explaining question:', error);
      const message = error instanceof Error ? error.message : 'Lỗi tạo lời giải.';
      res.status(500).json({ error: message });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
