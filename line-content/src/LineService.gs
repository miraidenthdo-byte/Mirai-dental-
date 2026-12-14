/**
 * LINE Messaging API 連携（LINE公式アカウントからの配信）
 *
 * ※ LINE Notify は2025年3月で終了したため、LINE公式アカウントの Messaging API を使う。
 *
 * スクリプトプロパティ:
 *   LINE_CHANNEL_ACCESS_TOKEN  必須（チャネルアクセストークン・長期）
 *   LINE_TEST_USER_IDS         任意（テスト送信先のユーザーID。カンマ区切りで複数可）
 */
const LineService = {
  API: 'https://api.line.me/v2/bot',

  /** 友だち全員に一斉配信する。retryKey が同じ再送は LINE 側で1回分として扱われる */
  broadcast(text, retryKey) {
    const res = this._fetch('/message/broadcast', 'post', {
      messages: [{ type: 'text', text: text }],
    }, retryKey);
    const code = res.getResponseCode();
    // 409 = 同じ再試行キーで既に受け付け済み（前回送れていた）→ 成功とみなす
    if (code === 200 || code === 409) return true;
    throw new Error(this._errorMessage(res));
  },

  /** 指定したユーザー1人に送る（テスト送信用） */
  push(userId, text) {
    const res = this._fetch('/message/push', 'post', {
      to: userId,
      messages: [{ type: 'text', text: text }],
    });
    if (res.getResponseCode() !== 200) throw new Error(this._errorMessage(res));
    return true;
  },

  /** 今月の配信上限と使用数 */
  getQuota() {
    const quota = this._json(this._fetch('/message/quota', 'get'));
    const used = this._json(this._fetch('/message/quota/consumption', 'get'));
    return {
      type: quota.type,            // none = 上限なし / limited = 上限あり
      limit: quota.value || null,  // 月の無料メッセージ数
      used: used.totalUsage || 0,
    };
  },

  /** 友だち数（前日時点。統計がまだ無いときは null） */
  getFollowers() {
    const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const date = Utilities.formatDate(yesterday, 'Asia/Tokyo', 'yyyyMMdd');
    try {
      const r = this._json(this._fetch('/insight/followers?date=' + date, 'get'));
      if (r.status !== 'ready') return null;
      return { followers: r.followers, targetedReaches: r.targetedReaches, blocks: r.blocks };
    } catch (e) {
      return null;
    }
  },

  getBotInfo() {
    const r = this._json(this._fetch('/info', 'get'));
    return { name: r.displayName, basicId: r.basicId };
  },

  _fetch(path, method, body, retryKey) {
    const token = PropertiesService.getScriptProperties().getProperty('LINE_CHANNEL_ACCESS_TOKEN');
    if (!token) throw new Error('LINE_CHANNEL_ACCESS_TOKEN が未設定です（スクリプトプロパティ）');
    const headers = { Authorization: 'Bearer ' + token };
    if (retryKey) headers['X-Line-Retry-Key'] = retryKey;
    const options = { method: method, headers: headers, muteHttpExceptions: true };
    if (body) {
      options.contentType = 'application/json';
      options.payload = JSON.stringify(body);
    }
    return UrlFetchApp.fetch(this.API + path, options);
  },

  _json(res) {
    if (res.getResponseCode() !== 200) throw new Error(this._errorMessage(res));
    return JSON.parse(res.getContentText());
  },

  _errorMessage(res) {
    const code = res.getResponseCode();
    let detail = res.getContentText().substring(0, 300);
    try {
      const j = JSON.parse(res.getContentText());
      detail = j.message + (j.details ? ' ' + JSON.stringify(j.details) : '');
    } catch (e) { /* そのまま */ }
    if (code === 429) detail = '今月の配信上限に達したか、送信が集中しています。 ' + detail;
    if (code === 401) detail = 'チャネルアクセストークンが正しくありません。 ' + detail;
    return `LINE API エラー (${code}): ${detail}`;
  },
};
