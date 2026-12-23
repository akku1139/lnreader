import {
  prepareChapterHtml,
  scopeChapterCss,
  scopeChapterStyles,
  stripLocalStylesheetLinks,
} from '../scopeChapterCss';

describe('scopeChapterCss', () => {
  it('keeps plain selectors inside the chapter', () => {
    expect(scopeChapterCss('p { text-indent: 1em; margin: 0 }')).toBe(
      '#LNReader-chapter p { text-indent: 1em; margin: 0; }',
    );
    expect(scopeChapterCss('.note p { color: #404040 }')).toBe(
      '#LNReader-chapter .note p { color: #404040; }',
    );
  });

  it('turns document selectors into the chapter container', () => {
    expect(scopeChapterCss('body { margin: 0; padding: 0 }')).toBe(
      '#LNReader-chapter { margin: 0; padding: 0; }',
    );
    expect(scopeChapterCss('body > p { text-indent: 1em }')).toBe(
      '#LNReader-chapter > p { text-indent: 1em; }',
    );
    expect(scopeChapterCss('html body p { text-indent: 1em }')).toBe(
      '#LNReader-chapter p { text-indent: 1em; }',
    );
    expect(scopeChapterCss(':root [lang] { quotes: auto }')).toBe(
      '#LNReader-chapter [lang] { quotes: auto; }',
    );
  });

  it('drops the typography the reader settings own', () => {
    // body { font-size: 13px } is what made the text size setting do nothing.
    expect(
      scopeChapterCss(
        'body { font-size: 13px; font-family: serif; line-height: 1.2; color: #333; background-color: #fff; margin: 0 }',
      ),
    ).toBe('#LNReader-chapter { margin: 0; }');
    expect(
      scopeChapterCss('body p { font-family: Georgia; color: black }'),
    ).toBe('#LNReader-chapter p { font-family: Georgia; color: black; }');
  });

  it('drops absolute font sizes but keeps relative ones', () => {
    expect(scopeChapterCss('p { font-size: 12px; margin: 0 }')).toBe(
      '#LNReader-chapter p { margin: 0; }',
    );
    expect(scopeChapterCss('p { font-size: 10pt !important }')).toBe('');
    expect(scopeChapterCss('h2 { font-size: medium }')).toBe('');
    expect(
      scopeChapterCss('h1 { font-size: 2em } h2 { font-size: 150% }'),
    ).toBe(
      '#LNReader-chapter h1 { font-size: 2em; } #LNReader-chapter h2 { font-size: 150%; }',
    );
  });

  it('scopes the rules of nested at-rules', () => {
    expect(
      scopeChapterCss(
        '@media (min-width: 40em) { body { font-size: 13px; margin: 1em } p { text-indent: 1em } }',
      ),
    ).toBe(
      '@media (min-width: 40em) { #LNReader-chapter { margin: 1em; } #LNReader-chapter p { text-indent: 1em; } }',
    );
  });

  it('keeps font faces and keyframes as written', () => {
    const css =
      '@font-face { font-family: "Chp"; src: url("../fonts/chp.woff") } @keyframes turn { from { opacity: 0 } to { opacity: 1 } } p { animation: turn 1s }';
    expect(scopeChapterCss(css)).toBe(
      '@font-face { font-family: "Chp"; src: url("../fonts/chp.woff") } @keyframes turn { from { opacity: 0 } to { opacity: 1 } } #LNReader-chapter p { animation: turn 1s; }',
    );
  });

  it('drops imports and page rules that mean nothing inside the reader', () => {
    expect(
      scopeChapterCss(
        '@import url("https://example.com/a.css"); @page { margin: 2cm } p { margin: 0 }',
      ),
    ).toBe('#LNReader-chapter p { margin: 0; }');
  });

  it('leaves already scoped selectors alone', () => {
    expect(scopeChapterCss('#LNReader-chapter p { margin: 0 }')).toBe(
      '#LNReader-chapter p { margin: 0; }',
    );
  });

  it('does not split on braces or semicolons inside comments and strings, and drops comments', () => {
    expect(
      scopeChapterCss(
        '/* body { font-size: 9px } */ p { background: url("data:image/svg+xml;utf8,<svg>{}</svg>"); margin: 0 }',
      ),
    ).toBe(
      '#LNReader-chapter p { background: url("data:image/svg+xml;utf8,<svg>{}</svg>"); margin: 0; }',
    );
  });

  it('keeps selector lists and drops rules whose declarations were all removed', () => {
    expect(scopeChapterCss('h1, h2 { font-size: 20px }')).toBe('');
    expect(scopeChapterCss('h1, h2 { font-size: 2em; margin: 0 }')).toBe(
      '#LNReader-chapter h1, #LNReader-chapter h2 { font-size: 2em; margin: 0; }',
    );
  });
});

describe('scopeChapterStyles', () => {
  it('scopes every inline style block of a chapter', () => {
    expect(
      scopeChapterStyles(
        '<style>body { font-size: 13px } p { font-size: 13px }</style><p>Text</p>',
      ),
    ).toBe('<style></style><p>Text</p>');
  });
});

describe('stripLocalStylesheetLinks', () => {
  it('drops leftover links to local stylesheet files, keeping remote ones', () => {
    expect(
      stripLocalStylesheetLinks(
        '<link rel="stylesheet" href="file:///novels/local/1/style.css" /><link rel="stylesheet" href="https://example.com/a.css" /><link rel="icon" href="file:///cover.png" />',
      ),
    ).toBe(
      '<link rel="stylesheet" href="https://example.com/a.css" /><link rel="icon" href="file:///cover.png" />',
    );
  });
});

describe('prepareChapterHtml', () => {
  it('strips local stylesheet links and scopes inline styles in one step', () => {
    expect(
      prepareChapterHtml(
        '<link rel="stylesheet" href="file:///novels/local/1/style.css" /><style>body { font-size: 13px; margin: 0 } p { margin: 0 }</style><p>Text</p>',
      ),
    ).toBe(
      '<style>#LNReader-chapter { margin: 0; } #LNReader-chapter p { margin: 0; }</style><p>Text</p>',
    );
  });
});
