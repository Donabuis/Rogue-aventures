import { describe, expect, it, vi } from 'vitest';
import type { Entity } from '../../../core/entity';
import { CREATURE_MODEL_SIZE } from '../../../sim/creatures/content/creatures';
import { ACTION_NAMES, ARCHETYPE_ROLES, LOCOMOTIONS, POSE_STRIDE, PoseController, SHARED_ROLES, actionId, createAnimInput, lidOpening, poseSize, resolveRoles, samplePose, virtualSlot } from './anim';
import { CREATURE_MODEL_KEYS, MODEL_KEYS, findModel } from './catalog';
import { BUILD_COUNT, HAIR_STYLE_COUNT, HUMANOID_OUTFITS, humanoidModel } from './models-humanoid';
import { resolveEntityModel, resolveItemModel } from './resolve';
import { type ModelDef, buildModelGeometry, buildRig, paletteKey, resolvePalette } from './voxel';

const defOf = (key: string): ModelDef => (key === 'humanoid' ? humanoidModel({ outfit: 'vanguard', hairStyle: 1, build: 0 }) : (findModel(key) as ModelDef));

function checkModel(def: ModelDef): void {
  expect(def.parts.length).toBeGreaterThan(0);
  expect(def.voxel).toBeGreaterThan(0);
  expect(def.size.width).toBeGreaterThan(0);
  expect(def.size.height).toBeGreaterThan(0);
  expect(def.size.length).toBeGreaterThan(0);
  const rig = buildRig(def);
  const names = new Set<string>();
  def.parts.forEach((part, i) => {
    expect(names.has(part.name), `${def.key}: duplicate part ${part.name}`).toBe(false);
    names.add(part.name);
    expect(part.pivot.every(Number.isFinite)).toBe(true);
    expect(rig.parents[i]).toBeLessThan(i);
    expect(part.boxes.length, `${def.key}/${part.name} has boxes`).toBeGreaterThan(0);
    for (const b of part.boxes) expect(def.slots[b.slot], `${def.key}: slot ${b.slot}`).toBeTypeOf('number');
  });
  const boxes = def.parts.reduce((n, p) => n + p.boxes.length, 0);
  const g = buildModelGeometry(def, def.slots);
  expect(g.totalFaces).toBe(boxes * 6);
  expect(g.faces).toBeGreaterThan(boxes * 2);
  expect(g.faces).toBeLessThanOrEqual(g.totalFaces);
  expect(g.positions.length).toBe(g.faces * 12);
  expect(g.indices.length).toBe(g.faces * 6);
  expect(g.cells.length).toBe(g.faces * 16);
  expect(g.parts.length).toBe(g.faces * 4);
  let maxIndex = 0;
  for (const ix of g.indices) maxIndex = Math.max(maxIndex, ix);
  expect(maxIndex).toBe(g.faces * 4 - 1);
  // Plain loops: an expect() per number would make this suite crawl.
  let broken = 0;
  for (const list of [g.positions, g.cells, g.glow]) for (const v of list) if (!Number.isFinite(v)) broken++;
  for (const c of g.colors) if (!(c >= 0 && c <= 1)) broken++;
  for (const part of g.parts) if (part >= def.parts.length) broken++;
  for (let n = 0; n < g.normals.length; n += 3) if (Math.abs(Math.hypot(g.normals[n] as number, g.normals[n + 1] as number, g.normals[n + 2] as number) - 1) > 1e-6) broken++;
  expect(broken, `${def.key}: invalid geometry values`).toBe(0);
  for (const a of Object.values(def.anchors)) if (a.part !== null) expect(names.has(a.part)).toBe(true);
}

