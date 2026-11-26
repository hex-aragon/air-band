// Air Band 스틱 손잡이 케이스 (3D 프린트용, OpenSCAD 파라메트릭 모델)
//
// [한눈에 보기]
//   나무 드럼스틱(5A)이 케이스 "몸통"을 통째로 관통한다 → 스틱이 뼈대, 케이스는 스틱을 360° 감싼 고리라서 빠질 수 없다.
//   스틱 위쪽 칸에 뒤에서부터  누코드 NU40 DK · 배터리 · IMU  순서로 눕혀 넣고, "뚜껑"을 M3 나사 4개로 덮는다.
//
//        ┌ 뚜껑 (M3 × 4, 열 인서트) ───────────────────────────────┐
//   USB ▶│ NU40 DK        ║ 배터리      ║ IMU      │ 앞 막이 ╲________ 나무 스틱 →
//   끈 ○ │════════════════ 나무 스틱 (관통) ══════════════════════════════
//        └ 고정 볼트 M3 (스틱에 3.2mm 구멍) ×2 · 끈 고리 (손목 스트랩)
//
// [중요] 아래 "실측" 값은 사진만 보고 넣은 임시값이다. 반드시 캘리퍼스로 재서 고친 뒤 출력할 것.
//   틀리면 부품이 안 들어가거나 흔들린다. 값을 바꾸면 모델 전체가 따라 바뀐다.
//
// 출력: part = "body" / "lid" 로 바꿔 STL 내보내기 (또는 make_stl.sh). "assembly"는 확인용 조립 그림.

/* [출력할 부품] */
part = "assembly"; // [assembly, body, lid, both]

/* [실측 — 나무 스틱] */
// 5A 스틱 손잡이 쪽 지름 (보통 14~15mm). TODO: 실측
stick_d = 14.6;
// 스틱 구멍 여유 (지름에 더함). 꽉 끼게 하려면 0.2, 헐거우면 0.4
stick_clear = 0.3;

/* [실측 — NU40 DK] */
// 보드 길이 · 폭 · 기판 두께. TODO: 실측 (사진 추정값)
board_l = 60;
board_w = 23;
board_t = 1.6;
// 기판 윗면에서 가장 높은 부품(USB-C 단자 등)까지. TODO: 실측
board_top = 3.6;
// 기판 아랫면 아래로 튀어나온 것 (핀헤더를 납땜했으면 핀 길이, 예: 8). TODO: 실측
board_bottom = 2.0;
// USB-C 단자: 보드 뒤쪽 끝(케이스 뒤쪽)에 있다고 가정. 폭 · 높이(플러그 몸통이 들어갈 구멍) · 보드 가운데에서 옆으로 어긋난 정도
usb_hole_w = 12.5;
usb_hole_h = 7.0;
usb_offset_y = 0;
// LED 창 위치 (보드 뒤쪽 끝에서 앞으로 mm, 가운데에서 옆으로 mm). 필요 없으면 led_count = 0
led_count = 2;
led_x = [14, 22];
led_y = [4, 4];

/* [실측 — IMU 모듈] */
// TODO: 실측 (사진 추정: 약 2cm 정사각)
imu_l = 25.6;
imu_w = 20.4;
imu_t = 1.6;
// 커넥터(케이블 꽂는 곳) 높이 포함, 기판 위 · 아래
imu_top = 4.5;
imu_bottom = 1.0;

/* [실측 — 배터리] */
// 리튬폴리머 (길이 · 폭 · 두께). TODO: 실측
bat_l = 35;
bat_w = 25;
bat_t = 6.5;

/* [케이스 설계값] */
// 부품 주위 여유 (각 면)
fit = 0.4;
// 바깥 벽 두께 (PETG 기준 2.4 이상 권장)
wall = 2.6;
// 스틱 구멍과 부품 칸 사이 바닥 두께
floor_t = 1.8;
// 뚜껑 두께
lid_t = 2.4;
// 부품 칸 사이 칸막이 길이 (나사 기둥 겸)
bulk = 8;
// 뒤 끝(USB 쪽) 막이 길이
tail = 11;
// 앞 막이 길이 + 스틱 쪽으로 좁아지는 길이
front_block = 10;
nose = 26;
// 칸막이 윗부분 전선 통로 (폭 × 깊이)
wire_w = 7;
wire_d = 4;
// 옆면 전원 스위치 구멍 (SS12D00 같은 미니 슬라이드 스위치). 0이면 없음
switch_w = 9.0;
switch_h = 4.0;
// 둥글기
round_r = 5;
// 손목 스트랩 고리 구멍 지름
lanyard_d = 4.5;

$fn = 64;

