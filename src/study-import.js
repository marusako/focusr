// AI の答え (貼り付けた文) から、問題集の章を読む (純粋な関数)。
// 形: 'FOCUSR-STUDY 1' の行から 'END' の行までの間に、'章: 名前 | 始まり-終わり' の行を並べる

import { MAX_CHAPTERS, MAX_PROBLEM, MAX_TITLE_LENGTH } from './study.js';

export const STUDY_HEADER = 'FOCUSR-STUDY 1';
export const STUDY_FOOTER = 'END';

const CHAPTER_LINE = /^章:\s*(.+?)\s*\|\s*(\d+)\s*[-~〜]\s*(\d+)$/;

// AI への頼み方の文
export function studyPrompt() {
  return [
    'この問題集の写真を見て、章 (単元) ごとの問題の番号の範囲を読み取ってください。',
    '問題の番号は、問題集の最初から最後まで通し番号にしてください。',
    '答えは、次の形のとおりに、1 つのブロックだけで書いてください。説明や前置きは要りません。',
    '',
    STUDY_HEADER,
    '章: 1章 方程式 | 1-30',
    '章: 2章 関数 | 31-55',
    STUDY_FOOTER,
    '',
    `章の名前は ${MAX_TITLE_LENGTH} 文字までにしてください。範囲は重ならないようにしてください。`,
  ].join('\n');
}

const fail = (reason, line) => ({ ok: false, error: { reason, line } });

// NFKC で、全角の数字・コロン・縦線・波線・ハイフンを半角にそろえて読む。
// line は、貼り付けた文の元の行番号 (1 から。前置きや空行も数える)
export function parseStudyImport(text) {
  const lines = String(text ?? '').split(/\r?\n/).map((l) => l.normalize('NFKC').trim());
  const headerAt = lines.indexOf(STUDY_HEADER);
  if (headerAt === -1) return fail('no-header', null);

  const chapters = [];
  for (let i = headerAt + 1; i < lines.length; i++) {
    const line = lines[i];
    const no = i + 1;
    if (line === STUDY_FOOTER) {
      return chapters.length === 0 ? fail('empty', null) : { ok: true, chapters };
    }
    if (line === '') continue;
    const m = CHAPTER_LINE.exec(line);
    // 名前は前後の空白を除いて 1〜MAX_TITLE_LENGTH 文字 (正規表現は空白だけの名前も通すため、ここで確かめる)
    const name = m ? m[1].trim() : '';
    if (!m || !name || Array.from(name).length > MAX_TITLE_LENGTH) return fail('bad-line', no);
    const from = Number(m[2]);
    const to = Number(m[3]);
    if (from < 1 || from > to || to > MAX_PROBLEM) return fail('bad-range', no);
    if (chapters.some((c) => from <= c.to && c.from <= to)) return fail('overlap', no);
    if (chapters.length >= MAX_CHAPTERS) return fail('too-many', no);
    chapters.push({ name, from, to });
  }
  return fail('no-end', null);
}