describe('model catalogue', () => {
  it('lists at least 30 creature models with slots and sizes', () => {
    expect(CREATURE_MODEL_KEYS.length).toBeGreaterThanOrEqual(30);
    expect(new Set(MODEL_KEYS.map((m) => m.key)).size).toBe(MODEL_KEYS.length);
    for (const info of MODEL_KEYS) {
      expect(info.slots.length).toBeGreaterThan(0);
      expect(info.size.height).toBeGreaterThan(0);
    }
    for (const key of CREATURE_MODEL_KEYS) {
      const def = findModel(key) as ModelDef;
      expect(def.archetype).not.toBe('static');
      expect(def.slots.eyes, `${key} has an eyes slot`).toBeTypeOf('number');
      expect(findModel(`creature:${key}`)).toBe(def);
    }
  });

  it('covers every creature archetype and the required item and projectile keys', () => {
    const archetypes = new Set(CREATURE_MODEL_KEYS.map((k) => (findModel(k) as ModelDef).archetype));
    for (const a of ['quadruped', 'brute', 'bird', 'blob', 'arachnid', 'serpent', 'wisp', 'plant', 'drake', 'crab']) expect(archetypes.has(a as never), a).toBe(true);
    const items = ['sword', 'greatsword', 'axe', 'mace', 'dagger', 'spear', 'bow', 'crossbow', 'staff', 'wand', 'shield', 'tome', 'pickaxe', 'hatchet', 'shovel', 'sickle', 'torch', 'generic'];
    for (const name of items) expect(findModel(`item:${name}`), name).toBeDefined();
    for (const name of ['arrow', 'bolt', 'fire', 'frost', 'shock', 'nature', 'shadow', 'radiant']) expect(findModel(`proj:${name}`), name).toBeDefined();
    expect(findModel('attach:glider')).toBeDefined();
  });

  it('builds valid geometry for every model key', () => {
    for (const info of MODEL_KEYS) checkModel(defOf(info.key));
  });

  it('builds every humanoid outfit, hair style and build', () => {
    expect(HAIR_STYLE_COUNT).toBeGreaterThanOrEqual(6);
    const keys = new Set<string>();
    for (const outfit of HUMANOID_OUTFITS) {
      for (let hair = 0; hair < HAIR_STYLE_COUNT; hair++) {
        for (let build = 0; build < BUILD_COUNT; build++) {
          const def = humanoidModel({ outfit, hairStyle: hair, build });
          keys.add(def.key);
          if (hair < 2 || build === 0) checkModel(def);
          for (const anchor of ['handR', 'handL', 'shieldL', 'above']) expect(def.anchors[anchor]).toBeDefined();
        }
      }
    }
    expect(keys.size).toBe(HUMANOID_OUTFITS.length * HAIR_STYLE_COUNT * BUILD_COUNT);
    expect(humanoidModel({ outfit: 'vanguard', hairStyle: 2, build: 1 })).toBe(humanoidModel({ outfit: 'vanguard', hairStyle: 2, build: 1 }));
    expect(humanoidModel({ outfit: 'no-such-outfit', hairStyle: -1, build: 99 }).key).toBe(`humanoid/villager/${HAIR_STYLE_COUNT - 1}/0`);
  });

  it('gives animated models the parts their animator drives', () => {
    for (const key of [...CREATURE_MODEL_KEYS, 'humanoid']) {
      const def = defOf(key);
      const roles = resolveRoles(def.archetype, buildRig(def));
      expect(roles[0], `${key}: main part "${ARCHETYPE_ROLES[def.archetype][0]}"`).toBeGreaterThan(0);
    }
  });
});

describe('colour overrides', () => {
  it('change the geometry cache key only when a colour really differs', () => {
    const def = findModel('hound') as ModelDef;
    const base = paletteKey(def, null);
    expect(paletteKey(def, {})).toBe(base);
    expect(paletteKey(def, { body: def.slots.body as number })).toBe(base);
    expect(paletteKey(def, { notASlot: 0x123456 })).toBe(base);
    const red = paletteKey(def, { body: 0xff0000 });
    expect(red).not.toBe(base);
    expect(paletteKey(def, { body: 0xff0000 })).toBe(red);
    expect(paletteKey(def, { body: 0xff0000, eyes: 0x00ff00 })).toBe(paletteKey(def, { eyes: 0x00ff00, body: 0xff0000 }));
    expect(paletteKey(def, { body: 0x00ff00 })).not.toBe(red);
  });

  it('reach the vertex colours', () => {
    const def = findModel('slime') as ModelDef;
    const plain = buildModelGeometry(def, resolvePalette(def, null));
    const tinted = buildModelGeometry(def, resolvePalette(def, { body: 0x2040ff, bogus: 1 }));
    expect(Array.from(tinted.colors)).not.toEqual(Array.from(plain.colors));
    expect(Array.from(tinted.positions)).toEqual(Array.from(plain.positions));
  });
});

