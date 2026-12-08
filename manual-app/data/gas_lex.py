# Apps Script（HtmlService）は配信時に <script> の中の // コメントを消す。
# その処理はテンプレート文字列（`…`）を知らないため、テンプレートの中の ' で「文字列の中かどうか」がずれ、
# 本物の文字列の中の「https://…」を // コメントとみなして行末まで消すことがある（2026-12-08 の Unexpected EOF の原因）。
# 対策：<script> の中では、本物のコメント以外に「//」を書かない。文字列・テンプレートの中は「\/\/」にする（意味は同じ）。
import re

def _scan(src, gas):
    # gas=False：正しい字句解析。gas=True：Apps Script と同じ（` を知らない）解析。
    # 返り値：(コメントを消した文字列, コメント以外の場所にある // の位置と種類のリスト)
    out = []; i = 0; n = len(src); st = []; prev = ''; hits = []
    while i < n:
        c = src[i]; top = st[-1] if st else None
        if top in ("'", '"', '`', '/', '['):
            out.append(c)
            if c == '\\' and i + 1 < n: out.append(src[i + 1]); i += 2; continue
            if src.startswith('//', i) and top != '/': hits.append((i, top))
            if top == '/' and c == '[': st.append('[')
            elif top == '[' and c == ']': st.pop()
            elif top == '/' and c == '/': st.pop(); prev = 'a'
            elif top == '`' and not gas and src.startswith('${', i): out.append('{'); st.append('{'); i += 2; continue
            elif c == top and top in "'\"`": st.pop(); prev = 'a'
            i += 1; continue
        if src.startswith('//', i):
            j = src.find('\n', i); i = n if j < 0 else j; continue
        if c in "'\"" or (c == '`' and not gas): st.append(c); out.append(c); i += 1; continue
        if c == '/' and (prev == '' or prev in '(,=:[!&|?{};+-*%<>~^'):
            st.append('/'); out.append(c); i += 1; continue
        if c == '{' and not gas: st.append('{c')
        elif c == '}' and st and st[-1] == '{': st.pop(); out.append(c); i += 1; prev = 'a'; continue
        elif c == '}' and st and st[-1] == '{c': st.pop()
        out.append(c)
        if not c.isspace(): prev = c
        i += 1
    return ''.join(out), hits

def strip_gas(src): return _scan(src, True)[0]
def strip_ok(src): return _scan(src, False)[0]

def escape_slashes(src):
    # 文字列・テンプレートの中の // を \/\/ に（正規表現の中は [/] に）
    _, hits = _scan(src, False)
    s = list(src)
    for i, kind in sorted(hits, reverse=True):
        if s[i] != '/' or s[i + 1] != '/': continue
        s[i:i + 2] = list('\\/\\/') if kind in ("'", '"', '`') else list('[/]/') if kind == '[' else list('//')
    return ''.join(s)
