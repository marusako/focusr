import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_ITEMS, MAX_CHAPTERS, MAX_DONE, MAX_TITLE_LENGTH,
  parseStudy, nextStudyId, totalProblems, solvedSet, remainingProblems,
  chapterProgress, studyDays, dailyQuota, solvedOn, dayPlan,
  toggleRestDay, addProgress, removeProgress,
} from '../src/study.js';

// 期間 2026-12-01 〜 2026-12-10 (10 日)、章 1〜30 (30 問) の基本の項目
const mk = (over = {}) => ({
  id: 'st-1', title: '数学', start: '2026-12-01', end: '2026-12-10',
  chapters: [{ name: '1章', from: 1, to: 30 }], restDays: [], done: [], ...over,
});
const snap = (x) => JSON.parse(JSON.stringify(x));

test('定数', () => {
  assert.equal(MAX_ITEMS, 50);
  assert.equal(MAX_CHAPTERS, 100);
  assert.equal(MAX_DONE, 2000);
  assert.equal(MAX_TITLE_LENGTH, 40);
});

test('parseStudy: 壊れた入力でも { items: [] } を返し、投げない', () => {
  for (const raw of [null, undefined, [], 'x', 5, {}, { items: 'x' }, { items: null }]) {
    assert.deepEqual(parseStudy(raw), { items: [] });
  }
});

test('parseStudy: 正しい項目はそのまま残る', () => {
  const item = mk({ restDays: ['2026-12-05'], done: [{ date: '2026-12-02', from: 1, to: 10 }] });
  assert.deepEqual(parseStudy({ items: [item] }), { items: [item] });
});

test('parseStudy: 不正な項目は、その項目ごと捨てる', () => {
  const bad = [
    mk({ id: '' }),
    mk({ id: 5 }),
    mk({ title: '   ' }),
    mk({ title: 'あ'.repeat(41) }),
    mk({ start: '2026-02-30' }),
    mk({ end: 'xxxx' }),
    mk({ start: '2026-12-11', end: '2026-12-10' }),
  ];
  const good = mk({ id: 'st-9' });
  const res = parseStudy({ items: [...bad, good] });
  assert.deepEqual(res.items.map((i) => i.id), ['st-9']);
});

test('parseStudy: タイトル 40 文字ちょうどは残り、期間 1 日 (start == end) も残る', () => {
  const res = parseStudy({ items: [mk({ title: 'あ'.repeat(40), start: '2026-12-01', end: '2026-12-01' })] });
  assert.equal(res.items.length, 1);
});

test('parseStudy: 同じ id は後のものを捨てる', () => {
  const res = parseStudy({ items: [mk({ title: '先' }), mk({ title: '後' })] });
  assert.equal(res.items.length, 1);
  assert.equal(res.items[0].title, '先');
});

test('parseStudy: 項目は最大 MAX_ITEMS 件', () => {
  const items = Array.from({ length: MAX_ITEMS + 5 }, (_, i) => mk({ id: `st-${i + 1}` }));
  assert.equal(parseStudy({ items }).items.length, MAX_ITEMS);
});

test('parseStudy: 章 — 不正なものは捨て、重なる章は後を捨てる', () => {
  const chapters = [
    { name: 'A', from: 1, to: 10 },
    { name: '', from: 11, to: 12 },            // 名前が空
    { name: ' ', from: 11, to: 12 },           // 空白だけ
    { name: 'あ'.repeat(41), from: 11, to: 12 }, // 長すぎる
    { name: 'B', from: 0, to: 5 },             // from < 1
    { name: 'C', from: 5, to: 4 },             // from > to
    { name: 'D', from: 1.5, to: 3 },           // 整数でない
    { name: 'E', from: '11', to: 12 },         // 文字列
    { name: 'F', from: 10, to: 20 },           // A と 1 問重なる
    { name: 'G', from: 21, to: 30 },
    { name: 'H', from: 30, to: 30 },           // G と重なる
    { name: 'I', from: 31, to: 31 },           // 1 問だけの章は可
  ];
  const res = parseStudy({ items: [mk({ chapters })] });
  assert.deepEqual(res.items[0].chapters.map((c) => c.name), ['A', 'G', 'I']);
});

test('parseStudy: 章は最大 MAX_CHAPTERS 件', () => {
  const chapters = Array.from({ length: MAX_CHAPTERS + 3 }, (_, i) => ({ name: `c${i}`, from: i * 2 + 1, to: i * 2 + 2 }));
  assert.equal(parseStudy({ items: [mk({ chapters })] }).items[0].chapters.length, MAX_CHAPTERS);
});

test('parseStudy: restDays は実在する日だけ、重複なし、昇順', () => {
  const res = parseStudy({ items: [mk({ restDays: ['2026-12-05', '2026-12-03', '2026-12-05', '2026-02-30', 'x', 5] })] });
  assert.deepEqual(res.items[0].restDays, ['2026-12-03', '2026-12-05']);
});

