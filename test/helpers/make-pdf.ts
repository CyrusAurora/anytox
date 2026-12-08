export interface MakePdfOptions {
  title?: string;
}

function escapeText(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function contentFor(lines: string[]): string {
  const body = lines
    .filter((line) => line !== '')
    .map((line) => `(${escapeText(line)}) Tj T*`)
    .join('\n');

  if (body === '') {
    return 'q\nQ\n';
  }

  return `BT\n/F1 12 Tf\n14 TL\n72 720 Td\n${body}\nET\n`;
}

function stream(content: string): string {
  return `<< /Length ${content.length} >>\nstream\n${content}\nendstream`;
}

export function makePdf(pages: string[][], options: MakePdfOptions = {}): Uint8Array {
  let next = 3;
  const pageNumbers: number[] = [];
  const contentNumbers: number[] = [];

  for (let index = 0; index < pages.length; index += 1) {
    pageNumbers.push(next);
    next += 1;
    contentNumbers.push(next);
    next += 1;
  }

  const fontNumber = next;
  next += 1;
  const infoNumber = options.title === undefined ? undefined : next;
  if (infoNumber !== undefined) {
    next += 1;
  }

  const objects: string[] = [];
  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[2] = `<< /Type /Pages /Kids [${pageNumbers
    .map((number) => `${number} 0 R`)
    .join(' ')}] /Count ${pages.length} >>`;

  pages.forEach((lines, index) => {
    objects[pageNumbers[index]] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] ` +
      `/Resources << /Font << /F1 ${fontNumber} 0 R >> >> /Contents ${contentNumbers[index]} 0 R >>`;
    objects[contentNumbers[index]] = stream(contentFor(lines));
  });

  objects[fontNumber] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';

  if (infoNumber !== undefined) {
    objects[infoNumber] = `<< /Title (${escapeText(options.title ?? '')}) >>`;
  }

  const total = next - 1;
  let body = '%PDF-1.4\n';
  const offsets: number[] = [];

  for (let number = 1; number <= total; number += 1) {
    offsets[number] = body.length;
    body += `${number} 0 obj\n${objects[number]}\nendobj\n`;
  }

  const xref = body.length;
  body += `xref\n0 ${total + 1}\n0000000000 65535 f \n`;

  for (let number = 1; number <= total; number += 1) {
    body += `${String(offsets[number]).padStart(10, '0')} 00000 n \n`;
  }

  const info = infoNumber === undefined ? '' : ` /Info ${infoNumber} 0 R`;
  body += `trailer\n<< /Size ${total + 1} /Root 1 0 R${info} >>\nstartxref\n${xref}\n%%EOF\n`;

  return new TextEncoder().encode(body);
}
