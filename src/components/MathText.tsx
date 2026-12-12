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

export const MathText: React.FC<MathTextProps> = ({ text, className = '' }) => {
  if (!text) return null;

  const normalized = normalizeMathDelimiters(text);
  // Split by $$...$$ (block) or $...$ (inline, including multiline cases/aligned blocks)
  const segments = normalized.split(/(\$\$[\s\S]+?\$\$|\$(?:\\.|[^$])+?\$)/g);

  return (
    <span className={className}>
      {segments.map((segment, index) => {
        if (segment.startsWith('$$') && segment.endsWith('$$') && segment.length > 4) {
          const formula = segment.slice(2, -2).trim();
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
            return <span key={index}>{segment}</span>;
          }
        }
        if (segment.startsWith('$') && segment.endsWith('$') && segment.length > 2) {
          const formula = segment.slice(1, -1).trim();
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
            return <span key={index}>{segment}</span>;
          }
        }
        return (
          <React.Fragment key={index}>
            {segment.split('\n').map((line, lineIdx, arr) => (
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