test('parseStudy: done — 不正なものは捨てる', () => {
  const done = [
    { date: '2026-12-02', from: 1, to: 5 },
    { date: '2026-02-30', from: 1, to: 5 },
    { date: '2026-12-02', from: 0, to: 5 },
    { date: '2026-12-02', from: 6, to: 5 },
    { date: '2026-12-02', from: 1.5, to: 5 },
    { date: '2026-12-03', from: 7, to: 7 },
  ];
  const res = parseStudy({ items: [mk({ done })] });
  assert.deepEqual(res.items[0].done, [
    { date: '2026-12-02', from: 1, to: 5 },
    { date: '2026-12-03', from: 7, to: 7 },
  ]);
});

test('parseStudy: done は最大 MAX_DONE 件で、超えた分は後ろを捨てる', () => {
  const done = Array.from({ length: MAX_DONE + 10 }, (_, i) => ({ date: '2026-12-02', from: i + 1, to: i + 1 }));
  const out = parseStudy({ items: [mk({ done })] }).items[0].done;
  assert.equal(out.length, MAX_DONE);
  assert.equal(out[0].from, 1);
  assert.equal(out[MAX_DONE - 1].from, MAX_DONE);
});

test('parseStudy: chapters・restDays・done が配列でなければ空配列にし、項目は捨てない', () => {
  const res = parseStudy({ items: [mk({ chapters: 'x', restDays: null, done: {} })] });
  assert.equal(res.items.length, 1);
  assert.deepEqual(res.items[0].chapters, []);
  assert.deepEqual(res.items[0].restDays, []);
  assert.deepEqual(res.items[0].done, []);
});

test('nextStudyId: 最大 + 1。なければ st-1。st-数字以外は無視', () => {
  assert.equal(nextStudyId([]), 'st-1');
  assert.equal(nextStudyId([{ id: 'st-1' }, { id: 'st-7' }, { id: 'st-3' }]), 'st-8');
  assert.equal(nextStudyId([{ id: 'abc' }, { id: 'st-x' }]), 'st-1');
  assert.equal(nextStudyId([{ id: 'st-2' }, { id: 'zzz' }]), 'st-3');
});

test('totalProblems: 章ごとの to - from + 1 の合計 (すき間は数えない)', () => {
  assert.equal(totalProblems(mk()), 30);
  assert.equal(totalProblems(mk({ chapters: [{ name: 'a', from: 1, to: 10 }, { name: 'b', from: 21, to: 30 }] })), 20);
  assert.equal(totalProblems(mk({ chapters: [] })), 0);
});

test('solvedSet: 範囲の和集合。重なりは 1 回。章の外の番号も入る', () => {
  const item = mk({ done: [
    { date: '2026-12-01', from: 1, to: 5 },
    { date: '2026-12-02', from: 4, to: 8 },
    { date: '2026-12-03', from: 40, to: 41 }, // 章 (1〜30) の外
  ] });
  const s = solvedSet(item);
  assert.ok(s instanceof Set);
  assert.equal(s.size, 10);
  assert.ok(s.has(8) && s.has(40) && s.has(41));
  assert.ok(!s.has(9));
});

test('remainingProblems: 章の範囲の未解決数。重なる記入は 1 回、章の外は数えない', () => {
  assert.equal(remainingProblems(mk()), 30);
  const item = mk({ done: [
    { date: '2026-12-01', from: 1, to: 10 },
    { date: '2026-12-02', from: 6, to: 15 },
    { date: '2026-12-03', from: 31, to: 50 }, // 章の外
  ] });
  assert.equal(remainingProblems(item), 15);
});

test('remainingProblems: beforeKey より前の記入だけを数える (その日は含まない)', () => {
  const item = mk({ done: [
    { date: '2026-12-01', from: 1, to: 10 },
    { date: '2026-12-02', from: 11, to: 20 },
  ] });
  assert.equal(remainingProblems(item, '2026-12-01'), 30);
  assert.equal(remainingProblems(item, '2026-12-02'), 20);
  assert.equal(remainingProblems(item, '2026-12-03'), 10);
  assert.equal(remainingProblems(item, null), 10);
});

test('remainingProblems: すき間のある章。すき間の記入は数えない', () => {
  const item = mk({
    chapters: [{ name: 'a', from: 1, to: 10 }, { name: 'b', from: 21, to: 30 }],
    done: [{ date: '2026-12-01', from: 5, to: 25 }],
  });
  // 解いた 5〜10 (6 問) と 21〜25 (5 問) の 11 問。全 20 問
  assert.equal(remainingProblems(item), 9);
});

