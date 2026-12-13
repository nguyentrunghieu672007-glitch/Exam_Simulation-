import katex from 'katex';
import React from 'react';

interface MathTextProps {
  text: string;
  className?: string;
}

const KATEX_MACROS: Record<string, string> = {
  '\\tg': '\\tan',
  '\\cotg': '\\cot',
  '\\arctg': '\\arctan',
  '\\arccotg': '\\operatorname{arccot}',
  '\\R': '\\mathbb{R}',
  '\\N': '\\mathbb{N}',
  '\\Z': '\\mathbb{Z}',
  '\\Q': '\\mathbb{Q}',
  '\\C': '\\mathbb{C}',
  '\\vect': '\\overrightarrow{#1}',
  '\\heva': '\\left\\{\\begin{aligned}#1\\end{aligned}\\right.',
  '\\hoac': '\\left[\\begin{aligned}#1\\end{aligned}\\right.',
};

function normalizeMathDelimiters(raw: string): string {
  return raw
    .replace(/\\\[([\s\S]*?)\\\]/g, (_m, inner) => `$$${inner}$$`)
    .replace(/\\\(([\s\S]*?)\\\)/g, (_m, inner) => `$${inner}$`)
    .replace(/\\begin\{align\*?\}([\s\S]*?)\\end\{align\*?\}/g, (_m, inner) => {
      return `$$\\begin{aligned}${inner}\\end{aligned}$$`;
    })
    .replace(/\\begin\{eqnarray\*?\}([\s\S]*?)\\end\{eqnarray\*?\}/g, (_m, inner) => {
      return `$$\\begin{aligned}${inner}\\end{aligned}$$`;
    });
}

interface MathSegment {
  kind: 'text' | 'inline' | 'block';
  content: string;
}

function tokenizeMathSegments(input: string): MathSegment[] {
  const result: MathSegment[] = [];
  let textBuf = '';
  let i = 0;

  const flushText = () => {
    if (textBuf) {
      result.push({ kind: 'text', content: textBuf.replace(/\\\$/g, '$') });
      textBuf = '';
    }
  };

  while (i < input.length) {
    if (input[i] === '\\' && i + 1 < input.length && input[i + 1] === '$') {
      textBuf += '\\$';
      i += 2;
      continue;
    }

    if (input[i] === '$' && input[i + 1] === '$') {
      const closeIdx = input.indexOf('$$', i + 2);
      if (closeIdx !== -1) {
        flushText();
        result.push({ kind: 'block', content: input.slice(i + 2, closeIdx) });
        i = closeIdx + 2;
        continue;
      }
    }

    if (input[i] === '$') {
      let j = i + 1;
      let foundClose = -1;
      while (j < input.length) {
        if (input[j] === '\\' && j + 1 < input.length) {
          j += 2;
          continue;
        }
        if (input[j] === '$') {
          foundClose = j;
          break;
        }
        j++;
      }
      if (foundClose !== -1 && foundClose > i + 1) {
        flushText();
        result.push({ kind: 'inline', content: input.slice(i + 1, foundClose) });
        i = foundClose + 1;
        continue;
      }
    }

    textBuf += input[i];
    i++;
  }

  flushText();
  return result;
}

export const MathText: React.FC<MathTextProps> = ({ text, className = '' }) => {
  if (!text) return null;

  const normalized = normalizeMathDelimiters(text);
  const segments = tokenizeMathSegments(normalized);

  return (
    <span className={className}>
      {segments.map((segment, index) => {
        if (segment.kind === 'block') {
          const formula = segment.content.trim();
          try {
            const html = katex.renderToString(formula, {
              displayMode: true,
              throwOnError: false,
              macros: KATEX_MACROS,
            });
            return (
              <span
                key={index}
                className="block my-2 overflow-x-auto"
                dangerouslySetInnerHTML={{ __html: html }}
              />
            );
          } catch {
            return <span key={index}>{`$$${segment.content}$$`}</span>;
          }
        }
        if (segment.kind === 'inline') {
          const formula = segment.content.trim();
          try {
            const html = katex.renderToString(formula, {
              displayMode: false,
              throwOnError: false,
              macros: KATEX_MACROS,
            });
            return (
              <span
                key={index}
                className="inline-block align-middle mx-0.5"
                dangerouslySetInnerHTML={{ __html: html }}
              />
            );
          } catch {
            return <span key={index}>{`$${segment.content}$`}</span>;
          }
        }
        return (
          <React.Fragment key={index}>
            {segment.content.split('\n').map((line, lineIdx, arr) => (
              <React.Fragment key={lineIdx}>
                {line}
                {lineIdx < arr.length - 1 && <br />}
              </React.Fragment>
            ))}
          </React.Fragment>
        );
      })}
    </span>
  );
};
