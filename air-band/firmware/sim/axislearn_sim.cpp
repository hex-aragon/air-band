// 휘둘러서 축 찾기(axislearn.h) PC 시뮬레이션 — 2026-11-29
// 빌드: python -m venv venv && venv/bin/pip install ziglang && venv/bin/python -m ziglang c++ -O2 -std=c++17 -o sim axislearn_sim.cpp && ./sim
// 무작위 센서 장착 방향 200가지 × 경우 7가지. 오차 = 정면 맞추기 뒤 드럼 자리(좌우 ±40·55°, 위 35°)를 겨눌 때 좌우 · 위아래 각도 오차의 최대값
// RAW=1 ./sim 이면 축 자체의 각도 차이
// 휘둘러서 축 찾기 시뮬레이션: 무작위 장착 방향 · 손목 스트로크 · 드럼 사이 이동 · 팔뚝 비틀기 · 잡음
#include <cstdio>
#include <cstdlib>
#include <cmath>
#include <cstdint>
#include "../air_band_right/axislearn.h"
using airband::Vec3;
struct M3 { float m[9]; };
static M3 mul(const M3& a, const M3& b){ M3 r; for(int i=0;i<3;i++)for(int j=0;j<3;j++){float s=0;for(int k=0;k<3;k++)s+=a.m[i*3+k]*b.m[k*3+j]; r.m[i*3+j]=s;} return r;}
static M3 tr(const M3& a){M3 r; for(int i=0;i<3;i++)for(int j=0;j<3;j++) r.m[i*3+j]=a.m[j*3+i]; return r;}
static Vec3 mv(const M3& a, Vec3 v){ return {a.m[0]*v.x+a.m[1]*v.y+a.m[2]*v.z, a.m[3]*v.x+a.m[4]*v.y+a.m[5]*v.z, a.m[6]*v.x+a.m[7]*v.y+a.m[8]*v.z}; }
static M3 axang(Vec3 u, float a){ float c=cosf(a),s=sinf(a),t=1-c; float n=sqrtf(u.x*u.x+u.y*u.y+u.z*u.z); u={u.x/n,u.y/n,u.z/n};
  return {{t*u.x*u.x+c, t*u.x*u.y-s*u.z, t*u.x*u.z+s*u.y, t*u.x*u.y+s*u.z, t*u.y*u.y+c, t*u.y*u.z-s*u.x, t*u.x*u.z-s*u.y, t*u.y*u.z+s*u.x, t*u.z*u.z+c}}; }
static float rnd(){ return rand()/(float)RAND_MAX; }
static float gauss(){ float u=rnd()+1e-7f,v=rnd(); return sqrtf(-2*logf(u))*cosf(6.2831853f*v); }
const float D2R=3.14159265f/180;

