/**
 * The description written into a Lightning invoice (BOLT 11, tagged field
 * `d`), read straight from its text: a link Glow hands to Cash App carries an
 * invoice and nothing else to say what it was made with (H23).
 */
export function invoiceDescription(invoice: string): string | null {
  const text = invoice.toLowerCase();
  const charset = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
  const words = [...text.slice(text.lastIndexOf('1') + 1)].map((c) => charset.indexOf(c));
  if (words.some((w) => w < 0)) throw new Error('Not a bech32 invoice');

  // Seven words of timestamp first; the last 104 words are the signature and
  // its recovery id, the last six the checksum.
  const fields = words.slice(7, words.length - 6 - 104);
  for (let i = 0; i + 3 <= fields.length; ) {
    const tag = fields[i];
    const length = fields[i + 1]! * 32 + fields[i + 2]!;
    const data = fields.slice(i + 3, i + 3 + length);
    i += 3 + length;
    if (tag !== 13) continue;

    const bytes: number[] = [];
    let acc = 0;
    let bits = 0;
    for (const w of data) {
      acc = (acc << 5) | w;
      bits += 5;
      if (bits >= 8) {
        bits -= 8;
        bytes.push((acc >> bits) & 0xff);
      }
    }
    return new TextDecoder().decode(new Uint8Array(bytes));
  }
  return null;
}
