"use client";

import Matter from "matter-js";
import { type ReactNode, useEffect, useRef } from "react";

/*
 * Pill Spill: soft capsules that pour in and pile up in three layers of depth. The two back layers are smaller and
 * softly blurred and sit behind your content; the front layer pours over it, sharp, and you can grab a pill and
 * throw it. Sweeping the pointer through pushes every layer, the far ones less, and a click on empty space pours
 * a few more. Each layer is its own matter.js world; the pills are sprites drawn once, blur and all.
 */

type Props = {
  /** Pill colours, picked at random; one colour gives the soft monochrome look. */
  colors?: string[];
  /** How many pills, as a share of the default for the screen (1). */
  amount?: number;
  /** Pill length as a share of the box's width. */
  size?: number;
  /** Your content, between the back layers and the front one. */
  children?: ReactNode;
  className?: string;
};

type Layer = { engine: Matter.Engine; depth: number; scale: number; blur: number; count: number; sprites: HTMLCanvasElement[][]; bodies: Matter.Body[]; queued: number };

const shade = (c: string, t: number) => {
  const h = c.replace("#", "");
  const n = parseInt(h.length === 3 ? h.replace(/./g, "$&$&") : h, 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.round(t >= 0 ? v + (255 - v) * t : v * (1 + t)));
  return `rgb(${r},${g},${b})`;
};

/** A capsule lit like a glossy cylinder, with its blur baked in: drawn once per colour and layer. */
function capsule(len: number, thick: number, color: string, blur: number) {
  const pad = Math.ceil(blur * 2.5 + thick * 0.35);
  const c = document.createElement("canvas");
  c.width = Math.ceil(len + pad * 2);
  c.height = Math.ceil(thick + pad * 2);
  const g = c.getContext("2d")!;
  if (blur > 0) g.filter = `blur(${blur}px)`;
  const r = thick / 2;
  const x = pad,
    y = pad;
  // A soft contact shadow under it.
  g.fillStyle = "rgba(0,0,0,0.13)";
  g.beginPath();
  g.roundRect(x + thick * 0.06, y + thick * 0.2, len, thick, r);
  g.fill();
  // The body: light along the top, falling off to the underside, as on a cylinder.
  const grad = g.createLinearGradient(0, y, 0, y + thick);
  grad.addColorStop(0, shade(color, 0.55));
  grad.addColorStop(0.35, shade(color, 0.12));
  grad.addColorStop(0.75, shade(color, -0.12));
  grad.addColorStop(1, shade(color, -0.3));
  g.fillStyle = grad;
  g.beginPath();
  g.roundRect(x, y, len, thick, r);
  g.fill();
  // A long glint along the top.
  g.fillStyle = "rgba(255,255,255,0.55)";
  g.beginPath();
  g.roundRect(x + r * 0.6, y + thick * 0.16, len - r * 1.2, thick * 0.16, thick * 0.08);
  g.fill();
  return c;
}

const MONO = ["#d9d7d3"];

