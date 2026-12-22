// R15: small valid-enough files for the byte sniffer, the worker and the send route. Each starts with the real signature of
// its type; the rest is filler. Nothing here is a complete, openable document.

const pad = (head: Buffer, total = 64): Buffer =>
  head.length >= total ? head : Buffer.concat([head, Buffer.alloc(total - head.length, 7)]);

export const JPEG = pad(Buffer.from([0xff, 0xd8, 0xff, 0xe0]));
export const PNG = pad(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
export const WEBP = pad(Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP')]));
export const PDF = pad(Buffer.from('%PDF-1.7\n'));
export const OGG_OPUS = pad(Buffer.from('OggS\u0000\u0002'));
export const MP3 = pad(Buffer.from('ID3\u0004'));
export const AMR = pad(Buffer.from('#!AMR\n'));
export const TXT = Buffer.from('Price list\nPlot 12: AED 450,000\n');
export const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>');
export const HTML = Buffer.from('<!doctype html><html><script>alert(1)</script></html>');
export const EXE = pad(Buffer.from('MZ\u0090\u0000'));

/** An ISO base media file with this major brand (isom/mp42 = mp4 video, 3gp4 = 3gpp, M4A = audio). */
export const isoFile = (brand: string): Buffer =>
  pad(Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftyp'), Buffer.from(brand)]), 96);
export const MP4 = isoFile('isom');
export const GPP = isoFile('3gp4');
export const M4A = isoFile('M4A ');
export const HEIC = isoFile('heic');

/** A zip with these entry names (stored, no data): a real local header, central directory and end record per entry. */
export function zipOf(names: string[]): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const name of names) {
    const n = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(n.length, 26);
    locals.push(local, n);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(n.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, n);
    offset += 30 + n.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(names.length, 8);
  end.writeUInt16LE(names.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}
export const DOCX = zipOf(['[Content_Types].xml', '_rels/.rels', 'word/document.xml']);
export const XLSX = zipOf(['docProps/app.xml', 'xl/workbook.xml', '[Content_Types].xml']);
export const PPTX = zipOf(['[Content_Types].xml', 'ppt/presentation.xml']);
export const PLAIN_ZIP = zipOf(['a.txt', 'b.txt']);
/** A zip that only claims to be Office: the marker part is missing. */
export const FAKE_OFFICE = zipOf(['[Content_Types].xml', 'evil.exe']);

/** An OLE2 container (old .doc/.xls/.ppt) naming its main stream in UTF-16, as the directory does. */
export const ole = (stream: string): Buffer =>
  Buffer.concat([
    Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
    Buffer.alloc(504, 0),
    Buffer.from(stream, 'utf16le'),
    Buffer.alloc(64, 0),
  ]);
export const DOC = ole('WordDocument');
export const XLS = ole('Workbook');
export const PPT = ole('PowerPoint Document');
