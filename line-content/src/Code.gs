/**
 * 患者さん向け LINE 配信コンテンツ管理アプリ
 *
 * 流れ:  ① ネタ集め（ジャンル別に Claude がテーマ案を出す）
 *       ② 原稿作成（テーマから LINE 用の文章を作り、医療広告ガイドラインの観点で自己チェック）
 *       ③ 承認（スタッフ・院長が文面を確認して承認）
 *       ④ 配信（LINE公式アカウントの友だち全員へ一斉配信。日時指定の予約配信も可）
 *
 * データは Google スプレッドシートに保存する。
 *   ジャンル : 発信するジャンルの一覧（追加・停止できる）
 *   ネタ帳   : テーマ案
 *   配信     : LINE 原稿と配信状況
 *
 * 初回のみ GAS エディタで setup() を実行すること。
 */

const SHEETS = {
  genres: {
    name: 'ジャンル',
    fields: ['id', 'name', 'description', 'active', 'sortOrder', 'createdAt', 'updatedAt', 'updatedBy'],
    headers: ['ID', 'ジャンル名', '説明・狙い', '有効', '並び順', '作成日時', '更新日時', '更新者'],
  },
  ideas: {
    name: 'ネタ帳',
    fields: ['id', 'genre', 'title', 'points', 'target', 'season', 'source', 'status', 'memo',
      'createdAt', 'updatedAt', 'updatedBy'],
    headers: ['ID', 'ジャンル', 'テーマ', '伝えたい要点', '対象の患者さん', '時期', '出どころ', '状態', 'メモ',
      '作成日時', '更新日時', '更新者'],
  },
  posts: {
    name: '配信',
    fields: ['id', 'ideaId', 'genre', 'title', 'body', 'checkNotes', 'status', 'scheduledAt',
      'approvedBy', 'approvedAt', 'sentAt', 'sentBy', 'lineRequestId', 'error',
      'createdAt', 'updatedAt', 'updatedBy'],
    headers: ['ID', 'ネタID', 'ジャンル', 'タイトル', '本文', 'ガイドラインチェック', '状態', '配信予定日時',
      '承認者', '承認日時', '配信日時', '配信者', 'LINEリクエストID', 'エラー',
      '作成日時', '更新日時', '更新者'],
  },
};

const NUMBER_FIELDS = ['sortOrder'];

const IDEA_STATUSES = ['アイデア', '原稿あり', '配信済み', '見送り'];
const POST_STATUSES = ['下書き', '承認済み', '配信予約', '配信中', '配信済み', 'エラー'];

/** 最初に入れておくジャンル（あとで画面から自由に変更できる） */
const DEFAULT_GENRES = [
  ['予防・定期検診', 'むし歯・歯周病の予防、定期検診の大切さ。来院の習慣づけ'],
  ['歯周病と全身の健康', '糖尿病・心疾患・誤嚥性肺炎など全身とのつながり'],
  ['セルフケア（歯みがき・フロス）', '正しいブラッシング、フロス・歯間ブラシ、歯みがき粉の選び方'],
  ['小児歯科・子どもの歯', '乳歯のむし歯予防、仕上げみがき、フッ素、シーラント、食習慣'],
  ['妊娠中・マタニティ', '妊娠中の口腔ケア、妊婦歯科健診、赤ちゃんへの影響'],
  ['矯正歯科', '歯並び・かみ合わせの相談の目安、装置の種類、治療中のケア'],
  ['インプラント・入れ歯・被せ物', '歯を失ったときの選択肢、長持ちさせるためのメンテナンス'],
  ['ホワイトニング・見た目', '歯の着色の原因、ホワイトニングの種類と注意点'],
  ['高齢者・口腔機能', 'オーラルフレイル、飲み込み・かむ力、入れ歯の手入れ'],
  ['食生活・生活習慣', 'ダラダラ食べ、甘い飲み物、喫煙、口呼吸、歯ぎしり'],
  ['季節・行事の話題', '新学期、夏休み、ハロウィン、年末年始など時期に合わせたお口の話'],
  ['医院からのお知らせ', '休診日、新しい設備、スタッフ紹介、予約方法の案内'],
];

// ───────────────────────── Web アプリ ─────────────────────────

