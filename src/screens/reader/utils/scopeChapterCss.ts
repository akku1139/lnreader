/**
 * Chapter CSS comes from the chapter's own document (a plugin's markup, or an
 * EPUB chapter and its stylesheet), written for a standalone page, not for a
 * fragment inside the reader. Appended as is it applies to the whole reader
 * document: `body { font-size: 13px }` beats the reader's text-size setting and
 * rules like `div { ... }` restyle the reader's own controls (issue #2025).
 *
 * `scopeChapterCss()` limits every rule to the chapter container
 * (`#LNReader-chapter`), drops the typography that the reader's settings own
 * (font, line height, alignment and colour on the container itself) and drops
 * absolute `font-size` declarations, which cannot follow the text-size setting
 * - relative sizes like `2em` still scale with it.
 */

/** Declarations the reader's own settings provide, on the chapter container. */
const READER_TYPOGRAPHY = new Set([
  'background',
  'background-color',
  'background-image',
  'color',
  'font',
  'font-family',
  'font-size',
  'line-height',
  'text-align',
]);

/** A font size that ignores the reader's text size setting. */
const ABSOLUTE_FONT_SIZE =
  /^\s*(?:\d*\.?\d+(?:px|pt|pc|mm|cm|in|q)|xx-small|x-small|small|medium|large|x-large|xx-large|xxx-large)\b/i;

/** At-rules whose block holds further style rules. */
const NESTED_AT_RULE =
  /^@(?:media|supports|layer|container|document|scope|starting-style)\b/i;
/** At-rules with no meaning in a chapter fragment. */
const DROPPED_AT_RULE = /^@(?:import|namespace|page|charset)\b/i;

const ROOT_SELECTOR = /^(?:html|body|:root)(?![\w-])/i;
const CHAPTER = '#LNReader-chapter';

/** Splits selector text on top-level commas. */
const splitSelectorList = (selectorText: string) => {
  const selectors: string[] = [];
  let current = '';
  let depth = 0;
  let quote = '';
  for (const char of selectorText) {
    if (quote) {
      current += char;
      if (char === quote) quote = '';
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      current += char;
      continue;
    }
    if (char === '(' || char === '[') depth++;
    if (char === ')' || char === ']') depth = Math.max(0, depth - 1);
    if (char === ',' && depth === 0) {
      selectors.push(current);
      current = '';
      continue;
    }
    current += char;
  }
  selectors.push(current);
  return selectors.map(selector => selector.trim()).filter(Boolean);
};

/** Splits one selector into compounds and the combinators between them. */
const splitCompounds = (selector: string) => {
  const compounds: string[] = [];
  const combinators: string[] = [];
  let current = '';
  let depth = 0;
  let quote = '';
  let boundary: string | undefined;

  const flushCompound = () => {
    if (!current.trim()) {
      return;
    }
    if (compounds.length > 0) {
      combinators.push(boundary ?? ' ');
    }
    compounds.push(current.trim());
    current = '';
    boundary = undefined;
  };

  for (const char of selector) {
    if (quote) {
      current += char;
      if (char === quote) quote = '';
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      current += char;
      continue;
    }
    if (char === '(' || char === '[') depth++;
    if (char === ')' || char === ']') depth = Math.max(0, depth - 1);
    if (depth === 0 && (char === '>' || char === '+' || char === '~')) {
      flushCompound();
      boundary = char;
      continue;
    }
    if (depth === 0 && /\s/.test(char)) {
      flushCompound();
      if (compounds.length > 0) {
        boundary = boundary ?? ' ';
      }
      continue;
    }
    current += char;
  }
  flushCompound();
  return { compounds, combinators };
};

type ScopedSelector = { selector: string; targetsChapter: boolean };

