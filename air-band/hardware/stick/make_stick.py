"""Air Band 스틱 3D 모델 생성기 (STL)

만드는 것
  1) grip_half_a.stl / grip_half_b.stl : 스틱 손잡이(그립) 두 쪽. 안에 IMU 모듈이 들어가고,
     앞쪽 구멍에 나무 드럼스틱(또는 원목봉)을 꽂는다. 반으로 나눠 평평한 면을 바닥에 두고 출력.
  2) wrist_box.stl / wrist_lid.stl     : 손목 상자. NU40 보드 + 배터리를 넣고 벨크로 밴드로 손목에 찬다.
     IMU와 보드는 4가닥 선(3V3 · GND · SDA · SCL)으로 잇는다.

쓰는 법 (아무 폴더에서)
  python -m venv venv && venv/bin/pip install manifold3d numpy
  venv/bin/python make_stick.py            -> out/L/ · out/R/ 폴더에 왼손 · 오른손 STL 생성

왼손 · 오른손 표시 (2026-11-29)
  그립 바깥(뚜껑 쪽 B)과 손목 상자 뚜껑 · 옆면에 큰 글자 L / R을 0.8mm 깊이로 새긴다.
  추천 색: 오른손 = 주황, 왼손 = 하늘색 (웹 화면의 스틱 색과 같음). 새긴 홈에 매니큐어 · 아크릴 물감을 채우면 더 잘 보인다.

★ 치수 주의: 아래 "TODO: 실측" 값은 자리표시다. 캘리퍼스로 실제 부품을 재서 바꾼 뒤 출력할 것.
  (NU40 DK 보드 크기 · USB 위치 · 배터리 크기 · IMU 모듈 크기 · 드럼스틱 굵기는 공개 자료로 확인하지 못함)
단위는 mm. 좌표: z = 스틱 길이 방향(0 = 손잡이 끝, +z = 스틱 끝), y = 반으로 나누는 면의 수직 방향.
"""
import os
import sys

import numpy as np
from manifold3d import CrossSection, Manifold

# ───────────────────────── 고칠 값 ─────────────────────────
# 그립
GRIP_LEN = 150.0        # 그립 길이
GRIP_OD = 26.0          # 그립 바깥 지름 (손에 쥐는 굵기)
GRIP_TIP_OD = 20.0      # 앞쪽 끝 지름 (스틱으로 이어지는 부분)
TAPER_LEN = 25.0        # 앞쪽이 가늘어지는 길이
STICK_D = 14.6          # TODO: 실측 — 꽂을 스틱 · 원목봉 지름 (5A 스틱은 대략 14~15)
STICK_FIT = 0.4         # 구멍 여유 (출력물은 구멍이 작게 나옴. 헐거우면 줄이고, 안 들어가면 늘림)
SOCKET_DEPTH = 60.0     # 스틱이 그립 안으로 들어가는 깊이

IMU_W = 17.8            # TODO: 실측 — IMU 모듈 폭
IMU_L = 25.4            # TODO: 실측 — IMU 모듈 길이 (스틱 방향으로 놓음)
IMU_DOWN = 4.0          # 모듈이 놓이는 깊이 (기판 + 부품 높이)
IMU_UP = 4.0            # 모듈 위 빈 공간 (선 납땜 · 커넥터)
IMU_Z0 = 14.0           # 손잡이 끝에서 IMU 칸이 시작하는 위치
IMU_FIT = 0.6           # IMU 칸 여유

WIRE_D = 5.0            # 선 지나가는 구멍 지름 (4가닥 실리콘선 26AWG 묶음 기준)
SCREW_HOLE = 2.2        # M2 나사 지나가는 구멍 (B쪽)
SCREW_PILOT = 1.7       # M2 나사가 파고드는 구멍 (A쪽)
TIE_W = 4.0             # 케이블타이 홈 폭
TIE_DEPTH = 1.2         # 케이블타이 홈 깊이

# 손목 상자
BOARD_L = 70.0          # TODO: 실측 — NU40 DK 길이
BOARD_W = 45.0          # TODO: 실측 — NU40 DK 폭
BOARD_H = 12.0          # TODO: 실측 — 보드 높이 (가장 높은 부품까지)
BATT_H = 12.0           # TODO: 실측 — 배터리 두께 (보드 아래 층에 깔림)
USB_W, USB_H = 12.0, 7.0    # USB 구멍 크기 (케이블 머리가 들어가게 넉넉히)
USB_Z = 3.0             # TODO: 실측 — 보드 윗면 기준이 아니라 "보드 층 바닥"에서 USB 중심까지 높이
USB_OFFSET = 0.0        # TODO: 실측 — 짧은 변 가운데에서 USB 중심까지 좌우 거리
WALL = 2.0
STRAP_W = 27.0          # 벨크로 밴드 폭(25mm 밴드 + 여유)
FIT = 0.5               # 상자 안쪽 여유