// 한 번 시험: 결과 축과 정답 사이 각도(°), 실패면 -why
static float trial(float rollAlpha, float tiltDeg, float phiDeg, float noiseDps, bool print=false){
  // 무작위 장착: 몸체 → 스틱 좌표 회전 Q
  Vec3 ax={gauss(),gauss(),gauss()}; M3 Q=axang(ax, rnd()*6.2831853f);
  M3 Qt=tr(Q);
  Vec3 uTrue=mv(Qt,{1,0,0});            // 몸체 좌표의 스틱 끝 방향
  Vec3 bias={gauss()*2,gauss()*2,gauss()*2};
  airband::AxisLearner L; L.start();
  const float dt=0.0025f; // 400Hz 적분용 미세 시간, 100Hz로 샘플
  float t=0; float period=0.5f; float drumYaw=0, yawTarget=0; float nextSwitch=1.0f;
  Vec3 f={cosf(phiDeg*D2R), sinf(phiDeg*D2R), 0};
  auto Rws=[&](float tt, float yaw)->M3{
    // 스트로크: 위(+25) → 아래(-10) 빠르게, 다시 천천히 올림
    float ph=fmodf(tt,period)/period; float th;
    if(ph<0.3f){ float x=ph/0.3f; th=25 - 35*(x*x); }            // 내려치기 (가속)
    else { float x=(ph-0.3f)/0.7f; th=-10 + 35*(1-cosf(x*3.14159f))/2; }
    th-=tiltDeg;
    float roll=rollAlpha*(th+tiltDeg-7.5f)*D2R;                    // 팔뚝 비틀기(스트로크와 같은 박자)
    M3 R=mul(axang({0,0,1},yaw*D2R), axang({0,1,0},-th*D2R));       // 요 · 피치(+th = 끝이 위)
    R=mul(R, axang(f, roll));
    return R;
  };
  int sub=0; Vec3 preSum={0,0,0}; int preN=0; float lastPh=0;
  Vec3 hist[8]; int hn=0;
  for(int step=0; step<40000 && !L.ready(); step++){
    t+=dt;
    if(t>nextSwitch){ int k=rand()%3; yawTarget=(k-1)*40.0f; nextSwitch=t+0.8f+rnd(); }
    float yawPrev=drumYaw; drumYaw+= (yawTarget-drumYaw)*fminf(1.0f, dt*12);   // 드럼 사이로 옮김
    M3 A=mul(Rws(t-dt,yawPrev),Q), B=mul(Rws(t,drumYaw),Q);
    M3 dR=mul(tr(A),B);
    Vec3 w={ (dR.m[7]-dR.m[5])/(2*dt), (dR.m[2]-dR.m[6])/(2*dt), (dR.m[3]-dR.m[1])/(2*dt) }; // rad/s 몸체
    Vec3 wd={w.x/D2R+bias.x*0+gauss()*noiseDps, w.y/D2R+gauss()*noiseDps, w.z/D2R+gauss()*noiseDps};
    if(++sub<4) continue; sub=0;   // 100Hz
    Vec3 up=mv(tr(B),{0,0,1});
    L.sample(wd, up);
    hist[hn%8]=wd; hn++;
    float ph=fmodf(t,period)/period;
    if(lastPh<0.3f && ph>=0.3f){   // 타격 순간: 직전 50ms(5샘플) 평균
      Vec3 s={0,0,0}; for(int i=1;i<=5;i++){ Vec3 h=hist[(hn-1-i+80)%8]; s.x+=h.x;s.y+=h.y;s.z+=h.z; }
      s={s.x/5,s.y/5,s.z/5}; L.hit(s, up);
    }
    lastPh=ph;
  }
  Vec3 a; float q; uint8_t why;
  if(!L.result(a,q,why)) return -(float)why;
  // 실제 쓰임 기준: 정면(요 0 · 피치 0)에서 정면 맞추기 후, 드럼 자리를 겨눴을 때 좌우 · 위아래 각도 오차 최대
  auto dir=[&](Vec3 ub, float yaw, float pitch, float& h, float& e){ M3 R=mul(mul(axang({0,0,1},yaw*D2R), axang({0,1,0},-pitch*D2R)),Q); Vec3 w=mv(R,ub); h=atan2f(w.y,w.x)/D2R; e=asinf(fmaxf(-1,fminf(1,w.z)))/D2R; };
  float h0,e0,h0t,e0t; dir(a,0,0,h0,e0); dir(uTrue,0,0,h0t,e0t);
  float worst=0; float poses[][2]={{-40,-10},{-40,0},{0,-10},{0,20},{40,0},{40,-10},{0,35},{-30,35},{30,35},{-55,0},{55,0}};
  for(auto& p: poses){ float h,e,ht,et; dir(a,p[0],p[1],h,e); dir(uTrue,p[0],p[1],ht,et);
    float dh=remainderf((h-h0)-(ht-h0t),360.0f), de=(e-e0)-(et-e0t); float m=fmaxf(fabsf(dh),fabsf(de)); if(m>worst)worst=m; }
  if(getenv("RAW")){ float d=a.x*uTrue.x+a.y*uTrue.y+a.z*uTrue.z; return acosf(fmaxf(-1,fminf(1,d)))/D2R; }
  return worst;
}
int main(){
  srand(7);
  struct C{const char* name; float roll, tilt, phi, noise;} cs[]={
    {"손목만", 0,0,25,3}, {"팔뚝 비틀기 조금(0.3)",0.3f,0,25,3}, {"팔뚝 비틀기 보통(0.7)",0.7f,0,25,3}, {"팔뚝 비틀기 많이(1.5)",1.5f,0,25,3},
    {"스틱을 아래로 20° 기울여 침",0.3f,20,25,3}, {"스틱을 아래로 40°",0.3f,40,25,3}, {"잡음 큼(15°/s)",0.3f,0,25,15},
  };
  for(auto& c: cs){
    int ok=0, fail=0, wrong=0; float sum=0, mx=0; int whyc[5]={0};
    for(int i=0;i<200;i++){ float e=trial(c.roll,c.tilt,c.phi,c.noise); if(e<0){fail++; whyc[(int)-e]++;} else { ok++; sum+=e; if(e>mx)mx=e; if(e>10) wrong++; } }
    printf("%-28s 성공 %3d/200  드럼 겨눔 오차 평균 %5.1f°  최대 %5.1f°  10°넘게 %d  실패 %d (사유 2:%d 3:%d 4:%d)\n", c.name, ok, ok?sum/ok:0, mx, wrong, fail, whyc[2],whyc[3],whyc[4]);
  }
}