test('chapterProgress: 章の順のまま、章の範囲に入る解いた数', () => {
  const item = mk({
    chapters: [{ name: '2章', from: 31, to: 55 }, { name: '1章', from: 1, to: 30 }],
    done: [{ date: '2026-12-01', from: 25, to: 35 }, { date: '2026-12-02', from: 30, to: 32 }],
  });
  assert.deepEqual(chapterProgress(item), [
    { name: '2章', from: 31, to: 55, solved: 5, total: 25 },
    { name: '1章', from: 1, to: 30, solved: 6, total: 30 },
  ]);
});

test('studyDays: 両端を含み、休日を除く', () => {
  const item = mk();
  assert.equal(studyDays(item, '2026-12-01'), 10);
  assert.equal(studyDays(item, '2026-12-10'), 1); // 最終日
  assert.equal(studyDays(item, '2026-12-11'), 0); // 期間のあと
  assert.equal(studyDays(mk({ restDays: ['2026-12-05', '2026-12-10'] }), '2026-12-04'), 5); // 4,6,7,8,9
  assert.equal(studyDays(mk({ restDays: ['2026-12-10'] }), '2026-12-10'), 0);
});

test('studyDays: 期間の前から数えても start 以降だけ。月・年をまたぐ', () => {
  assert.equal(studyDays(mk(), '2026-11-20'), 10);
  const across = mk({ start: '2026-12-30', end: '2027-01-02' });
  assert.equal(studyDays(across, '2026-12-30'), 4);
  assert.equal(studyDays(across, '2027-01-01'), 2);
});

test('studyDays: うるう日を数える', () => {
  const item = mk({ start: '2028-02-27', end: '2028-03-01' });
  assert.equal(studyDays(item, '2028-02-27'), 4);
});

test('dailyQuota: 初日は ceil(残り / 日数)', () => {
  assert.equal(dailyQuota(mk(), '2026-12-01'), 3);
  assert.equal(dailyQuota(mk({ chapters: [{ name: 'a', from: 1, to: 31 }] }), '2026-12-01'), 4); // ceil(3.1)
});

test('dailyQuota: 最終日は残り全部', () => {
  assert.equal(dailyQuota(mk(), '2026-12-10'), 30);
});

test('dailyQuota: 休日を除いて割る。休日当日は 0', () => {
  const item = mk({ restDays: ['2026-12-05'] });
  assert.equal(dailyQuota(item, '2026-12-01'), 4); // ceil(30 / 9)
  assert.equal(dailyQuota(item, '2026-12-05'), 0);
});

test('dailyQuota: 期間の外は 0', () => {
  assert.equal(dailyQuota(mk(), '2026-11-30'), 0);
  assert.equal(dailyQuota(mk(), '2026-12-11'), 0);
});

test('dailyQuota: 残りの日数が 0 (最終日が休日) なら 0', () => {
  assert.equal(dailyQuota(mk({ restDays: ['2026-12-10'] }), '2026-12-10'), 0);
});

test('dailyQuota: 今日の始まりの残りが 0 なら 0', () => {
  const item = mk({ done: [{ date: '2026-12-01', from: 1, to: 30 }] });
  assert.equal(dailyQuota(item, '2026-12-02'), 0);
  assert.equal(dailyQuota(item, '2026-12-10'), 0);
});

test('dailyQuota: 今日の記入は今日の目標を変えず、明日の目標を下げる', () => {
  const before = mk();
  const after = mk({ done: [{ date: '2026-12-01', from: 1, to: 20 }] });
  assert.equal(dailyQuota(before, '2026-12-01'), 3);
  assert.equal(dailyQuota(after, '2026-12-01'), 3);   // 今日は変わらない
  assert.equal(dailyQuota(before, '2026-12-02'), 4);  // ceil(30 / 9)
  assert.equal(dailyQuota(after, '2026-12-02'), 2);   // ceil(10 / 9)。明日は下がる
});

test('dailyQuota: 今日より先の日付の記入は今日の目標に効かない', () => {
  const item = mk({ done: [{ date: '2026-12-05', from: 1, to: 30 }] });
  assert.equal(dailyQuota(item, '2026-12-01'), 3);
});

test('dailyQuota: 章の外の記入は目標に効かない', () => {
  const item = mk({ done: [{ date: '2026-12-01', from: 31, to: 100 }] });
  assert.equal(dailyQuota(item, '2026-12-02'), 4);
});

test('solvedOn: その日の記入の和集合。重なりは 1 回、章の外は数えない', () => {
  const item = mk({ done: [
    { date: '2026-12-02', from: 1, to: 10 },
    { date: '2026-12-02', from: 5, to: 12 },
    { date: '2026-12-02', from: 29, to: 35 }, // 29,30 だけが章の中
    { date: '2026-12-03', from: 13, to: 14 },
  ] });
  assert.equal(solvedOn(item, '2026-12-02'), 14);
  assert.equal(solvedOn(item, '2026-12-03'), 2);
  assert.equal(solvedOn(item, '2026-12-04'), 0);
});