MARK_DEPTH = 0.8        # L / R 글자 새김 깊이
MARK_H = 14.0           # 글자 높이 (그립)
SEG = 96                # 원 분할 수 (클수록 매끈)

TODO_PARAMS = ["STICK_D", "IMU_W", "IMU_L", "BOARD_L", "BOARD_W", "BOARD_H", "BATT_H", "USB_Z", "USB_OFFSET"]
# ─────────────────────────────────────────────────────────


def cyl(h, d, d2=None, z=0.0):
    r1 = d / 2
    r2 = (d2 if d2 is not None else d) / 2
    return Manifold.cylinder(h, r1, r2, SEG).translate([0, 0, z])


def box(sx, sy, sz, x=0.0, y=0.0, z=0.0):
    """가운데가 (x, y), 바닥이 z인 상자"""
    return Manifold.cube([sx, sy, sz]).translate([x - sx / 2, y - sy / 2, z])


def ycyl(h, d, x, z, y0):
    """y 방향 원기둥 (나사 구멍): y0부터 h만큼"""
    return Manifold.cylinder(h, d / 2, d / 2, 32).rotate([-90, 0, 0]).translate([x, y0, z])


def grip():
    body_len = GRIP_LEN - TAPER_LEN
    body = cyl(body_len, GRIP_OD) + cyl(TAPER_LEN, GRIP_OD, GRIP_TIP_OD, z=body_len)
    # 손잡이 끝 모서리 둥글게(모따기)
    body = body - (cyl(2.0, GRIP_OD + 2) - cyl(2.0, GRIP_OD - 3, GRIP_OD))

    # 스틱 구멍
    body = body - cyl(SOCKET_DEPTH + 1, STICK_D + STICK_FIT, z=GRIP_LEN - SOCKET_DEPTH)
    # IMU 칸 (A쪽 y<0에 놓임, 위로 선 공간)
    iw, il = IMU_W + IMU_FIT, IMU_L + IMU_FIT
    body = body - box(iw, IMU_DOWN + IMU_UP, il, y=(IMU_UP - IMU_DOWN) / 2, z=IMU_Z0)
    # 선 구멍: 손잡이 끝 → IMU 칸
    body = body - cyl(IMU_Z0 + 1, WIRE_D, z=-0.5)
    # 케이블타이 홈 2개 (IMU 칸 앞뒤를 피함)
    for zc in (IMU_Z0 + il + 8, GRIP_LEN - SOCKET_DEPTH + 25):
        ring = cyl(TIE_W, GRIP_OD + 2, z=zc) - cyl(TIE_W, GRIP_OD - 2 * TIE_DEPTH, z=zc)
        body = body - ring
    return body


def grip_screw_spots():
    """M2 나사 자리: 스틱 구멍 · IMU 칸 · 선 구멍을 피한 곳"""
    off = (GRIP_OD / 2 + (STICK_D + STICK_FIT) / 2) / 2  # 스틱 구멍과 바깥 벽 사이 가운데
    z_mid = (IMU_Z0 + IMU_L + IMU_FIT + GRIP_LEN - SOCKET_DEPTH) / 2
    spots = [(-off, z_mid), (off, z_mid),
             (-off, GRIP_LEN - SOCKET_DEPTH + 12), (off, GRIP_LEN - SOCKET_DEPTH + 12),
             (-off, GRIP_LEN - TAPER_LEN - 8), (off, GRIP_LEN - TAPER_LEN - 8)]
    return spots


def arrow_mark():
    """IMU 칸 바닥에 '스틱 끝 방향' 화살표 홈 (+z 쪽을 가리킴). IMU의 +X를 여기에 맞춘다."""
    zc = IMU_Z0 + (IMU_L + IMU_FIT) / 2
    shaft = box(2.0, 0.8, 8.0, y=-IMU_DOWN - 0.4, z=zc - 6)
    head = Manifold.cylinder(5.0, 3.5, 0.0, 3).rotate([0, 0, 90]).translate([0, -IMU_DOWN - 0.4, zc + 2])
    head = head ^ box(10, 0.8, 10, y=-IMU_DOWN - 0.4, z=zc + 1)
    return shaft + head