/** Points one selector at the chapter container. */
const scopeSelector = (selector: string): ScopedSelector => {
  const { compounds, combinators } = splitCompounds(selector);
  if (compounds.length === 0) {
    return { selector, targetsChapter: false };
  }

  let hasRoot = false;
  const parts: { combinator?: string; compound: string }[] = [];

  for (let index = 0; index < compounds.length; index++) {
    let compound = compounds[index];
    if (ROOT_SELECTOR.test(compound)) {
      hasRoot = true;
      compound = compound.replace(ROOT_SELECTOR, CHAPTER);
    }
    const combinator = index > 0 ? combinators[index - 1] : undefined;
    // `html body p` names one container, not two nested ones.
    if (compound === CHAPTER && parts[parts.length - 1]?.compound === CHAPTER) {
      continue;
    }
    parts.push({ combinator, compound });
  }

  let text = '';
  for (const [index, part] of parts.entries()) {
    if (index > 0) {
      const combinator = part.combinator ?? ' ';
      text += combinator === ' ' ? ' ' : ` ${combinator} `;
    }
    text += part.compound;
  }
  if (!hasRoot && !text.startsWith(CHAPTER)) {
    text = `${CHAPTER} ${text}`;
  }
  return { selector: text, targetsChapter: text === CHAPTER };
};

/** Splits a declaration block into its top-level declarations. */
const splitDeclarations = (block: string) => {
  const declarations: string[] = [];
  let current = '';
  let depth = 0;
  let quote = '';
  for (const char of block) {
    if (quote) {
      current += char;
      if (char === quote) quote = '';
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      current += char;
      continue;
    }
    if (char === '(' || char === '[') depth++;
    if (char === ')' || char === ']') depth = Math.max(0, depth - 1);
    if (char === ';' && depth === 0) {
      declarations.push(current);
      current = '';
      continue;
    }
    current += char;
  }
  declarations.push(current);
  return declarations;
};

const declarationProperty = (declaration: string) => {
  const colon = declaration.indexOf(':');
  if (colon < 0) {
    return undefined;
  }
  return {
    property: declaration.slice(0, colon).trim().toLowerCase(),
    value: declaration
      .slice(colon + 1)
      .replace(/!\s*important\s*$/i, '')
      .trim(),
  };
};

const transformDeclarations = (block: string, targetsChapter: boolean) => {
  const kept = splitDeclarations(block)
    .map(declaration => ({
      declaration: declaration.trim(),
      parsed: declarationProperty(declaration),
    }))
    .filter(({ declaration, parsed }) => {
      if (!declaration) {
        return false;
      }
      if (!parsed) {
        return true;
      }
      if (targetsChapter && READER_TYPOGRAPHY.has(parsed.property)) {
        return false;
      }
      // An absolute size cannot follow the reader's text-size setting.
      if (
        parsed.property === 'font-size' &&
        ABSOLUTE_FONT_SIZE.test(parsed.value)
      ) {
        return false;
      }
      return true;
    })
    .map(({ declaration }) => declaration);
  return kept.length ? `${kept.join('; ')};` : '';
};

const transformRule = (prelude: string, block: string) => {
  const scoped = splitSelectorList(prelude).map(scopeSelector);
  if (scoped.length === 0) {
    return '';
  }
  const targetsChapter = scoped.some(selector => selector.targetsChapter);
  const declarations = transformDeclarations(block, targetsChapter);
  if (!declarations) {
    return '';
  }
  const selectors = scoped.map(selector => selector.selector).join(', ');
  return `${selectors} { ${declarations} }`;
};

/** Comments carry no styling, and a selector list cannot hold one. */
const stripComments = (css: string) => {
  let output = '';
  let index = 0;
  while (index < css.length) {
    const char = css[index];
    if (char === '"' || char === "'") {
      let end = index + 1;
      while (end < css.length) {
        if (css[end] === '\\') {
          end += 2;
          continue;
        }
        if (css[end] === char) {
          end++;
          break;
        }
        end++;
      }
      output += css.slice(index, end);
      index = end;
      continue;
    }
    if (char === '/' && css[index + 1] === '*') {
      const end = css.indexOf('*/', index + 2);
      index = end < 0 ? css.length : end + 2;
      output += ' ';
      continue;
    }
    output += char;
    index++;
  }
  return output;
};

