import * as THREE from 'three';
import { warningMarkup, warningSign } from './angel-warning-art.js';
import { makeAngelFlightFx } from './angel-flight-fx.js';
import { FLIGHT, makeAngelFlightMotion } from './angel-flight-motion.js';

const clamp = (x) => Math.max(0, Math.min(1, x));
const smooth = (a, b, t) => { const k = clamp((t - a) / (b - a)); return k * k * (3 - 2 * k); };
const hash = (i) => { const x = Math.sin(i * 127.1 + 91.7) * 43758.5453; return x - Math.floor(x); };

export function makeAngelMoment(api) {
  const { scene, cam, ch, R, canvas, fx, o, b, base, view, setAnim, endChoose, cover } = api;
  const point = new THREE.Vector3(), cameraTarget = new THREE.Vector3();
  const CONTACT = FLIGHT.impact, TRANSITION = CONTACT + .46;
  const WARN = TRANSITION, WARN_DURATION = 1.10, WARN_END = WARN + WARN_DURATION, END = WARN_END + .10;
  let actor = null, saved = null, warning = null, alert = null, nodes = null;
  let lift = 0, flight = null, motion = null, pose = null;

  function makeWarning() {
    if (warning) return;
    const style = document.createElement('style');
    style.textContent = `
      #angelWarning,#angelAlert{position:fixed;inset:0;z-index:6;pointer-events:none;overflow:hidden;color:#fff;font-family:"JetBrains Mono",monospace;display:none}
      #angelWarning{mix-blend-mode:difference}#angelAlert{z-index:7}
      #angelWarning .warn-hud,#angelAlert .warn-hud{position:absolute;inset:0;width:100%;height:100%;overflow:visible}
      #angelWarning .w-grid{color:#ffffff17}
      #angelWarning .w-ribbon path{fill:none;stroke:#ffffff38;stroke-width:7;stroke-linejoin:bevel}
      #angelWarning .w-frame{fill:none;stroke:#fff;stroke-width:2.4;stroke-dasharray:1}
      #angelWarning .w-heavy path{fill:#fff}
      #angelWarning .w-struts path{fill:none;stroke:#fff6;stroke-width:6;stroke-dasharray:1}
      #angelWarning .w-tri{transform-origin:500px 320px}
      #angelWarning .w-tri-out{fill:#fff}#angelWarning .w-tri-in{fill:#000}
      #angelWarning .w-word{font:700 9px "JetBrains Mono",monospace;letter-spacing:.08em;fill:#fff}
      #angelWarning .w-side rect{fill:#fff}#angelWarning .w-side path{fill:none;stroke:#fff;stroke-width:2.2}
      #angelWarning .w-tag{font:600 6.5px "JetBrains Mono",monospace;fill:#000;letter-spacing:.06em}
      #angelWarning .w-small{font:500 7px "JetBrains Mono",monospace;fill:#fff}
      #angelWarning .w-code{font:500 6px "JetBrains Mono",monospace;letter-spacing:.3em;fill:#ffffffbf}
      #angelWarning .w-scan{fill:#ffffff1f}
      #angelAlert .w-sign{transform-origin:500px 318px}
      #angelAlert .w-sign path{fill:none;stroke:#E5262E;stroke-width:3.4;stroke-linejoin:round;filter:drop-shadow(0 0 4px #E5262E)}
      #angelAlert .w-sign rect{fill:#E5262E}
      @media(prefers-reduced-motion:reduce){#angelWarning,#angelAlert{display:none!important}}
    `;
    document.head.append(style);
    warning = document.createElement('div'); warning.id = 'angelWarning'; warning.setAttribute('aria-hidden', 'true');
    warning.innerHTML = warningMarkup;
    alert = document.createElement('div'); alert.id = 'angelAlert'; alert.setAttribute('aria-hidden', 'true'); alert.innerHTML = warningSign;
    document.body.append(warning, alert);
    nodes = {};
    for (const name of ['w-grid', 'w-ribbon', 'w-frame', 'w-heavy', 'w-struts', 'w-tri', 'w-left', 'w-right', 'w-code', 'w-scan']) {
      nodes[name] = warning.querySelector(`.${name}`);
    }
    nodes.ticks = warning.querySelector('.is-fill .w-side');
    nodes.sign = alert.querySelector('.w-sign');
  }

  function poseSnapshot(s) {
    const bones = [];
    s.model.traverse((bone) => {
      if (bone.isBone) bones.push({ bone, position: bone.position.clone(), quaternion: bone.quaternion.clone() });
    });
    return bones;
  }

  function start(s) {
    if (!s.actions.MixamoJumpingUp || !s.actions.MixamoStylishFlip || !s.pivot || !s.model.getObjectByName('Angel_Wings_Rigid') || !s.model.getObjectByName('handL') || !s.model.getObjectByName('handR')) return false;
    const original = poseSnapshot(s);
    saved = { original, pivotPosition: s.pivot.position.clone(), pivotQuaternion: s.pivot.quaternion.clone(),
      action: s.current, actionTime: s.current?.time, loop: s.current?.loop,
      repetitions: s.current?.repetitions, clampWhenFinished: s.current?.clampWhenFinished, after: s.after };
    actor = s;
    Object.assign(ch, { t: 0, hold: null, s, tok: api.token(), P: null, u: null });
    ch.fired.clear(); ch.cam0[0].copy(cam.pos); ch.cam0[1].copy(cam.look);
    s.selectionDriven = true; s.fx = 0; s.fy = 0; s.pivot.rotation.y = 0;
    s.mixer.stopAllAction(); s.current = null; s.after = null;
    setAnim(s, 'MixamoJumpingUp', { once: true, fade: 0 });
    s.current.paused = true;
    motion = makeAngelFlightMotion(s);
    flight ??= makeAngelFlightFx(scene, api.getSword);
    flight.bind(s, applyPose, END);
    makeWarning();
    api.sizeFx(); fx.classList.remove('impact'); fx.classList.add('on');
    o.clearRect(0, 0, view().W, view().H);
    update(0);
    return true;
  }

  function applyPose(t) {
    const s = actor;
    s.pivot.position.copy(saved.pivotPosition); s.pivot.quaternion.copy(saved.pivotQuaternion);
    pose = motion.apply(t); lift = pose.lift;
    s.model.updateWorldMatrix(true, true);
  }

  function update(dt) {
    ch.t = ch.hold ?? ch.t + dt;
    if (ch.t >= END) { endChoose(true); return; }
    const t = ch.t, s = actor;
    applyPose(t);
    const k = smooth(0, .65, t), launch = t < FLIGHT.launch ? 0 : Math.exp(-(t - FLIGHT.launch) / .13);
    const land = t < FLIGHT.impact ? 0 : Math.exp(-(t - FLIGHT.impact) / .12);
    s.model.getObjectByName('pelvis').getWorldPosition(point);
    const focusY = Math.max(.82, point.y + .28), distance = 5.8 + .7 * smooth(FLIGHT.launch, FLIGHT.crest, t);
    cam.pos.lerpVectors(ch.cam0[0], cameraTarget.set(point.x + .7, focusY + .28, point.z + distance), k);
    cam.look.lerpVectors(ch.cam0[1], point.set(point.x, focusY, point.z), k);
    cam.pos.x += Math.sin(t * 95) * (.012 * launch + .16 * land);
    cam.pos.y += Math.sin(t * 121) * .09 * land;
    s.model.getObjectByName('chest').getWorldPosition(point);
    api.glow.position.copy(point); api.glow.position.z += .75;
    api.glow.color.set('#DDE6F0'); api.glow.intensity = .7 + 1.7 * smooth(0, .8, lift) + 12 * land;
    flight.update(t, cam.pos);
    fx.classList.toggle('impact', t >= CONTACT);
    updateWarning(ch.t);
  }

  function updateWarning(t) {
    const visible = t >= WARN && t < WARN_END;
    warning.style.display = alert.style.display = visible ? 'block' : 'none';
    if (!visible) return;
    t -= WARN;
    const out = smooth(.76, WARN_DURATION, t);
    t *= 2.6;
    const flick = t < .42 && ((t < .06) || (t > .14 && t < .18) || (t > .27 && t < .3)) ? .15 : 1;
    warning.style.opacity = alert.style.opacity = String((1 - out) * flick);
    const inset = Math.floor(out * 7) / 7 * 50;
    warning.style.clipPath = alert.style.clipPath = `inset(${inset}% 0)`;
    nodes['w-grid'].style.opacity = String(.5 * smooth(0, 2.4, t));
    nodes['w-frame'].style.strokeDashoffset = String(1 - smooth(.12, .82, t));
    nodes['w-ribbon'].style.opacity = String(Math.ceil(smooth(.3, .6, t) * 3) / 3);
    nodes['w-heavy'].style.opacity = String(Math.ceil(smooth(.65, .91, t) * 2) / 2);
    for (const path of nodes['w-struts'].children) path.style.strokeDashoffset = String(1 - smooth(.52, 1.04, t));
    const pop = clamp((t - .76) / .52), back = 1 + 2.70158 * Math.pow(pop - 1, 3) + 1.70158 * Math.pow(pop - 1, 2);
    for (const node of [nodes['w-tri'], nodes.sign]) {
      node.style.opacity = String(smooth(.76, .85, t));
      node.style.transform = `scale(${.74 + .26 * back})`;
    }
    nodes.sign.style.opacity = String(smooth(.76, .85, t) * (t < 1.3 || Math.floor((t - 1.3) / .26) % 2 === 0 ? 1 : .45));
    for (const [name, at] of [['w-left', .95], ['w-right', 1.05], ['ticks', .95]]) {
      nodes[name].style.opacity = String(Math.ceil(smooth(at, at + .5, t) * 4) / 4);
    }
    nodes['w-code'].style.opacity = String(Math.ceil(smooth(1.25, 1.45, t) * 2) / 2);
    const scan = (Math.max(0, t - .7) % 1.4) / 1.4;
    nodes['w-scan'].style.opacity = t >= .7 && t < 3.5 ? '.55' : '0';
    nodes['w-scan'].setAttribute('y', String(-70 + scan * 760));
  }

  function draw(time) {
    const t = time;
    const { W, H, cw, chh } = view();
    o.setTransform(1, 0, 0, 1, 0, 0); o.globalAlpha = 1; o.globalCompositeOperation = 'source-over';
    o.clearRect(0, 0, W, H);
    if (t < CONTACT) return;
    const elapsed = t - CONTACT, { age, reveal, glyph } = transitionState(t);
    actor.model.getObjectByName('toeL').getWorldPosition(point); point.y = .03;
    const [x, y] = api.toPx(point);
    ch.P = [x, y];
    b.setTransform(1, 0, 0, 1, 0, 0); b.globalAlpha = 1; b.globalCompositeOperation = 'source-over';
    cover(b);
    if (reveal === 0) b.drawImage(canvas, 0, 0, W, H);
    else if (reveal < 1) {
      // Stable cell thresholds make backward inspection reproduce the same breakup.
      const width = cw * 5, height = chh * 3;
      b.save(); b.beginPath();
      for (let row = 0; row * height < H; row++) for (let col = 0; col * width < W; col++) {
        if (hash(col * 137 + row * 1931 + 731) >= reveal) b.rect(col * width, row * height, width, height);
      }
      b.clip(); b.drawImage(canvas, 0, 0, W, H); b.restore();
    }
    o.drawImage(base, 0, 0);
    if (age >= 0) {
      if (glyph > .001) api.glyphPass(t, glyph, 1 - smooth(.06, .24, age));
      api.impact(TRANSITION + age * 2.5, TRANSITION);
    }
    api.impact(CONTACT + elapsed * 4.5, CONTACT);
    drawImpactInk(elapsed, x, y);
  }

  function transitionState(t) {
    const age = t - TRANSITION, ditherAge = age * .48 / WARN_DURATION;
    return { kind: 'impact frame + glyph dither', age, startsAt: TRANSITION, clearsAt: WARN_END,
      reveal: smooth(.10, .46, ditherAge), glyph: .985 * smooth(0, .05, ditherAge) * (1 - smooth(.14, .48, ditherAge)) };
  }

  function drawImpactInk(elapsed, x, y) {
    if (elapsed < 0 || elapsed > .30) return;
    const { W, H, S } = view(), alpha = (1 - smooth(.05, .30, elapsed));
    const far = Math.hypot(W, H), expansion = smooth(0, .25, elapsed);
    o.save(); o.globalAlpha = alpha;
    for (let i = 0; i < 38; i++) {
      const angle = i / 38 * Math.PI * 2 + hash(i + 17) * .05;
      const c = Math.cos(angle), s = Math.sin(angle), inner = (180 + hash(i + 31) * 170) * S + expansion * far * .14;
      const outer = inner + (140 + hash(i + 41) * 440) * S, width = (1 + hash(i + 53) * 5) * S;
      o.fillStyle = i % 3 ? '#ecf6ff' : '#02050a';
      o.beginPath(); o.moveTo(x + c * inner, y + s * inner * .67);
      o.lineTo(x + c * outer - s * width, y + s * outer * .67 + c * width);
      o.lineTo(x + c * outer + s * width, y + s * outer * .67 - c * width); o.closePath(); o.fill();
    }
    const shade = o.createRadialGradient(x, y - H * .13, H * .2, x, y - H * .13, far * .7);
    shade.addColorStop(0, '#0000'); shade.addColorStop(1, '#000b');
    o.fillStyle = shade; o.fillRect(0, 0, W, H); o.restore();
  }

  function end() {
    flight?.end(); lift = 0; motion = null; pose = null;
    if (actor && saved) {
      actor.pivot.position.copy(saved.pivotPosition); actor.pivot.quaternion.copy(saved.pivotQuaternion);
      actor.mixer.stopAllAction(); actor.current = null; actor.after = null;
      for (const p of saved.original) { p.bone.position.copy(p.position); p.bone.quaternion.copy(p.quaternion); }
      if (saved.action) {
        saved.action.reset().setLoop(saved.loop, saved.repetitions);
        saved.action.clampWhenFinished = saved.clampWhenFinished;
        saved.action.time = saved.actionTime;
        saved.action.play(); actor.current = saved.action; actor.after = saved.after;
        actor.mixer.update(0);
      }
      for (const [bone, quaternion] of actor.posed) quaternion.copy(bone.quaternion);
      actor.selectionDriven = false;
      actor.jiggle?.reset?.();
      actor.model.updateWorldMatrix(true, true);
    }
    if (warning) warning.style.display = alert.style.display = 'none';
    api.glow.intensity = 0;
    actor = null; saved = null;
  }

  return { start, update, draw, end,
    inspect: () => ({ kind: 'ang3l', time: ch.t, sequenceTime: ch.t, choreography: 'Mixamo takeoff / aerial flip / landing / warning + glyph transition', phase: ch.t >= WARN ? 'landing / warning + glyph transition' : pose?.phase?.replace('warning / ', ''),
      yaw: pose?.yaw, source: pose?.source, sourceTime: pose?.sourceTime, blend: pose?.blend, duration: END, warning: warning?.style.display === 'block', warningAt: WARN, warningEndAt: WARN_END, sequenceAt: 0, impactAt: CONTACT, revealAt: TRANSITION, endAt: END,
      transition: transitionState(ch.t),
      active: !!actor, lift, pivot: actor?.pivot.position.toArray(), motion: motion?.inspect(), flight: flight?.inspect() }),
  };
}