function doGet() {
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('LINE配信コンテンツ | Mirai Dental')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

// ───────────────────────── 初期設定 ─────────────────────────

/**
 * データ保存用スプレッドシートを作成し、シートとヘッダーと初期ジャンルを準備する。
 * 既にある場合は不足しているシートだけを追加する（データは消さない）。
 */
function setup() {
  const props = PropertiesService.getScriptProperties();
  let ss;
  const existingId = props.getProperty('SPREADSHEET_ID');
  if (existingId) {
    ss = SpreadsheetApp.openById(existingId);
  } else {
    ss = SpreadsheetApp.create('Mirai Dental LINE配信コンテンツ');
    props.setProperty('SPREADSHEET_ID', ss.getId());
  }

  Object.keys(SHEETS).forEach(key => {
    const def = SHEETS[key];
    let sheet = ss.getSheetByName(def.name);
    if (!sheet) sheet = ss.insertSheet(def.name);
    sheet.getRange(1, 1, 1, def.headers.length)
      .setValues([def.headers])
      .setFontWeight('bold')
      .setBackground('#e6f4ea');
    sheet.setFrozenRows(1);
    sheet.getRange(2, 1, sheet.getMaxRows() - 1, def.headers.length).setNumberFormat('@');
  });

  const defaultSheet = ss.getSheetByName('シート1') || ss.getSheetByName('Sheet1');
  if (defaultSheet && ss.getSheets().length > 1) ss.deleteSheet(defaultSheet);

  if (readTable_('genres').length === 0) {
    DEFAULT_GENRES.forEach((g, i) => upsert_('genres', {
      name: g[0], description: g[1], active: 'TRUE', sortOrder: i + 1,
    }));
  }

  Logger.log('セットアップ完了: ' + ss.getUrl());
}

/**
 * 予約配信のトリガーを登録する（15分おきに予約済みの原稿を確認して配信）。
 * 予約配信を使う場合に、配信の責任者のアカウントで1回だけ実行する。
 */
function setupScheduleTrigger() {
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === 'sendScheduledPosts')
    .forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('sendScheduledPosts').timeBased().everyMinutes(15).create();
  Logger.log('予約配信トリガーを登録しました（15分おき）');
}

/** 接続テスト: Claude と LINE の設定を確認する（配信はしない） */
function testSetup() {
  Logger.log('Claude: ' + JSON.stringify(ClaudeService.ping()));
  Logger.log('LINE 公式アカウント: ' + JSON.stringify(LineService.getBotInfo()));
  Logger.log('今月の配信数: ' + JSON.stringify(LineService.getQuota()));
}

// ───────────────────────── 画面から呼ばれる API ─────────────────────────

function getAllData() {
  const props = PropertiesService.getScriptProperties();
  return {
    genres: readTable_('genres').sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0)),
    ideas: readTable_('ideas'),
    posts: readTable_('posts'),
    user: Session.getActiveUser().getEmail(),
    settings: {
      clinicName: props.getProperty('CLINIC_NAME') || '',
      reserveUrl: props.getProperty('RESERVE_URL') || '',
      hasClaude: !!props.getProperty('CLAUDE_API_KEY'),
      hasLine: !!props.getProperty('LINE_CHANNEL_ACCESS_TOKEN'),
      hasTestUsers: !!props.getProperty('LINE_TEST_USER_IDS'),
    },
  };
}

// ── ジャンル ──

function saveGenre(genre) {
  return withLock_(() => {
    if (!genre.name) throw new Error('ジャンル名は必須です');
    const dup = readTable_('genres').find(g => g.name === genre.name && g.id !== genre.id);
    if (dup) throw new Error(`ジャンル「${genre.name}」は既にあります`);
    if (genre.sortOrder === undefined || genre.sortOrder === '') {
      genre.sortOrder = readTable_('genres').length + 1;
    }
    upsert_('genres', genre);
    return getAllData();
  });
}

function deleteGenre(genreId) {
  return withLock_(() => {
    deleteWhere_('genres', r => r.id === genreId);
    return getAllData();
  });
}

// ── ネタ帳 ──

/**
 * Claude にテーマ案を出してもらい、ネタ帳に追加する。
 * @param {{genres: string[], count: number, month: string, request: string}} options
 */