/**
 * Walks the sheet, passing every block either to a nested at-rule transform or
 * to the rule transform. Comments, strings and quoted URLs are copied as is.
 */
const transformCss = (css: string): string => {
  const chunks: string[] = [];
  let index = 0;
  let prelude = '';

  const readString = (start: number) => {
    const quote = css[start];
    let end = start + 1;
    while (end < css.length) {
      if (css[end] === '\\') {
        end += 2;
        continue;
      }
      if (css[end] === quote) {
        return end + 1;
      }
      end++;
    }
    return css.length;
  };

  const readBlock = (start: number) => {
    let depth = 1;
    let at = start;
    while (at < css.length) {
      const char = css[at];
      if (char === '"' || char === "'") {
        at = readString(at);
        continue;
      }
      if (char === '/' && css[at + 1] === '*') {
        const end = css.indexOf('*/', at + 2);
        at = end < 0 ? css.length : end + 2;
        continue;
      }
      if (char === '{') depth++;
      if (char === '}' && --depth === 0) {
        return at;
      }
      at++;
    }
    return css.length;
  };

  while (index < css.length) {
    const char = css[index];
    if (char === '/' && css[index + 1] === '*') {
      const end = css.indexOf('*/', index + 2);
      index = end < 0 ? css.length : end + 2;
      continue;
    }
    if (char === '"' || char === "'") {
      const end = readString(index);
      prelude += css.slice(index, end);
      index = end;
      continue;
    }
    if (char === '{') {
      const blockEnd = readBlock(index + 1);
      const block = css.slice(index + 1, blockEnd);
      const trimmed = prelude.trim();
      if (trimmed.startsWith('@')) {
        if (NESTED_AT_RULE.test(trimmed)) {
          chunks.push(`${trimmed} { ${transformCss(block)} }`);
        } else if (!DROPPED_AT_RULE.test(trimmed)) {
          chunks.push(`${trimmed} {${block}}`);
        }
      } else {
        const rule = transformRule(trimmed, block);
        if (rule) {
          chunks.push(rule);
        }
      }
      prelude = '';
      index = blockEnd + 1;
      continue;
    }
    if (char === ';') {
      const statement = prelude.trim();
      if (statement && !DROPPED_AT_RULE.test(statement)) {
        chunks.push(`${statement};`);
      }
      prelude = '';
      index++;
      continue;
    }
    if (char === '}') {
      prelude = '';
      index++;
      continue;
    }
    prelude += char;
    index++;
  }

  return chunks.join(' ');
};

/** Chapter CSS limited to the chapter container. */
export const scopeChapterCss = (css: string): string =>
  transformCss(stripComments(css)).trim();

/** Inline `<style>` blocks of a chapter sanitized through `sanitizeHtml`. */
export const scopeChapterStyles = (html: string): string =>
  html.replace(
    /<style\b([^>]*)>([\s\S]*?)<\/style\s*>/gi,
    (_match, attributes: string, css: string) =>
      `<style${attributes}>${scopeChapterCss(css)}</style>`,
  );

/**
 * Local chapters may still point at their EPUB's stylesheets, which cannot be
 * scoped from here (the file is not read) and would style the whole reader
 * document. New imports inline them into the chapter, so a leftover link only
 * costs a stylesheet.
 */
export const stripLocalStylesheetLinks = (html: string): string =>
  html.replace(/<link\b[^>]*>/gi, tag => {
    const attribute = (name: string) => {
      const match = new RegExp(
        `\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`,
        'i',
      ).exec(tag);
      return (match?.[1] ?? match?.[2] ?? match?.[3] ?? '').toLowerCase();
    };
    const isStylesheet = attribute('rel').split(/\s+/).includes('stylesheet');
    return isStylesheet && attribute('href').startsWith('file:') ? '' : tag;
  });

/** The chapter preparation the reader applies after sanitizing the markup. */
export const prepareChapterHtml = (html: string): string =>
  scopeChapterStyles(stripLocalStylesheetLinks(html));
