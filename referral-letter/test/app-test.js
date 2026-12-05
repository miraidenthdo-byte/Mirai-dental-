// 紹介状アプリの動作確認: node referral-letter/test/app-test.js
const path = require('path');
const { chromium } = require('playwright');
const APP = 'file://' + path.resolve(__dirname, '..', 'index.html');
const MOCK = 'file://' + path.resolve(__dirname, 'mock-apotool.html');
let fail = 0;
const eq = (name, got, exp) => { const ok = JSON.stringify(got) === JSON.stringify(exp); if (!ok) fail++; console.log((ok ? '✅ ' : '❌ ') + name + (ok ? '' : `\n   got: ${JSON.stringify(got)}\n   exp: ${JSON.stringify(exp)}`)); };

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1500, height: 1000 } });
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(APP);

  // 1) ブックマークレットを模擬 Apotool 画面で実行し、コピーされる文字を取る
  const bm = await page.evaluate(() => bookmarkletSource(''));
  const mock = await browser.newPage();
  await mock.goto(MOCK);
  await mock.evaluate(() => { window.__copied = null; Object.defineProperty(navigator, 'clipboard', { value: { writeText: t => { window.__copied = t; return Promise.resolve(); } } }); window.alert = () => {}; });
  await mock.evaluate(src => { eval(src); }, decodeURIComponent(bm.slice('javascript:'.length)));
  await mock.waitForFunction(() => window.__copied);
  const copied = await mock.evaluate(() => window.__copied);
  console.log('--- コピーされた文字 ---\n' + copied + '\n---');
  eq('背景のカレンダーを含まない', /佐藤|鈴木/.test(copied), false);

  // 2) 読み取り
  const p = await page.evaluate(t => parsePatientText(t), copied);
  eq('Apotool 画面から読み取り', p, { no: '001234', name: '山田 太郎', kana: 'ヤマダ タロウ', birth: '1980/04/01', sex: '男', addr: '東京都世田谷区みらい1-2-3 みらいハイツ101', zip: '123-4567', tel: '090-1234-5678' });

  // 3) 同じ行に複数項目・和暦略記・コロン区切り
  eq('1行に複数項目', await page.evaluate(() => parsePatientText('患者番号：98765\n氏名 佐々木 花子 フリガナ ササキ ハナコ\n生年月日: H2.11.3 性別: 女\n住所\n大阪府大阪市北区1-1')),
    { no: '98765', name: '佐々木 花子', kana: 'ササキ ハナコ', birth: '1990/11/03', sex: '女', addr: '大阪府大阪市北区1-1' });

  // 4) 年齢・和暦
  eq('年齢（誕生日前日）', await page.evaluate(() => calcAge(new Date(1980, 3, 1), new Date(2026, 2, 31))), 45);
  eq('年齢（誕生日当日）', await page.evaluate(() => calcAge(new Date(1980, 3, 1), new Date(2026, 3, 1))), 46);
  eq('和暦', await page.evaluate(() => [wareki(new Date(2019, 4, 1)), wareki(new Date(1989, 0, 7)), wareki(new Date(2026, 11, 5))]), ['令和元年5月1日', '昭和64年1月7日', '令和8年12月5日']);

  // 5) CSV（Shift_JIS・姓名分割）
  const csv = '患者番号,姓,名,セイ,メイ,生年月日,性別,郵便番号,都道府県,住所\r\n1001,田中,一郎,タナカ,イチロウ,1975/02/03,男,111-2222,神奈川県,横浜市中区1-2\r\n1002,"高橋","さくら",タカハシ,サクラ,20010515,女,,東京都,東京都港区3-4\r\n';
  const pts = await page.evaluate(c => csvToPatients(parseCSV(c)), csv);
  eq('CSV 取り込み', pts, [
    { no: '1001', name: '田中 一郎', kana: 'タナカ イチロウ', birth: '1975/02/03', sex: '男', addr: '神奈川県横浜市中区1-2', zip: '111-2222' },
    { no: '1002', name: '高橋 さくら', kana: 'タカハシ サクラ', birth: '2001/05/15', sex: '女', addr: '東京都港区3-4' }]);
  const sjis = await page.evaluate(() => { const bytes = new Uint8Array([0x8a, 0xb3, 0x8e, 0xd2]); return decodeCSV(bytes.buffer); });
  eq('Shift_JIS の CSV', sjis, '患者');

  // 6) 音声の言葉の処理
  eq('音声: 欄の移動', await page.evaluate(() => processUtterance('紹介目的', {})), { cmd: 'move', id: 'c_purpose', name: '紹介目的' });
  eq('音声: 辞書と句点', await page.evaluate(() => processUtterance('右下6番 根先に透過像を認めます', { autoPeriod: true })), { text: '右下6番根尖に透過像を認めます。' });
  eq('音声: 改行', await page.evaluate(() => processUtterance('改行', { autoPeriod: true })), { text: '\n', raw: true });

  // 7) 画面: CSV を入れて患者番号で検索 → 自動入力、ハッシュ経由の読み込み
  await page.evaluate(c => { patientDB = csvToPatients(parseCSV(c)); }, csv);
  await page.fill('#p_no', '1001'); await page.press('#p_no', 'Enter');
  eq('患者番号で自動入力', await page.evaluate(() => [p_name.value, p_addr.value, p_age.value]), ['田中 一郎', '神奈川県横浜市中区1-2', await page.evaluate(() => calcAge(new Date(1975, 1, 3), new Date(l_date.value + 'T00:00:00')) + '歳')]);
  await page.goto(APP + '#apo=' + encodeURIComponent(copied));
  await page.waitForTimeout(300);
  eq('ブックマークレット経由（#apo=）で自動入力', await page.evaluate(() => [p_no.value, p_name.value, p_birth.value, p_addr.value, location.hash]), ['001234', '山田 太郎', '1980/04/01', '東京都世田谷区みらい1-2-3 みらいハイツ101', '']);

  // 8) 入力して画面と印刷を撮る
  await page.evaluate(() => {
    settings.doctor = '未来 太郎'; settings.addr = '（住所は設定で入力）'; settings.tel = '00-0000-0000';
    to_hosp.value = '〇〇大学病院'; to_dept.value = '口腔外科';
    c_dx.value = '右下8番 智歯周囲炎、水平埋伏智歯';
    c_purpose.value = '上記の診断にて抜歯をお願いしたく、ご紹介いたします。';
    c_history.value = '高血圧症（アムロジピン5mg 服用中）。アレルギーなし。';
    c_course.value = '2026年11月より右下智歯部の腫脹・疼痛を主訴に来院。\nパノラマX線にて右下8番の水平埋伏を認め、下顎管との近接が疑われます。\n抗菌薬投与にて消炎済みです。';
    document.querySelector('#attachChecks input').checked = true;
    refresh();
  });
  await page.screenshot({ path: process.env.OUT ? process.env.OUT + '/screen.png' : '/tmp/screen.png', fullPage: false });
  await page.emulateMedia({ media: 'print' });
  await page.screenshot({ path: process.env.OUT ? process.env.OUT + '/print.png' : '/tmp/print.png', fullPage: true });
  await page.pdf({ path: process.env.OUT ? process.env.OUT + '/print.pdf' : '/tmp/print.pdf', format: 'A4', printBackground: true });

  // 9) 音声入力の流れ（Chrome の音声認識を模擬）
  const vp = await browser.newPage();
  await vp.addInitScript(() => {
    class FakeSR { start() { window.__sr = this; } stop() { this.onend && 0; } }
    window.webkitSpeechRecognition = window.SpeechRecognition = FakeSR;
    window.__say = t => window.__sr.onresult({ resultIndex: 0, results: [Object.assign([{ transcript: t }], { isFinal: true })] });
  });
  await vp.goto(APP);
  await vp.evaluate(() => { localStorage.clear(); });
  await vp.reload();
  await vp.click('button.mic[data-for="c_course"]');
  for (const t of ['右下6番に打診痛を認めます', '改行', 'デンタルX線にて根先部に透過像', '紹介目的', '精査をお願いします', '余計な一文', '1文消して', '終わり'])
    await vp.evaluate(t => window.__say(t), t);
  eq('音声入力: 経過欄', await vp.inputValue('#c_course'), '右下6番に打診痛を認めます。\nデンタルX線にて根尖部に透過像。');
  eq('音声入力: 欄移動と取り消し', await vp.inputValue('#c_purpose'), '精査をお願いします。');
  eq('音声入力: 「終わり」で停止', await vp.evaluate(() => voice.on), false);

  eq('ページのエラーなし', errors, []);
  await browser.close();
  console.log(fail ? `\n${fail}件 失敗` : '\nすべて成功');
  process.exit(fail ? 1 : 0);
})();
