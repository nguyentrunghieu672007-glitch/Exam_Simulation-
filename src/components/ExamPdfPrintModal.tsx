import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { jsPDF } from 'jspdf';
import { toJpeg } from 'html-to-image';
import {
  CheckSquare,
  Download,
  FileText,
  Loader2,
  Printer,
  Square,
  X,
} from 'lucide-react';
import type { ExamFormat, ExamGrade, ExamQuestion } from '../types/exam';
import { formatDurationLabel, getGradeLabel, resolveExamFormat } from '../utils/examParser';
import {
  getExplanationImages,
  getQuestionImages,
} from '../utils/questionImages';
import { MathText } from './MathText';

interface ExamPdfPrintModalProps {
  examTitle: string;
  subject: string;
  grade: ExamGrade;
  examFormat?: ExamFormat;
  sourceCode?: string;
  durationMinutes: number;
  questions: ExamQuestion[];
  allowIncludeAnswers: boolean;
  initialIncludeAnswers?: boolean;
  onClose: () => void;
}

interface PrintBlock {
  id: string;
  keepWithNext?: boolean;
  render: () => React.ReactNode;
}

const A4_WIDTH_PX = 794;
const A4_HEIGHT_PX = 1123;
const CONTENT_WIDTH_PX = 706; // 794 - 2*44 padding
const MAX_BODY_HEIGHT_PX = 995; // leaves room for page padding + footer

