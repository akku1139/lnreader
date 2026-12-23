/**
 * EPUB chapters link their stylesheets from the document's head
 * (`<link rel="stylesheet" href="../Styles/style.css">`). The reader cannot
 * scope an external file, so at import each one that we hold is written into
 * the chapter as an inline `<style>`, where `sanitizeChapterText()` scopes it
 * to the chapter like any other chapter CSS. Inlining also makes the chapter
 * independent of the extra file.
 */

export type EpubStylesheet = {
  /** File name the chapter links to (`style.css`). */
  name: string;
  css: string;
};

const htmlEntities: Record<string, string> = {
  '&amp;': '&',
  '&#38;': '&',
  '&#x26;': '&',
};

const decodeAttribute = (value: string) =>
  value.replace(
    /&(?:amp|#38|#x26);/gi,
    entity => htmlEntities[entity.toLowerCase()] ?? entity,
  );

const decodePath = (path: string) => {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
};

const fileName = (path: string) =>
  (decodePath(path).split(/[/\\]/).pop() ?? path).toLowerCase();

const attributeValue = (tag: string, name: string) => {
  const match = new RegExp(
    `\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`,
    'i',
  ).exec(tag);
  return match?.[1] ?? match?.[2] ?? match?.[3] ?? '';
};

export const inlineStylesheets = (
  html: string,
  stylesheets: EpubStylesheet[],
): string => {
  if (stylesheets.length === 0) {
    return html;
  }
  const byName = new Map(
    stylesheets.map(({ name, css }) => [name.toLowerCase(), css]),
  );
  return html.replace(/<link\b[^>]*>/gi, tag => {
    const rel = decodeAttribute(attributeValue(tag, 'rel'))
      .toLowerCase()
      .split(/\s+/);
    if (!rel.includes('stylesheet')) {
      return tag;
    }
    const css = byName.get(
      fileName(decodeAttribute(attributeValue(tag, 'href'))),
    );
    if (css === undefined) {
      return tag;
    }
    // A `</style>` inside the sheet would close the element early.
    return `<style>${css.replace(/<\/style/gi, '<\\/style')}</style>`;
  });
};
