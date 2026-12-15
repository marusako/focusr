import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STUDY_HEADER, STUDY_FOOTER, studyPrompt, parseStudyImport } from '../src/study-import.js';

const H = 'FOCUSR-STUDY 1';
const E = 'END';
const lines = (...l) => l.join('\n');
const err = (reason, line) => ({ ok: false, error: { reason, line } });

test('定数とプロンプト', () => {
  assert.equal(STUDY_HEADER, 'FOCUSR-STUDY 1');
  assert.equal(STUDY_FOOTER, 'END');
  const p = studyPrompt();
  assert.equal(typeof p, 'string');
  assert.ok(p.includes(STUDY_HEADER));
  assert.ok(p.includes(STUDY_FOOTER));
  assert.ok(/^章:/m.test(p), '「章:」で始まる例の行がある');
});

test('正しい貼り付け: 行の順のまま章を返す', () => {
  const r = parseStudyImport(lines(H, '章: 1章 方程式 | 1-30', '章: 2章 関数 | 31-55', E));
  assert.deepEqual(r, { ok: true, chapters: [
    { name: '1章 方程式', from: 1, to: 30 },
    { name: '2章 関数', from: 31, to: 55 },
  ] });
});

test('区切りの - ~ 〜 のどれでも読め、空白は自由。CRLF も可', () => {
  const r = parseStudyImport([H, '章:A|1-5', '章:  B  |  6 ~ 10 ', '章: C | 11〜15', E].join('\r\n'));
  assert.deepEqual(r.chapters, [
    { name: 'A', from: 1, to: 5 },
    { name: 'B', from: 6, to: 10 },
    { name: 'C', from: 11, to: 15 },
  ]);
});

test('1 問だけの章 (from == to) は読める', () => {
  const r = parseStudyImport(lines(H, '章: 付録 | 7-7', E));
  assert.deepEqual(r, { ok: true, chapters: [{ name: '付録', from: 7, to: 7 }] });
});

test('全角の貼り付け: 数字・コロン・縦線・波線・ハイフンを半角にそろえて読む', () => {
  const r = parseStudyImport(lines('ＦＯＣＵＳＲ－ＳＴＵＤＹ　１', '章：第１章 方程式 ｜ １－３０', '章：第２章 ｜ ３１～５５', 'ＥＮＤ'));
  assert.deepEqual(r, { ok: true, chapters: [
    { name: '第1章 方程式', from: 1, to: 30 },
    { name: '第2章', from: 31, to: 55 },
  ] });
});

test('全角の波線 〜 (U+301C) と全角チルダ ～ のどちらも読める', () => {
  const r = parseStudyImport(lines(H, '章: A | 1〜5', '章: B | 6～10', E));
  assert.equal(r.ok, true);
  assert.equal(r.chapters.length, 2);
});

test('コードの囲み (```) と前置き・あとの文は読まない', () => {
  const text = lines(
    'はい、読み取りました。以下がその結果です。',
    '章: これは前置き中の行なので読まない | 1-3',
    '```',
    H,
    '',
    '章: 1章 | 1-10',
    '',
    '章: 2章 | 11-20',
    E,
    '```',
    '章: これも読まない | 99-100',
    '以上です。',
  );
  const r = parseStudyImport(text);
  assert.deepEqual(r, { ok: true, chapters: [
    { name: '1章', from: 1, to: 10 },
    { name: '2章', from: 11, to: 20 },
  ] });
});

test('行の前後の空白は除く', () => {
  const r = parseStudyImport(lines('  ' + H + '  ', '   章: A | 1-5   ', '\t' + E + ' '));
  assert.equal(r.ok, true);
});

test('名前 40 文字ちょうどは読める', () => {
  const name = 'あ'.repeat(40);
  const r = parseStudyImport(lines(H, `章: ${name} | 1-5`, E));
  assert.equal(r.ok, true);
  assert.equal(r.chapters[0].name, name);
});

test('no-header: ヘッダーがない (line: null)', () => {
  assert.deepEqual(parseStudyImport(lines('章: A | 1-5', E)), err('no-header', null));
  assert.deepEqual(parseStudyImport(''), err('no-header', null));
  assert.deepEqual(parseStudyImport(lines('FOCUSR-STUDY 2', '章: A | 1-5', E)), err('no-header', null));
});

test('no-end: ヘッダーのあとに END がない (line: null)', () => {
  assert.deepEqual(parseStudyImport(lines(H, '章: A | 1-5')), err('no-end', null));
  assert.deepEqual(parseStudyImport(lines(E, H, '章: A | 1-5')), err('no-end', null)); // ヘッダーより前の END は数えない
});

test('bad-line: 空行でも章の行でもない行 (その行番号)', () => {
  assert.deepEqual(parseStudyImport(lines(H, '章: A | 1-5', 'これは変な行', E)), err('bad-line', 3));
  assert.deepEqual(parseStudyImport(lines(H, '章: A 1-5', E)), err('bad-line', 2));
  assert.deepEqual(parseStudyImport(lines(H, '章: | 1-5', E)), err('bad-line', 2));
});

