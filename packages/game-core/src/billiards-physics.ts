/**
 * Bilardo fiziği — deterministik.
 *
 * Vuran ve izleyen istemci aynı başlangıç + aynı vuruştan BİREBİR aynı sonucu üretmeli;
 * bu yüzden adım sabittir ve motorlar arası farklı yuvarlanabilen Math.hypot/pow yerine
 * yalnızca IEEE'nin kesin tanımladığı işlemler (+ − × ÷ Math.sqrt) kullanılır.
 */

export type BilliardBody = {
  id: number;
  x: number;
  z: number;
  vx: number;
  vz: number;
  sunk: boolean;
};

export type BilliardPhysicsEvents = {
  onPot?: (body: BilliardBody) => void;
  onCushion?: () => void;
  onCollide?: () => void;
};

/** Vuruş boyunca biriken kural bilgisi */
export type BilliardShotTrace = {
  /** Beyazın ilk değdiği top */
  firstHitId: number | null;
  sunk: number[];
};

export const BILLIARDS_TABLE_W = 10;
export const BILLIARDS_TABLE_D = 5;
export const BILLIARDS_BALL_R = 0.2;
export const BILLIARDS_HALF_X = 4.8;
export const BILLIARDS_HALF_Z = 2.3;
/** Cep — çekim yok; ağızda yastık kapalı, merkezde bat */
export const BILLIARDS_POCKET_R = 0.42;
/** Batır eşiği */
export const BILLIARDS_POCKET_SINK = BILLIARDS_POCKET_R * 0.88;
export const BILLIARDS_POCKETS: readonly (readonly [number, number])[] = [
  [-5.0, -2.5],
  [0, -2.68],
  [5.0, -2.5],
  [-5.0, 2.5],
  [0, 2.68],
  [5.0, 2.5],
];
/** Fizik adımı (sn) */
export const BILLIARDS_STEP = 1 / 120;
/** Bir vuruş en fazla bu kadar adım sürer (14 sn) */
export const BILLIARDS_MAX_STEPS = 14 * 120;

/** Yan cep: yastık muafiyeti (x yarım genişlik) — gizli engel olmasın */
const SIDE_MOUTH_X = 0.72;
const SIDE_MOUTH_Z = 0.95;
/** Köşe cep ağız yarıçapı */
const CORNER_MOUTH = 0.78;
const ROLL_FRICTION = 2.5;
const CUSHION_BOUNCE = 0.8;
const REST_SPEED = 0.06;

const R = BILLIARDS_BALL_R;
const HX = BILLIARDS_HALF_X;
const HZ = BILLIARDS_HALF_Z;

const len = (x: number, z: number) => Math.sqrt(x * x + z * z);

const isSidePocket = (px: number) => Math.abs(px) < 0.15;

/** Top cep ağzında mı? (yan cep için dikdörtgen ağız — yastık engellemesin) */
function inPocketMouth(x: number, z: number, px: number, pz: number) {
  if (isSidePocket(px)) {
    return Math.abs(x - px) <= SIDE_MOUTH_X && Math.abs(z - pz) <= SIDE_MOUTH_Z;
  }
  return len(x - px, z - pz) <= CORNER_MOUTH;
}

export function billiardsNearestPocket(x: number, z: number) {
  let d = Infinity;
  let px = 0;
  let pz = 0;
  for (const [cx, cz] of BILLIARDS_POCKETS) {
    const dist = len(x - cx, z - cz);
    if (dist < d) {
      d = dist;
      px = cx;
      pz = cz;
    }
  }
  return { d, px, pz };
}

const round4 = (n: number) => Math.round(n * 10000) / 10000;

/** Dünya → state koordinatı (0–1, 4 hane) */
export function billiardsToNorm(x: number, z: number) {
  return { x: round4(x / BILLIARDS_TABLE_W + 0.5), y: round4(z / BILLIARDS_TABLE_D + 0.5) };
}

/** State → dünya koordinatı */
export function billiardsFromNorm(x: number, y: number) {
  return { x: (x - 0.5) * BILLIARDS_TABLE_W, z: (y - 0.5) * BILLIARDS_TABLE_D };
}

/** Vuruşu başlat: topları state hassasiyetine oturt (iki istemci aynı noktadan başlasın), beyaza hız ver */
export function billiardsBeginShot(
  bodies: Iterable<BilliardBody>,
  shot: { dx: number; dz: number; power: number },
  isBreak: boolean,
): BilliardShotTrace {
  const length = len(shot.dx, shot.dz) || 1;
  const power = Math.min(1, Math.max(0.1, shot.power));
  const speed = (3 + power * 10) * (isBreak ? 1.45 : 1);
  for (const b of bodies) {
    const n = billiardsToNorm(b.x, b.z);
    const w = billiardsFromNorm(n.x, n.y);
    b.x = w.x;
    b.z = w.z;
    b.vx = b.id === 0 ? (shot.dx / length) * speed : 0;
    b.vz = b.id === 0 ? (shot.dz / length) * speed : 0;
  }
  return { firstHitId: null, sunk: [] };
}

export function billiardsMoving(bodies: Iterable<BilliardBody>): boolean {
  for (const b of bodies) {
    if (!b.sunk && len(b.vx, b.vz) > REST_SPEED) return true;
  }
  return false;
}

function applyFriction(b: BilliardBody, h: number) {
  const sp = len(b.vx, b.vz);
  if (sp <= 0) return;
  const ns = Math.max(0, sp - ROLL_FRICTION * h);
  b.vx *= ns / sp;
  b.vz *= ns / sp;
}