test('dayPlan: 期間の初日・最終日・前後・休日・解いた数', () => {
  const item = mk({ restDays: ['2026-12-05'], done: [{ date: '2026-12-01', from: 1, to: 4 }] });
  assert.deepEqual(dayPlan(item, '2026-12-01'), { inPeriod: true, rest: false, solved: 4 });
  assert.deepEqual(dayPlan(item, '2026-12-10'), { inPeriod: true, rest: false, solved: 0 });
  assert.deepEqual(dayPlan(item, '2026-11-30'), { inPeriod: false, rest: false, solved: 0 });
  assert.deepEqual(dayPlan(item, '2026-12-11'), { inPeriod: false, rest: false, solved: 0 });
  assert.deepEqual(dayPlan(item, '2026-12-05'), { inPeriod: true, rest: true, solved: 0 });
});

test('toggleRestDay: 足す・外す。昇順を保ち、元は変えない', () => {
  const item = mk({ restDays: ['2026-12-03', '2026-12-07'] });
  const frozen = snap(item);
  const added = toggleRestDay(item, '2026-12-05');
  assert.deepEqual(added.restDays, ['2026-12-03', '2026-12-05', '2026-12-07']);
  const removed = toggleRestDay(added, '2026-12-03');
  assert.deepEqual(removed.restDays, ['2026-12-05', '2026-12-07']);
  assert.deepEqual(item, frozen);
  assert.notEqual(added, item);
});

test('toggleRestDay: 初日・最終日は足せる。期間の外や実在しない日付は元のまま', () => {
  const item = mk();
  assert.deepEqual(toggleRestDay(item, '2026-12-01').restDays, ['2026-12-01']);
  assert.deepEqual(toggleRestDay(item, '2026-12-10').restDays, ['2026-12-10']);
  assert.equal(toggleRestDay(item, '2026-11-30'), item);
  assert.equal(toggleRestDay(item, '2026-12-11'), item);
  assert.equal(toggleRestDay(item, '2026-12-32'), item);
  assert.equal(toggleRestDay(item, 'abc'), item);
});

test('addProgress: done の最後に足した新しい項目を返し、元は変えない', () => {
  const item = mk({ done: [{ date: '2026-12-01', from: 1, to: 5 }] });
  const frozen = snap(item);
  const next = addProgress(item, { date: '2026-12-02', from: 6, to: 10 });
  assert.deepEqual(next.done, [
    { date: '2026-12-01', from: 1, to: 5 },
    { date: '2026-12-02', from: 6, to: 10 },
  ]);
  assert.deepEqual(item, frozen);
  assert.notEqual(next, item);
});

test('addProgress: 章の全体の範囲の端 (最小の from・最大の to) は通り、すき間も通る', () => {
  const item = mk({ chapters: [{ name: 'a', from: 5, to: 10 }, { name: 'b', from: 21, to: 30 }] });
  assert.notEqual(addProgress(item, { date: '2026-12-01', from: 5, to: 30 }), null);
  assert.notEqual(addProgress(item, { date: '2026-12-01', from: 12, to: 15 }), null); // すき間
  assert.notEqual(addProgress(item, { date: '2026-12-01', from: 7, to: 7 }), null);
});

test('addProgress: 不正なら null', () => {
  const item = mk();
  const d = '2026-12-02';
  assert.equal(addProgress(item, { date: '2026-02-30', from: 1, to: 2 }), null);
  assert.equal(addProgress(item, { date: 'x', from: 1, to: 2 }), null);
  assert.equal(addProgress(item, { date: d, from: 1.5, to: 2 }), null);
  assert.equal(addProgress(item, { date: d, from: 1, to: 2.5 }), null);
  assert.equal(addProgress(item, { date: d, from: '1', to: 2 }), null);
  assert.equal(addProgress(item, { date: d, from: 0, to: 2 }), null);
  assert.equal(addProgress(item, { date: d, from: 5, to: 4 }), null);
  assert.equal(addProgress(item, { date: d, from: 1, to: 31 }), null);  // 最大の to を超える
  assert.equal(addProgress(mk({ chapters: [{ name: 'a', from: 5, to: 30 }] }), { date: d, from: 4, to: 6 }), null); // 最小の from を下回る
  assert.equal(addProgress(mk({ chapters: [] }), { date: d, from: 1, to: 2 }), null);
});

test('addProgress: done が MAX_DONE 件なら null。MAX_DONE - 1 件なら通る', () => {
  const mkDone = (n) => Array.from({ length: n }, () => ({ date: '2026-12-01', from: 1, to: 1 }));
  assert.equal(addProgress(mk({ done: mkDone(MAX_DONE) }), { date: '2026-12-02', from: 1, to: 2 }), null);
  assert.notEqual(addProgress(mk({ done: mkDone(MAX_DONE - 1) }), { date: '2026-12-02', from: 1, to: 2 }), null);
});