// ---------------------------------------------------------------------------
// 계산 (고칠 필요 없음)
// ---------------------------------------------------------------------------
sr = (stick_d + stick_clear) / 2;            // 스틱 구멍 반지름
board_h = board_bottom + board_t + board_top; // 보드 전체 높이
imu_h = imu_bottom + imu_t + imu_top;
cav_h = max(board_h, bat_t, imu_h) + 2 * fit + 1.0; // 칸 깊이 (+1mm: 폼테이프)
cav_w = max(board_w, bat_w, imu_w) + 2 * fit;
z_floor = sr + floor_t;                       // 칸 바닥 높이 (스틱 중심 = 0)
z_top = z_floor + cav_h;                      // 몸통 윗면 = 뚜껑 아랫면
body_w = cav_w + 2 * wall;
// 길이 방향 (x = 0 이 뒤 끝 = USB 쪽)
x_board = tail;
x_bat = x_board + board_l + 2 * fit + bulk;
x_imu = x_bat + bat_l + 2 * fit + bulk;
x_front = x_imu + imu_l + 2 * fit;
body_len = x_front + front_block;
total_len = body_len + nose;
// 나사 기둥 위치 (가운데 줄): 뒤 막이, 칸막이 2개, 앞 막이
screw_x = [tail / 2, x_bat - bulk / 2, x_imu - bulk / 2, x_front + front_block / 2];
// 스틱 고정 볼트 (옆으로 관통): 앞 막이 · 뒤 막이
pin_x = [tail * 0.55, x_front + front_block * 0.5];

echo(str("케이스 길이 ", total_len, "mm · 폭 ", body_w, "mm · 높이 ", z_top + lid_t + sr + wall, "mm"));

// ---------------------------------------------------------------------------
// 단면 (y-z 평면): 스틱을 감싼 원 + 그 위 부품 칸 → 둥근 물방울 모양
// ---------------------------------------------------------------------------
module profile(top) {
  hull() {
    circle(r = sr + wall);
    translate([-body_w / 2 + round_r, top - round_r]) circle(r = round_r);
    translate([body_w / 2 - round_r, top - round_r]) circle(r = round_r);
    translate([-body_w / 2, z_floor]) square([body_w, 1]);
  }
}

// 길이 방향으로 늘이기: x축 따라 len
module along_x(len) {
  rotate([0, 90, 0]) rotate([0, 0, 90]) linear_extrude(len) children();
}

// 바깥 모양 전체 (몸통 + 뚜껑, 앞쪽은 스틱으로 좁아짐)
module outer(top) {
  along_x(body_len) profile(top);
  // 코: 단면 → 스틱 고리로 좁아짐
  hull() {
    translate([body_len - 0.01, 0, 0]) along_x(0.01) profile(top);
    translate([total_len - 0.01, 0, 0]) along_x(0.01) circle(r = sr + 2.2);
  }
}

// 수평 구멍을 서포트 없이 뽑으려고 위쪽을 뾰족하게 (teardrop)
module teardrop_x(r, len) {
  rotate([0, 90, 0]) rotate([0, 0, 90]) linear_extrude(len) hull() {
    circle(r = r);
    translate([0, r * 1.35]) square(0.01, center = true);
  }
}

module stick_hole() {
  translate([-1, 0, 0]) teardrop_x(sr, total_len + 2);
}

// 부품 칸 (위로 열림) + 전선 통로
module cavities() {
  for (seg = [[x_board, board_l], [x_bat, bat_l], [x_imu, imu_l]])
    translate([seg[0], -cav_w / 2, z_floor]) cube([seg[1] + 2 * fit, cav_w, cav_h + 1]);
  // 칸막이 윗부분 전선 통로
  for (x = [x_bat - bulk, x_imu - bulk])
    translate([x - 1, -wire_w / 2, z_top - wire_d]) cube([bulk + 2, wire_w, wire_d + 1]);
  // 보드 아래 핀 · 부품 공간은 이미 칸 깊이에 포함
}

module usb_hole() {
  // 보드 뒤 끝 USB-C: 보드가 칸 바닥(폼테이프 1mm 위)에 놓였을 때 기판 높이에 맞춤
  zc = z_floor + 1 + fit + board_bottom + board_t + board_top / 2;
  translate([-1, usb_offset_y - usb_hole_w / 2, zc - usb_hole_h / 2]) cube([tail + 2, usb_hole_w, usb_hole_h]);
}

module switch_hole() {
  if (switch_w > 0)
    translate([x_bat + 4, body_w / 2 - wall - 1, z_floor + cav_h / 2 - switch_h / 2]) cube([switch_w, wall + 2, switch_h]);
}

module screw_holes_body() {
  // M3 열 인서트 (지름 4.2, 깊이 6) — 인서트가 없으면 2.6 구멍에 M3 나사를 바로 (PETG면 됨)
  for (x = screw_x) translate([x, 0, z_top - 6]) cylinder(d = 4.2, h = 7);
}

module pin_holes() {
  // 스틱 고정 볼트 M3 (몸통 옆 → 스틱 → 반대 옆). 한쪽은 육각 너트 자리
  for (x = pin_x) {
    translate([x, -body_w, 0]) rotate([-90, 0, 0]) cylinder(d = 3.3, h = body_w * 2);
    translate([x, body_w / 2 - 2.4, 0]) rotate([-90, 0, 0]) rotate([0, 0, 30]) cylinder(d = 6.4, h = 5, $fn = 6);
    translate([x, -body_w / 2 - 1, 0]) rotate([-90, 0, 0]) cylinder(d = 6, h = 3.4);
  }
}