test('bad-line: 名前が 41 文字なら bad-line', () => {
  const name = 'あ'.repeat(41);
  assert.deepEqual(parseStudyImport(lines(H, `章: ${name} | 1-5`, E)), err('bad-line', 2));
});

test('行番号は、前置きや空行も数えた貼り付けの何行目か (1 から)', () => {
  const text = lines('前置き', '', H, '', '章: A | 1-5', 'xxx', E);
  assert.deepEqual(parseStudyImport(text), err('bad-line', 6));
});

test('bad-range: from < 1 と from > to (その行)', () => {
  assert.deepEqual(parseStudyImport(lines(H, '章: A | 0-5', E)), err('bad-range', 2));
  assert.deepEqual(parseStudyImport(lines(H, '章: A | 1-5', '章: B | 9-8', E)), err('bad-range', 3));
});

test('overlap: それまでの章と重なる (あとの方の行)。1 問の重なりでも', () => {
  assert.deepEqual(parseStudyImport(lines(H, '章: A | 1-10', '章: B | 10-20', E)), err('overlap', 3));
  assert.deepEqual(parseStudyImport(lines(H, '章: A | 11-20', '章: B | 1-5', '章: C | 3-12', E)), err('overlap', 4));
  assert.deepEqual(parseStudyImport(lines(H, '章: A | 1-30', '章: B | 5-6', E)), err('overlap', 3)); // 内側
});

test('すき間のある並び・逆順の並びは重ならなければ可', () => {
  const r = parseStudyImport(lines(H, '章: B | 21-30', '章: A | 1-10', E));
  assert.equal(r.ok, true);
  assert.deepEqual(r.chapters.map((c) => c.name), ['B', 'A']);
});

test('too-many: 101 つ目の章の行。100 件ちょうどは通る', () => {
  const mkChapters = (n) => Array.from({ length: n }, (_, i) => `章: c${i} | ${i + 1}-${i + 1}`);
  const ok = parseStudyImport(lines(H, ...mkChapters(100), E));
  assert.equal(ok.ok, true);
  assert.equal(ok.chapters.length, 100);
  // ヘッダーが 1 行目、章は 2〜101 行目、101 つ目は 102 行目
  assert.deepEqual(parseStudyImport(lines(H, ...mkChapters(101), E)), err('too-many', 102));
});

test('empty: 章が 1 つもない (line: null)。空行だけでも', () => {
  assert.deepEqual(parseStudyImport(lines(H, E)), err('empty', null));
  assert.deepEqual(parseStudyImport(lines(H, '', '  ', E)), err('empty', null));
});

test('エラーが複数あるときは、上の行から読んで最初のものを返す', () => {
  // 2 行目の bad-range が、3 行目の bad-line より先
  assert.deepEqual(parseStudyImport(lines(H, '章: A | 5-1', '変な行', E)), err('bad-range', 2));
  // 2 行目の bad-line が、3 行目の bad-range より先
  assert.deepEqual(parseStudyImport(lines(H, '変な行', '章: A | 5-1', E)), err('bad-line', 2));
  // overlap が、その後ろの bad-line より先
  assert.deepEqual(parseStudyImport(lines(H, '章: A | 1-5', '章: B | 3-8', '変な行', E)), err('overlap', 3));
});

test('行のエラーは、END がなくても (全部読む前に) その行で返す。END がなく行も正しいときだけ no-end', () => {
  assert.deepEqual(parseStudyImport(lines(H, '変な行')), err('bad-line', 2));
  assert.deepEqual(parseStudyImport(lines(H, '章: A | 1-5')), err('no-end', null));
});

test('最初のヘッダーの行から、そのあとの最初の END までだけを読む', () => {
  const text = lines(H, '章: A | 1-5', E, H, '章: B | 6-10', E);
  assert.deepEqual(parseStudyImport(text), { ok: true, chapters: [{ name: 'A', from: 1, to: 5 }] });
});

// ---- 問題番号の上限 (MAX_PROBLEM) ----
import * as studyNs from '../src/study.js';
const MP = studyNs.MAX_PROBLEM ?? 10000;

test('bad-range: to が MAX_PROBLEM ちょうどは通り、+1 や 1-99999999999 はその行で bad-range', () => {
  const ok = parseStudyImport(lines(H, `章: A | ${MP - 9}-${MP}`, E));
  assert.deepEqual(ok, { ok: true, chapters: [{ name: 'A', from: MP - 9, to: MP }] });
  assert.deepEqual(parseStudyImport(lines(H, '章: A | 1-5', `章: B | 6-${MP + 1}`, E)), err('bad-range', 3));
  assert.deepEqual(parseStudyImport(lines(H, '章: A | 1-99999999999', E)), err('bad-range', 2));
});