function slugifyFileName(raw: string): string {
  return (
    raw
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'D')
      .replace(/[^a-zA-Z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .toLowerCase()
      .slice(0, 70) || 'de-thi'
  );
}

export const ExamPdfPrintModal: React.FC<ExamPdfPrintModalProps> = ({
  examTitle,
  subject,
  grade,
  examFormat,
  sourceCode,
  durationMinutes,
  questions,
  allowIncludeAnswers,
  initialIncludeAnswers = false,
  onClose,
}) => {
  const [includeAnswers, setIncludeAnswers] = useState(
    allowIncludeAnswers && initialIncludeAnswers,
  );
  const [pageAssignments, setPageAssignments] = useState<string[][] | null>(null);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [exportProgress, setExportProgress] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const measureContainerRef = useRef<HTMLDivElement | null>(null);
  const pageRefs = useRef<Array<HTMLDivElement | null>>([]);

  useEffect(() => {
    if (!allowIncludeAnswers && includeAnswers) {
      setIncludeAnswers(false);
    }
  }, [allowIncludeAnswers, includeAnswers]);

  const sortedQuestions = useMemo(
    () => questions.slice().sort((a, b) => a.order - b.order),
    [questions],
  );

  const part1Questions = useMemo(
    () => sortedQuestions.filter((q) => q.part === 'I'),
    [sortedQuestions],
  );
  const part2Questions = useMemo(
    () => sortedQuestions.filter((q) => q.part === 'II'),
    [sortedQuestions],
  );
  const part3Questions = useMemo(
    () => sortedQuestions.filter((q) => q.part === 'III'),
    [sortedQuestions],
  );
  const essayQuestions = useMemo(
    () => sortedQuestions.filter((q) => q.part === 'TL' || q.type === 'essay'),
    [sortedQuestions],
  );
  const effectiveFormat = useMemo(
    () => resolveExamFormat(examFormat ? { examFormat } : undefined, sortedQuestions),
    [examFormat, sortedQuestions],
  );

  const blocks = useMemo<PrintBlock[]>(() => {
    const list: PrintBlock[] = [];

    // 1. Official Exam Paper Header
    list.push({
      id: 'header',
      render: () => (
        <div
          style={{
            borderBottom: '1.5px solid #0f172a',
            paddingBottom: '12px',
            marginBottom: '14px',
            color: '#0f172a',
          }}
        >
          <div
            style={{
              fontSize: '11px',
              fontWeight: 600,
              color: '#334155',
              marginBottom: '6px',
            }}
          >
            cre : Hiếu Nguyễn
          </div>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'flex-start',
              gap: '16px',
            }}
          >
            <div style={{ textAlign: 'center', width: '42%' }}>
              <div style={{ fontSize: '11px', fontWeight: 700, textTransform: 'uppercase' }}>
                ĐỀ KIỂM TRA TỔNG HỢP
              </div>
              {grade !== 'THPTQG' && (
                <div
                  style={{
                    fontSize: '12px',
                    fontWeight: 700,
                    textTransform: 'uppercase',
                    marginTop: '2px',
                  }}
                >
                  {getGradeLabel(grade)}
                </div>
              )}
              <div
                style={{
                  width: '90px',
                  height: '1px',
                  backgroundColor: '#0f172a',
                  margin: '5px auto 0',
                }}
              />
            </div>

            <div style={{ textAlign: 'center', flex: 1 }}>
              <div style={{ fontSize: '12px', fontWeight: 700, textTransform: 'uppercase' }}>
                {examTitle || 'ĐỀ KIỂM TRA CHÍNH THỨC'}
              </div>
              <div style={{ fontSize: '12px', fontWeight: 700, marginTop: '3px' }}>
                MÔN: {subject.toUpperCase()}
              </div>
              <div style={{ fontSize: '11px', fontStyle: 'italic', marginTop: '2px', color: '#334155' }}>
                Thời gian làm bài: {formatDurationLabel(durationMinutes)} · Tổng số câu: {sortedQuestions.length} câu
                {sourceCode ? ` · Mã đề: ${sourceCode}` : ''}
              </div>
            </div>
          </div>

          {!includeAnswers && (
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                gap: '16px',
                marginTop: '12px',
                paddingTop: '8px',
                borderTop: '1px dashed #cbd5e1',
                fontSize: '12px',
                color: '#1e293b',
              }}
            >
              <span>Họ và tên thí sinh: ........................................................................</span>
              <span>Số báo danh: ........................</span>
            </div>
          )}

          {includeAnswers && (
            <div
              style={{
                marginTop: '10px',
                padding: '6px 10px',
                backgroundColor: '#eff6ff',
                border: '1px solid #bfdbfe',
                borderRadius: '6px',
                fontSize: '11.5px',
                fontWeight: 600,
                color: '#1e40af',
                textAlign: 'center',
              }}
            >
              BẢN GIẢNG VIÊN — KÈM ĐÁP ÁN &amp; LỜI GIẢI CHI TIẾT
            </div>
          )}
        </div>
      ),
    });

    const pushQuestionBlock = (q: ExamQuestion) => {
      list.push({
        id: `q_${q.id}`,
        render: () => {
          const hasOptionImages = q.type === 'mcq' && q.options.some((opt) => Boolean(opt.imageUrl));
          const useSingleColumnOptions =
            q.type === 'mcq' &&
            !hasOptionImages &&
            q.options.some((opt) => (opt.text || '').length > 42 || opt.text.includes('\\frac') || opt.text.includes('$$'));

          return (
            <div
              style={{
                marginBottom: '12px',
                fontSize: '13px',
                lineHeight: 1.52,
                color: '#0f172a',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: '6px' }}>
                <span style={{ fontWeight: 700, whiteSpace: 'nowrap', flexShrink: 0 }}>
                  {effectiveFormat === 'full_essay' && (q.type === 'essay' || q.part === 'TL')
                    ? `Bài ${q.order}`
                    : `Câu ${q.order}`}
                  {(q.type === 'essay' || q.part === 'TL') ? ` (${q.points}đ)` : ''}.
                </span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <MathText text={q.stem} />
                </div>
              </div>

              {getQuestionImages(q).length > 0 && (
                <div style={{ marginTop: '8px', marginBottom: '6px', textAlign: 'center', display: 'flex', flexDirection: 'column', gap: '6px', alignItems: 'center' }}>
                  {getQuestionImages(q).map((imgSrc, imgIdx) => (
                    <img
                      key={`${q.id}_pdfq_${imgIdx}`}
                      src={imgSrc}
                      alt={`Hình minh họa Câu ${q.order} (${imgIdx + 1})`}
                      style={{
                        maxHeight: '210px',
                        maxWidth: '100%',
                        objectFit: 'contain',
                        margin: '0 auto',
                        display: 'inline-block',
                      }}
                    />
                  ))}
                </div>
              )}

              {q.type === 'mcq' && (
                <div
                  style={{
                    marginTop: '6px',
                    paddingLeft: '14px',
                    display: 'grid',
                    gridTemplateColumns: useSingleColumnOptions ? '1fr' : '1fr 1fr',
                    columnGap: '16px',
                    rowGap: hasOptionImages ? '10px' : '4px',
                  }}
                >
                  {q.options.map((opt) => {
                    const isCorrect = includeAnswers && q.correctOption === opt.key;
                    return (
                      <div
                        key={opt.key}
                        style={{
                          display: 'flex',
                          alignItems: 'flex-start',
                          gap: '5px',
                          color: isCorrect ? '#1d4ed8' : '#0f172a',
                          fontWeight: isCorrect ? 700 : 400,
                        }}
                      >
                        <span
                          style={{
                            flexShrink: 0,
                            textDecoration: isCorrect ? 'underline' : 'none',
                          }}
                        >
                          {opt.key}.
                        </span>
                        <span style={{ flex: 1, minWidth: 0 }}>
                          {opt.text && <MathText text={opt.text} />}
                          {opt.imageUrl && (
                            <img
                              src={opt.imageUrl}
                              alt={`Đáp án ${opt.key}`}
                              style={{
                                display: 'block',
                                maxHeight: '115px',
                                maxWidth: '100%',
                                objectFit: 'contain',
                                marginTop: opt.text ? '4px' : '0',
                                borderRadius: '4px',
                              }}
                            />
                          )}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}

              {q.type === 'true_false' && (
                <div
                  style={{
                    marginTop: '6px',
                    paddingLeft: '14px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '4px',
                  }}
                >
                  {q.statements.map((st) => (
                    <div
                      key={st.id}
                      style={{
                        display: 'flex',
                        alignItems: 'flex-start',
                        justifyContent: 'space-between',
                        gap: '10px',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'flex-start', gap: '5px', flex: 1 }}>
                        <span style={{ fontWeight: 600, flexShrink: 0 }}>{st.id})</span>
                        <span>
                          <MathText text={st.text} />
                        </span>
                      </div>
                      <span
                        style={{
                          flexShrink: 0,
                          fontSize: '11.5px',
                          fontFamily: 'var(--font-mono)',
                          color: includeAnswers
                            ? st.isTrue
                              ? '#15803d'
                              : '#b91c1c'
                            : '#64748b',
                          fontWeight: includeAnswers ? 700 : 400,
                        }}
                      >
                        {includeAnswers ? (st.isTrue ? '[Đúng]' : '[Sai]') : '[ Đ / S ]'}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {q.type === 'short_answer' && (
                <div
                  style={{
                    marginTop: '7px',
                    paddingLeft: '14px',
                    fontSize: '12px',
                    color: '#334155',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                  }}
                >
                  {includeAnswers ? (
                    <span style={{ fontWeight: 700, color: '#1d4ed8' }}>
                      Đáp án: {q.shortAnswer || '—'}
                    </span>
                  ) : (
                    <>
                      <span>Trả lời:</span>
                      <span
                        style={{
                          display: 'inline-block',
                          width: '120px',
                          borderBottom: '1px dotted #64748b',
                          height: '14px',
                        }}
                      />
                    </>
                  )}
                </div>
              )}

              {(q.type === 'essay' || q.part === 'TL') && (
                <div style={{ marginTop: '8px', paddingLeft: '14px' }}>
                  {includeAnswers ? (
                    <div style={{ fontSize: '11.5px', fontWeight: 600, color: '#1d4ed8' }}>
                      Hướng dẫn chấm ({q.points} điểm): Xem mục Hướng dẫn giải chi tiết bên dưới.
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginTop: '6px' }}>
                      {[0, 1, 2, 3].map((line) => (
                        <div
                          key={line}
                          style={{
                            borderBottom: '1px dotted #cbd5e1',
                            height: '12px',
                            width: '100%',
                          }}
                        />
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        },
      });
    };

    if (part1Questions.length > 0) {
      list.push({
        id: 'part_I',
        keepWithNext: true,
        render: () => (
          <div
            style={{
              marginTop: '6px',
              marginBottom: '8px',
              fontSize: '13px',
              fontWeight: 700,
              color: '#0f172a',
            }}
          >
            PHẦN I. Câu trắc nghiệm nhiều phương án lựa chọn.{' '}
            <span style={{ fontWeight: 400, fontStyle: 'italic' }}>
              Thí sinh trả lời từ câu {part1Questions[0].order} đến câu{' '}
              {part1Questions[part1Questions.length - 1].order}. Mỗi câu hỏi thí sinh chỉ chọn một phương án.
            </span>
          </div>
        ),
      });
      part1Questions.forEach(pushQuestionBlock);
    }

    if (part2Questions.length > 0) {
      list.push({
        id: 'part_II',
        keepWithNext: true,
        render: () => (
          <div
            style={{
              marginTop: '10px',
              marginBottom: '8px',
              fontSize: '13px',
              fontWeight: 700,
              color: '#0f172a',
            }}
          >
            PHẦN II. Câu trắc nghiệm đúng sai.{' '}
            <span style={{ fontWeight: 400, fontStyle: 'italic' }}>
              Thí sinh trả lời từ câu {part2Questions[0].order} đến câu{' '}
              {part2Questions[part2Questions.length - 1].order}. Trong mỗi ý a), b), c), d) ở mỗi câu, thí sinh chọn đúng hoặc sai.
            </span>
          </div>
        ),
      });
      part2Questions.forEach(pushQuestionBlock);
    }

    if (part3Questions.length > 0) {
      list.push({
        id: 'part_III',
        keepWithNext: true,
        render: () => (
          <div
            style={{
              marginTop: '10px',
              marginBottom: '8px',
              fontSize: '13px',
              fontWeight: 700,
              color: '#0f172a',
            }}
          >
            PHẦN III. Câu trắc nghiệm trả lời ngắn.{' '}
            <span style={{ fontWeight: 400, fontStyle: 'italic' }}>
              Thí sinh trả lời từ câu {part3Questions[0].order} đến câu{' '}
              {part3Questions[part3Questions.length - 1].order}.
            </span>
          </div>
        ),
      });
      part3Questions.forEach(pushQuestionBlock);
    }

    if (essayQuestions.length > 0) {
      const totalEssayPoints = Number(
        essayQuestions.reduce((acc, q) => acc + (q.points || 1), 0).toFixed(2),
      );
      list.push({
        id: 'part_TL',
        keepWithNext: true,
        render: () => (
          <div
            style={{
              marginTop: '10px',
              marginBottom: '8px',
              fontSize: '13px',
              fontWeight: 700,
              color: '#0f172a',
            }}
          >
            {effectiveFormat === 'full_essay' ? 'PHẦN TỰ LUẬN' : 'PHẦN TỰ LUẬN'}.{' '}
            <span style={{ fontWeight: 400, fontStyle: 'italic' }}>
              Thí sinh trình bày lời giải chi tiết ({essayQuestions.length} câu · Tổng{' '}
              {totalEssayPoints} điểm).
            </span>
          </div>
        ),
      });
      essayQuestions.forEach(pushQuestionBlock);
    }

    // End of exam line
    list.push({
      id: 'exam_end',
      render: () => (
        <div
          style={{
            marginTop: '12px',
            marginBottom: '10px',
            textAlign: 'center',
            fontSize: '12px',
            fontWeight: 700,
            color: '#334155',
            letterSpacing: '0.04em',
          }}
        >
          ---------- HẾT ----------
        </div>
      ),
    });

    // Optional Instructor Answer Summary & LaTeX Explanations
    if (includeAnswers) {
      list.push({
        id: 'answer_summary_table',
        render: () => (
          <div
            style={{
              marginTop: '14px',
              paddingTop: '12px',
              borderTop: '1.5px solid #0f172a',
              color: '#0f172a',
            }}
          >
            <div
              style={{
                fontSize: '13.5px',
                fontWeight: 700,
                textAlign: 'center',
                marginBottom: '10px',
                textTransform: 'uppercase',
              }}
            >
              BẢNG ĐÁP ÁN TỔNG HỢP
            </div>

            {part1Questions.length > 0 && (
              <div style={{ marginBottom: '10px' }}>
                <div style={{ fontSize: '12px', fontWeight: 700, marginBottom: '4px' }}>
                  Phần I (Trắc nghiệm ABCD):
                </div>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(6, minmax(0, 1fr))',
                    gap: '4px',
                    fontSize: '11.5px',
                  }}
                >
                  {part1Questions.map((q) => (
                    <div
                      key={q.id}
                      style={{
                        border: '1px solid #cbd5e1',
                        padding: '3px 6px',
                        borderRadius: '4px',
                        display: 'flex',
                        justifyContent: 'space-between',
                      }}
                    >
                      <span style={{ fontWeight: 600 }}>C{q.order}:</span>
                      <span style={{ fontWeight: 700, color: '#1d4ed8' }}>
                        {q.correctOption || '—'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {part2Questions.length > 0 && (
              <div style={{ marginBottom: '10px' }}>
                <div style={{ fontSize: '12px', fontWeight: 700, marginBottom: '4px' }}>
                  Phần II (Đúng / Sai):
                </div>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                    gap: '4px',
                    fontSize: '11.5px',
                  }}
                >
                  {part2Questions.map((q) => (
                    <div
                      key={q.id}
                      style={{
                        border: '1px solid #cbd5e1',
                        padding: '4px 8px',
                        borderRadius: '4px',
                        display: 'flex',
                        justifyContent: 'space-between',
                      }}
                    >
                      <span style={{ fontWeight: 600 }}>Câu {q.order}:</span>
                      <span style={{ fontWeight: 700, color: '#1d4ed8' }}>
                        {q.statements.map((s) => `${s.id})${s.isTrue ? 'Đ' : 'S'}`).join(' · ')}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {part3Questions.length > 0 && (
              <div style={{ marginBottom: '6px' }}>
                <div style={{ fontSize: '12px', fontWeight: 700, marginBottom: '4px' }}>
                  Phần III (Trả lời ngắn):
                </div>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
                    gap: '4px',
                    fontSize: '11.5px',
                  }}
                >
                  {part3Questions.map((q) => (
                    <div
                      key={q.id}
                      style={{
                        border: '1px solid #cbd5e1',
                        padding: '4px 6px',
                        borderRadius: '4px',
                        display: 'flex',
                        justifyContent: 'space-between',
                      }}
                    >
                      <span style={{ fontWeight: 600 }}>Câu {q.order}:</span>
                      <span style={{ fontWeight: 700, color: '#1d4ed8' }}>
                        {q.shortAnswer || '—'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {essayQuestions.length > 0 && (
              <div style={{ marginTop: '6px' }}>
                <div style={{ fontSize: '12px', fontWeight: 700, marginBottom: '4px' }}>
                  Phần Tự luận (Thang điểm):
                </div>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
                    gap: '4px',
                    fontSize: '11.5px',
                  }}
                >
                  {essayQuestions.map((q) => (
                    <div
                      key={q.id}
                      style={{
                        border: '1px solid #cbd5e1',
                        padding: '4px 6px',
                        borderRadius: '4px',
                        display: 'flex',
                        justifyContent: 'space-between',
                      }}
                    >
                      <span style={{ fontWeight: 600 }}>Câu {q.order}:</span>
                      <span style={{ fontWeight: 700, color: '#1d4ed8' }}>
                        {q.points} điểm
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        ),
      });

      const explainedQuestions = sortedQuestions.filter((q) =>
        Boolean(q.explanation?.trim() || getExplanationImages(q).length > 0),
      );
      if (explainedQuestions.length > 0) {
        list.push({
          id: 'explanations_title',
          keepWithNext: true,
          render: () => (
            <div
              style={{
                marginTop: '14px',
                marginBottom: '8px',
                fontSize: '13.5px',
                fontWeight: 700,
                textTransform: 'uppercase',
                color: '#0f172a',
              }}
            >
              HƯỚNG DẪN GIẢI CHI TIẾT
            </div>
          ),
        });

        explainedQuestions.forEach((q) => {
          list.push({
            id: `exp_${q.id}`,
            render: () => (
              <div
                style={{
                  marginBottom: '10px',
                  padding: '8px 10px',
                  borderRadius: '6px',
                  backgroundColor: '#f8fafc',
                  border: '1px solid #e2e8f0',
                  fontSize: '12.5px',
                  lineHeight: 1.5,
                  color: '#0f172a',
                }}
              >
                <div style={{ fontWeight: 700, color: '#1e3a8a', marginBottom: '3px' }}>
                  Lời giải Câu {q.order}:
                </div>
                {q.explanation?.trim() && <MathText text={q.explanation} />}
                {getExplanationImages(q).length > 0 && (
                  <div style={{ marginTop: q.explanation?.trim() ? '6px' : '2px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    {getExplanationImages(q).map((imgSrc, imgIdx) => (
                      <img
                        key={`${q.id}_pdfexp_${imgIdx}`}
                        src={imgSrc}
                        alt={`Ảnh lời giải Câu ${q.order} (${imgIdx + 1})`}
                        style={{
                          maxHeight: '220px',
                          maxWidth: '100%',
                          objectFit: 'contain',
                          borderRadius: '4px',
                          border: '1px solid #cbd5e1',
                          backgroundColor: '#ffffff',
                        }}
                      />
                    ))}
                  </div>
                )}
              </div>
            ),
          });
        });
      }
    }

    return list;
  }, [
    examTitle,
    subject,
    grade,
    effectiveFormat,
    sourceCode,
    durationMinutes,
    sortedQuestions,
    part1Questions,
    part2Questions,
    part3Questions,
    essayQuestions,
    includeAnswers,
  ]);

  const blockMap = useMemo(() => {
    const map = new Map<string, PrintBlock>();
    blocks.forEach((b) => map.set(b.id, b));
    return map;
  }, [blocks]);

  // Measure actual rendered block heights (including KaTeX & images) and pack into A4 pages cleanly
  const computePagination = useCallback(async () => {
    const container = measureContainerRef.current;
    if (!container) return;

    if (document.fonts && document.fonts.ready) {
      await document.fonts.ready.catch(() => undefined);
    }

    const imgs = Array.from(container.querySelectorAll('img'));
    await Promise.all(
      imgs.map((img) => {
        if (img.complete) return Promise.resolve();
        return new Promise<void>((resolve) => {
          const done = () => resolve();
          img.addEventListener('load', done, { once: true });
          img.addEventListener('error', done, { once: true });
          window.setTimeout(done, 1500);
        });
      }),
    );

    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

    const heights = new Map<string, number>();
    blocks.forEach((b) => {
      const el = container.querySelector<HTMLElement>(`[data-print-block-id="${b.id}"]`);
      if (el) {
        const rect = el.getBoundingClientRect();
        heights.set(b.id, Math.ceil(rect.height));
      } else {
        heights.set(b.id, 40);
      }
    });

    const pages: string[][] = [];
    let currentPage: string[] = [];
    let currentHeight = 0;

    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i];
      const h = heights.get(b.id) ?? 40;
      const nextBlock = blocks[i + 1];
      const nextH = nextBlock ? heights.get(nextBlock.id) ?? 40 : 0;

      // Avoid stranding a section header (keepWithNext) alone at the bottom of a page
      const neededWithNext = b.keepWithNext && nextBlock ? h + nextH : h;

      if (currentPage.length > 0 && currentHeight + neededWithNext > MAX_BODY_HEIGHT_PX) {
        pages.push(currentPage);
        currentPage = [b.id];
        currentHeight = h;
      } else {
        currentPage.push(b.id);
        currentHeight += h;
      }
    }

    if (currentPage.length > 0) {
      pages.push(currentPage);
    }

    setPageAssignments(pages);
  }, [blocks]);

  useEffect(() => {
    setPageAssignments(null);
    const timer = window.setTimeout(() => {
      computePagination();
    }, 60);
    return () => window.clearTimeout(timer);
  }, [computePagination]);

  const handleDownloadPdf = async () => {
    if (!pageAssignments || pageAssignments.length === 0) return;
    setIsExportingPdf(true);
    setExportError(null);
    setExportProgress(`Đang chuẩn bị ${pageAssignments.length} trang PDF...`);

    try {
      const pdf = new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format: 'a4',
      });

      for (let i = 0; i < pageAssignments.length; i++) {
        const pageEl = pageRefs.current[i];
        if (!pageEl) continue;
        setExportProgress(`Đang xuất trang ${i + 1}/${pageAssignments.length}...`);

        const dataUrl = await toJpeg(pageEl, {
          quality: 0.94,
          pixelRatio: 2,
          backgroundColor: '#ffffff',
          width: A4_WIDTH_PX,
          height: A4_HEIGHT_PX,
        });

        if (i > 0) {
          pdf.addPage('a4', 'portrait');
        }
        pdf.addImage(dataUrl, 'JPEG', 0, 0, 210, 297, undefined, 'FAST');
      }

      const baseSlug = slugifyFileName(examTitle);
      const fileName = includeAnswers ? `${baseSlug}-dap-an.pdf` : `${baseSlug}.pdf`;
      pdf.save(fileName);
      setExportProgress(null);
    } catch (err) {
      setExportError(
        err instanceof Error
          ? `Không thể tự động đóng gói file PDF (${err.message}). Hãy thử nút "In trực tiếp / Lưu PDF" bên cạnh.`
          : 'Không thể đóng gói file PDF. Hãy thử nút "In trực tiếp / Lưu PDF" bên cạnh.',
      );
      setExportProgress(null);
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handleNativePrint = () => {
    window.print();
  };

  const content = (
    <div
      className="print-exam-portal fixed inset-0 z-50 bg-slate-900/75 flex flex-col overflow-hidden"
      onClick={onClose}
    >
      {/* Offscreen Measurement Container */}
      <div
        ref={measureContainerRef}
        aria-hidden="true"
        className="print-exam-no-print"
        style={{
          position: 'fixed',
          left: '-99999px',
          top: 0,
          width: `${CONTENT_WIDTH_PX}px`,
          visibility: 'hidden',
          pointerEvents: 'none',
          backgroundColor: '#ffffff',
          color: '#0f172a',
        }}
      >
        {blocks.map((b) => (
          <div key={b.id} data-print-block-id={b.id} style={{ overflow: 'hidden' }}>
            {b.render()}
          </div>
        ))}
      </div>

      {/* Modal Control Bar */}
      <div
        className="print-exam-no-print bg-white border-b border-slate-200 px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3 shrink-0"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
            <FileText className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm sm:text-base font-display font-bold text-slate-900 truncate">
              Tổng hợp PDF &amp; Bản in đề thi ({sortedQuestions.length} câu)
            </h3>
            <p className="text-xs text-slate-500 truncate">
              {pageAssignments
                ? `Đã dàn trang tự động thành ${pageAssignments.length} trang A4 · Giữ nguyên công thức Toán & hình vẽ`
                : 'Đang đo kích thước câu hỏi & dàn trang A4...'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {allowIncludeAnswers && (
            <button
              type="button"
              onClick={() => setIncludeAnswers((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-semibold transition-colors ${
                includeAnswers
                  ? 'border-blue-600 bg-blue-50 text-blue-800'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
              title="Bật để in kèm đáp án & lời giải chi tiết dành cho giảng viên"
            >
              {includeAnswers ? (
                <CheckSquare className="w-4 h-4 text-blue-700" />
              ) : (
                <Square className="w-4 h-4 text-slate-400" />
              )}
              <span>Kèm đáp án &amp; lời giải (GV)</span>
            </button>
          )}

          <button
            type="button"
            disabled={!pageAssignments || isExportingPdf}
            onClick={handleDownloadPdf}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-700 text-white text-xs sm:text-sm font-semibold hover:bg-blue-800 disabled:opacity-50 transition-colors"
          >
            {isExportingPdf ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Download className="w-4 h-4" />
            )}
            <span>{exportProgress || 'Tải file PDF (.pdf)'}</span>
          </button>

          <button
            type="button"
            disabled={!pageAssignments}
            onClick={handleNativePrint}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-slate-800 text-xs sm:text-sm font-semibold hover:bg-slate-50 disabled:opacity-50 transition-colors"
            title="Mở hộp thoại in của trình duyệt (hoặc chọn Save as PDF)"
          >
            <Printer className="w-4 h-4" />
            <span>In trực tiếp</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100"
            title="Đóng"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {exportError && (
        <div
          className="print-exam-no-print bg-amber-50 border-b border-amber-200 px-6 py-2.5 text-xs text-amber-900"
          onClick={(e) => e.stopPropagation()}
        >
          {exportError}
        </div>
      )}

      {/* A4 Paginated Sheet Viewport */}
      <div
        className="flex-1 overflow-auto p-4 sm:p-8 flex flex-col items-center gap-6"
        onClick={(e) => e.stopPropagation()}
      >
        {!pageAssignments ? (
          <div className="bg-white rounded-xl px-8 py-12 text-center text-sm text-slate-600 flex items-center gap-2.5 shadow">
            <Loader2 className="w-5 h-5 animate-spin text-blue-700" />
            <span>Đang tổng hợp công thức Toán và dàn trang A4...</span>
          </div>
        ) : (
          pageAssignments.map((blockIds, pageIndex) => (
            <div
              key={pageIndex}
              ref={(el) => {
                pageRefs.current[pageIndex] = el;
              }}
              className="print-a4-page bg-white shadow-xl border border-slate-200 relative shrink-0"
              style={{
                width: `${A4_WIDTH_PX}px`,
                height: `${A4_HEIGHT_PX}px`,
                padding: '42px 44px 44px 44px',
                backgroundColor: '#ffffff',
                color: '#0f172a',
                boxSizing: 'border-box',
                overflow: 'hidden',
              }}
            >
              <div>
                {blockIds.map((id) => {
                  const block = blockMap.get(id);
                  if (!block) return null;
                  return <div key={id}>{block.render()}</div>;
                })}
              </div>

              <div
                style={{
                  position: 'absolute',
                  bottom: '18px',
                  left: '44px',
                  right: '44px',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  borderTop: '1px solid #e2e8f0',
                  paddingTop: '6px',
                  fontSize: '10.5px',
                  color: '#64748b',
                }}
              >
                <span style={{ maxWidth: '72%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {examTitle}
                </span>
                <span style={{ fontWeight: 600 }}>
                  Trang {pageIndex + 1} / {pageAssignments.length}
                </span>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );

  if (typeof document === 'undefined') return null;
  return createPortal(content, document.body);
};