function generateIdeas(options) {
  const genres = (options.genres || []).filter(Boolean);
  if (genres.length === 0) throw new Error('ジャンルを1つ以上選んでください');
  const count = Math.min(Math.max(Number(options.count) || 5, 1), 15);

  const all = readTable_('genres');
  const genreDefs = genres.map(name => all.find(g => g.name === name) || { name: name, description: '' });

  // 既出のテーマを渡して重複を避ける（新しいものから最大150件）
  const pastTitles = readTable_('ideas')
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
    .slice(0, 150)
    .map(i => `${i.genre}｜${i.title}`);

  const ideas = ClaudeService.generateIdeas({
    genres: genreDefs,
    count: count,
    month: options.month || currentMonthLabel_(),
    request: options.request || '',
    pastTitles: pastTitles,
    clinicName: PropertiesService.getScriptProperties().getProperty('CLINIC_NAME') || '',
  });

  return withLock_(() => {
    ideas.forEach(idea => {
      const genre = genres.includes(idea.genre) ? idea.genre : genres[0];
      upsert_('ideas', {
        genre: genre, title: idea.title, points: idea.points, target: idea.target,
        season: idea.season, source: 'AI', status: 'アイデア', memo: '',
      });
    });
    return getAllData();
  });
}

function saveIdea(idea) {
  return withLock_(() => {
    if (!idea.title) throw new Error('テーマは必須です');
    if (!idea.genre) throw new Error('ジャンルは必須です');
    if (!idea.status) idea.status = 'アイデア';
    if (!idea.source) idea.source = '手動';
    upsert_('ideas', idea);
    return getAllData();
  });
}

function deleteIdea(ideaId) {
  return withLock_(() => {
    deleteWhere_('ideas', r => r.id === ideaId);
    return getAllData();
  });
}

// ── 原稿 ──

/** ネタから LINE 原稿を作る（下書きとして保存） */
function draftPost(ideaId, extraRequest) {
  const idea = readTable_('ideas').find(i => i.id === ideaId);
  if (!idea) throw new Error('ネタが見つかりません');
  const props = PropertiesService.getScriptProperties();

  const draft = ClaudeService.draftPost({
    idea: idea,
    clinicName: props.getProperty('CLINIC_NAME') || '',
    reserveUrl: props.getProperty('RESERVE_URL') || '',
    style: props.getProperty('WRITING_STYLE') || '',
    request: extraRequest || '',
  });

  return withLock_(() => {
    const post = upsert_('posts', {
      ideaId: idea.id, genre: idea.genre, title: draft.title, body: draft.body,
      checkNotes: formatCheckNotes_(draft.checks), status: '下書き',
    });
    upsert_('ideas', Object.assign({}, idea, { status: '原稿あり' }));
    const data = getAllData();
    data.focusPostId = post.id;
    return data;
  });
}

/** 編集後の本文を、医療広告ガイドラインの観点でもう一度チェックする */
function recheckPost(postId, body) {
  const post = readTable_('posts').find(p => p.id === postId);
  if (!post) throw new Error('原稿が見つかりません');
  const checks = ClaudeService.checkGuideline(body);
  return withLock_(() => {
    upsert_('posts', Object.assign({}, post, { body: body, checkNotes: formatCheckNotes_(checks) }));
    return getAllData();
  });
}

function savePost(post) {
  return withLock_(() => {
    const current = post.id ? readTable_('posts').find(p => p.id === post.id) : null;
    if (current && ['配信中', '配信済み'].includes(current.status)) {
      throw new Error('配信済みの原稿は変更できません');
    }
    if (!post.body) throw new Error('本文は必須です');
    if (post.body.length > 5000) throw new Error('LINEのテキストは5000文字までです');
    const merged = Object.assign({}, current || { status: '下書き' }, post);
    // 本文を書き換えたら承認は取り消す（承認後の無断変更を防ぐ）
    if (current && current.body !== post.body && ['承認済み', '配信予約'].includes(current.status)) {
      merged.status = '下書き';
      merged.approvedBy = '';
      merged.approvedAt = '';
      merged.scheduledAt = '';
    }
    upsert_('posts', merged);
    return getAllData();
  });
}

function approvePost(postId) {
  return withLock_(() => {
    const post = mustFindPost_(postId);
    if (post.status !== '下書き' && post.status !== 'エラー') {
      throw new Error(`状態が「${post.status}」の原稿は承認できません`);
    }
    upsert_('posts', Object.assign({}, post, {
      status: '承認済み', approvedBy: Session.getActiveUser().getEmail() || '', approvedAt: nowText_(),
      error: '',
    }));
    return getAllData();
  });
}

