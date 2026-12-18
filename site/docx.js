// Builds a small Word file in the browser: an uncompressed zip holding three XML parts.
const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
const crc = b => { let c = ~0; for (const x of b) c = TABLE[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; };
const esc = s => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);

function zip(files) {
  const enc = new TextEncoder(), parts = [], dir = [];
  let at = 0;
  for (const [name, text] of files) {
    const n = enc.encode(name), d = enc.encode(text);
    const meta = new DataView(new ArrayBuffer(26)); // the fields both headers share
    [[0, 20], [2, 0x0800], [4, 0], [6, 0], [8, 0x5c21]].forEach(([o, v]) => meta.setUint16(o, v, true));
    [[10, crc(d)], [14, d.length], [18, d.length]].forEach(([o, v]) => meta.setUint32(o, v, true));
    meta.setUint16(22, n.length, true);
    parts.push(Uint8Array.of(0x50, 0x4b, 3, 4), new Uint8Array(meta.buffer), n, d);
    const tail = new DataView(new ArrayBuffer(14));
    tail.setUint32(10, at, true);
    dir.push(Uint8Array.of(0x50, 0x4b, 1, 2, 20, 0), new Uint8Array(meta.buffer), new Uint8Array(tail.buffer), n);
    at += 30 + n.length + d.length;
  }
  const size = dir.reduce((s, p) => s + p.length, 0), end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, size, true); end.setUint32(16, at, true);
  return new Blob([...parts, ...dir, end.buffer], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
}

export function makeDocx(text) {
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const font = '<w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="22"/></w:rPr>';
  const body = text.split('\n').map(l => `<w:p><w:pPr><w:spacing w:after="60"/></w:pPr><w:r>${font}<w:t xml:space="preserve">${esc(l)}</w:t></w:r></w:p>`).join('');
  return zip([
    ['[Content_Types].xml', `${head}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`],
    ['_rels/.rels', `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`],
    ['word/document.xml', `${head}<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`],
  ]);
}