describe('animation', () => {
  const finitePose = (p: Float32Array, label: string): void => {
    for (let i = 0; i < p.length; i++) {
      const v = p[i] as number;
      if (!Number.isFinite(v)) throw new Error(`${label}: channel ${i} is ${v}`);
      const ch = i % POSE_STRIDE;
      if (ch < 3) expect(Math.abs(v), `${label} rotation`).toBeLessThan(30);
      else if (ch < 6) expect(Math.abs(v), `${label} offset`).toBeLessThan(80);
      else expect(v, `${label} scale`).toBeGreaterThan(0.05);
    }
  };

  it('returns finite poses for every model, locomotion and action at several times', () => {
    for (const key of [...CREATURE_MODEL_KEYS, 'humanoid']) {
      const def = defOf(key);
      const rig = buildRig(def);
      const roles = resolveRoles(def.archetype, rig);
      const pose = new Float32Array(poseSize(def.archetype, rig.names.length));
      const a = createAnimInput(def.anim);
      for (const loco of LOCOMOTIONS) {
        for (const time of [0, 0.13, 1.7, 5.21]) {
          a.loco = loco;
          a.time = time;
          a.phase = time * 3.1;
          a.stateTime = time;
          a.speedN = time > 1 ? 1 : 0.3;
          a.run = loco === 'run' ? 1 : 0;
          a.vy = time - 2;
          a.airborne = loco === 'fly';
          a.action = 0;
          samplePose(def.archetype, pose, roles, a);
          finitePose(pose, `${key} ${loco}@${time}`);
        }
      }
      a.loco = 'idle';
      for (const name of [...ACTION_NAMES, 'some_unknown_clip']) {
        for (const u of [0, 0.2, 0.35, 0.5, 0.75, 1]) {
          a.action = actionId(name);
          a.u = u;
          a.actionT = u * 0.6;
          samplePose(def.archetype, pose, roles, a);
          finitePose(pose, `${key} ${name}@${u}`);
        }
      }
    }
  });

  it('maps unknown action names to the generic swing and null to none', () => {
    expect(actionId(null)).toBe(0);
    expect(actionId('slash1')).toBe(1);
    expect(actionId('definitely_not_a_clip')).toBeGreaterThan(ACTION_NAMES.length);
  });

  it('actually moves: walking, attacking and dying change the pose', () => {
    const def = defOf('humanoid');
    const rig = buildRig(def);
    const roles = resolveRoles(def.archetype, rig);
    const sample = (set: (a: ReturnType<typeof createAnimInput>) => void): number[] => {
      const pose = new Float32Array(poseSize(def.archetype, rig.names.length));
      const a = createAnimInput(def.anim);
      set(a);
      samplePose(def.archetype, pose, roles, a);
      return Array.from(pose);
    };
    const idle = sample(() => {});
    expect(sample((a) => { a.loco = 'walk'; a.phase = 1; a.speedN = 0.6; })).not.toEqual(idle);
    expect(sample((a) => { a.action = actionId('slash1'); a.u = 0.3; })).not.toEqual(idle);
    const dead = sample((a) => { a.loco = 'dead'; a.stateTime = 2; });
    expect(dead[0]).toBeCloseTo(Math.PI / 2, 1);
  });

  it('raises held weapons to a carry angle and lowers them to strike', () => {
    const def = defOf('humanoid');
    const rig = buildRig(def);
    const roles = resolveRoles(def.archetype, rig);
    const hand = virtualSlot(def.archetype, '@handR', rig.names.length);
    expect(hand).toBe(rig.names.length + 1);
    expect(virtualSlot('quadruped', '@handR', 5)).toBe(-1);
    const pose = new Float32Array(poseSize(def.archetype, rig.names.length));
    const a = createAnimInput(def.anim);
    samplePose(def.archetype, pose, roles, a);
    expect(pose[hand * POSE_STRIDE]).toBe(1);
    a.action = actionId('thrust');
    a.u = 0.45;
    samplePose(def.archetype, pose, roles, a);
    expect(pose[hand * POSE_STRIDE]).toBeLessThan(0.05);
  });

  it('cross-fades between states instead of snapping, and stays finite', () => {
    const def = defOf('humanoid');
    const rig = buildRig(def);
    const c = new PoseController(def.archetype, resolveRoles(def.archetype, rig), rig.names.length, def.anim, 0.3);
    const dt = 1 / 60;
    let t = 0;
    const step = (loco: (typeof LOCOMOTIONS)[number], action: string | null = null, at = 0): Float32Array => {
      t += dt;
      return c.update(dt, t, loco, action, at, 0.5, loco === 'run' ? 8 : 0, 0, 0.5, false);
    };
    for (let i = 0; i < 30; i++) step('idle');
    const before = Array.from(step('idle'));
    const first = Array.from(step('sit'));
    for (let i = 0; i < 30; i++) step('sit');
    const settled = Array.from(step('sit'));
    const dist = (a: number[], b: number[]): number => Math.hypot(...a.map((v, i) => v - (b[i] as number)));
    expect(dist(before, settled)).toBeGreaterThan(1);
    expect(dist(before, first)).toBeLessThan(dist(before, settled) * 0.2);
    // A spin ends a full turn away; the fade back must not unwind it.
    for (let i = 0; i <= 30; i++) step('idle', 'spin', (i / 30) * 0.5);
    const afterSpin = step('idle');
    expect(Math.abs(afterSpin[1] as number) < 0.5 || Math.abs((afterSpin[1] as number) - Math.PI * 2) < 0.5).toBe(true);
    for (const loco of LOCOMOTIONS) for (let i = 0; i < 5; i++) for (const v of step(loco, i % 2 ? 'heavy' : null, i * 0.1)) expect(Number.isFinite(v)).toBe(true);
  });
});