// 손목 스트랩 고리: 뒤 끝 아래
module lanyard_tab() {
  difference() {
    hull() {
      translate([0, -4, -sr - wall + 1]) cube([tail, 8, 2]);
      translate([tail / 2, 0, -sr - wall - 4.5]) rotate([90, 0, 0]) cylinder(r = 5, h = 8, center = true);
    }
    translate([tail / 2, 0, -sr - wall - 4.5]) rotate([90, 0, 0]) cylinder(d = lanyard_d, h = 20, center = true);
  }
}

// ---------------------------------------------------------------------------
// 몸통: 스틱을 감싸고 부품 칸이 위로 열린 부분
// ---------------------------------------------------------------------------
module body() {
  difference() {
    union() {
      // 뚜껑과 같은 바깥 모양에서 윗부분(뚜껑 자리)만 잘라 낸다 → 닫으면 한 몸처럼 매끈
      intersection() {
        outer(z_top + lid_t);
        translate([-1, -50, -50]) cube([total_len + 2, 100, 50 + z_top]);
      }
      lanyard_tab();
    }
    stick_hole();
    cavities();
    usb_hole();
    switch_hole();
    screw_holes_body();
    pin_holes();
  }
}

// ---------------------------------------------------------------------------
// 뚜껑: 위를 덮고, 안쪽 턱이 칸에 끼며, 누름 갈비가 부품을 눌러 고정
// ---------------------------------------------------------------------------
module lid() {
  lip = 1.6; // 칸 안으로 들어가는 턱 높이
  difference() {
    union() {
      // 바깥 껍데기: 몸통 단면의 위쪽만 (z_top ~ z_top + lid_t)
      intersection() {
        outer(z_top + lid_t);
        translate([-1, -50, z_top]) cube([body_len + 1, 100, lid_t + 5]);
      }
      // 턱: 칸 테두리 안쪽에 끼는 얇은 벽 (뚜껑이 앞뒤 · 옆으로 안 밀리게)
      for (seg = [[x_board, board_l], [x_bat, bat_l], [x_imu, imu_l]])
        translate([seg[0] + fit, -cav_w / 2 + fit, z_top - lip])
          difference() {
            cube([seg[1], cav_w - 2 * fit, lip + 0.01]);
            translate([1.4, 1.4, -1]) cube([seg[1] - 2.8, cav_w - 2 * fit - 2.8, lip + 2]);
          }
      // 누름 갈비: 배터리 · IMU 위를 눌러 준다 (보드는 부품이 있어 테두리만)
      for (seg = [[x_bat, bat_l, bat_t], [x_imu, imu_l, imu_h]])
        for (k = [0.3, 0.7])
          translate([seg[0] + seg[1] * k, -cav_w / 4, z_floor + 1 + seg[2] + 2 * fit])
            cube([2, cav_w / 2, z_top - (z_floor + 1 + seg[2] + 2 * fit) + 0.01]);
    }
    // 나사 구멍 (M3 접시머리)
    for (x = screw_x) {
      translate([x, 0, z_top - 3]) cylinder(d = 3.4, h = lid_t + 6);
      translate([x, 0, z_top + lid_t - 1.8]) cylinder(d1 = 3.4, d2 = 6.4, h = 1.81);
    }
    // LED 창
    for (i = [0 : led_count - 1])
      translate([x_board + fit + led_x[i], led_y[i], z_top - 3]) cylinder(d = 3.2, h = lid_t + 6);
    // 칸막이 위 전선 통로와 겹치지 않게 (통로는 몸통 쪽)
  }
}

// ---------------------------------------------------------------------------
// 확인용 조립 그림: 스틱 · 부품 자리 표시
// ---------------------------------------------------------------------------
module ghosts() {
  color("BurlyWood", 0.9) translate([-40, 0, 0]) rotate([0, 90, 0]) cylinder(d = stick_d, h = 406);
  color("DarkGreen") translate([x_board + fit, -board_w / 2, z_floor + 1 + fit + board_bottom]) cube([board_l, board_w, board_t]);
  color("Silver") translate([x_bat + fit, -bat_w / 2, z_floor + 1 + fit]) cube([bat_l, bat_w, bat_t]);
  color("MidnightBlue") translate([x_imu + fit, -imu_w / 2, z_floor + 1 + fit + imu_bottom]) cube([imu_l, imu_w, imu_t]);
}

if (part == "body") body();
else if (part == "lid") translate([0, 0, z_top + lid_t]) rotate([180, 0, 0]) lid(); // 바깥면이 위로 → 안쪽 턱이 바닥
else if (part == "both") {
  body();
  translate([0, body_w + 10, z_top + lid_t]) rotate([180, 0, 0]) lid();
} else {
  color("#2b2f3a") body();
  color("#3b82f6", 0.55) translate([0, 0, 6]) lid();
  ghosts();
}
