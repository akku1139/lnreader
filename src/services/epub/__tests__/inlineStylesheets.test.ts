import { inlineStylesheets } from '../inlineStylesheets';

describe('inlineStylesheets', () => {
  const stylesheets = [
    { name: 'style.css', css: 'body { font-size: 13px }' },
    { name: 'Charts.CSS', css: 'svg { width: 100% }' },
  ];

  it('writes a linked EPUB stylesheet into the chapter', () => {
    const html =
      '<html><head><link rel="stylesheet" type="text/css" href="../Styles/style.css" /></head><body><p>Text</p></body></html>';
    expect(inlineStylesheets(html, stylesheets)).toBe(
      '<html><head><style>body { font-size: 13px }</style></head><body><p>Text</p></body></html>',
    );
  });

  it('matches names regardless of the directory or quoting used', () => {
    expect(
      inlineStylesheets(
        `<link href='charts.css' rel='stylesheet'>`,
        stylesheets,
      ),
    ).toBe('<style>svg { width: 100% }</style>');
    expect(
      inlineStylesheets(
        '<link rel="stylesheet" href="styles%2Fstyle.css">',
        stylesheets,
      ),
    ).toBe('<style>body { font-size: 13px }</style>');
  });

  it('leaves links it cannot inline alone', () => {
    const html =
      '<link rel="stylesheet" href="https://example.com/site.css"><link rel="icon" href="style.css">';
    expect(inlineStylesheets(html, stylesheets)).toBe(html);
    expect(
      inlineStylesheets(
        '<link rel="stylesheet" href="missing.css">',
        stylesheets,
      ),
    ).toBe('<link rel="stylesheet" href="missing.css">');
  });

  it('keeps a stylesheet from closing the style element early', () => {
    expect(
      inlineStylesheets('<link rel="stylesheet" href="style.css">', [
        { name: 'style.css', css: 'p:after { content: "</style>" }' },
      ]),
    ).toBe('<style>p:after { content: "<\\/style>" }</style>');
  });
});
