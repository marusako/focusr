import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEV_CODE_BASE, devVersionCode, devApkUpdate, apkUpdate } from '../src/mobile-update.js';

const REPO = 'https://github.com/marusako/focusr';

// releases/tags/dev の答えを模した普通のオブジェクト
const devRelease = (names, extra = {}) => ({
  tag_name: 'dev',
  html_url: `${REPO}/releases/tag/dev`,
  draft: false,
  prerelease: true,
  assets: names.map((name) => ({ name, browser_download_url: `${REPO}/releases/download/dev/${name}` })),
  ...extra,
});
const url = (name) => `${REPO}/releases/download/dev/${name}`;

test('DEV_CODE_BASE は 1000000', () => {
  assert.equal(DEV_CODE_BASE, 1000000);
});

test('devVersionCode: 1 と 899999 は DEV_CODE_BASE + 通し番号', () => {
  assert.equal(devVersionCode(1), DEV_CODE_BASE + 1);
  assert.equal(devVersionCode(57), 1000057);
  assert.equal(devVersionCode(899999), DEV_CODE_BASE + 899999);
});

test('devVersionCode: 0・900000・小数・文字列・負の数・NaN は Error を投げる', () => {
  assert.throws(() => devVersionCode(0), Error);
  assert.throws(() => devVersionCode(900000), Error);
  assert.throws(() => devVersionCode(1.5), Error);
  assert.throws(() => devVersionCode('5'), Error);
  assert.throws(() => devVersionCode(-1), Error);
  assert.throws(() => devVersionCode(NaN), Error);
  assert.throws(() => devVersionCode(undefined), Error);
});

test('devApkUpdate: 自分より大きい N があれば、version・page・apk を返す', () => {
  assert.deepEqual(devApkUpdate(devRelease(['focusr-dev-6.apk']), 1000005), {
    version: 'dev-6',
    page: `${REPO}/releases/tag/dev`,
    apk: url('focusr-dev-6.apk'),
  });
});

test('devApkUpdate: N が自分と同じ・小さいときは null', () => {
  assert.equal(devApkUpdate(devRelease(['focusr-dev-5.apk']), 1000005), null, '同じ');
  assert.equal(devApkUpdate(devRelease(['focusr-dev-4.apk']), 1000005), null, '小さい');
});

test('devApkUpdate: 資産が複数なら、自分より大きいもののうち最大の N を選ぶ', () => {
  const r = devRelease(['focusr-dev-4.apk', 'focusr-dev-9.apk', 'focusr-dev-12.apk', 'focusr-dev-7.apk']);
  const result = devApkUpdate(r, 1000005);
  assert.equal(result.version, 'dev-12', '文字の並びではなく数で比べる (12 > 9)');
  assert.equal(result.apk, url('focusr-dev-12.apk'));
});

test('devApkUpdate: 名前がおかしい資産は無視する', () => {
  for (const name of ['focusr-dev-abc.apk', 'focusr-1.0.0.apk', 'focusr-dev-5.apk.sha', 'focusr-dev-.apk', 'xfocusr-dev-9.apk', 'focusr-dev-9.apk.zip', 'latest.yml']) {
    assert.equal(devApkUpdate(devRelease([name]), 1000001), null, name);
  }
  // おかしい資産が混ざっていても、正しい資産は選ばれる
  const r = devRelease(['focusr-dev-abc.apk', 'focusr-dev-99.apk.sha', 'focusr-dev-8.apk']);
  assert.equal(devApkUpdate(r, 1000005).version, 'dev-8');
});

