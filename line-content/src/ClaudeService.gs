/**
 * Claude API 連携（ネタ出し・原稿作成・医療広告ガイドラインの自己チェック）
 *
 * スクリプトプロパティ:
 *   CLAUDE_API_KEY  必須
 *   CLAUDE_MODEL    任意（既定: claude-opus-5-5）
 *   CLAUDE_EFFORT   任意（low / medium / high。既定: medium）
 */
const ClaudeService = {
  API_URL: 'https://api.anthropic.com/v1/messages',
  DEFAULT_MODEL: 'claude-opus-5-5',

  SYSTEM: `あなたは日本の歯科医院で、患者さん向けの情報発信を担当する歯科衛生士兼広報スタッフです。
LINE公式アカウントで友だち登録している患者さんに、役に立ち、来院のきっかけになる情報を届けます。

守ること:
- 医療広告ガイドライン（厚生労働省）と医療法に沿う。次の表現は使わない:
  「絶対」「必ず治る」「痛くない」「100%」「最高」「日本一」「最新」などの誇大・断定表現、
  他院との比較で優れていると示す表現、患者さんの体験談・口コミ、術前術後（ビフォーアフター）の写真や言及、
  費用を強調した誘引（「今だけ半額」など）、根拠のない効果の約束。
- 自由診療（矯正・インプラント・ホワイトニングなど）に触れるときは、効果に個人差があること、
  費用・期間・主なリスクは医院で説明することを添える。
- 不安をあおりすぎない。正確で、やさしく、専門用語にはかんたんな説明をつける。
- 診断はしない。「気になる症状があれば受診を」という形で案内する。`,

  /** ジャンル別のテーマ案を作る */
  generateIdeas(opts) {
    const genreList = opts.genres
      .map(g => `- ${g.name}${g.description ? '：' + g.description : ''}`).join('\n');
    const past = opts.pastTitles.length ? opts.pastTitles.join('\n') : '（まだありません）';

    const prompt = `${opts.clinicName ? '医院名: ' + opts.clinicName + '\n' : ''}配信する時期: ${opts.month}

次のジャンルで、LINE配信用のテーマ案を合計${opts.count}件出してください。
ジャンルが複数あるときは、なるべく偏らないように配分してください。

ジャンル:
${genreList}

これまでに出したテーマ（同じ・ほぼ同じ内容は避ける）:
${past}
${opts.request ? '\n追加の希望: ' + opts.request + '\n' : ''}
各テーマについて:
- genre: 上のジャンル名をそのまま
- title: 患者さんが読みたくなるテーマ（30文字以内）
- points: 伝えたい要点を2〜4個、「・」で始まる箇条書きで改行区切り
- target: 主に読んでほしい患者さん（例: 小さなお子さんのいる保護者、50代以上 など）
- season: 時期に合わせた理由。特になければ「通年」`;

    const schema = {
      type: 'object',
      properties: {
        ideas: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              genre: { type: 'string' },
              title: { type: 'string' },
              points: { type: 'string' },
              target: { type: 'string' },
              season: { type: 'string' },
            },
            required: ['genre', 'title', 'points', 'target', 'season'],
            additionalProperties: false,
          },
        },
      },
      required: ['ideas'],
      additionalProperties: false,
    };
    return this._call(prompt, schema, 8000).ideas;
  },

  /** テーマから LINE の原稿を作る */
  draftPost(opts) {
    const idea = opts.idea;
    const prompt = `次のテーマで、LINE公式アカウントから友だち全員に送るメッセージを1通作ってください。

ジャンル: ${idea.genre}
テーマ: ${idea.title}
伝えたい要点:
${idea.points}
対象の患者さん: ${idea.target}
時期: ${idea.season}
${opts.clinicName ? '医院名: ' + opts.clinicName : ''}
${opts.reserveUrl ? '予約ページ: ' + opts.reserveUrl : ''}
${opts.style ? '文体の希望: ' + opts.style : ''}
${opts.request ? '追加の希望: ' + opts.request : ''}

書き方:
- スマホで読みやすいように、1文を短く、2〜3行ごとに空行を入れる
- 全体で250〜450文字程度。最初の1〜2行で興味を引く（通知のプレビューに出る部分）
- 絵文字は2〜4個まで。見出しに【】を使ってよい
- 最後に、受診・相談・定期検診をやさしく案内する一文を入れる${opts.reserveUrl ? '（予約ページのURLをそのまま載せる）' : ''}
- マークダウン記法（**や#）は使わない（LINEでは表示されないため）

あわせて、書いた本文を医療広告ガイドラインの観点で自己チェックし、気になる点を checks に入れてください。
問題がなければ checks は空の配列にしてください。
- title: 管理用の短いタイトル（20文字以内）
- body: 送信する本文
- checks: level は「要修正」または「注意」、point は該当箇所と理由、suggestion は言い換え案`;

    return this._call(prompt, this._postSchema(), 6000);
  },

  /** 編集後の本文をチェックだけする */
  checkGuideline(body) {
    const prompt = `次の文章は歯科医院が LINE公式アカウントで患者さんに送るメッセージです。
医療広告ガイドライン・医療法の観点で、問題になりうる表現をチェックしてください。
誤った医学情報があればそれも指摘してください。問題がなければ checks は空の配列にしてください。
level は「要修正」または「注意」、point は該当箇所と理由、suggestion は言い換え案。

---
${body}
---`;
    const schema = {
      type: 'object',
      properties: { checks: this._postSchema().properties.checks },
      required: ['checks'],
      additionalProperties: false,
    };
    return this._call(prompt, schema, 3000).checks;
  },

  /** 接続確認 */
  ping() {
    const schema = {
      type: 'object',
      properties: { ok: { type: 'boolean' } },
      required: ['ok'],
      additionalProperties: false,
    };
    return this._call('接続テストです。ok を true にして返してください。', schema, 500, 'low');
  },

  _postSchema() {
    return {
      type: 'object',
      properties: {
        title: { type: 'string' },
        body: { type: 'string' },
        checks: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              level: { type: 'string', enum: ['要修正', '注意'] },
              point: { type: 'string' },
              suggestion: { type: 'string' },
            },
            required: ['level', 'point', 'suggestion'],
            additionalProperties: false,
          },
        },
      },
      required: ['title', 'body', 'checks'],
      additionalProperties: false,
    };
  },

  /**
   * Messages API を呼び、JSON スキーマどおりの結果を返す。
   * 安全上の理由で断られたときは、サーバー側で別のモデルに自動で切り替える（fallbacks: default）。
   */
  _call(prompt, schema, maxTokens, effortOverride) {
    const props = PropertiesService.getScriptProperties();
    const apiKey = props.getProperty('CLAUDE_API_KEY');
    if (!apiKey) throw new Error('CLAUDE_API_KEY が未設定です（スクリプトプロパティ）');

    const payload = {
      model: props.getProperty('CLAUDE_MODEL') || this.DEFAULT_MODEL,
      max_tokens: maxTokens,
      system: this.SYSTEM,
      output_config: {
        effort: effortOverride || props.getProperty('CLAUDE_EFFORT') || 'medium',
        format: { type: 'json_schema', schema: schema },
      },
      fallbacks: 'default',
      messages: [{ role: 'user', content: prompt }],
    };

    const response = UrlFetchApp.fetch(this.API_URL, {
      method: 'post',
      contentType: 'application/json',
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': '2026-10-21',
        'anthropic-beta': 'server-side-fallback-2026-07-01',
      },
      payload: JSON.stringify(payload),
      muteHttpExceptions: true,
    });

    const code = response.getResponseCode();
    const text = response.getContentText();
    if (code !== 200) {
      let message = text.substring(0, 300);
      try { message = JSON.parse(text).error.message; } catch (e) { /* そのまま */ }
      throw new Error(`Claude API エラー (${code}): ${message}`);
    }

    const result = JSON.parse(text);
    if (result.stop_reason === 'refusal') {
      throw new Error('Claude がこの依頼への回答を控えました。テーマや追加の希望を言い換えてお試しください');
    }
    if (result.stop_reason === 'max_tokens') {
      throw new Error('回答が長すぎて途中で切れました。件数を減らしてお試しください');
    }
    const block = (result.content || []).find(b => b.type === 'text');
    if (!block) throw new Error('Claude から回答がありませんでした');
    return JSON.parse(block.text);
  },
};