/** 承認を取り消して下書きに戻す（予約も取り消す） */
function unapprovePost(postId) {
  return withLock_(() => {
    const post = mustFindPost_(postId);
    if (!['承認済み', '配信予約', 'エラー'].includes(post.status)) {
      throw new Error(`状態が「${post.status}」の原稿は戻せません`);
    }
    upsert_('posts', Object.assign({}, post, {
      status: '下書き', approvedBy: '', approvedAt: '', scheduledAt: '',
    }));
    return getAllData();
  });
}

function schedulePost(postId, scheduledAt) {
  return withLock_(() => {
    const post = mustFindPost_(postId);
    if (post.status !== '承認済み' && post.status !== '配信予約') {
      throw new Error('承認済みの原稿だけ予約できます');
    }
    const when = parseDateTime_(scheduledAt);
    if (!when) throw new Error('配信日時の形式が正しくありません');
    if (when.getTime() < Date.now() - 60 * 1000) throw new Error('過去の日時は指定できません');
    upsert_('posts', Object.assign({}, post, {
      status: '配信予約', scheduledAt: Utilities.formatDate(when, 'Asia/Tokyo', 'yyyy-MM-dd HH:mm'),
    }));
    return getAllData();
  });
}

function deletePost(postId) {
  return withLock_(() => {
    const post = mustFindPost_(postId);
    if (['配信中', '配信済み'].includes(post.status)) throw new Error('配信済みの原稿は削除できません（記録として残します）');
    deleteWhere_('posts', r => r.id === postId);
    const idea = readTable_('ideas').find(i => i.id === post.ideaId);
    const othersLeft = readTable_('posts').some(p => p.ideaId === post.ideaId);
    if (idea && idea.status === '原稿あり' && !othersLeft) {
      upsert_('ideas', Object.assign({}, idea, { status: 'アイデア' }));
    }
    return getAllData();
  });
}

/** テスト送信: スクリプトプロパティ LINE_TEST_USER_IDS の人にだけ送る */
function testSendPost(postId, body) {
  const post = mustFindPost_(postId);
  const ids = (PropertiesService.getScriptProperties().getProperty('LINE_TEST_USER_IDS') || '')
    .split(/[,\s]+/).filter(Boolean);
  if (ids.length === 0) {
    throw new Error('テスト送信先が未設定です（スクリプトプロパティ LINE_TEST_USER_IDS）');
  }
  const text = '【テスト送信】\n' + (body || post.body);
  ids.forEach(id => LineService.push(id, text));
  return `${ids.length}人にテスト送信しました`;
}

/** 承認済みの原稿を、今すぐ友だち全員に一斉配信する */
function sendPostNow(postId) {
  const post = mustFindPost_(postId);
  if (post.status !== '承認済み' && post.status !== '配信予約') {
    throw new Error('承認済みの原稿だけ配信できます');
  }
  broadcastPost_(postId, Session.getActiveUser().getEmail() || '');
  return getAllData();
}

/** LINE の今月の配信数（無料メッセージ数の残り確認用） */
function getLineStatus() {
  getSheet_('posts'); // スプレッドシートの権限がある人だけ見られるようにする
  return {
    quota: LineService.getQuota(),
    followers: LineService.getFollowers(),
  };
}

// ───────────────────────── 予約配信（トリガーから実行） ─────────────────────────

function sendScheduledPosts() {
  const now = Date.now();
  readTable_('posts')
    .filter(p => p.status === '配信予約' && p.scheduledAt)
    .filter(p => {
      const when = parseDateTime_(p.scheduledAt);
      return when && when.getTime() <= now;
    })
    .forEach(p => {
      try {
        broadcastPost_(p.id, '予約配信');
      } catch (e) {
        Logger.log(`予約配信エラー ${p.id}: ${e.message}`);
      }
    });
}

/**
 * 一斉配信の本体。二重配信を防ぐため、ロックの中で状態を「配信中」にしてから送る。
 * 同じ原稿には同じ再試行キーを使うので、通信が途中で切れて再送しても LINE 側で1回分になる。
 */