test('removeProgress: index 番目を消す。元は変えず、範囲外は元のまま', () => {
  const item = mk({ done: [
    { date: '2026-12-01', from: 1, to: 5 },
    { date: '2026-12-02', from: 6, to: 10 },
    { date: '2026-12-03', from: 11, to: 15 },
  ] });
  const frozen = snap(item);
  const next = removeProgress(item, 1);
  assert.deepEqual(next.done.map((d) => d.from), [1, 11]);
  assert.deepEqual(item, frozen);
  assert.deepEqual(removeProgress(item, 0).done.map((d) => d.from), [6, 11]);
  assert.deepEqual(removeProgress(item, 2).done.map((d) => d.from), [1, 6]);
  assert.equal(removeProgress(item, 3), item);
  assert.equal(removeProgress(item, -1), item);
});

test('タイムゾーン: 日付はローカルの暦の日で、TZ によって 1 日ずれない', async () => {
  // 別プロセスで TZ を変えて、同じ答えになることを確かめる
  const { execFileSync } = await import('node:child_process');
  const script = `
    import { studyDays, dailyQuota, toggleRestDay } from ${JSON.stringify(new URL('../src/study.js', import.meta.url).href)};
    const item = { id: 'st-1', title: 't', start: '2026-03-01', end: '2026-03-31', chapters: [{ name: 'a', from: 1, to: 31 }], restDays: [], done: [] };
    console.log(JSON.stringify([studyDays(item, '2026-03-01'), dailyQuota(item, '2026-03-01'), toggleRestDay(item, '2026-03-31').restDays]));
  `;
  const run = (tz) => execFileSync(process.execPath, ['--input-type=module', '-e', script], { env: { ...process.env, TZ: tz }, encoding: 'utf8' }).trim();
  const expected = '[31,1,["2026-03-31"]]';
  for (const tz of ['Pacific/Auckland', 'America/Los_Angeles', 'Asia/Tokyo', 'UTC']) {
    assert.equal(run(tz), expected, tz);
  }
});

// ---- 問題番号の上限 (MAX_PROBLEM) ----
// MAX_PROBLEM がまだ無くても、ほかのファイルのテストが読み込みで巻き込まれないよう、名前空間で読む
import * as studyNs from '../src/study.js';
const MP = studyNs.MAX_PROBLEM ?? 10000;

test('MAX_PROBLEM は 10000 で、named export されている', () => {
  assert.ok('MAX_PROBLEM' in studyNs);
  assert.equal(studyNs.MAX_PROBLEM, 10000);
});

test('parseStudy: 章の to が MAX_PROBLEM ちょうどなら残り、+1 なら捨てられる', () => {
  const ok = mk({ chapters: [{ name: '上限', from: MP - 9, to: MP }] });
  assert.deepEqual(parseStudy({ items: [ok] }), { items: [ok] });
  const over = mk({ chapters: [{ name: '超え', from: MP - 9, to: MP + 1 }] });
  assert.deepEqual(parseStudy({ items: [over] }).items[0].chapters, []);
});

test('parseStudy: done の to が MAX_PROBLEM ちょうどなら残り、+1 なら捨てられる', () => {
  const chapters = [{ name: '広い', from: 1, to: MP }];
  const ok = mk({ chapters, done: [{ date: '2026-12-02', from: MP - 4, to: MP }] });
  assert.deepEqual(parseStudy({ items: [ok] }), { items: [ok] });
  const over = mk({ chapters, done: [{ date: '2026-12-02', from: MP - 4, to: MP + 1 }] });
  assert.deepEqual(parseStudy({ items: [over] }).items[0].done, []);
});

test('parseStudy: 上限を超える章を捨てても、ほかの正しい章・item は残る', () => {
  const good = mk({ id: 'st-1', chapters: [
    { name: 'A', from: 1, to: 10 },
    { name: '超え', from: 11, to: MP + 1 },
    { name: 'B', from: 11, to: 20 },
  ] });
  const other = mk({ id: 'st-2' });
  const r = parseStudy({ items: [good, other] });
  assert.equal(r.items.length, 2);
  assert.deepEqual(r.items[0].chapters, [
    { name: 'A', from: 1, to: 10 },
    { name: 'B', from: 11, to: 20 },
  ]);
  assert.deepEqual(r.items[1], other);
});

test('parseStudy: 1-99999999999 を含む保存データでも、固まらずに戻り、その章は捨てられる', () => {
  const item = mk({
    chapters: [{ name: '巨大', from: 1, to: 99999999999 }, { name: 'A', from: 1, to: 5 }],
    done: [{ date: '2026-12-02', from: 1, to: 99999999999 }],
  });
  const r = parseStudy({ items: [item] });
  assert.deepEqual(r.items[0].chapters, [{ name: 'A', from: 1, to: 5 }]);
  assert.deepEqual(r.items[0].done, []);
});

