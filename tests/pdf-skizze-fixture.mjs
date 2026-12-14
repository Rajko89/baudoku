// Neutrale Vektor-PDF im Aufbau der Dachskizze. Keine echten Adressen.
import { deflateSync } from 'node:zlib';

function ascii85(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 4) {
    const n = Math.min(4, bytes.length - i);
    let v = 0;
    for (let k = 0; k < 4; k++) v = v * 256 + (k < n ? bytes[i + k] : 0);
    if (n === 4 && v === 0) { out += 'z'; continue; }
    const chars = [];
    for (let k = 0; k < 5; k++) { chars.push(String.fromCharCode((v % 85) + 33)); v = Math.floor(v / 85); }
    out += chars.reverse().join('').slice(0, n + 1);
  }
  return out + '~>';
}

function pdf(objs) {
  let body = '%PDF-1.3\n';
  const offs = [0];
  for (let i = 0; i < objs.length; i++) {
    offs.push(Buffer.byteLength(body));
    body += `${i + 1} 0 obj\n${objs[i]}\nendobj\n`;
  }
  const xref = Buffer.byteLength(body);
  body += `xref\n0 ${objs.length + 1}\n`;
  body += '0000000000 65535 f \n';
  for (let i = 1; i < offs.length; i++) body += `${String(offs[i]).padStart(10, '0')} 00000 n \n`;
  body += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body, 'latin1');
}

function strom(dict, bytes) {
  return `${dict}\nstream\n${bytes}\nendstream`;
}

const inhalt = `0.975 0.975 0.975 rg
n 34 34 774 465 re f*
0.76 0.76 0.76 RG
0.6 w
n 34 34 m 808 34 l S
n 34 200 m 808 200 l S
n 34 400 m 808 400 l S
n 100 34 m 100 499 l S
0.86 0.86 0.86 RG
0.35 w
n 34 120 m 808 120 l S
n 300 34 m 300 499 l S
0.15 0.15 0.15 RG
1.6 w
0.93 0.95 0.99 rg
n 165.8268 116.2205 510.2362 294.8031 re B*
0.15 0.15 0.15 RG
1.3 w
n 165.8268 263.622 m 676.063 263.622 l S
0.1 0.25 0.75 RG
0.7 w
n 165.8268 442.2 m 676.063 442.2 l S
n 165.8268 85 m 676.063 85 l S
n 134.6 116.2205 m 134.6 411.0236 l S
n 707.2 116.2205 m 707.2 411.0236 l S
0.9 w
n 165.8 433 m 174.6 442.2 l S
n 667 433 m 676 442.2 l S
0.5 w
n 165.8268 411.0236 m 165.8268 442.2 l S
n 676.063 411.0236 m 676.063 442.2 l S
0.1 0.62 0.25 RG
0.9 w
n 177.1654 411.0236 m 177.1654 399.685 l S
n 177.1654 399.685 m 165.8268 399.685 l S
n 664.7244 116.2205 m 664.7244 127.5 l S
n 664.7244 127.5 m 676.063 127.5 l S
0.1 0.62 0.25 rg
1 1 1 RG
0.6 w
n 169.8 411.02 m
169.8 413.2 168 415 165.83 415 c
163.6 415 161.8 413.2 161.8 411.02 c
161.8 408.8 163.6 407 165.83 407 c
168 407 169.8 408.8 169.8 411.02 c
B*
q
1 1 1 rg
1 0 0 1 420.94 457.8 cm
n -59 -6 118 16 re f*
0.1 0.25 0.75 rg
BT 1 0 0 1 -55 -4 Tm /F1 13 Tf (Traufe 52,20 m) Tj ET
Q
q
1 1 1 rg
1 0 0 1 420.94 69.4 cm
n -59 -6 118 16 re f*
0.1 0.25 0.75 rg
BT 1 0 0 1 -55 -4 Tm /F1 13 Tf (Traufe 52,20 m) Tj ET
Q
q
1 1 1 rg
1 0 0 1 420.94 263.62 cm
n -52 -6 104 16 re f*
0.1 0.25 0.75 rg
BT 1 0 0 1 -48 -4 Tm /F1 13 Tf (First 52,20 m) Tj ET
Q
q
1 1 1 rg
0 1 -1 0 117.64 337.32 cm
n -26 -6 53 15 re f*
0.1 0.25 0.75 rg
BT 1 0 0 1 -23 -4 Tm /F1 12 Tf (6,30 m) Tj ET
Q
q
1 1 1 rg
0 1 -1 0 117.64 189.92 cm
n -26 -6 53 15 re f*
0.1 0.25 0.75 rg
BT 1 0 0 1 -23 -4 Tm /F1 12 Tf (6,30 m) Tj ET
Q
q
1 1 1 rg
0 1 -1 0 724.25 337.32 cm
n -26 -6 53 15 re f*
0.1 0.25 0.75 rg
BT 1 0 0 1 -23 -4 Tm /F1 12 Tf (6,30 m) Tj ET
Q
q
1 1 1 rg
0 1 -1 0 724.25 189.92 cm
n -26 -6 53 15 re f*
0.1 0.25 0.75 rg
BT 1 0 0 1 -23 -4 Tm /F1 12 Tf (6,30 m) Tj ET
Q
BT 1 0 0 1 275.5 538.6 Tm /F1 22 Tf (Musterweg 1) Tj ET
BT 1 0 0 1 360.9 517.3 Tm /F2 11 Tf (Steildach \\001 Draufsicht) Tj ET
`;

const cmap = `1 beginbfchar
<01> <2013>
endbfchar`;

export function musterPdf() {
  const gepackt = ascii85(deflateSync(Buffer.from(inhalt, 'latin1')));
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 841.89 595.28] /Contents 7 0 R /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /ToUnicode 6 0 R >>',
    strom(`<< /Length ${Buffer.byteLength(cmap)} >>`, cmap),
    strom(`<< /Filter [ /ASCII85Decode /FlateDecode ] /Length ${Buffer.byteLength(gepackt)} >>`, gepackt),
  ];
  return pdf(objs);
}

export function scanPdf() {
  const text = 'BT /F1 18 Tf 72 500 Td (Nur ein Scan) Tj ET\n';
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    strom(`<< /Length ${Buffer.byteLength(text)} >>`, text),
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  return pdf(objs);
}