export function PillSpill({ colors = MONO, amount = 1, size = 0.075, children, className = "" }: Props) {
  // The colours as one string, so a new array with the same colours doesn't pour everything again.
  const palette = colors.join(",");
  const box = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLCanvasElement>(null);
  const front = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const el = box.current!;
    const cb = back.current!;
    const cf = front.current!;
    const xb = cb.getContext("2d")!;
    const xf = cf.getContext("2d")!;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const tints = palette.split(",");
    const { Engine, Bodies, Composite, Body, Query, Constraint, Vector } = Matter;

    let w = 0,
      h = 0,
      dpr = 1,
      len = 0;
    let layers: Layer[] = [];
    let visible = false,
      poured = false,
      running = false,
      raf = 0,
      last = 0,
      pourAt = 0;
    const pointer = { x: -1e4, y: -1e4, vx: 0, vy: 0, t: 0 };
    let grab: { c: Matter.Constraint; layer: Layer } | null = null;

    const build = () => {
      const r = el.getBoundingClientRect();
      w = r.width;
      h = r.height;
      if (!w || !h) return;
      dpr = Math.min(2, window.devicePixelRatio || 1);
      for (const c of [cb, cf]) {
        c.width = Math.round(w * dpr);
        c.height = Math.round(h * dpr);
      }
      // Bigger pills on narrow screens, and never too few of them.
      len = Math.max(42, Math.min(w, h * 1.6) * size * (w < 640 ? 1.5 : 1));
      const area = Math.min(2.2, Math.max(0.85, (w * h) / (1440 * 900)));
      // Far, middle and near: smaller and blurrier as they go back.
      const spec = [
        { depth: 0, scale: 0.5, blur: 5, count: 190 },
        { depth: 1, scale: 0.72, blur: 1.8, count: 110 },
        { depth: 2, scale: 1, blur: 0, count: 64 },
      ];
      layers.forEach((l) => Engine.clear(l.engine));
      layers = spec.map((s) => {
        const engine = Engine.create({ enableSleeping: true, gravity: { x: 0, y: 1, scale: 0.0012 * (0.75 + s.scale * 0.25) } });
        const t = 200;
        // Further layers stand on a higher floor, as they would in perspective, so each heap shows above the next.
        const floor = h - (2 - s.depth) * h * 0.09;
        Composite.add(engine.world, [
          Bodies.rectangle(w / 2, floor + t / 2, w * 3, t, { isStatic: true, friction: 0.6 }),
          Bodies.rectangle(-t / 2, h / 2, t, h * 6, { isStatic: true }),
          Bodies.rectangle(w + t / 2, h / 2, t, h * 6, { isStatic: true }),
        ]);
        const L = len * s.scale,
          T = L * 0.38;
        const sprites = tints.map((c) => [capsule(L * dpr, T * dpr, c, s.blur * dpr)]);
        return { engine, depth: s.depth, scale: s.scale, blur: s.blur, count: Math.round(s.count * area * amount), sprites, bodies: [], queued: 0 };
      });
      if (reduced || poured) {
        // Already poured (or no motion): drop everything at once and let it settle out of sight.
        for (const l of layers) {
          for (let i = 0; i < l.count; i++) spawn(l, w * (0.5 + ((Math.random() + Math.random() + Math.random()) / 3 - 0.5) * 1.35), -Math.random() * h * 2.5);
          for (let k = 0; k < 520; k++) Engine.update(l.engine, 1000 / 60);
        }
        draw();
      } else draw();
    };

    const spawn = (l: Layer, x: number, y: number, vx = 0, vy = 0) => {
      const L = len * l.scale,
        T = L * 0.38;
      const b = Bodies.rectangle(x, y, L, T, { chamfer: { radius: T / 2 }, restitution: 0.18, friction: 0.25, frictionAir: 0.012, density: 0.0016, angle: Math.random() * Math.PI });
      (b as Matter.Body & { sprite: number }).sprite = Math.floor(Math.random() * tints.length);
      Body.setVelocity(b, { x: vx, y: vy });
      Body.setAngularVelocity(b, (Math.random() - 0.5) * 0.2);
      Composite.add(l.engine.world, b);
      l.bodies.push(b);
    };

    const paint = (ctx: CanvasRenderingContext2D, l: Layer) => {
      for (const b of l.bodies) {
        const sp = l.sprites[(b as Matter.Body & { sprite: number }).sprite][0];
        const sw = sp.width / dpr,
          sh = sp.height / dpr;
        ctx.save();
        ctx.translate(b.position.x, b.position.y);
        ctx.rotate(b.angle);
        ctx.drawImage(sp, -sw / 2, -sh / 2, sw, sh);
        ctx.restore();
      }
    };

    const draw = () => {
      for (const [ctx] of [[xb], [xf]] as const) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, w * dpr, h * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
      paint(xb, layers[0]);
      paint(xb, layers[1]);
      paint(xf, layers[2]);
    };

    const frame = (now: number) => {
      const dt = Math.min(33, now - last);
      last = now;
      // The pour: pills let go from above, one layer after another, spread across the top.
      if (poured) {
        for (const l of layers) {
          const due = Math.min(l.count, Math.floor(((now - pourAt) / 1000) * (l.count / 2.2)) - l.depth * 3);
          while (l.queued < due) {
            // Poured mostly round the middle, so the pills heap into a mound rather than a flat layer.
            const spread = (Math.random() + Math.random() + Math.random()) / 3 - 0.5;
            spawn(l, w * (0.5 + spread * 1.35), -len * (0.5 + Math.random()), spread * 3, 2 + Math.random() * 3);
            l.queued++;
          }
        }
      }
      // A sweep of the pointer pushes the pills near it, the far layers less.
      const rect = el.getBoundingClientRect();
      const px = pointer.x - rect.left,
        py = pointer.y - rect.top;
      const fresh = now - pointer.t < 80;
      let awake = false;
      for (const l of layers) {
        if (fresh) {
          const reach = len * (1.4 + l.scale);
          for (const b of l.bodies) {
            const d = Vector.magnitude({ x: b.position.x - px, y: b.position.y - py });
            if (d < reach) {
              const f = (1 - d / reach) * 0.00028 * b.mass * (0.35 + l.scale * 0.65);
              Matter.Sleeping.set(b, false);
              Body.applyForce(b, b.position, { x: pointer.vx * f, y: pointer.vy * f - f * 2 });
            }
          }
        }
        Engine.update(l.engine, dt);
        if (!awake && ((poured && l.queued < l.count) || l.bodies.some((b) => !b.isSleeping))) awake = true;
      }
      draw();
      if (visible && (awake || grab || fresh)) raf = requestAnimationFrame(frame);
      else running = false;
    };

    const wake = () => {
      if (running || !visible || reduced) return;
      running = true;
      last = performance.now();
      raf = requestAnimationFrame(frame);
    };

    // Grab a front pill and throw it; a press on empty space pours a few more from there.
    const local = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const onDown = (e: PointerEvent) => {
      if (reduced || e.button !== 0) return;
      // PackagingDefect Lab: a press on a link or a button is left to it, even under a pill (grabbing the pill would
      // capture the pointer, and the click would never reach the control)
      if ((e.target as HTMLElement).closest("a,button,input,textarea,select,label")) return;
      const p = local(e);
      const near = layers[2];
      const hit = Query.point(near.bodies, p)[0];
      if (hit) {
        const c = Constraint.create({ pointA: p, bodyB: hit, pointB: Vector.sub(p, hit.position), stiffness: 0.12, damping: 0.08, length: 0 });
        Matter.Sleeping.set(hit, false);
        Composite.add(near.engine.world, c);
        grab = { c, layer: near };
        el.setPointerCapture(e.pointerId);
      } else if ((e.target as HTMLElement).closest("a,button,input,textarea,select,label") == null) {
        for (let i = 0; i < 5; i++) spawn(layers[2], p.x + (Math.random() - 0.5) * len, p.y - len * 0.4 - i * len * 0.3, (Math.random() - 0.5) * 3, -2 - Math.random() * 2);
      }
      wake();
    };
    const onMove = (e: PointerEvent) => {
      const now = performance.now();
      const dt = Math.max(8, now - pointer.t);
      if (pointer.t) {
        pointer.vx = Math.max(-60, Math.min(60, ((e.clientX - pointer.x) / dt) * 16));
        pointer.vy = Math.max(-60, Math.min(60, ((e.clientY - pointer.y) / dt) * 16));
      }
      pointer.x = e.clientX;
      pointer.y = e.clientY;
      pointer.t = now;
      if (grab) grab.c.pointA = local(e);
      const r = el.getBoundingClientRect();
      if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) wake();
    };
    const onUp = () => {
      if (!grab) return;
      Composite.remove(grab.layer.engine.world, grab.c);
      grab = null;
      wake();
    };

    const io = new IntersectionObserver(
      ([en]) => {
        visible = en.isIntersecting;
        if (visible && !poured && !reduced) {
          poured = true;
          pourAt = performance.now();
        }
        if (visible) wake();
        else {
          cancelAnimationFrame(raf);
          running = false;
        }
      },
      { threshold: 0.25 },
    );
    let lastW = 0;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      if (Math.abs(r.width - lastW) < 2 && layers.length) return;
      lastW = r.width;
      build();
    });
    io.observe(el);
    ro.observe(el);
    el.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
      ro.disconnect();
      el.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      layers.forEach((l) => Engine.clear(l.engine));
    };
  }, [palette, amount, size]);

  return (
    <div ref={box} className={`relative size-full touch-pan-y overflow-hidden select-none ${className}`}>
      <canvas ref={back} aria-hidden="true" className="pointer-events-none absolute inset-0 size-full" />
      <div className="relative size-full">{children}</div>
      <canvas ref={front} aria-hidden="true" className="pointer-events-none absolute inset-0 size-full" />
    </div>
  );
}

export default PillSpill;