def letter(ch, h):
    """굵은 블록 글자 L / R (폰트 없이 사각형으로). 2D, 글자 아래 가운데가 원점, 위 = +y"""
    w, t = h * 0.62, h * 0.2   # 글자 폭 · 획 굵기
    sq = lambda sx, sy, x, y: CrossSection.square([sx, sy]).translate([x, y])
    if ch == "L":
        c = sq(t, h, -w / 2, 0) + sq(w, t, -w / 2, 0)
    else:  # R: 세로 획 + 위 고리(사각) + 비스듬한 다리
        bowl_h = h * 0.56
        c = sq(t, h, -w / 2, 0)
        c = c + (sq(w, bowl_h, -w / 2, h - bowl_h) - sq(w - 2 * t, bowl_h - 2 * t, -w / 2 + t, h - bowl_h + t))
        x0, y0 = -w / 2 + t + (w - 2 * t) * 0.25, h - bowl_h   # 고리 아래 가운데쯤에서
        x1 = w / 2 - t                                          # 오른쪽 아래로 내려가는 다리
        leg = CrossSection.hull(sq(t, t * 1.2, x0, y0 - t * 0.2) + sq(t, t, x1, 0))
        c = c + leg
        c = c ^ sq(w, h, -w / 2, 0)   # 다리 끝이 글자 밖으로 안 나가게
    return c


def mark_cut(ch, h, depth):
    """글자를 새길 때 빼낼 입체 (z=0 아래로 depth, 위로 1mm 여유)"""
    return letter(ch, h).translate([0, -h / 2]).extrude(depth + 1.0).translate([0, 0, -depth])


def grip_halves(hand="R"):
    g = grip() - arrow_mark()
    big = GRIP_OD + 10
    half_a = g ^ box(big, big / 2, GRIP_LEN + 2, y=-big / 4, z=-1)   # y<0 : IMU가 놓이는 쪽
    half_b = g ^ box(big, big / 2, GRIP_LEN + 2, y=big / 4, z=-1)    # y>0 : 뚜껑 쪽
    # B쪽 바깥 둥근 면에 L / R 새김: 글자 위 = 스틱 끝(+z), 바깥(+y)에서 읽힘. IMU 칸과 첫 나사 사이
    zc = IMU_Z0 + (IMU_L + IMU_FIT) / 2
    cut = mark_cut(hand, MARK_H, MARK_DEPTH + 1.0)        # 둥근 면이라 1mm 더 깊게 잘라 가장자리까지 새김
    cut = cut.rotate([-90, 0, 0]).rotate([0, 180, 0])      # 글자 면 → +y를 바라봄, 위 = +z
    half_b = half_b - cut.translate([0, GRIP_OD / 2 + 1.0, zc])
    for x, z in grip_screw_spots():
        half_b = half_b - ycyl(GRIP_OD, SCREW_HOLE, x, z, 0)
        half_b = half_b - ycyl(GRIP_OD, 4.2, x, z, GRIP_OD / 2 - 3.5)   # 나사 머리 자리
        half_a = half_a - ycyl(8.0, SCREW_PILOT, x, z, -8.0)
    # 출력 방향: 나눈 면이 바닥(z=0)으로, 길이는 x 방향
    a = half_a.rotate([-90, 0, 0]).rotate([0, 0, 90])
    b = half_b.rotate([90, 0, 0]).rotate([0, 0, 90])
    return settle(a), settle(b)


