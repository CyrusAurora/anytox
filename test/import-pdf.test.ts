import { describe, expect, it } from 'vitest';
import { importPdf } from '../src/import/pdf.js';
import { validate } from '../src/schema.js';
import { makePdf } from './helpers/make-pdf.js';

function toHex(value: string): string {
  let hex = '';
  for (const char of value) {
    hex += (char.codePointAt(0) ?? 0).toString(16).padStart(4, '0').toUpperCase();
  }
  return hex;
}

function pdfStream(content: string): string {
  return `<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`;
}

function makeCjkPdf(text: string): Uint8Array {
  const chars = [...new Set([...text].filter((char) => (char.codePointAt(0) ?? 0) <= 0xffff))];
  const bfchar = chars.map((char) => `<${toHex(char)}> <${toHex(char)}>`).join('\n');
  const cmap = `/CIDInit /ProcSet findresource begin
12 dict begin
begincmap
/CIDSystemInfo << /Registry (AnyToX) /Ordering (UCS) /Supplement 0 >> def
/CMapName /AnyToX-Identity-UCS def
/CMapType 2 def
1 begincodespacerange
<0000> <FFFF>
endcodespacerange
${chars.length} beginbfchar
${bfchar}
endbfchar
endcmap
CMapName currentdict /CMap defineresource pop
end
end`;
  const content = `BT\n/F1 12 Tf\n14 TL\n72 720 Td\n${text
    .split('\n')
    .map((line) => `<${toHex(line)}> Tj T*`)
    .join('\n')}\nET\n`;

  const objects: string[] = [];
  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[2] = '<< /Type /Pages /Kids [3 0 R] /Count 1 >>';
  objects[3] =
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>';
  objects[4] = pdfStream(content);
  objects[5] =
    '<< /Type /Font /Subtype /Type0 /BaseFont /SimSun /Encoding /Identity-H /DescendantFonts [6 0 R] /ToUnicode 7 0 R >>';
  objects[6] =
    '<< /Type /Font /Subtype /CIDFontType2 /BaseFont /SimSun /CIDSystemInfo << /Registry (AnyToX) /Ordering (Identity) /Supplement 0 >> /FontDescriptor 8 0 R /DW 1000 >>';
  objects[7] = pdfStream(cmap);
  objects[8] =
    '<< /Type /FontDescriptor /FontName /SimSun /Flags 4 /FontBBox [0 0 1000 1000] /ItalicAngle 0 /Ascent 880 /Descent -120 /CapHeight 700 /StemV 80 >>';

  let body = '%PDF-1.4\n';
  const offsets: number[] = [];
  for (let number = 1; number <= 8; number += 1) {
    offsets[number] = Buffer.byteLength(body);
    body += `${number} 0 obj\n${objects[number]}\nendobj\n`;
  }
  const xref = Buffer.byteLength(body);
  body += `xref\n0 9\n0000000000 65535 f \n`;
  for (let number = 1; number <= 8; number += 1) {
    body += `${String(offsets[number]).padStart(10, '0')} 00000 n \n`;
  }
  body += `trailer\n<< /Size 9 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(body);
}

describe('importPdf', () => {
  it('rebuilds headings and paragraphs and drops running headers, footers, and page numbers', async () => {
    const bytes = makePdf(
      [
        [
          'AnyToX Research Report',
          '1 Introduction',
          'This is the first paragraph that continues on the',
          'next line with a hyphen-',
          'ated word and more text.',
          'Second paragraph starts here.',
          'Confidential',
          '1',
        ],
        [
          'AnyToX Research Report',
          '2.1 Method',
          'The method uses several steps to process the',
          'input data.',
          'Confidential',
          '2',
        ],
      ],
      { title: 'Sample Report' },
    );

    const doc = await importPdf(bytes);

    expect(validate(doc)).toEqual([]);
    expect(doc.title).toBe('Sample Report');
    expect(doc.sections.map((section) => section.heading)).toEqual(['1 Introduction']);
    expect(doc.sections[0].blocks).toEqual([
      {
        t: 'p',
        text: 'This is the first paragraph that continues on the next line with a hyphenated word and more text.',
      },
      { t: 'p', text: 'Second paragraph starts here.' },
      { t: 'h', text: '2.1 Method', level: 3 },
      { t: 'p', text: 'The method uses several steps to process the input data.' },
    ]);

    const serialized = JSON.stringify(doc);
    expect(serialized).not.toContain('AnyToX Research Report');
    expect(serialized).not.toContain('Confidential');
  });

  it('keeps only the first ten reference entries as a list', async () => {
    const entries = Array.from(
      { length: 12 },
      (_value, index) => `${index + 1}. Author ${index + 1}, Title ${index + 1}.`,
    );
    const bytes = makePdf([['References', ...entries]], { title: 'References Paper' });

    const doc = await importPdf(bytes);
    const section = doc.sections.find((item) => item.heading === 'References');

    expect(section?.blocks).toEqual([{ t: 'list', items: entries.slice(0, 10) }]);
  });

  it('rejects a PDF without a text layer', async () => {
    const bytes = makePdf([[]]);
    await expect(importPdf(bytes)).rejects.toThrow(
      'This PDF has no text layer (scanned). Run OCR first.',
    );
  });

  it('picks the first non-boilerplate title line and sets a language', async () => {
    const bytes = makePdf([
      [
        'Copyright 2024 Example Society',
        'A title that ends with a comma,',
        'a lowercase title line',
        'arXiv:2401.01234v2',
        '2024 2025 2026',
        'A Practical Study of PDF Import',
        'Alpha One, Beta Two, Gamma Three',
        'Contact @ desk',
        'Abstract',
        'We study deterministic PDF import.',
      ],
    ]);

    const doc = await importPdf(bytes);

    expect(validate(doc)).toEqual([]);
    expect(doc.title).toBe('A Practical Study of PDF Import');
    expect(doc.lang).toBe('en');
    expect(JSON.stringify(doc)).not.toContain('Alpha One');
    expect(JSON.stringify(doc)).not.toContain('@');
  });

  it('detects Chinese content and sets the document language', async () => {
    const bytes = makeCjkPdf(
      'Chinese Paper\n摘要\n本文研究文档导入问题，使用确定性规则处理文本。\n这是正文内容，包含足够的中文字符用于语言识别。',
    );

    const doc = await importPdf(bytes);

    expect(doc.lang).toBe('zh-CN');
    expect(doc.sections.map((section) => section.heading)).toContain('摘要');
  });

  it('rejects table rows and data-like lines as headings', async () => {
    const bytes = makePdf(
      [
        [
          '2.1 Data 12.5 14.7',
          '3. Results [38]',
          '4. Analysis x · y = z',
          '5. Results 12345 67890 111213',
          '6. Valid Heading',
          '7. A 1 B 2 C 3',
          '8. ### %%% *** !!!',
        ],
      ],
      { title: 'Data Paper' },
    );

    const doc = await importPdf(bytes);
    const headings = doc.sections
      .map((section) => section.heading)
      .filter((heading): heading is string => heading !== undefined);

    expect(headings).toEqual(['6. Valid Heading']);
  });
});