test('addProgress: to が MAX_PROBLEM ちょうどなら通り、+1 なら null', () => {
  const item = mk({ chapters: [{ name: '広い', from: 1, to: MP }] });
  assert.notEqual(addProgress(item, { date: '2026-12-02', from: MP - 4, to: MP }), null);
  assert.equal(addProgress(item, { date: '2026-12-02', from: MP - 4, to: MP + 1 }), null);
  // 章そのものが上限を超えていても (parseStudy を通さない item)、to > MAX_PROBLEM の記入は null
  const huge = mk({ chapters: [{ name: '巨大', from: 1, to: MP + 1 }] });
  assert.equal(addProgress(huge, { date: '2026-12-02', from: MP, to: MP + 1 }), null);
});

// ---- ②-1: makeItem・updateItem・suggestRange ----
const input = (over = {}) => ({
  title: '数学', start: '2026-12-01', end: '2026-12-10',
  chapters: [{ name: '1章', from: 1, to: 30 }], ...over,
});
const reasonOf = (r) => (r.ok ? 'ok' : r.reason);

test('makeItem: 成功すると、id・title・期間・章・空の restDays と done を持つ item を返す', () => {
  const r = studyNs.makeItem(input(), 'st-7');
  assert.deepEqual(r, {
    ok: true,
    item: {
      id: 'st-7', title: '数学', start: '2026-12-01', end: '2026-12-10',
      chapters: [{ name: '1章', from: 1, to: 30 }], restDays: [], done: [],
    },
  });
});

test('makeItem: title と章の name の前後の空白を除き、章の順は入力のまま', () => {
  const r = studyNs.makeItem(input({
    title: '  数学  ',
    chapters: [{ name: ' 2章 ', from: 31, to: 40 }, { name: '\t1章\n', from: 1, to: 30 }],
  }), 'st-1');
  assert.equal(r.ok, true);
  assert.equal(r.item.title, '数学');
  assert.deepEqual(r.item.chapters, [{ name: '2章', from: 31, to: 40 }, { name: '1章', from: 1, to: 30 }]);
});

test('makeItem: reason ごとに、失敗の理由を返す', () => {
  const ch = [{ name: 'A', from: 1, to: 5 }];
  assert.deepEqual(studyNs.makeItem(input({ title: '   ' }), 'st-1'), { ok: false, reason: 'title' });
  assert.equal(reasonOf(studyNs.makeItem(input({ title: 'あ'.repeat(41) }), 'st-1')), 'title');
  assert.equal(reasonOf(studyNs.makeItem(input({ title: 'あ'.repeat(40) }), 'st-1')), 'ok');
  assert.equal(reasonOf(studyNs.makeItem(input({ start: '2026-02-30' }), 'st-1')), 'period');
  assert.equal(reasonOf(studyNs.makeItem(input({ end: 'xxxx' }), 'st-1')), 'period');
  assert.equal(reasonOf(studyNs.makeItem(input({ start: '2026-12-11', end: '2026-12-10' }), 'st-1')), 'period');
  assert.equal(reasonOf(studyNs.makeItem(input({ start: '2026-12-10', end: '2026-12-10' }), 'st-1')), 'ok');
  assert.equal(reasonOf(studyNs.makeItem(input({ chapters: [] }), 'st-1')), 'no-chapters');
  assert.equal(reasonOf(studyNs.makeItem(input({ chapters: 'x' }), 'st-1')), 'no-chapters');
  assert.equal(reasonOf(studyNs.makeItem(input({ chapters: undefined }), 'st-1')), 'no-chapters');
  for (const bad of [
    { name: '   ', from: 1, to: 5 },
    { name: 'あ'.repeat(41), from: 1, to: 5 },
    { name: 'A', from: 0, to: 5 },
    { name: 'A', from: 5, to: 4 },
    { name: 'A', from: 1.5, to: 5 },
    { name: 'A', from: 1, to: '5' },
  ]) {
    assert.equal(reasonOf(studyNs.makeItem(input({ chapters: [bad] }), 'st-1')), 'chapter', JSON.stringify(bad));
  }
  assert.equal(reasonOf(studyNs.makeItem(input({ chapters: [{ name: 'あ'.repeat(40), from: 1, to: 5 }] }), 'st-1')), 'ok');
  assert.equal(reasonOf(studyNs.makeItem(input({ chapters: [...ch, { name: 'B', from: 5, to: 8 }] }), 'st-1')), 'overlap');
  assert.equal(reasonOf(studyNs.makeItem(input({ chapters: [...ch, { name: 'B', from: 6, to: 8 }] }), 'st-1')), 'ok');
});

test('makeItem: 重なりは、先に出てきた章と比べる (順番が逆でも overlap)', () => {
  const r = studyNs.makeItem(input({ chapters: [{ name: 'B', from: 10, to: 20 }, { name: 'A', from: 1, to: 10 }] }), 'st-1');
  assert.deepEqual(r, { ok: false, reason: 'overlap' });
});

