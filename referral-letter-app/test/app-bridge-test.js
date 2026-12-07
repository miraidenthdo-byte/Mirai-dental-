// iPad アプリ（ReferralLetter.swiftpm）とのつなぎ部分の確認: node referral-letter-app/test/app-bridge-test.js
//   Swift のファイルから「画面の読み込み前に実行するスクリプト」を取り出し、アプリの代わりにブラウザで動かして確かめる
const fs = require('fs'), path = require('path');
const { chromium, devices } = require('playwright');
const ROOT = path.resolve(__dirname, '..');
const SWIFT = fs.readFileSync(path.join(ROOT, 'ReferralLetter.swiftpm', 'ReferralLetterApp.swift'), 'utf8');
const WEB = path.join(ROOT, 'ReferralLetter.swiftpm', 'Web', 'index.html');
const SRC = path.resolve(ROOT, '..', 'referral-letter', 'index.html');
const OUT = process.env.OUT || '/tmp';
let fail = 0;
const eq = (name, got, exp) => { const ok = JSON.stringify(got) === JSON.stringify(exp); if (!ok) fail++; console.log((ok ? '✅ ' : '❌ ') + name + (ok ? '' : `\n   got: ${JSON.stringify(got)}\n   exp: ${JSON.stringify(exp)}`)); };

// Swift の文字列リテラル（"""…"""）を JavaScript に戻す
function bootstrap(saved) {
  const m = SWIFT.match(/func bootstrapScript\(\)[\s\S]*?return """\n([\s\S]*?)\n\s*"""/);
  if (!m) throw new Error('bootstrapScript が見つかりません');
  const indent = m[1].match(/^( *)/)[1].length;
  return m[1].split('\n').map(l => l.slice(indent)).join('\n').replace('\\(json)', JSON.stringify(saved)).replace(/\\\\/g, '\\');
}

(async () => {
  eq('アプリ内の画面が最新（sync-web.sh 済み）', fs.readFileSync(WEB, 'utf8') === fs.readFileSync(SRC, 'utf8'), true);

  const browser = await browser_();
  async function browser_() { return chromium.launch(); }
  const ctx = await browser.newContext({ ...devices['iPad Pro 11 landscape'] });
  const saved = {
    mrl_settings: JSON.stringify({ clinic: 'みらい歯科・矯正歯科', doctor: '未来 太郎', tel: '00-0000-0000' }),
    mrl_draft2: JSON.stringify({ to_hosp: '〇〇大学病院', to_dept: '口腔外科', p_name: '山田 太郎', p_era: '昭和', p_birth: '55.4.1', p_sex: '男', p_addr: '東京都世田谷区みらい1-2-3', c_purpose: '上記の診断にて抜歯をお願いしたく、ご紹介いたします。', c_course: '右下8番の水平埋伏を認めます。', dx: [{ sites: ['LR7', 'LR8'], name: '智歯周囲炎' }] }),
    other_key: 'アプリ外の値',
  };
  await ctx.addInitScript(() => {
    window.__posts = { store: [], print: [], share: [] };
    window.webkit = { messageHandlers: Object.fromEntries(['store', 'print', 'share'].map(n => [n, { postMessage: b => window.__posts[n].push(JSON.parse(JSON.stringify(b))) }])) };
  });
  await ctx.addInitScript(bootstrap(saved));
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message)); page.on('dialog', d => d.accept());
  await page.goto('file://' + WEB);

  eq('保存した内容が戻る', await page.evaluate(() => [p_name.value, p_age.value, document.querySelector('.cross') !== null]), ['山田 太郎', '46歳', true]);
  eq('アプリの中では「ホーム画面に追加」の案内を出さない', await page.evaluate(() => document.getElementById('a2hs').hidden), true);
  await page.evaluate(() => window.__posts.store.length = 0);
  await page.fill('#p_name', '山田 花子');
  const last = await page.evaluate(() => window.__posts.store.at(-1));
  eq('入力するとアプリに保存を知らせる（mrl_ の項目だけ）', [JSON.parse(last.mrl_draft2).p_name, 'other_key' in last, 'mrl_settings' in last], ['山田 花子', false, true]);

  await page.click('#btnPrint'); await page.waitForTimeout(200);
  const pr = await page.evaluate(() => window.__posts.print.at(-1));
  eq('印刷：印刷イメージをアプリに渡す', [!!pr, pr && pr.html.includes('診療情報提供書') && pr.html.includes('山田 花子'), pr && pr.css.includes('.paper')], [true, true, true]);
  eq('印刷した紹介先は候補に入る', await page.evaluate(() => loadDests().length), 1);

  await page.click('#btnTpl'); await page.click('#tplExport');
  const sh = await page.evaluate(() => window.__posts.share.at(-1));
  eq('書き出し：アプリの共有画面へ', [!!sh && /^紹介状_定型文_.*\.json$/.test(sh.name), sh && JSON.parse(sh.text).app], [true, 'mirai-referral-letter']);
  await page.click('#tplClose');

  // 次に開いたとき（アプリが保存したファイルの内容で起動）
  const stored = await page.evaluate(() => window.__posts.store.at(-1));
  const ctx2 = await browser.newContext({ ...devices['iPad Pro 11'] });
  await ctx2.addInitScript(() => { window.webkit = { messageHandlers: { store: { postMessage() {} }, print: { postMessage() {} }, share: { postMessage() {} } } }; });
  await ctx2.addInitScript(bootstrap(stored));
  const p2 = await ctx2.newPage(); p2.on('pageerror', e => errors.push(e.message));
  await p2.goto('file://' + WEB);
  eq('アプリを開き直しても残る（名前・紹介先の候補）', await p2.evaluate(() => [p_name.value, loadDests().length]), ['山田 花子', 1]);

  // アプリが作る印刷用ページ（A4・794×1123）を同じように作って、1枚に収まるか見る
  const pv = await browser.newPage({ viewport: { width: 794, height: 1123 } });
  await pv.setContent(`<!DOCTYPE html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=794, initial-scale=1"><style>${pr.css}</style><style>html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; } .paper { box-shadow: none !important; margin: 0 !important; }</style></head><body>${pr.html}</body></html>`);
  const box = await pv.evaluate(() => { const r = document.querySelector('.paper').getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), document.documentElement.scrollHeight]; });
  eq('印刷用ページ：A4 の幅で左上から（はみ出さない）', [box[0], box[1], box[2], box[3] <= 1123], [0, 0, 794, true]);
  await pv.screenshot({ path: OUT + '/app-print.png' });

  eq('ページのエラーなし', errors, []);
  await browser.close();
  console.log(fail ? `\n${fail}件 失敗` : '\nすべて成功');
  process.exit(fail ? 1 : 0);
})();