def wrist_box(hand="R"):
    il, iw = BOARD_L + 2 * FIT, BOARD_W + 2 * FIT
    ih = BATT_H + BOARD_H + 2.0
    ol, ow, oh = il + 2 * WALL, iw + 2 * WALL, ih + WALL
    b = box(ol, ow, oh) - box(il, iw, ih + 1, z=WALL)
    # 보드 받침 턱 (배터리 층 위, 긴 변 양쪽 1.5mm)
    ledge_z = WALL + BATT_H
    for s in (-1, 1):
        b = b + box(il, 1.5, 1.2, y=s * (iw / 2 - 0.75), z=ledge_z - 1.2)
    # USB 구멍 (짧은 변 +x 쪽)
    b = b - box(WALL * 3, USB_W, USB_H, x=ol / 2 - WALL / 2, y=USB_OFFSET, z=ledge_z + USB_Z - USB_H / 2)
    # 스틱 선 구멍 (짧은 변 -x 쪽)
    wire = Manifold.cylinder(WALL * 3, WIRE_D / 2 + 0.5, WIRE_D / 2 + 0.5, 32).rotate([0, 90, 0])
    b = b - wire.translate([-ol / 2 - WALL, 0, ledge_z + BOARD_H / 2])
    # 밴드 귀: 긴 변 양쪽에 붙은 판, 세로 구멍으로 벨크로 밴드를 끼움 (받침 없이 출력됨)
    for s_ in (-1, 1):
        yc = s_ * (ow / 2 + 3.5)
        ear = box(STRAP_W + 8, 7.0, 5.0, y=yc) - box(STRAP_W, 3.0, 6.0, y=yc + s_ * 0.5, z=-0.5)
        b = b + ear
    # 긴 변 바깥 양옆에 L / R (밴드 귀 위쪽 벽)
    for s_ in (-1, 1):
        cut = mark_cut(hand, min(10.0, oh - 7.0), MARK_DEPTH).rotate([90, 0, 0]).rotate([0, 0, 180 if s_ > 0 else 0])
        b = b - cut.translate([0, s_ * ow / 2, 5.0 + (oh - 5.0) / 2])
    return settle(b)


def wrist_lid(hand="R"):
    il, iw = BOARD_L + 2 * FIT, BOARD_W + 2 * FIT
    ol, ow = il + 2 * WALL, iw + 2 * WALL
    lid = box(ol, ow, WALL)
    lip = box(il - 0.4, iw - 0.4, 3.0, z=WALL) - box(il - 0.4 - 2 * 1.2, iw - 0.4 - 2 * 1.2, 3.1, z=WALL - 0.05)
    lid = lid + lip
    # 바깥면(출력할 때 바닥면)에 큰 L / R. 바닥에 닿는 면이라 거울상으로 새겨야 뒤집었을 때 바로 읽힘
    h = min(iw, il) * 0.7
    cut = letter(hand, h).translate([0, -h / 2]).mirror([1, 0]).extrude(MARK_DEPTH + 0.5).translate([0, 0, -0.5])
    lid = lid - cut
    # LED 확인 창 / 버튼 누르는 구멍은 보드 실측 뒤 드릴로 뚫거나 여기 추가
    return settle(lid)


def settle(m):
    """바닥을 z=0에 붙이고 가운데 정렬"""
    lo, hi = np.array(m.bounding_box()[:3]), np.array(m.bounding_box()[3:])
    c = (lo + hi) / 2
    return m.translate([-c[0], -c[1], -lo[2]])


def write_stl(m, path):
    mesh = m.to_mesh()
    v = np.asarray(mesh.vert_properties)[:, :3]
    t = np.asarray(mesh.tri_verts)
    tri = v[t]
    n = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
    n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)
    rec = np.zeros(len(t), dtype=[("n", "<f4", 3), ("v", "<f4", (3, 3)), ("a", "<u2")])
    rec["n"], rec["v"] = n, tri
    with open(path, "wb") as f:
        f.write(b"air-band stick".ljust(80, b" "))
        f.write(np.uint32(len(t)).tobytes())
        f.write(rec.tobytes())


def main():
    out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "out")
    os.makedirs(out, exist_ok=True)
    for hand in ("L", "R"):
        os.makedirs(os.path.join(out, hand), exist_ok=True)
        a, b = grip_halves(hand)
        parts = {"grip_half_a": a, "grip_half_b": b, "wrist_box": wrist_box(hand), "wrist_lid": wrist_lid(hand)}
        print(f"── {'왼손' if hand == 'L' else '오른손'} ({hand}) → out/{hand}/")
        write_parts(parts, os.path.join(out, hand))
    print("\n⚠ 아직 자리표시인 값(실측 필요): " + ", ".join(TODO_PARAMS))


def write_parts(parts, out):
    for name, m in parts.items():
        if m.is_empty():
            sys.exit(f"{name}: 모양이 비었음 — 치수를 확인하세요")
        bb = m.bounding_box()
        size = [bb[3] - bb[0], bb[4] - bb[1], bb[5] - bb[2]]
        write_stl(m, os.path.join(out, name + ".stl"))
        print(f"{name:12s} {size[0]:6.1f} x {size[1]:6.1f} x {size[2]:6.1f} mm  부피 {m.volume() / 1000:5.1f} cm³  "
              f"(PLA 약 {m.volume() / 1000 * 1.24:4.0f} g, 속 100% 기준)")


if __name__ == "__main__":
    main()
