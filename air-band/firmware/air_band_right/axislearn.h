// 휘둘러서 스틱 축 찾기 (2026-11-29) — 스틱을 세우고 가만히 들 필요 없이, 드럼 치듯 10여 번 치면 축을 알아낸다
//
// [원리]
//   1) 축의 "선": 드럼을 칠 때 스틱은 손목을 중심으로 위아래(스트로크) · 좌우(드럼 사이 이동)로 돈다.
//      스틱 길이 방향으로 비트는 회전은 작다. 그래서 회전 속도 벡터 ω들이 모인 모양에서 "가장 덜 도는 방향"
//      = ωωᵀ 합 행렬의 가장 작은 고유벡터가 스틱 축이다 (3×3 야코비 고유값 분해).
//   2) 축의 "앞뒤(부호)": 내려치는 순간(타격 직전) 스틱 끝은 아래로 움직인다. 끝 속도 ∝ ω × 축 이므로
//      (ω × 축) · 위쪽 < 0 이 되도록 부호를 고른다. 타격마다 투표해서 70% 이상이 같아야 믿는다.
//   3) 안전장치: 치는 동안 스틱은 대체로 수평 근처다 → 찾은 축이 평균적으로 수직에 가까우면(|축·위| > 0.75) 실패.
//      고유값 비(가장 작은 것 / 가운데)가 0.35를 넘으면 "선이 또렷하지 않음" → 실패. 실패하면 세우기 방법을 쓰면 된다.
//   순수 계산만 있어서 PC에서 시험할 수 있다 (scratch sim).
#pragma once
#include <math.h>
#include "orientation.h"

namespace airband {

class AxisLearner {
 public:
  static constexpr uint16_t NEED_HITS = 12;        // 이만큼 치면 계산
  static constexpr uint16_t NEED_SAMPLES = 120;    // 세게 도는 샘플(100Hz) 최소 개수
  static constexpr float    STRONG_DPS = 150.0f;   // 이보다 빠르게 돌 때만 모은다 (천천히 겨누는 동작 · 잡음 제외)

  void start() {
    for (int i = 0; i < 9; i++) m_[i] = 0;
    upSum_ = { 0, 0, 0 };
    strong_ = hits_ = 0;
    nUp_ = 0;
    for (uint16_t i = 0; i < NEED_HITS * 2; i++) pre_[i] = { 0, 0, 0 }, upAt_[i] = { 0, 0, 0 };
    active_ = true;
  }
  void stop() { active_ = false; }
  bool active() const { return active_; }
  uint16_t hits() const { return hits_; }
  bool ready() const { return active_ && hits_ >= NEED_HITS && strong_ >= NEED_SAMPLES; }

  // 100Hz마다: 오차 보정한 자이로(°/s)와 몸체 좌표의 위쪽 방향(중력 반대, 길이 무관)
  void sample(const Vec3& gyroDps, const Vec3& upBody) {
    if (!active_) return;
    Vec3 up = norm(upBody);
    upSum_ = { upSum_.x + up.x, upSum_.y + up.y, upSum_.z + up.z };
    nUp_++;
    float n = len(gyroDps);
    if (n < STRONG_DPS) return;
    // 단위: rad/s. 크기 그대로 넣으면 가장 센 몇 번이 다 정하므로, 방향만(정규화) 넣는다
    Vec3 w = { gyroDps.x / n, gyroDps.y / n, gyroDps.z / n };
    float a[3] = { w.x, w.y, w.z };
    for (int i = 0; i < 3; i++)
      for (int j = 0; j < 3; j++) m_[i * 3 + j] += a[i] * a[j];
    if (strong_ < 60000) strong_++;
  }

  // 타격 하나: 타격 직전(내려치는 중) 평균 자이로와 그때 위쪽 방향
  void hit(const Vec3& preGyroDps, const Vec3& upBody) {
    if (!active_ || hits_ >= NEED_HITS * 2) return;
    if (len(preGyroDps) < STRONG_DPS * 0.7f) return;   // 살살 톡 친 것은 내려치는 방향이 불분명
    pre_[hits_] = preGyroDps;
    upAt_[hits_] = norm(upBody);
    hits_++;
  }

