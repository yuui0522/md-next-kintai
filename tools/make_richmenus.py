"""リッチメニュー画像（2500x1686）を6種類作る: python3 tools/make_richmenus.py"""
from PIL import Image, ImageDraw, ImageFont
import os

FONT = os.environ.get("FONT", "/usr/share/fonts/truetype/ipafont-gothic/ipag.ttf")
OUT = os.path.join(os.path.dirname(__file__), "..", "docs", "richmenu")
W, H, STRIP = 2500, 1686, 236
ROW = (H - STRIP) // 2
C = W / 3
f = lambda s: ImageFont.truetype(FONT, s)

GREEN, BLUE, ORANGE, PURPLE, TEAL, GREY = "#1f9d55", "#2f6fdf", "#d97706", "#9333ea", "#0e7490", "#4b5563"
ADMIN = [("今日の状況", "#b91c1c"), ("承認待ち", "#c2410c"), ("確認が必要", "#a16207"), ("メンバー管理", "#1d4ed8"), ("月の集計", "#7c3aed"), ("スプレッド\nシート", "#15803d")]

def button(d, box, label, color, size=None):
    x0, y0, x1, y1 = box
    d.rounded_rectangle((x0 + 14, y0 + 14, x1 - 14, y1 - 14), radius=46, fill=color)
    lines = label.split("\n")
    s = size or (150 if len(label) <= 2 else 112 if len(label) <= 5 else 96)
    font = f(s)
    total = len(lines) * s * 1.15
    for i, line in enumerate(lines):
        d.text(((x0 + x1) / 2, (y0 + y1) / 2 - total / 2 + s * 0.58 + i * s * 1.15), line, font=font, fill="white", anchor="mm")

def member_grid(d, six):
    y1, y2 = STRIP, STRIP + ROW
    if six:
        button(d, (0, y1, C, y2), "出勤", GREEN); button(d, (C, y1, 2 * C, y2), "退勤", BLUE); button(d, (2 * C, y1, W, y2), "連絡", ORANGE)
    else:
        button(d, (0, y1, 2 * C, y2), "出勤", GREEN, 170); button(d, (2 * C, y1, W, y2), "連絡", ORANGE)
    button(d, (0, y2, C, H), "休み申請", PURPLE); button(d, (C, y2, 2 * C, H), "その他の\n申請", TEAL); button(d, (2 * C, y2, W, H), "自分の記録", GREY)

def admin_grid(d):
    for i, (label, color) in enumerate(ADMIN):
        r, c = divmod(i, 3)
        button(d, (c * C, STRIP + r * ROW, (c + 1) * C, STRIP + (r + 1) * ROW), label, color)

def help_strip(d, x0, x1):
    d.rectangle((x0, 0, x1, STRIP), fill="#fff4cc")
    d.text(((x0 + x1) / 2, STRIP / 2), "？ 使い方・困ったとき" if x1 - x0 > 1000 else "？ 使い方", font=f(84 if x1 - x0 > 1000 else 72), fill="#5c3d00", anchor="mm")

def tabs(d, active):
    for i, label in enumerate(["自分の勤怠", "管理者"]):
        x0, x1 = i * 1000, (i + 1) * 1000
        on = (i == 0 and active == "me") or (i == 1 and active == "adm")
        d.rectangle((x0, 0, x1, STRIP), fill="#ffffff" if on else "#cfd6de")
        d.text(((x0 + x1) / 2, STRIP / 2 - 6), label, font=f(88), fill="#16181c" if on else "#5a6470", anchor="mm")
        if on: d.rectangle((x0, STRIP - 22, x1, STRIP), fill="#1fae5b")
    help_strip(d, 2000, W)

def make(name, draw):
    img = Image.new("RGB", (W, H), "#ffffff")
    draw(ImageDraw.Draw(img))
    img.save(os.path.join(OUT, name + ".png"), optimize=True)

os.makedirs(OUT, exist_ok=True)
make("member6", lambda d: (help_strip(d, 0, W), member_grid(d, True)))
make("member5", lambda d: (help_strip(d, 0, W), member_grid(d, False)))
make("adminMe6", lambda d: (tabs(d, "me"), member_grid(d, True)))
make("adminMe5", lambda d: (tabs(d, "me"), member_grid(d, False)))
make("adminAdm6", lambda d: (tabs(d, "adm"), admin_grid(d)))
make("adminAdm5", lambda d: (tabs(d, "adm"), admin_grid(d)))
for n in sorted(os.listdir(OUT)):
    print(n, os.path.getsize(os.path.join(OUT, n)))
