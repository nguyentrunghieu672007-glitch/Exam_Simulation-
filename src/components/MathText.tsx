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

function readBalancedBraceGroup(
  src: string,
  startIdx: number,
): { content: string; endIdx: number } | null {
  if (src[startIdx] !== '{') return null;
  let depth = 0;
  let i = startIdx;
  while (i < src.length) {
    if (src[i] === '\\' && i + 1 < src.length) {
      i += 2;
      continue;
    }
    if (src[i] === '{') depth++;
    else if (src[i] === '}') {
      depth--;
      if (depth === 0) {
        return { content: src.slice(startIdx + 1, i), endIdx: i + 1 };
      }
    }
    i++;
  }
  return null;
}

const FORMAT_COMMANDS = ['textbf', 'textit', 'emph', 'underline'] as const;
type FormatCommand = (typeof FORMAT_COMMANDS)[number];

function matchFormatCommand(
  src: string,
  index: number,
): { cmd: FormatCommand; content: string; endIdx: number } | null {
  if (src[index] !== '\\') return null;
  for (const cmd of FORMAT_COMMANDS) {
    const afterCmdIdx = index + 1 + cmd.length;
    if (!src.startsWith(cmd, index + 1)) continue;
    const nextChar = src[afterCmdIdx];
    if (nextChar && /[a-zA-Z]/.test(nextChar)) continue;

    let cursor = afterCmdIdx;
    while (cursor < src.length && (src[cursor] === ' ' || src[cursor] === '\t')) {
      cursor++;
    }
    const group = readBalancedBraceGroup(src, cursor);
    if (group) {
      return { cmd, content: group.content, endIdx: group.endIdx };
    }
  }
  return null;
}

function blankWidthClassFromCount(count: number): string {
  if (count <= 4) return 'w-10';
  if (count <= 6) return 'w-14';
  if (count <= 9) return 'w-20';
  if (count <= 13) return 'w-28';
  return 'w-36';
}

function blankWidthClassFromLength(rawLen?: string): string {
  if (!rawLen) return 'w-20';
  const m = rawLen.trim().match(/^([\d.]+)\s*(cm|mm|em|ex|pt|in)$/i);
  if (!m) return 'w-20';
  const val = parseFloat(m[1]);
  const unit = m[2].toLowerCase();
  let cm = 1.8;
  if (unit === 'cm') cm = val;
  else if (unit === 'mm') cm = val * 0.1;
  else if (unit === 'in') cm = val * 2.54;
  else if (unit === 'em') cm = val * 0.42;
  else if (unit === 'ex') cm = val * 0.22;
  else if (unit === 'pt') cm = val * 0.035;
  return blankWidthClassFromCount(Math.round(cm * 4));
}

function renderBlankSpan(
  key: string,
  widthClass: string,
  dotted = false,
): React.ReactNode {
  return (
    <span
      key={key}
      className={`inline-block ${widthClass} border-b-[1.5px] ${
        dotted ? 'border-dotted' : 'border-solid'
      } border-current align-baseline mx-1 leading-none`}
      aria-label="chỗ trống"
    >
      {'\u00A0'}
    </span>
  );
}

function renderPlainTextWithBreaks(text: string, keyPrefix: string): React.ReactNode {
  const parts = text.split(/(_{3,}|\n)/);
  if (parts.length === 1) return text;
  return (
    <React.Fragment key={keyPrefix}>
      {parts.map((part, idx) => {
        if (!part) return null;
        if (part === '\n') return <br key={`${keyPrefix}-br-${idx}`} />;
        if (/^_{3,}$/.test(part)) {
          return renderBlankSpan(
            `${keyPrefix}-blk-${idx}`,
            blankWidthClassFromCount(part.length),
          );
        }
        return <React.Fragment key={`${keyPrefix}-p-${idx}`}>{part}</React.Fragment>;
      })}
    </React.Fragment>
  );
}

function matchBlankCommand(
  src: string,
  index: number,
): { node: (key: string) => React.ReactNode; endIdx: number } | null {
  const slice = src.slice(index);

  const ruleMatch = slice.match(/^\\rule(?:\[[^\]]*\])?\{([^}]*)\}\{[^}]*\}/);
  if (ruleMatch) {
    const widthClass = blankWidthClassFromLength(ruleMatch[1]);
    return {
      node: (key) => renderBlankSpan(key, widthClass),
      endIdx: index + ruleMatch[0].length,
    };
  }

  const hruleMatch = slice.match(/^\\hrulefill(?![a-zA-Z])/);
  if (hruleMatch) {
    return {
      node: (key) => renderBlankSpan(key, 'w-20'),
      endIdx: index + hruleMatch[0].length,
    };
  }

  const dotMatch = slice.match(/^\\dotfill(?![a-zA-Z])/);
  if (dotMatch) {
    return {
      node: (key) => renderBlankSpan(key, 'w-20', true),
      endIdx: index + dotMatch[0].length,
    };
  }

  return null;
}

