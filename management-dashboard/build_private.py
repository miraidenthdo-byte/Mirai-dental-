"""手元データを埋め込んだダッシュボードを private/ に作る（private/ は git 管理外）。
使い方: python3 build_private.py <monthly.csv> [period_detail.json] [treatment.csv]
"""
import sys, pathlib, html
here = pathlib.Path(__file__).parent
src = (here / "index.html").read_text(encoding="utf-8")
def put(s, tag_id, path):
    if not path: return s
    text = pathlib.Path(path).read_text(encoding="utf-8-sig").strip()
    if "</script" in text.lower(): raise SystemExit(f"{path}: 不正な内容")
    mark = f'id="{tag_id}" type='
    i = s.index(mark); j = s.index(">", i) + 1
    return s[:j] + "\n" + text + "\n" + s[j:]
args = sys.argv[1:] + [None, None, None]
out = put(src, "seed-monthly", args[0])
out = put(out, "seed-detail", args[1] or (here / "private/period_detail.json"))
out = put(out, "seed-treat", args[2])
(here / "private").mkdir(exist_ok=True)
dst = here / "private" / "dashboard_with_data.html"
dst.write_text(out, encoding="utf-8")
print(dst)