describe('secondary motion', () => {
  const run = (key: string, seconds: number, set: (i: number) => { loco?: (typeof LOCOMOTIONS)[number]; forward?: number; yawRate?: number; vy?: number; lookYaw?: number; dt?: number; action?: string }) => {
    const def = defOf(key);
    const rig = buildRig(def);
    const c = new PoseController(def.archetype, resolveRoles(def.archetype, rig), rig.names.length, def.anim, 0.4);
    const slot = (name: string): number => (rig.names.indexOf(name) + 1) * POSE_STRIDE;
    let t = 3;
    let pose = c.pose;
    for (let i = 0; i < seconds * 60; i++) {
      const s = set(i);
      const dt = s.dt ?? 1 / 60;
      t += dt;
      const forward = s.forward ?? 0;
      pose = c.update(dt, t, s.loco ?? 'idle', s.action ?? null, (i % 30) / 60, 0.5, Math.abs(forward), s.vy ?? 0, s.yawRate ?? 0, false, { forward, side: 0, lookYaw: s.lookYaw ?? 0, lookPitch: 0 });
      for (let k = 0; k < pose.length; k++) if (!Number.isFinite(pose[k] as number)) throw new Error(`${key}: channel ${k} at frame ${i}`);
    }
    return { pose, slot };
  };

  it('streams cloaks back with speed and lets them fall again', () => {
    const cape = (seconds: number, speed: number): number => {
      const def = humanoidModel({ outfit: 'wayfarer', hairStyle: 3, build: 0 });
      const rig = buildRig(def);
      const c = new PoseController(def.archetype, resolveRoles(def.archetype, rig), rig.names.length, def.anim, 0.4);
      let p = c.pose;
      for (let i = 0; i < seconds * 60; i++) p = c.update(1 / 60, i / 60, speed ? 'run' : 'idle', null, 0, 0, speed, 0, 0, false, { forward: speed, side: 0, lookYaw: 0, lookPitch: 0 });
      return p[(rig.names.indexOf('cape') + 1) * POSE_STRIDE] as number;
    };
    expect(cape(2, 0)).toBeGreaterThan(-0.25);
    expect(cape(2, 8)).toBeLessThan(-0.6);
  });

  it('turns the head towards what it looks at, within limits', () => {
    const left = run('humanoid', 1, () => ({ lookYaw: 0.8 }));
    const right = run('humanoid', 1, () => ({ lookYaw: -9 }));
    expect(left.pose[left.slot('head') + 1]).toBeGreaterThan(0.25);
    expect(right.pose[right.slot('head') + 1]).toBeLessThan(-0.3);
    expect(right.pose[right.slot('head') + 1]).toBeGreaterThan(-1.4);
  });

  it('stays finite and bounded through jolts and long frames on every model', () => {
    for (const key of [...CREATURE_MODEL_KEYS, 'humanoid']) {
      const { pose } = run(key, 2, (i) => ({
        loco: LOCOMOTIONS[Math.floor(i / 8) % LOCOMOTIONS.length], forward: i % 40 < 20 ? 12 : -4, yawRate: i % 14 < 7 ? 30 : -30, vy: i % 22 < 11 ? 14 : -40, lookYaw: i, dt: i % 17 === 0 ? 0.25 : 1 / 60,
        action: i % 60 < 30 ? ACTION_NAMES[Math.floor(i / 60) % ACTION_NAMES.length] : undefined,
      }));
      for (let k = 0; k < pose.length; k++) expect(Math.abs(pose[k] as number)).toBeLessThan(80);
    }
  });

  it('blinks briefly, never for long, and keeps the eyes shut in sleep and death', () => {
    let shut = 0;
    let blinks = 0;
    let was = false;
    for (let i = 0; i < 60 * 60; i++) {
      const o = lidOpening('idle', i / 60, 0.37);
      expect(o).toBeGreaterThan(0.1);
      expect(o).toBeLessThanOrEqual(1);
      const now = o < 0.6;
      if (now) shut++;
      if (now && !was) blinks++;
      was = now;
    }
    expect(blinks).toBeGreaterThanOrEqual(12);
    expect(shut / 3600).toBeLessThan(0.06);
    expect(lidOpening('sleep', 3, 0.2)).toBeLessThan(0.2);
    expect(lidOpening('dead', 3, 0.2)).toBeLessThan(0.2);
  });

  it('gives every face eyes that can blink, and characters knees and elbows', () => {
    expect(SHARED_ROLES[0]).toBe('eyes');
    for (const key of [...CREATURE_MODEL_KEYS, 'humanoid']) expect(buildRig(defOf(key)).names, key).toContain('eyes');
    for (const joint of ['foreL', 'foreR', 'shinL', 'shinR']) expect(buildRig(defOf('humanoid')).names).toContain(joint);
  });
});