function broadcastPost_(postId, sentBy) {
  const post = withLock_(() => {
    const p = mustFindPost_(postId);
    if (p.status !== '承認済み' && p.status !== '配信予約') {
      throw new Error(`状態が「${p.status}」のため配信しません`);
    }
    const retryKey = p.lineRequestId || Utilities.getUuid();
    return upsert_('posts', Object.assign({}, p, { status: '配信中', lineRequestId: retryKey, error: '' }));
  });

  try {
    LineService.broadcast(post.body, post.lineRequestId);
  } catch (e) {
    withLock_(() => upsert_('posts', Object.assign({}, post, {
      status: 'エラー', error: String(e.message).substring(0, 500),
    })));
    throw e;
  }

  withLock_(() => {
    upsert_('posts', Object.assign({}, post, { status: '配信済み', sentAt: nowText_(), sentBy: sentBy }));
    const idea = readTable_('ideas').find(i => i.id === post.ideaId);
    if (idea) upsert_('ideas', Object.assign({}, idea, { status: '配信済み' }));
  });
}

// ───────────────────────── 補助 ─────────────────────────

function mustFindPost_(postId) {
  const post = readTable_('posts').find(p => p.id === postId);
  if (!post) throw new Error('原稿が見つかりません');
  return post;
}

function formatCheckNotes_(checks) {
  if (!checks || checks.length === 0) return '指摘なし';
  return checks.map(c => `[${c.level}] ${c.point}${c.suggestion ? ' → ' + c.suggestion : ''}`).join('\n');
}

function currentMonthLabel_() {
  return Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy年M月');
}

function nowText_() {
  return Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy-MM-dd HH:mm:ss');
}

/** 'yyyy-MM-dd HH:mm' または 'yyyy-MM-ddTHH:mm'（日本時間）を Date にする */
function parseDateTime_(text) {
  const m = String(text || '').match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
  if (!m) return null;
  // 日本時間 = UTC+9（夏時間なし）
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4] - 9, +m[5]));
}

// ───────────────────────── スプレッドシート操作 ─────────────────────────

function getSheet_(key) {
  const id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  if (!id) throw new Error('初期設定がされていません。GASエディタで setup() を実行してください');
  const sheet = SpreadsheetApp.openById(id).getSheetByName(SHEETS[key].name);
  if (!sheet) throw new Error(`シート「${SHEETS[key].name}」がありません。setup() を再実行してください`);
  return sheet;
}

function readTable_(key) {
  return readRows_(key).map(r => r.record);
}

function readRows_(key) {
  const fields = SHEETS[key].fields;
  const sheet = getSheet_(key);
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];
  const values = sheet.getRange(2, 1, lastRow - 1, fields.length).getValues();
  const rows = [];
  values.forEach((row, i) => {
    if (row[0] === '') return;
    const record = {};
    fields.forEach((f, j) => {
      let v = row[j];
      if (v instanceof Date) v = Utilities.formatDate(v, 'Asia/Tokyo', 'yyyy-MM-dd HH:mm');
      if (NUMBER_FIELDS.includes(f)) v = v === '' ? '' : Number(v);
      else v = String(v);
      record[f] = v;
    });
    rows.push({ record: record, rowNumber: i + 2 });
  });
  return rows;
}

function upsert_(key, obj) {
  const fields = SHEETS[key].fields;
  const sheet = getSheet_(key);
  const now = nowText_();
  const user = Session.getActiveUser().getEmail() || '';

  const ids = sheet.getLastRow() < 2 ? []
    : sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getValues().map(r => String(r[0]));
  const index = obj.id ? ids.indexOf(obj.id) : -1;

  const record = Object.assign({}, obj);
  if (index === -1) {
    record.id = record.id || Utilities.getUuid();
    record.createdAt = now;
  }
  record.updatedAt = now;
  record.updatedBy = user;

  const existing = index === -1 ? null
    : sheet.getRange(index + 2, 1, 1, fields.length).getValues()[0];
  const row = fields.map((f, i) => {
    if (f === 'createdAt' && existing) return existing[i];
    const v = record[f];
    return v === undefined || v === null ? '' : String(v);
  });

  const rowNumber = index === -1 ? sheet.getLastRow() + 1 : index + 2;
  sheet.getRange(rowNumber, 1, 1, fields.length).setNumberFormat('@').setValues([row]);
  if (existing) record.createdAt = String(existing[fields.indexOf('createdAt')]);
  return record;
}

function deleteWhere_(key, predicate) {
  const sheet = getSheet_(key);
  const rows = readRows_(key);
  for (let i = rows.length - 1; i >= 0; i--) {
    if (predicate(rows[i].record)) sheet.deleteRow(rows[i].rowNumber);
  }
}

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}
