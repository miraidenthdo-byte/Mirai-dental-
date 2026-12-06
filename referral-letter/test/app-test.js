// 診療情報提供書アプリの動作確認: node referral-letter/test/app-test.js
const path = require('path');
const { chromium } = require('playwright');
const APP = 'file://' + path.resolve(__dirname, '..', 'index.html');
const OUT = process.env.OUT || '/tmp';
let fail = 0;
const eq = (name, got, exp) => { const ok = JSON.stringify(got) === JSON.stringify(exp); if (!ok) fail++; console.log((ok ? '✅ ' : '❌ ') + name + (ok ? '' : `\n   got: ${JSON.stringify(got)}\n   exp: ${JSON.stringify(exp)}`)); };

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1500, height: 1000 } });
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', d => d.accept());
  await page.goto(APP);
  await page.evaluate(() => localStorage.clear()); await page.reload();

  // 1) 十字の歯式：象限ごとの数字と線の位置
  const shape = sites => page.evaluate(s => {
    const div = document.createElement('div'); div.innerHTML = crossHTML(s);
    return [...div.querySelectorAll('tr')].map(tr => [...tr.children].map(td => td.textContent.replace(/ /g, '') + '[' + td.className + ']'));
  }, sites);
  eq('右下6 → 6┐（右と上に線）', await shape(['LR6']), [['6[R bR bT]']]);
  eq('左上1・2 → └12', await shape(['UL1', 'UL2']), [['12[L bL bB]']]);
  eq('右上7・6 → 76┘', await shape(['UR6', 'UR7']), [['76[R bR bB]']]);
  eq('上下左右（十字）', await shape(['UR1', 'UL1', 'LR8', 'LL6', 'LL7']), [['1[R bR bB]', '1[L bB]'], ['8[R bR]', '67[L]']]);
  eq('乳歯', await shape(['LLD', 'LLE']), [['DE[L bL bT]']]);
  eq('文字の表し方', await page.evaluate(() => sitesText(['UR6', 'UR7', 'LLC'])), '右上6・7番、左下C');

  // 2) 年齢・和暦
  eq('年齢', await page.evaluate(() => [calcAge(new Date(1980, 3, 1), new Date(2026, 2, 31)), calcAge(new Date(1980, 3, 1), new Date(2026, 3, 1))]), [45, 46]);
  eq('和暦', await page.evaluate(() => [wareki(new Date(2019, 4, 1)), wareki(new Date(1989, 0, 7))]), ['令和元年5月1日', '昭和64年1月7日']);
  eq('和暦の生年月日を読む', await page.evaluate(() => fmtDate(parseDateJP('S55.4.1'))), '1980/04/01');

  // 3) 歯列図で部位を選ぶ
  await page.click('[data-site="0"]');
  await page.click('[data-t="LR8"]'); await page.click('[data-t="LR7"]'); await page.click('[data-t="LR8"]'); await page.click('[data-t="LR8"]');
  eq('歯列図の表示', await page.textContent('#teethText'), '右下7・8番');
  await page.click('#teethOk');
  await page.fill('[data-dx="0"]', '智歯周囲炎、水平埋伏智歯');
  await page.click('#btnAddDx');
  await page.click('[data-site="1"]'); await page.check('#showDec'); await page.click('[data-t="ULC"]'); await page.click('#teethOk');
  await page.fill('[data-dx="1"]', '乳歯晩期残存');
  eq('傷病名の行', await page.evaluate(() => dxList), [{ sites: ['LR7', 'LR8'], name: '智歯周囲炎、水平埋伏智歯' }, { sites: ['ULC'], name: '乳歯晩期残存' }]);

  // 4) 紹介先のトグル：印刷で候補に入り、よく使う順・入力で絞り込み・押すと選択
  await page.evaluate(() => { window.print = () => {}; });
  const use = async (h, d, n) => { for (let i = 0; i < n; i++) { await page.fill('#to_hosp', h); await page.fill('#to_dept', d); await page.fill('#to_doc', ''); await page.click('#btnPrint'); } };
  await use('みらい市民病院', '歯科口腔外科', 1);
  await use('〇〇大学病院', '口腔外科', 3);
  await use('さくら内科クリニック', '内科', 2);
  const chips = () => page.$$eval('#destChips .chip', cs => cs.map(c => c.querySelector('span').textContent.trim().replace(/\s+/g, ' ') + (c.getAttribute('aria-pressed') === 'true' ? '★' : '')));
  eq('よく使う順に並ぶ（選択中に★）', await chips(), ['〇〇大学病院 口腔外科', 'さくら内科クリニック 内科★', 'みらい市民病院 歯科口腔外科']);
  await page.fill('#to_hosp', ''); await page.fill('#to_dept', '');
  await page.fill('#to_hosp', 'みらい');
  eq('入力で絞り込み', await chips(), ['みらい市民病院 歯科口腔外科']);
  await page.click('#destChips .chip');
  eq('押すと選択して入力', await page.evaluate(() => [to_hosp.value, to_dept.value]), ['みらい市民病院', '歯科口腔外科']);
  eq('選択中の表示', (await chips())[2], 'みらい市民病院 歯科口腔外科★');
  await page.click('#destChips .chip[aria-pressed="true"]');
  eq('もう一度押すと解除', await page.evaluate(() => to_hosp.value), '');

  // 5) 入力して印刷イメージ
  await page.click('#destChips .chip');
  await page.evaluate(() => {
    settings.doctor = '未来 太郎'; settings.tel = '00-0000-0000';
    p_name.value = '山田 太郎'; p_kana.value = 'ヤマダ タロウ'; p_birth.value = '1980/04/01'; p_sex.value = '男'; p_addr.value = '東京都世田谷区みらい1-2-3';
    c_purpose.value = '上記の診断にて抜歯をお願いしたく、ご紹介いたします。';
    c_history.value = '高血圧症（アムロジピン5mg 服用中）。アレルギーなし。';
    c_course.value = '2026年11月より右下智歯部の腫脹・疼痛を主訴に来院。\nパノラマX線にて右下8番の水平埋伏を認め、下顎管との近接が疑われます。';
    document.querySelector('#attachChecks input').checked = true; refresh();
  });
  eq('下書きが保存される', await page.evaluate(() => JSON.parse(localStorage.getItem('mrl_draft2')).dx.length), 2);
  await page.reload();
  eq('開き直しても残る', await page.evaluate(() => [p_name.value, dxList[0].sites]), ['山田 太郎', ['LR7', 'LR8']]);
  await page.evaluate(() => { settings.doctor = '未来 太郎'; renderPaper(); });
  await page.screenshot({ path: OUT + '/screen.png' });
  await page.click('[data-site="0"]'); await page.check('#showDec');
  await page.screenshot({ path: OUT + '/teeth.png' });
  await page.click('#teethCancel');
  await page.emulateMedia({ media: 'print' });
  await page.pdf({ path: OUT + '/print.pdf', format: 'A4', printBackground: true });
  const pages = require('fs').readFileSync(OUT + '/print.pdf', 'latin1').match(/\/Type\s*\/Page[^s]/g).length;
  eq('印刷は1枚', pages, 1);

  // 6) 定型文：保存・挿入・選択部分だけ保存・編集・書き出し／読み込み
  await page.emulateMedia({ media: 'screen' });
  await page.evaluate(() => { c_course.value = ''; refresh(); });
  await page.fill('#c_course', '消炎後、抜歯を予定しております。');
  await page.click('[data-tplsave="c_course"]');
  eq('欄の文章を定型文に保存', await page.evaluate(() => loadTpl().c_course), ['消炎後、抜歯を予定しております。']);
  await page.fill('#c_course', '初診時、右下智歯部に腫脹を認めました。抗菌薬を投与しました。');
  await page.evaluate(() => { const v = c_course.value; c_course.focus(); c_course.setSelectionRange(v.indexOf('抗菌薬'), v.length); });
  await page.click('[data-tplsave="c_course"]');
  eq('選択した部分だけ保存（新しいものが上）', await page.evaluate(() => loadTpl().c_course), ['抗菌薬を投与しました。', '消炎後、抜歯を予定しております。']);
  await page.evaluate(() => { const n = c_course.value.length; c_course.setSelectionRange(n, n); });
  await page.selectOption('[data-tplsel="c_course"]', '1');
  eq('選んだ定型文をカーソル位置に挿入（改行して）', await page.inputValue('#c_course'), '初診時、右下智歯部に腫脹を認めました。抗菌薬を投与しました。\n消炎後、抜歯を予定しております。');
  eq('挿入後は選択欄が元に戻る', await page.inputValue('[data-tplsel="c_course"]'), '');
  eq('最初から入っている定型文（既往歴）', (await page.evaluate(() => loadTpl().c_history))[0], '特記事項なし。');
  await page.click('#btnTpl'); await page.click('[data-tab="c_course"]');
  await page.fill('[data-ti="0"]', '抗菌薬（AMPC）を投与しました。');
  await page.click('[data-tdel="1"]');
  await page.click('#tplAdd'); await page.keyboard.type('経過観察中です。');
  await page.click('#tplClose');
  eq('定型文の編集・削除・追加', await page.evaluate(() => loadTpl().c_course), ['抗菌薬（AMPC）を投与しました。', '経過観察中です。']);
  eq('傷病名の候補（印刷で使った名前を記憶）', (await page.evaluate(() => loadTpl().dx)).includes('乳歯晩期残存'), true);
  await page.click('#btnTpl');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#tplExport')]);
  const exported = JSON.parse(require('fs').readFileSync(await dl.path(), 'utf8'));
  await page.click('#tplClose');
  eq('書き出し', [exported.templates.c_course.length, exported.dests.length], [2, 3]);
  const p2 = await browser.newPage(); p2.on('dialog', d => d.accept()); p2.on('pageerror', e => errors.push(e.message));
  await p2.goto(APP); await p2.evaluate(() => localStorage.clear()); await p2.reload();
  await p2.click('#btnTpl');
  const f = OUT + '/export.json'; require('fs').writeFileSync(f, JSON.stringify(exported));
  await p2.setInputFiles('#tplImport', f);
  await p2.waitForFunction(() => loadTpl().c_course.length === 2);
  eq('別のパソコンで読み込み', await p2.evaluate(() => [loadTpl().c_course, loadDests().length]), [['抗菌薬（AMPC）を投与しました。', '経過観察中です。'], 3]);
  await p2.click('#tplClose');
  await page.screenshot({ path: OUT + '/tpl.png' });
  await page.click('#btnTpl'); await page.click('[data-tab="c_history"]');
  await page.screenshot({ path: OUT + '/tpl-edit.png' });
  await page.click('#tplClose');

  eq('ページのエラーなし', errors, []);
  await browser.close();
  console.log(fail ? `\n${fail}件 失敗` : '\nすべて成功');
  process.exit(fail ? 1 : 0);
})();