test('makeItem: reason の優先順は title → period → no-chapters → chapter → overlap → too-many', () => {
  const badCh = [{ name: '', from: 1, to: 5 }];
  assert.equal(reasonOf(studyNs.makeItem({ title: '', start: 'x', end: 'y', chapters: [] }, 'st-1')), 'title');
  assert.equal(reasonOf(studyNs.makeItem({ title: 'a', start: 'x', end: 'y', chapters: [] }, 'st-1')), 'period');
  assert.equal(reasonOf(studyNs.makeItem(input({ chapters: [] }), 'st-1')), 'no-chapters');
  // chapter と overlap が両方 → chapter
  assert.equal(reasonOf(studyNs.makeItem(input({
    chapters: [{ name: 'A', from: 1, to: 5 }, { name: 'B', from: 3, to: 8 }, ...badCh],
  }), 'st-1')), 'chapter');
  // overlap と too-many が両方 → overlap
  const many = Array.from({ length: MAX_CHAPTERS + 1 }, (_, i) => ({ name: `c${i}`, from: i * 2 + 1, to: i * 2 + 2 }));
  many[MAX_CHAPTERS] = { name: 'dup', from: 1, to: 2 };
  assert.equal(reasonOf(studyNs.makeItem(input({ chapters: many }), 'st-1')), 'overlap');
});

test('makeItem: 章は MAX_CHAPTERS 件ちょうどなら通り、+1 件で too-many', () => {
  const mkChapters = (n) => Array.from({ length: n }, (_, i) => ({ name: `c${i}`, from: i * 2 + 1, to: i * 2 + 2 }));
  assert.equal(studyNs.makeItem(input({ chapters: mkChapters(MAX_CHAPTERS) }), 'st-1').ok, true);
  assert.deepEqual(studyNs.makeItem(input({ chapters: mkChapters(MAX_CHAPTERS + 1) }), 'st-1'), { ok: false, reason: 'too-many' });
});

test('makeItem: to が MAX_PROBLEM ちょうどは通り、+1 は chapter', () => {
  assert.equal(studyNs.makeItem(input({ chapters: [{ name: 'A', from: 1, to: MP }] }), 'st-1').ok, true);
  assert.deepEqual(studyNs.makeItem(input({ chapters: [{ name: 'A', from: 1, to: MP + 1 }] }), 'st-1'), { ok: false, reason: 'chapter' });
});

test('makeItem: 渡した chapters の配列と要素を変えない', () => {
  const chapters = [{ name: ' 1章 ', from: 1, to: 5 }, { name: '2章', from: 6, to: 9 }];
  const before = snap(chapters);
  const r = studyNs.makeItem(input({ chapters }), 'st-1');
  assert.equal(r.ok, true);
  assert.deepEqual(chapters, before);
  assert.notEqual(r.item.chapters, chapters);
});

test('updateItem: id と done は元のまま、title・期間・章が新しくなる', () => {
  const item = mk({ id: 'st-3', done: [{ date: '2026-12-02', from: 1, to: 10 }] });
  const r = studyNs.updateItem(item, input({ title: ' 英語 ', start: '2026-12-01', end: '2026-12-20', chapters: [{ name: ' X ', from: 1, to: 50 }] }));
  assert.equal(r.ok, true);
  assert.equal(r.item.id, 'st-3');
  assert.equal(r.item.title, '英語');
  assert.equal(r.item.end, '2026-12-20');
  assert.deepEqual(r.item.chapters, [{ name: 'X', from: 1, to: 50 }]);
  assert.deepEqual(r.item.done, [{ date: '2026-12-02', from: 1, to: 10 }]);
});

test('updateItem: restDays は、新しい期間の外のものだけ消える (両端は残る)', () => {
  const item = mk({ restDays: ['2026-12-02', '2026-12-03', '2026-12-05', '2026-12-08', '2026-12-09'] });
  const r = studyNs.updateItem(item, input({ start: '2026-12-03', end: '2026-12-08' }));
  assert.equal(r.ok, true);
  assert.deepEqual(r.item.restDays, ['2026-12-03', '2026-12-05', '2026-12-08']);
});

test('updateItem: 元の item を変えない', () => {
  const item = mk({ restDays: ['2026-12-02', '2026-12-09'], done: [{ date: '2026-12-02', from: 1, to: 3 }] });
  const before = snap(item);
  const r = studyNs.updateItem(item, input({ title: '別', start: '2026-12-03', end: '2026-12-08', chapters: [{ name: 'Z', from: 1, to: 2 }] }));
  assert.equal(r.ok, true);
  assert.deepEqual(item, before);
  assert.notEqual(r.item, item);
});

