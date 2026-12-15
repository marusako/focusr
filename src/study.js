// 学習の進行管理の決まりごと (画面 (DOM) に依存しない純粋な関数)。
// 項目の形: { id: 'st-1', title: '数学 青チャート', start: '2026-12-01', end: '2027-01-31',
//            chapters: [{ name: '1章 方程式', from: 1, to: 30 }], restDays: ['2026-12-24'],
//            done: [{ date: '2026-12-02', from: 1, to: 10 }] }
// - 日付は 'YYYY-MM-DD' (dateKey)。ローカルの暦の日として扱い、UTC 解釈には頼らない
// - 今日は引数で受け取る (Date.now() は使わない)
// - 'YYYY-MM-DD' は文字列のまま比べても日付の順になる

import { parseDateKey, toDateKey } from './calendar.js';

export const MAX_ITEMS = 50;
export const MAX_CHAPTERS = 100;
export const MAX_DONE = 2000;
export const MAX_TITLE_LENGTH = 40;
// 章の範囲を 1 問ずつ数えるので、巨大な範囲で画面が固まらないように通し番号に上限を置く
export const MAX_PROBLEM = 10000;

const STUDY_ID = /^st-(\d+)$/;

const isDate = (key) => typeof key === 'string' && parseDateKey(key) !== null;
const isRange = (from, to) => Number.isInteger(from) && Number.isInteger(to) && from >= 1 && from <= to && to <= MAX_PROBLEM;
const textLength = (text) => Array.from(text).length;

function parseChapters(raw) {
  if (!Array.isArray(raw)) return [];
  const result = [];
  for (const c of raw) {
    if (result.length >= MAX_CHAPTERS) break;
    if (!c || typeof c !== 'object' || typeof c.name !== 'string') continue;
    const name = c.name.trim();
    if (!name || textLength(name) > MAX_TITLE_LENGTH || !isRange(c.from, c.to)) continue;
    // 先に残った章とだけ比べる
    if (result.some((r) => c.from <= r.to && r.from <= c.to)) continue;
    result.push({ name, from: c.from, to: c.to });
  }
  return result;
}

function parseDone(raw) {
  if (!Array.isArray(raw)) return [];
  const result = [];
  for (const d of raw) {
    if (!d || typeof d !== 'object' || !isDate(d.date) || !isRange(d.from, d.to)) continue;
    result.push({ date: d.date, from: d.from, to: d.to });
  }
  // 上限は、不正な要素を除いたあとの先頭から
  return result.slice(0, MAX_DONE);
}

// 保存データ (localStorage) から読んだものを確かめる。正しい形の項目だけ残す
export function parseStudy(raw) {
  const rawItems = raw && typeof raw === 'object' && Array.isArray(raw.items) ? raw.items : [];
  const items = [];
  for (const it of rawItems) {
    if (items.length >= MAX_ITEMS) break;
    if (!it || typeof it !== 'object') continue;
    if (typeof it.id !== 'string' || !it.id || items.some((i) => i.id === it.id)) continue;
    const title = typeof it.title === 'string' ? it.title.trim() : '';
    if (!title || textLength(title) > MAX_TITLE_LENGTH) continue;
    if (!isDate(it.start) || !isDate(it.end) || it.start > it.end) continue;
    const restDays = Array.isArray(it.restDays) ? [...new Set(it.restDays.filter(isDate))].sort() : [];
    items.push({
      id: it.id,
      title,
      start: it.start,
      end: it.end,
      chapters: parseChapters(it.chapters),
      restDays,
      done: parseDone(it.done),
    });
  }
  return { items };
}

// 次の項目の ID。消した番号は使い回さない
export function nextStudyId(items) {
  const numbers = items.map((item) => Number(STUDY_ID.exec(item.id)?.[1] ?? 0));
  return `st-${Math.max(0, ...numbers) + 1}`;
}

export function totalProblems(item) {
  return item.chapters.reduce((sum, c) => sum + (c.to - c.from + 1), 0);
}

// 解いた問題の番号の集合 (章の範囲の外の番号も入る)。filter で数える記入を絞れる
export function solvedSet(item, filter = () => true) {
  const set = new Set();
  for (const d of item.done) {
    if (!filter(d)) continue;
    for (let n = d.from; n <= d.to; n++) set.add(n);
  }
  return set;
}

const inChapters = (item, n) => item.chapters.some((c) => n >= c.from && n <= c.to);
const countInChapters = (item, set) => [...set].filter((n) => inChapters(item, n)).length;

// 章の範囲の問題のうち、まだ解いていない数。beforeKey があれば、その日より前の記入だけを数える
export function remainingProblems(item, beforeKey = null) {
  const set = solvedSet(item, (d) => beforeKey === null || d.date < beforeKey);
  return totalProblems(item) - countInChapters(item, set);
}

export function chapterProgress(item) {
  const set = solvedSet(item);
  return item.chapters.map((c) => {
    let solved = 0;
    for (let n = c.from; n <= c.to; n++) if (set.has(n)) solved++;
    return { name: c.name, from: c.from, to: c.to, solved, total: c.to - c.from + 1 };
  });
}

