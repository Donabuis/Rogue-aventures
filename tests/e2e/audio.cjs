/**
 * Audio in a real browser: unlocking, footsteps from real input, every cue, fighting music, ambience by weather,
 * volumes, pausing, and the measured levels of the rendered output. Run after `npm run build`.
 */
const { launch, FAST } = require('./harness.cjs');

const CUES = (
  'ui_click ui_open ui_close ui_error ui_equip ui_tab pickup coin levelup quest_accept quest_complete discover unlock footstep jump land splash swim glide_open glide_close roll climb '
  + 'swing_light swing_heavy hit_flesh hit_armor hit_crit block parry bow_draw bow_release arrow_hit cast_fire cast_frost cast_shock cast_nature cast_shadow cast_radiant explosion heal buff debuff '
  + 'hurt death respawn creature_growl creature_hurt creature_death boss_roar boss_defeat block_hit block_break block_place chest_open door craft eat drink tame pet_call waystone shrine thunder error'
).split(' ');

(async () => {
  const t = await launch({ query: 'autostart=1&seed=1337&class=vanguard', settings: FAST });
  let failed = false;
  const check = (ok, msg) => {
    console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`);
    if (!ok) failed = true;
  };
  const stats = () => t.eval(() => window.__client.audio.stats());
  /** Wait for a condition on stats(); returns the last stats either way. */
  const until = async (test, ms) => {
    const end = Date.now() + ms;
    let s = await stats();
    while (!test(s) && Date.now() < end) {
      await t.wait(250);
      s = await stats();
    }
    return s;
  };
  try {
    await t.ready();
    const locked = await stats();
    check(!locked.running && locked.voices === 0, 'silent before the first gesture');
    await t.eval(() => window.__client.game.events.emit('sfx', { name: 'coin' }));
    check((await stats()).cueLog.some((c) => c.name === 'coin' && !c.played), 'cues before the first gesture are dropped without error');

    await t.page.mouse.click(640, 360);
    check((await until((s) => s.running, 10000)).running, 'the context runs after a click');

    await t.eval(() => {
      const c = window.__client;
      const g = c.game;
      g.flags.ambientSpawnsOff = 1;
      g.spawner.clearCreatures();
      c.render.getLayer('atmosphere').setWeather('clear', true);
    });
    await t.page.keyboard.down('KeyW');
    const walked = await until((s) => s.cueLog.filter((c) => c.name === 'footstep' && c.played).length >= 3, 20000);
    await t.page.keyboard.up('KeyW');
    check(walked.cueLog.filter((c) => c.name === 'footstep' && c.played).length >= 3, 'footsteps sound while walking');

    const calm = await until((s) => s.music.state === 'explore', 20000);
    check(calm.music.state === 'explore' && !!calm.music.mood, `exploration music plays (${calm.music.mood})`);
    check(calm.ambience.wind > 0 && !calm.ambience.rain, `ambience beds: ${JSON.stringify(calm.ambience)}`);

    // Every cue, then all of them at once.
    let peakVoices = 0;
    let silent = [];
    for (const name of CUES) {
      const r = await t.eval((n) => {
        const { game, audio } = window.__client;
        const p = game.player.pos;
        game.events.emit('sfx', { name: n, pos: { x: p.x + 2, y: p.y, z: p.z } });
        const s = audio.stats();
        return { voices: s.voices, played: s.cueLog.some((c) => c.name === n && c.played) };
      }, name);
      peakVoices = Math.max(peakVoices, r.voices);
      if (!r.played) silent.push(name);
      await t.wait(60);
    }
    check(silent.length === 0, `all ${CUES.length} cues sound${silent.length ? `, except ${silent}` : ''}`);
    const burst = await t.eval((names) => {
      const { game, audio } = window.__client;
      const p = game.player.pos;
      let most = 0;
      for (let round = 0; round < 6; round++) {
        for (const name of names) {
          game.events.emit('sfx', { name, volume: 0.3 + round * 0.2, pos: { x: p.x - 3, y: p.y, z: p.z + 1 } });
          most = Math.max(most, audio.stats().voices);
        }
      }
      game.events.emit('sfx', { name: 'no_such_sound' });
      const s = audio.stats();
      return { most, max: s.maxVoices, log: s.cueLog.length, blip: s.cueLog.at(-1) };
    }, CUES);
    peakVoices = Math.max(peakVoices, burst.most);
    check(burst.most === burst.max && peakVoices <= burst.max, `a burst fills the ${burst.max} voices and never exceeds them (most: ${peakVoices})`);
    check(burst.log === 50 && burst.blip.name === 'no_such_sound', 'the cue log keeps 50 entries, unknown names included');
    const far = await t.eval(() => {
      const { game, audio } = window.__client;
      const p = game.player.pos;
      game.events.emit('sfx', { name: 'door', pos: { x: p.x + 60, y: p.y, z: p.z } });
      return audio.stats().cueLog.at(-1);
    });
    check(far.name === 'door' && !far.played, 'a cue 60 blocks away is not played');

    // A hostile creature attacks: fighting music on, and off again once it is gone.
    await t.eval(() => {
      const g = window.__client.game;
      const p = g.player;
      p.vitals.hp = p.stats.final.maxHp;
      g.spawner.spawnCreature('hedgeprowler', { x: p.pos.x, y: p.pos.y, z: p.pos.z - 3 }, { level: 1 });
    });
    const fight = await until((s) => s.music.state === 'combat', 30000);
    check(fight.music.state === 'combat', `music follows the fight (${fight.music.state})`);
    await t.eval(() => {
      const g = window.__client.game;
      const c = g.entities.ofKind('creature').find((e) => e.combat && e.combat.team === 'hostile');
      if (c) {
        c.creature.rank = 'boss';
        c.vitals.hp = c.stats.final.maxHp;
        g.player.vitals.hp = g.player.stats.final.maxHp;
      }
    });
    const boss = await until((s) => s.music.state === 'boss', 15000);
    check(boss.music.state === 'boss', `a boss brings the heavier variation (${boss.music.state})`);
    await t.eval(() => window.__client.game.spawner.clearCreatures());
    const after = await until((s) => s.music.state === 'explore' || s.music.state === 'rest', 40000);
    check(after.music.state === 'explore' || after.music.state === 'rest', `music calms down after the fight (${after.music.state})`);

    const stingers = await t.eval(() => {
      const { game, audio } = window.__client;
      const { player } = game;
      const heard = [];
      game.events.emit('player:levelUp', { player, level: 2 });
      heard.push(audio.stats().music.stinger);
      game.events.emit('land:liberated', { player, zoneId: game.world.generator.zoneAt(player.pos.x, player.pos.z).id });
      heard.push(audio.stats().music.stinger);
      game.events.emit('player:levelUp', { player, level: 3 });
      heard.push(audio.stats().music.stinger);
      return heard;
    });
    check(stingers.join() === 'levelup,liberated,liberated', `big moments get a stinger, bigger ones win: ${stingers}`);

    // Ambience follows the weather.
    await t.eval(() => window.__client.render.getLayer('atmosphere').setWeather('storm', true));
    const storm = await until((s) => s.ambience.rain > 0.5 && s.ambience.downpour > 0.5, 15000);
    check(storm.ambience.rain > 0.5 && storm.ambience.downpour > 0.5, `storm beds: ${JSON.stringify(storm.ambience)}`);
    await t.eval(() => window.__client.render.getLayer('atmosphere').setWeather('clear', true));
    const clear = await until((s) => !s.ambience.rain, 15000);
    check(!clear.ambience.rain, 'the rain stops with the weather');

    // Settings.
    const volumes = await t.eval(() => {
      const c = window.__client;
      const old = { ...c.settings };
      const read = () => c.audio.stats().buses;
      const before = read();
      c.settings.musicVolume = 0;
      c.settings.sfxVolume = 1;
      c.settings.masterVolume = 0.5;
      c.saveSettings();
      const changed = read();
      Object.assign(c.settings, { musicVolume: old.musicVolume, sfxVolume: old.sfxVolume, masterVolume: old.masterVolume });
      c.saveSettings();
      return { before, changed, restored: read() };
    });
    check(
      volumes.changed.music === 0 && volumes.changed.effects === 1 && volumes.changed.ambience > volumes.before.ambience && volumes.changed.master < volumes.before.master
        && JSON.stringify(volumes.restored) === JSON.stringify(volumes.before),
      `buses follow the settings: ${JSON.stringify(volumes.before)} -> ${JSON.stringify(volumes.changed)}`,
    );

    // Pause and resume.
    const loud = (await stats()).buses.music;
    await t.eval(() => {
      window.__client.game.paused = true;
    });
    const paused = await until((s) => s.buses.music < loud, 10000);
    check(paused.running && paused.buses.music < loud * 0.6, 'music is lowered while paused');
    const muted = await t.eval(() => {
      const { game, audio } = window.__client;
      game.events.emit('sfx', { name: 'explosion' });
      const world = audio.stats().cueLog.at(-1);
      audio.play('ui_click');
      return { world, ui: audio.stats().cueLog.at(-1) };
    });
    check(!muted.world.played && muted.ui.played, 'while paused only interface sounds play');
    await t.eval(() => {
      window.__client.game.paused = false;
    });
    const resumed = await until((s) => s.running && s.buses.music === loud, 10000);
    check(resumed.running && resumed.buses.music === loud, 'the context survives a pause and the music comes back');

    // A hidden tab puts the context to sleep, a visible one wakes it.
    const setHidden = (hidden) => t.eval((h) => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => h });
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
    await setHidden(true);
    check(!(await until((s) => !s.running, 5000)).running, 'a hidden tab is silent');
    await setHidden(false);
    check((await until((s) => s.running, 5000)).running, 'and wakes up again');

    // The rendered output, at full volume: the hardest case for the limiter.
    const rendered = await t.eval(async () => {
      const c = window.__client;
      c.game.paused = true;
      const old = { ...c.settings };
      Object.assign(c.settings, { masterVolume: 1, musicVolume: 1, sfxVolume: 1 });
      const measure = async (request) => {
        const b = await c.audio.renderOffline(request);
        let peak = 0;
        let squares = 0;
        let dc = 0;
        for (let ch = 0; ch < b.numberOfChannels; ch++) {
          const d = b.getChannelData(ch);
          let sum = 0;
          for (let i = 0; i < d.length; i++) {
            peak = Math.max(peak, Math.abs(d[i]));
            squares += d[i] * d[i];
            sum += d[i];
          }
          dc = Math.max(dc, Math.abs(sum / d.length));
        }
        return { peak: +peak.toFixed(3), rms: +Math.sqrt(squares / b.length / b.numberOfChannels).toFixed(4), dc: +dc.toFixed(5) };
      };
      const out = {
        meadow: await measure({ seconds: 8, mood: 'meadow', ambience: true }),
        'crystal night': await measure({ seconds: 8, mood: 'crystal', night: true, ambience: true }),
        'volcanic boss': await measure({ seconds: 8, mood: 'volcanic', threat: 'boss', ambience: true }),
        'forest boss under fire': await measure({
          seconds: 6, mood: 'forest', threat: 'boss', ambience: true,
          cues: Array.from({ length: 40 }, (_, i) => ({ name: ['explosion', 'boss_roar', 'thunder', 'hit_crit', 'death'][i % 5], at: 1 + i * 0.06, volume: 1.5 })),
        }),
      };
      Object.assign(c.settings, { masterVolume: old.masterVolume, musicVolume: old.musicVolume, sfxVolume: old.sfxVolume });
      c.game.paused = false;
      return out;
    });
    for (const [name, m] of Object.entries(rendered)) {
      check(m.rms > 0.005 && m.peak < 1 && m.dc < 0.002, `rendered ${name}: peak ${m.peak} (${(20 * Math.log10(m.peak)).toFixed(1)} dBFS), RMS ${m.rms} (${(20 * Math.log10(m.rms)).toFixed(1)} dBFS), DC ${m.dc}`);
    }

    const errors = await t.allErrors();
    check(errors.length === 0, `no errors${errors.length ? ': ' + errors.join(' | ').slice(0, 800) : ''}`);
    console.log('screenshot', await t.shot('audio'));
  } catch (e) {
    check(false, `exception: ${e.message}`);
    try {
      console.log('errors', (await t.allErrors()).join(' | ').slice(0, 1500));
      console.log('screenshot', await t.shot('audio-fail'));
    } catch {}
  }
  await t.close();
  process.exit(failed ? 1 : 0);
})();