test('updateItem: 検証の失敗は makeItem と同じ reason', () => {
  const item = mk();
  const cases = [
    input({ title: ' ' }),
    input({ start: '2026-12-11', end: '2026-12-10' }),
    input({ chapters: [] }),
    input({ chapters: [{ name: '', from: 1, to: 2 }] }),
    input({ chapters: [{ name: 'A', from: 1, to: 5 }, { name: 'B', from: 5, to: 6 }] }),
    input({ chapters: Array.from({ length: MAX_CHAPTERS + 1 }, (_, i) => ({ name: `c${i}`, from: i * 2 + 1, to: i * 2 + 2 })) }),
  ];
  for (const c of cases) {
    const expected = studyNs.makeItem(c, 'st-1');
    assert.equal(expected.ok, false);
    assert.deepEqual(studyNs.updateItem(item, c), { ok: false, reason: expected.reason });
  }
});

test('suggestRange: まだ解いていない最小の番号を from にする。to は dailyQuota ぶん伸びる', () => {
  // 30 問 / 10 日 → 目標 3 問
  assert.deepEqual(studyNs.suggestRange(mk(), '2026-12-01'), { from: 1, to: 3 });
});

test('suggestRange: 章にすき間があるとき、from は章の範囲の中の最小の未解決番号', () => {
  const item = mk({
    chapters: [{ name: 'A', from: 1, to: 5 }, { name: 'B', from: 10, to: 12 }],
    done: [{ date: '2026-12-01', from: 1, to: 5 }],
  });
  // 残り 3 問 / 10 日 → 目標 1 問
  assert.deepEqual(studyNs.suggestRange(item, '2026-12-02'), { from: 10, to: 10 });
});

test('suggestRange: 解いた範囲が先頭から続くとき、その次の番号から始まる', () => {
  const item = mk({ done: [{ date: '2026-12-02', from: 1, to: 10 }] });
  // 12-03 の目標: 残り 20 / 8 日 → 3 問
  assert.deepEqual(studyNs.suggestRange(item, '2026-12-03'), { from: 11, to: 13 });
});

test('suggestRange: 途中が穴あきのとき、いちばん小さい穴から始まる', () => {
  const item = mk({ done: [{ date: '2026-12-01', from: 1, to: 3 }, { date: '2026-12-01', from: 6, to: 8 }] });
  // 12-05: 残り 24 / 6 日 → 4 問。from=4、to=7
  assert.deepEqual(studyNs.suggestRange(item, '2026-12-05'), { from: 4, to: 7 });
});

test('suggestRange: 重なる記入や章の外の記入があっても、和集合で数える', () => {
  const item = mk({ done: [{ date: '2026-12-01', from: 1, to: 5 }, { date: '2026-12-01', from: 3, to: 8 }, { date: '2026-12-01', from: 100, to: 200 }] });
  assert.equal(studyNs.suggestRange(item, '2026-12-02').from, 9);
});

test('suggestRange: to は、from を含む章の最後で止まる', () => {
  const item = mk({
    chapters: [{ name: 'A', from: 1, to: 5 }, { name: 'B', from: 6, to: 30 }],
    done: [{ date: '2026-12-01', from: 1, to: 3 }],
  });
  // 12-02: 残り 27 / 9 日 → 3 問。from=4 だが A 章は 5 まで
  assert.deepEqual(studyNs.suggestRange(item, '2026-12-02'), { from: 4, to: 5 });
});

test('suggestRange: dailyQuota が 0 のとき (休日・期間の外) は from と同じ (1 問)', () => {
  assert.deepEqual(studyNs.suggestRange(mk({ restDays: ['2026-12-01'] }), '2026-12-01'), { from: 1, to: 1 });
  assert.deepEqual(studyNs.suggestRange(mk(), '2026-11-01'), { from: 1, to: 1 });
  assert.deepEqual(studyNs.suggestRange(mk(), '2027-01-01'), { from: 1, to: 1 });
});

test('suggestRange: 全部解いたら null、章がなければ null', () => {
  assert.equal(studyNs.suggestRange(mk({ done: [{ date: '2026-12-01', from: 1, to: 30 }] }), '2026-12-02'), null);
  assert.equal(studyNs.suggestRange(mk({
    chapters: [{ name: 'A', from: 1, to: 5 }, { name: 'B', from: 10, to: 12 }],
    done: [{ date: '2026-12-01', from: 1, to: 5 }, { date: '2026-12-01', from: 10, to: 12 }],
  }), '2026-12-02'), null);
  assert.equal(studyNs.suggestRange(mk({ chapters: [] }), '2026-12-02'), null);
});

test('suggestRange: 元の item を変えない', () => {
  const item = mk({ done: [{ date: '2026-12-02', from: 1, to: 10 }] });
  const before = snap(item);
  studyNs.suggestRange(item, '2026-12-03');
  assert.deepEqual(item, before);
});