function shouldSink(b: BilliardBody, near: { d: number; px: number; pz: number }) {
  if (!inPocketMouth(b.x, b.z, near.px, near.pz)) return false;
  if (near.d < BILLIARDS_POCKET_SINK) return true;
  // Yastık çizgisinin ötesi = delik ağzı — köşede sıkışmayı kes
  const pastRail = Math.abs(b.x) > HX - R * 0.35 || Math.abs(b.z) > HZ - R * 0.35;
  const mouth = isSidePocket(near.px) ? SIDE_MOUTH_X : CORNER_MOUTH;
  if (pastRail && near.d < mouth * 0.98) return true;
  const speed = len(b.vx, b.vz);
  return near.d < BILLIARDS_POCKET_R * 0.98 && (speed < 1.5 || towardPocket(b, near) > 0.2);
}

/** Hız yönünün cebe bakma oranı (−1…1) */
function towardPocket(b: BilliardBody, near: { d: number; px: number; pz: number }) {
  if (near.d <= 1e-4) return 1;
  const speed = Math.max(len(b.vx, b.vz), 1e-4);
  return ((near.px - b.x) * b.vx + (near.pz - b.z) * b.vz) / (near.d * speed);
}

function bounceCushions(b: BilliardBody, events: BilliardPhysicsEvents) {
  if (Math.abs(b.x) > HX - R) {
    const side = b.x > 0 ? 1 : -1;
    if (b.vx * side > 0.2) events.onCushion?.();
    b.x = side * (HX - R);
    b.vx = -side * Math.abs(b.vx) * CUSHION_BOUNCE;
  }
  if (Math.abs(b.z) > HZ - R) {
    const side = b.z > 0 ? 1 : -1;
    if (b.vz * side > 0.2) events.onCushion?.();
    b.z = side * (HZ - R);
    b.vz = -side * Math.abs(b.vz) * CUSHION_BOUNCE;
  }
}

function clampToMouth(b: BilliardBody, near: { d: number; px: number; pz: number }) {
  const lim = isSidePocket(near.px) ? SIDE_MOUTH_Z : CORNER_MOUTH;
  if (near.d <= lim || near.d <= 1e-6) return;
  b.x = near.px + ((b.x - near.px) / near.d) * lim;
  b.z = near.pz + ((b.z - near.pz) / near.d) * lim;
}

/** Ağızda: yastık yok; kenarda dönmeyi kes — deliğe doğru sönümle */
function settleInMouth(b: BilliardBody, near: { d: number; px: number; pz: number }, h: number) {
  if (near.d < BILLIARDS_POCKET_R * 1.15 && len(b.vx, b.vz) > 0.05) {
    const toward = towardPocket(b, near);
    b.vx *= 0.92;
    b.vz *= 0.92;
    if (toward > 0) {
      b.vx += ((near.px - b.x) / near.d) * 2.2 * h;
      b.vz += ((near.pz - b.z) / near.d) * 2.2 * h;
    }
  }
  clampToMouth(b, near);
}

function keepOnTable(b: BilliardBody) {
  const near = billiardsNearestPocket(b.x, b.z);
  if (inPocketMouth(b.x, b.z, near.px, near.pz)) {
    clampToMouth(b, near);
    return;
  }
  const mx = HX - R * 0.05;
  const mz = HZ - R * 0.05;
  b.x = Math.max(-mx, Math.min(mx, b.x));
  b.z = Math.max(-mz, Math.min(mz, b.z));
}

function collide(
  a: BilliardBody,
  c: BilliardBody,
  trace: BilliardShotTrace,
  events: BilliardPhysicsEvents,
) {
  const dx = c.x - a.x;
  const dz = c.z - a.z;
  const dist = len(dx, dz);
  if (dist >= 2 * R || dist < 1e-6) return;
  const nx = dx / dist;
  const nz = dz / dist;
  const overlap = (2 * R - dist) / 2;
  a.x -= nx * overlap;
  a.z -= nz * overlap;
  c.x += nx * overlap;
  c.z += nz * overlap;
  keepOnTable(a);
  keepOnTable(c);
  // İlk temas — vrel koşulundan bağımsız (yanlış top faul kaçmasın)
  if (trace.firstHitId === null) {
    if (a.id === 0) trace.firstHitId = c.id;
    else if (c.id === 0) trace.firstHitId = a.id;
  }
  const vrel = (a.vx - c.vx) * nx + (a.vz - c.vz) * nz;
  if (vrel <= 0) return;
  a.vx -= vrel * nx;
  a.vz -= vrel * nz;
  c.vx += vrel * nx;
  c.vz += vrel * nz;
  if (vrel > 0.25) events.onCollide?.();
}

/** Tek sabit adım. Performans için gövdeleri yerinde günceller. */
export function billiardsStep(
  bodies: Iterable<BilliardBody>,
  trace: BilliardShotTrace,
  events: BilliardPhysicsEvents = {},
): void {
  const h = BILLIARDS_STEP;
  const list: BilliardBody[] = [];
  for (const b of bodies) if (!b.sunk) list.push(b);

  for (const b of list) {
    b.x += b.vx * h;
    b.z += b.vz * h;
    applyFriction(b, h);
    const near = billiardsNearestPocket(b.x, b.z);
    if (shouldSink(b, near)) {
      b.sunk = true;
      b.vx = 0;
      b.vz = 0;
      b.x = near.px;
      b.z = near.pz;
      trace.sunk.push(b.id);
      events.onPot?.(b);
      continue;
    }
    if (inPocketMouth(b.x, b.z, near.px, near.pz)) settleInMouth(b, near, h);
    else bounceCushions(b, events);
  }

  for (let i = 0; i < list.length; i++) {
    const a = list[i]!;
    if (a.sunk) continue;
    for (let j = i + 1; j < list.length; j++) {
      const c = list[j]!;
      if (!c.sunk) collide(a, c, trace, events);
    }
  }
}