describe('model resolution', () => {
  const entity = (over: Partial<Entity>): Entity => ({
    id: 1, kind: 'creature', def: 'x', name: 'X', pos: { x: 0, y: 0, z: 0 }, prevPos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 },
    yaw: 0, prevYaw: 0, pitch: 0, age: 0, removed: false, persistent: false, ...over,
  });
  const visual = (model: string, colors?: Record<string, number>): Entity['visual'] => ({
    model, scale: 1, colors, locomotion: 'idle', action: null, flash: 0, hidden: false, opacity: 1, heldMain: null, heldOff: null, attachment: null,
  });

  it('falls back to a placeholder for unknown keys and warns once per key', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const a = resolveEntityModel(entity({ visual: visual('no_such_model_xyz') }));
    const b = resolveEntityModel(entity({ visual: visual('no_such_model_xyz') }));
    expect(a.def.key).toBe('placeholder');
    expect(b.def.key).toBe('placeholder');
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it('resolves creatures, humanoids by class and role, drops and projectiles', () => {
    expect(resolveEntityModel(entity({ visual: visual('creature:fox', { body: 0xffffff }) })).def.key).toBe('fox');
    const npc = resolveEntityModel(entity({ kind: 'npc', def: 'smith', visual: visual('npc'), npc: { role: 'smith', poiId: null, npcId: 'town1:smith', dialog: '', shop: null } }));
    expect(npc.def.key.startsWith('humanoid/smith/')).toBe(true);
    expect(npc.colors?.skin).toBeTypeOf('number');
    expect(resolveEntityModel(entity({ visual: visual('humanoid:guard') })).def.key.startsWith('humanoid/guard/')).toBe(true);
    const drop = resolveEntityModel(entity({ kind: 'drop', def: 'rusty_sword', visual: visual(''), drop: { stack: { key: 'rusty_sword', count: 1 }, pickupDelay: 0, ownerId: null, ttl: 9 } }));
    expect(drop.def.key).toBe('item:sword');
    expect(resolveEntityModel(entity({ kind: 'projectile', visual: visual('proj:frost') })).def.key).toBe('proj:frost');
  });

  it('resolves item keys by convention, name and fallback', () => {
    expect(resolveItemModel('item:bow').def.key).toBe('item:bow');
    expect(resolveItemModel('iron_greatsword').def.key).toBe('item:greatsword');
    expect(resolveItemModel('oak_crossbow').def.key).toBe('item:crossbow');
    expect(resolveItemModel('mystery_thing').def.key).toBe('item:generic');
    expect(resolveItemModel('item:not_registered').def.key).toBe('item:generic');
  });
});

describe('creature sizes', () => {
  it('stay close to the sizes the simulation derives collision boxes from', () => {
    for (const key of CREATURE_MODEL_KEYS) {
      const { size } = findModel(key) as ModelDef;
      const [w, h, l] = CREATURE_MODEL_SIZE[key] as readonly [number, number, number];
      for (const [name, now, then] of [['width', size.width, w], ['height', size.height, h], ['length', size.length, l]] as const) {
        expect(Math.abs(now - then), `${key} ${name}: ${now} against ${then}`).toBeLessThan(Math.max(0.16, then * 0.2));
      }
    }
  });
});
