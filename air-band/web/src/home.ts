// 첫 화면: 위 메뉴 + 각 페이지로 안내. 스틱 연결도 여기서 할 수 있다 (연결해 두면 다른 화면으로 가도 자동으로 다시 붙음)
import { mountHeader, attachStick, stickConnected } from './ui/header';
import { AirBandConnection, CMD } from './ble';

// 예전 공유 링크(첫 화면 #take=...)는 패드 · 녹음 페이지로 넘긴다
if (location.hash.startsWith('#take=')) location.replace('pads.html' + location.hash);
mountHeader('home');

// 위 메뉴의 "스틱 연결"이 누르는 숨은 버튼 (다른 페이지와 같은 방식, ui/header.ts clickCompat)
const conn = new AirBandConnection();
for (const id of ['connect', 'phone']) {
  const b = document.createElement('button');
  b.id = id;
  b.hidden = true;
  document.body.append(b);
}
document.getElementById('connect')!.addEventListener('click', async () => {
  if (stickConnected()) return conn.disconnect();
  try {
    await conn.connect();
  } catch (err) {
    console.warn('BLE 연결 실패', err);
  }
});
document.getElementById('phone')!.addEventListener('click', () => {
  const started = conn.isPhone ? (conn.disconnect(), Promise.resolve()) : conn.connectPhone();
  started.catch((err) => console.warn('폰 센서 시작 실패', err));
});
conn.onState = (s) => {
  if (s === 'connected') void conn.send(CMD.motionOff); // 첫 화면은 방향이 필요 없음
};
attachStick(conn, { kind: 'stick', zones: true, autoWizard: false });