test('devApkUpdate: URL がおかしい資産 (別のリポジトリ・http:) は無視する', () => {
  const other = devRelease(['focusr-dev-9.apk']);
  other.assets[0].browser_download_url = 'https://github.com/someone/other/releases/download/dev/focusr-dev-9.apk';
  assert.equal(devApkUpdate(other, 1000005), null, '別のリポジトリ');
  const http = devRelease(['focusr-dev-9.apk']);
  http.assets[0].browser_download_url = 'http://github.com/marusako/focusr/releases/download/dev/focusr-dev-9.apk';
  assert.equal(devApkUpdate(http, 1000005), null, 'http:');
  const notDownload = devRelease(['focusr-dev-9.apk']);
  notDownload.assets[0].browser_download_url = `${REPO}/raw/main/focusr-dev-9.apk`;
  assert.equal(devApkUpdate(notDownload, 1000005), null, 'releases/download/ ではない');
  // 一方がおかしくても、もう一方は選ばれる
  const mixed = devRelease(['focusr-dev-20.apk', 'focusr-dev-8.apk']);
  mixed.assets[0].browser_download_url = 'https://example.com/focusr-dev-20.apk';
  assert.equal(devApkUpdate(mixed, 1000005).version, 'dev-8');
});

test('devApkUpdate: release が空・draft・prerelease でない・assets が配列でない・html_url がおかしいときは null', () => {
  const good = ['focusr-dev-9.apk'];
  assert.equal(devApkUpdate(null, 1000005), null);
  assert.equal(devApkUpdate(undefined, 1000005), null);
  assert.equal(devApkUpdate({}, 1000005), null);
  assert.equal(devApkUpdate({ message: 'API rate limit exceeded' }, 1000005), null);
  assert.equal(devApkUpdate(devRelease(good, { draft: true }), 1000005), null, 'draft');
  assert.equal(devApkUpdate(devRelease(good, { prerelease: false }), 1000005), null, 'prerelease でない');
  assert.equal(devApkUpdate(devRelease(good, { assets: null }), 1000005), null, 'assets が null');
  assert.equal(devApkUpdate(devRelease(good, { assets: {} }), 1000005), null, 'assets が配列でない');
  assert.equal(devApkUpdate(devRelease(good, { html_url: 'https://example.com/releases/tag/dev' }), 1000005), null, '別の場所の html_url');
  assert.equal(devApkUpdate(devRelease(good, { html_url: 'https://github.com/someone/other/releases/tag/dev' }), 1000005), null, '別のリポジトリの html_url');
  assert.equal(devApkUpdate(devRelease([]), 1000005), null, '資産がない');
});

test('devApkUpdate: currentBuild は文字列でも数値でも同じ結果になる', () => {
  const r = devRelease(['focusr-dev-6.apk']);
  assert.equal(devApkUpdate(r, '1000005').version, 'dev-6');
  assert.equal(devApkUpdate(r, 1000005).version, 'dev-6');
  assert.deepEqual(devApkUpdate(r, '1000005'), devApkUpdate(r, 1000005));
  assert.equal(devApkUpdate(r, '1000006'), null, '文字列でも同じ番号なら null');
});

test('devApkUpdate: 前の作りの値 (200200) は、自分の通し番号 0 として扱う', () => {
  const r = devRelease(['focusr-dev-1.apk', 'focusr-dev-3.apk']);
  assert.equal(devApkUpdate(r, 200200).version, 'dev-3');
  assert.equal(devApkUpdate(r, '200200').version, 'dev-3');
  assert.equal(devApkUpdate(r, 0).version, 'dev-3', '0 も整数なので 0 として扱う');
  assert.equal(devApkUpdate(devRelease(['focusr-dev-0.apk']), 200200), null, 'N=0 は 0 より大きくない');
});

test('devApkUpdate: currentBuild が整数にできないとき (abc・負の数・小数) は null', () => {
  const r = devRelease(['focusr-dev-9.apk']);
  assert.equal(devApkUpdate(r, 'abc'), null);
  assert.equal(devApkUpdate(r, -1), null);
  assert.equal(devApkUpdate(r, '-1'), null);
  assert.equal(devApkUpdate(r, 1.5), null);
  assert.equal(devApkUpdate(r, '1.5'), null);
  assert.equal(devApkUpdate(r, NaN), null);
  assert.equal(devApkUpdate(r, undefined), null);
  assert.equal(devApkUpdate(r, null), null);
});

test('完成版の apkUpdate は、プレリリースの dev の答えを null にする (混ざらない)', () => {
  const r = devRelease(['focusr-dev-9.apk', 'focusr-9.9.9.apk']);
  assert.equal(apkUpdate(r, '0.2.0'), null);
});