function renderFormattedNodes(input: string, keyPrefix: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  let textBuf = '';
  let i = 0;
  let tokenIdx = 0;

  const flushText = () => {
    if (textBuf) {
      const cleaned = textBuf.replace(/\\\$/g, '$');
      nodes.push(renderPlainTextWithBreaks(cleaned, `${keyPrefix}-t${tokenIdx++}`));
      textBuf = '';
    }
  };

  while (i < input.length) {
    // Escaped dollar sign
    if (input[i] === '\\' && input[i + 1] === '$') {
      textBuf += '\\$';
      i += 2;
      continue;
    }

    // Escaped LaTeX underscore \_ -> _ (so \_\_\_\_\_\_\_ merges into a continuous blank)
    if (input[i] === '\\' && input[i + 1] === '_') {
      textBuf += '_';
      i += 2;
      continue;
    }

    // LaTeX fill-in-the-blank commands: \rule{...}{...}, \hrulefill, \dotfill
    if (input[i] === '\\') {
      const blankCmd = matchBlankCommand(input, i);
      if (blankCmd) {
        flushText();
        const nodeKey = `${keyPrefix}-blk${tokenIdx++}`;
        nodes.push(blankCmd.node(nodeKey));
        i = blankCmd.endIdx;
        continue;
      }

      // Inline LaTeX text formatting: \textbf{...}, \textit{...}, \emph{...}, \underline{...}
      const fmt = matchFormatCommand(input, i);
      if (fmt) {
        flushText();
        const nodeKey = `${keyPrefix}-${fmt.cmd}${tokenIdx++}`;
        if (
          fmt.cmd === 'underline' &&
          /^(?:\s|~|\\quad|\\qquad|\\hspace\*?\{[^}]*\})*$/.test(fmt.content)
        ) {
          const hspaceMatch = fmt.content.match(/\\hspace\*?\{([^}]*)\}/);
          nodes.push(
            renderBlankSpan(nodeKey, blankWidthClassFromLength(hspaceMatch?.[1])),
          );
          i = fmt.endIdx;
          continue;
        }
        const children = renderFormattedNodes(fmt.content, nodeKey);
        if (fmt.cmd === 'textbf') {
          nodes.push(
            <strong key={nodeKey} className="font-bold">
              {children}
            </strong>,
          );
        } else if (fmt.cmd === 'textit' || fmt.cmd === 'emph') {
          nodes.push(
            <em key={nodeKey} className="italic">
              {children}
            </em>,
          );
        } else {
          nodes.push(
            <span
              key={nodeKey}
              className="underline underline-offset-2 decoration-[1.5px]"
            >
              {children}
            </span>,
          );
        }
        i = fmt.endIdx;
        continue;
      }
    }

    // Block math $$...$$
    if (input[i] === '$' && input[i + 1] === '$') {
      const closeIdx = input.indexOf('$$', i + 2);
      if (closeIdx !== -1) {
        flushText();
        const rawFormula = input.slice(i + 2, closeIdx);
        const formula = rawFormula.trim();
        const nodeKey = `${keyPrefix}-b${tokenIdx++}`;
        try {
          const html = katex.renderToString(formula, {
            displayMode: true,
            throwOnError: false,
            macros: KATEX_MACROS,
          });
          nodes.push(
            <span
              key={nodeKey}
              className="block my-2 overflow-x-auto"
              dangerouslySetInnerHTML={{ __html: html }}
            />,
          );
        } catch {
          nodes.push(<span key={nodeKey}>{`$$${rawFormula}$$`}</span>);
        }
        i = closeIdx + 2;
        continue;
      }
    }

    // Inline math $...$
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
        const rawFormula = input.slice(i + 1, foundClose);
        const formula = rawFormula.trim();
        const nodeKey = `${keyPrefix}-m${tokenIdx++}`;
        try {
          const html = katex.renderToString(formula, {
            displayMode: false,
            throwOnError: false,
            macros: KATEX_MACROS,
          });
          nodes.push(
            <span
              key={nodeKey}
              className="inline-block align-middle mx-0.5"
              dangerouslySetInnerHTML={{ __html: html }}
            />,
          );
        } catch {
          nodes.push(<span key={nodeKey}>{`$${rawFormula}$`}</span>);
        }
        i = foundClose + 1;
        continue;
      }
    }

    textBuf += input[i];
    i++;
  }

  flushText();
  return nodes;
}

export const MathText: React.FC<MathTextProps> = ({ text, className = '' }) => {
  if (!text) return null;

  const normalized = normalizeMathDelimiters(text);
  const rendered = renderFormattedNodes(normalized, 'mt');

  return <span className={className}>{rendered}</span>;
};