  // 결과. ok면 axis에 스틱 끝 방향(단위 벡터). quality: 0~1 (고유값 비 · 투표 · 수평 정도를 합친 대략 점수)
  bool result(Vec3& axis, float& quality, uint8_t& why) const {
    quality = 0;
    why = 0;
    if (hits_ < NEED_HITS || strong_ < NEED_SAMPLES) { why = 1; return false; }
    float evals[3];
    float evecs[9];
    eig3(m_, evals, evecs);   // 오름차순
    if (evals[1] <= 1e-6f) { why = 2; return false; }
    float ratio = evals[0] / evals[1];
    if (ratio > 0.35f) { why = 2; return false; }    // 가장 덜 도는 방향이 또렷하지 않음
    Vec3 e = norm({ evecs[0], evecs[3], evecs[6] }); // 첫 번째 열 = 가장 작은 고유값의 고유벡터

    // 부호 투표: (ω × e) · up < 0 이면 e가 맞는 방향 (끝이 아래로)
    int plus = 0, minus = 0;
    for (uint16_t i = 0; i < hits_; i++) {
      Vec3 c = cross(pre_[i], e);
      float d = c.x * upAt_[i].x + c.y * upAt_[i].y + c.z * upAt_[i].z;
      if (d < 0) plus++;
      else minus++;
    }
    int total = plus + minus;
    float agree = (float)(plus > minus ? plus : minus) / (float)total;
    if (agree < 0.7f) { why = 3; return false; }
    if (minus > plus) e = { -e.x, -e.y, -e.z };

    // 수평 확인: 평균 위쪽 방향과 축이 이루는 정도
    Vec3 upAvg = norm(upSum_);
    float vert = fabsf(e.x * upAvg.x + e.y * upAvg.y + e.z * upAvg.z);
    if (vert > 0.75f) { why = 4; return false; }

    axis = e;
    quality = (1.0f - ratio / 0.35f) * 0.5f + (agree - 0.7f) / 0.3f * 0.3f + (1.0f - vert / 0.75f) * 0.2f;
    return true;
  }

  // ---- 3×3 대칭 행렬 고유값 분해 (야코비). 값은 오름차순, 고유벡터는 열 ----
  static void eig3(const float* a_in, float* w, float* v) {
    float a[9];
    for (int i = 0; i < 9; i++) a[i] = a_in[i];
    for (int i = 0; i < 9; i++) v[i] = (i % 4 == 0) ? 1.0f : 0.0f;
    for (int sweep = 0; sweep < 30; sweep++) {
      float off = a[1] * a[1] + a[2] * a[2] + a[5] * a[5];
      if (off < 1e-12f) break;
      for (int p = 0; p < 2; p++)
        for (int q = p + 1; q < 3; q++) {
          float apq = a[p * 3 + q];
          if (fabsf(apq) < 1e-12f) continue;
          float app = a[p * 3 + p], aqq = a[q * 3 + q];
          float theta = 0.5f * atan2f(2.0f * apq, aqq - app);
          float c = cosf(theta), s = sinf(theta);
          for (int k = 0; k < 3; k++) {   // 열 회전
            float akp = a[k * 3 + p], akq = a[k * 3 + q];
            a[k * 3 + p] = c * akp - s * akq;
            a[k * 3 + q] = s * akp + c * akq;
          }
          for (int k = 0; k < 3; k++) {   // 행 회전
            float apk = a[p * 3 + k], aqk = a[q * 3 + k];
            a[p * 3 + k] = c * apk - s * aqk;
            a[q * 3 + k] = s * apk + c * aqk;
          }
          for (int k = 0; k < 3; k++) {
            float vkp = v[k * 3 + p], vkq = v[k * 3 + q];
            v[k * 3 + p] = c * vkp - s * vkq;
            v[k * 3 + q] = s * vkp + c * vkq;
          }
        }
    }
    float d[3] = { a[0], a[4], a[8] };
    int idx[3] = { 0, 1, 2 };
    for (int i = 0; i < 2; i++)
      for (int j = i + 1; j < 3; j++)
        if (d[idx[j]] < d[idx[i]]) { int t = idx[i]; idx[i] = idx[j]; idx[j] = t; }
    float vv[9];
    for (int c = 0; c < 3; c++) {
      w[c] = d[idx[c]];
      for (int r = 0; r < 3; r++) vv[r * 3 + c] = v[r * 3 + idx[c]];
    }
    for (int i = 0; i < 9; i++) v[i] = vv[i];
  }

 private:
  static float len(const Vec3& a) { return sqrtf(a.x * a.x + a.y * a.y + a.z * a.z); }
  static Vec3 norm(const Vec3& a) {
    float n = len(a);
    return n > 1e-9f ? Vec3{ a.x / n, a.y / n, a.z / n } : Vec3{ 0, 0, 1 };
  }
  static Vec3 cross(const Vec3& a, const Vec3& b) {
    return { a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x };
  }

  bool active_ = false;
  float m_[9] = { 0 };
  Vec3 upSum_ = { 0, 0, 0 };
  uint32_t nUp_ = 0;
  uint16_t strong_ = 0, hits_ = 0;
  Vec3 pre_[NEED_HITS * 2];
  Vec3 upAt_[NEED_HITS * 2];
};

}  // namespace airband