// fromKey から end まで (両端を含む) の、休日でなく start 以降の日の数
export function studyDays(item, fromKey) {
  const first = parseDateKey(item.start < fromKey ? fromKey : item.start);
  const last = parseDateKey(item.end);
  if (!first || !last) return 0;
  const rest = new Set(item.restDays);
  let count = 0;
  for (let d = first; d <= last; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
    if (!rest.has(toDateKey(d))) count++;
  }
  return count;
}

// 今日の目標。今日の記入は今日の目標を変えない (明日の目標に効く)
export function dailyQuota(item, todayKey) {
  if (todayKey < item.start || todayKey > item.end || item.restDays.includes(todayKey)) return 0;
  const days = studyDays(item, todayKey);
  const remaining = remainingProblems(item, todayKey);
  if (days === 0 || remaining === 0) return 0;
  return Math.ceil(remaining / days);
}

// その日に解いた数 (記入の和集合。章の範囲の外は数えない)
export function solvedOn(item, dateKey) {
  return countInChapters(item, solvedSet(item, (d) => d.date === dateKey));
}

export function dayPlan(item, dateKey) {
  return {
    inPeriod: item.start <= dateKey && dateKey <= item.end,
    rest: item.restDays.includes(dateKey),
    solved: solvedOn(item, dateKey),
  };
}

// 休日の入り切り。期間の外や実在しない日は、元の item をそのまま返す
export function toggleRestDay(item, dateKey) {
  if (!isDate(dateKey) || dateKey < item.start || dateKey > item.end) return item;
  const restDays = item.restDays.includes(dateKey)
    ? item.restDays.filter((k) => k !== dateKey)
    : [...item.restDays, dateKey].sort();
  return { ...item, restDays };
}

// 進み具合を足す。正しくなければ null
export function addProgress(item, { date, from, to }) {
  if (!isDate(date) || !isRange(from, to)) return null;
  if (item.chapters.length === 0 || item.done.length >= MAX_DONE) return null;
  const min = Math.min(...item.chapters.map((c) => c.from));
  const max = Math.max(...item.chapters.map((c) => c.to));
  if (from < min || to > max) return null;
  return { ...item, done: [...item.done, { date, from, to }] };
}

export function removeProgress(item, index) {
  if (!Number.isInteger(index) || index < 0 || index >= item.done.length) return item;
  return { ...item, done: item.done.filter((_, i) => i !== index) };
}

// 項目の入力 (title・期間・章) を確かめて、整えた値を返す。失敗の理由は上から順に見て最初のもの
function validateInput({ title, start, end, chapters }) {
  const name = typeof title === 'string' ? title.trim() : '';
  if (!name || textLength(name) > MAX_TITLE_LENGTH) return { ok: false, reason: 'title' };
  if (!isDate(start) || !isDate(end) || start > end) return { ok: false, reason: 'period' };
  if (!Array.isArray(chapters) || chapters.length === 0) return { ok: false, reason: 'no-chapters' };
  const cleaned = [];
  for (const c of chapters) {
    const chapterName = c && typeof c.name === 'string' ? c.name.trim() : '';
    if (!chapterName || textLength(chapterName) > MAX_TITLE_LENGTH || !isRange(c.from, c.to)) {
      return { ok: false, reason: 'chapter' };
    }
    cleaned.push({ name: chapterName, from: c.from, to: c.to });
  }
  // 重なりは、先に出てきた章と比べる
  for (let i = 1; i < cleaned.length; i++) {
    if (cleaned.slice(0, i).some((r) => cleaned[i].from <= r.to && r.from <= cleaned[i].to)) {
      return { ok: false, reason: 'overlap' };
    }
  }
  if (cleaned.length > MAX_CHAPTERS) return { ok: false, reason: 'too-many' };
  return { ok: true, value: { title: name, start, end, chapters: cleaned } };
}

// 新しい項目を作る。入力が正しくなければ { ok: false, reason }
export function makeItem(input, id) {
  const result = validateInput(input);
  if (!result.ok) return result;
  return { ok: true, item: { id, ...result.value, restDays: [], done: [] } };
}

// 項目を直す。id と done は元のまま。休日は、新しい期間の外のものを捨てる
export function updateItem(item, input) {
  const result = validateInput(input);
  if (!result.ok) return result;
  const { start, end } = result.value;
  const restDays = item.restDays.filter((k) => k >= start && k <= end);
  return { ok: true, item: { ...item, ...result.value, restDays } };
}

// 記入フォームの初めの値。まだ解いていない最小の番号から、1 日の目標ぶん (最低 1 問)、章の終わりまで
export function suggestRange(item, dateKey) {
  const solved = solvedSet(item);
  let from = null;
  for (const c of item.chapters) {
    for (let n = c.from; n <= c.to; n++) {
      if (!solved.has(n) && (from === null || n < from)) from = n;
    }
  }
  if (from === null) return null;
  const chapter = item.chapters.find((c) => from >= c.from && from <= c.to);
  return { from, to: Math.min(chapter.to, from + Math.max(1, dailyQuota(item, dateKey)) - 1) };
}
