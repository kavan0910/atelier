"use client";
/* eslint-disable react-hooks/immutability -- three.js objects are mutable scene-graph state; R3F mutates them in useFrame/effects by design. */
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import * as THREE from "three";
import { useResolvedTheme } from "@/components/shell/use-theme";
import "./three-console";
import type { ClothingRailProps, RailItem } from "./types";

const GAP = 0.62; // spacing between hangers (world units)
const CARD_W = 0.46;
const CARD_H = 0.62;

type Motion = { x: number; vel: number; dragging: boolean; target: number | null };

function cssFont(varName: string, fallback: string) {
  if (typeof document === "undefined") return fallback;
  const v = getComputedStyle(document.documentElement).getPropertyValue(varName).trim();
  return v || fallback;
}

/** The room's colours for canvas and three.js, read from the themed CSS tokens (globals.css). */
type Palette = { room: string; wall: string; wall2: string; ivory: string; ivory3: string; seam: string; paper: string; onPaper: string; light: string; rod: string };
const TOKENS: Record<keyof Palette, string> = {
  room: "--room", wall: "--wall", wall2: "--wall-2", ivory: "--ivory", ivory3: "--ivory-3", seam: "--seam-strong",
  paper: "--paper", onPaper: "--on-paper", light: "--light", rod: "--rod",
};
function readPalette(): Palette {
  const cs = getComputedStyle(document.documentElement);
  return Object.fromEntries(Object.entries(TOKENS).map(([k, v]) => [k, cs.getPropertyValue(v).trim()])) as Palette;
}
/** Re-reads the tokens whenever the theme on screen changes (setting or OS). */
function usePalette(): Palette & { metal: number } {
  const theme = useResolvedTheme();
  return useMemo(() => {
    // Metal with no environment map reads black; in daylight it needs to be mostly diffuse to look like pewter.
    return { ...readPalette(), metal: theme === "light" ? 0.3 : 0.85 };
  }, [theme]);
}

/** Paints a hanging card in the room: photo (or colour field), name, colour dots, a paper laundry tag. */
function paintCard(ctx: CanvasRenderingContext2D, item: RailItem, img: HTMLImageElement | null, p: Palette) {
  const W = ctx.canvas.width, H = ctx.canvas.height;
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = p.wall;
  ctx.fillRect(0, 0, W, H);
  const pad = 28;
  const imgH = H * 0.7;
  const hex = item.colors?.[0]?.hex || p.rod;
  if (img) {
    ctx.fillStyle = p.wall2;
    ctx.fillRect(pad, pad, W - pad * 2, imgH - pad);
    const s = Math.min((W - pad * 2) / img.width, (imgH - pad) / img.height) * 0.92;
    const w = img.width * s, h = img.height * s;
    ctx.drawImage(img, (W - w) / 2, pad + (imgH - pad - h) / 2, w, h);
  } else {
    const g = ctx.createLinearGradient(0, pad, 0, imgH);
    g.addColorStop(0, hex);
    g.addColorStop(1, item.colors?.[1]?.hex || hex);
    ctx.fillStyle = g;
    ctx.fillRect(pad, pad, W - pad * 2, imgH - pad);
    // Subtle woven texture.
    ctx.globalAlpha = 0.035;
    ctx.fillStyle = "#000";
    for (let y = pad; y < imgH; y += 4) ctx.fillRect(pad, y, W - pad * 2, 1);
    ctx.globalAlpha = 1;
  }
  // Hole punch for the tag string.
  ctx.fillStyle = "#000";
  ctx.globalAlpha = 0.5;
  ctx.beginPath();
  ctx.arc(W / 2, 14, 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;
  const sans = cssFont("--font-public-sans", "system-ui, sans-serif");
  ctx.fillStyle = p.ivory;
  ctx.font = `500 34px ${sans}`;
  ctx.textBaseline = "top";
  let name = item.name || "Untitled";
  while (ctx.measureText(name).width > W - pad * 2 && name.length > 4) name = name.slice(0, -2) + "…";
  ctx.fillText(name, pad, imgH + 24);
  (item.colors || []).slice(0, 4).forEach((c, i) => {
    ctx.beginPath();
    ctx.arc(pad + 10 + i * 26, H - 40, 9, 0, Math.PI * 2);
    ctx.fillStyle = c.hex;
    ctx.fill();
    ctx.strokeStyle = p.seam;
    ctx.lineWidth = 2;
    ctx.stroke();
  });
  if (item.laundry && item.laundry !== "clean") {
    ctx.font = `600 22px ${sans}`;
    const label = item.laundry === "laundry" ? "In the wash" : "Worn";
    const tw = ctx.measureText(label).width;
    ctx.fillStyle = p.paper; // a tag
    ctx.fillRect(W - pad - tw - 20, H - 56, tw + 20, 32);
    ctx.fillStyle = p.onPaper;
    ctx.fillText(label, W - pad - tw - 10, H - 50);
  }
}

function useCardTexture(item: RailItem, palette: Palette) {
  const texture = useMemo(() => {
    const c = document.createElement("canvas");
    c.width = 384;
    c.height = 518;
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  }, []);
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    const canvas = texture.image as HTMLCanvasElement;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    let alive = true;
    const draw = (img: HTMLImageElement | null) => {
      if (!alive) return;
      paintCard(ctx, item, img, palette);
      texture.needsUpdate = true;
      invalidate();
    };
    draw(null);
    document.fonts?.ready.then(() => draw(null));
    if (item.imageUrl) {
      const img = new Image();
      img.decoding = "async";
      img.onload = () => draw(img);
      img.src = item.imageUrl;
    }
    return () => {
      alive = false;
    };
  }, [item, texture, invalidate, palette]);
  useEffect(() => () => texture.dispose(), [texture]);
  return texture;
}

function Hanger({ index, item, motionRef, focused, onSelect, palette }: { index: number; item: RailItem; motionRef: MutableRefObject<Motion>; focused: boolean; onSelect?: (id: string) => void; palette: Palette & { metal: number } }) {
  const pivot = useRef<THREE.Group>(null);
  const card = useRef<THREE.Mesh>(null);
  const swing = useRef({ angle: 0, vel: 0 });
  const [hover, setHover] = useState(false);
  const texture = useCardTexture(item, palette);
  const wire = useMemo(() => {
    const path = new THREE.CurvePath<THREE.Vector3>();
    path.add(new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, 0.06, 0), new THREE.Vector3(0.05, 0.1, 0), new THREE.Vector3(0, 0.12, 0)));
    path.add(new THREE.LineCurve3(new THREE.Vector3(0, 0.06, 0), new THREE.Vector3(-CARD_W * 0.48, -0.06, 0)));
    path.add(new THREE.LineCurve3(new THREE.Vector3(0, 0.06, 0), new THREE.Vector3(CARD_W * 0.48, -0.06, 0)));
    path.add(new THREE.LineCurve3(new THREE.Vector3(-CARD_W * 0.48, -0.06, 0), new THREE.Vector3(CARD_W * 0.48, -0.06, 0)));
    return path;
  }, []);
  const wireGeoms = useMemo(() => wire.curves.map((c) => new THREE.TubeGeometry(c, 12, 0.0045, 6, false)), [wire]);
  useEffect(() => () => wireGeoms.forEach((g) => g.dispose()), [wireGeoms]);

  useFrame((state, delta) => {
    const g = pivot.current;
    if (!g) return;
    const m = motionRef.current;
    const x = index * GAP - m.x;
    g.position.set(x, 0, -x * x * 0.05);
    g.rotation.y = -x * 0.12;
    // Pendulum swing driven by rail velocity, with per-card phase.
    const s = swing.current;
    const force = -m.vel * 9 - s.angle * 26 - s.vel * 3.2;
    s.vel += force * Math.min(delta, 0.05);
    s.angle += s.vel * Math.min(delta, 0.05);
    g.rotation.z = s.angle;
    if (card.current) {
      const lift = hover || focused ? 1 : 0;
      const sc = card.current.scale.x + ((1 + lift * 0.05) - card.current.scale.x) * 0.15;
      card.current.scale.setScalar(sc);
      card.current.position.z = 0.002 + lift * 0.04;
      if (Math.abs(s.vel) > 1e-3 || Math.abs(s.angle) > 1e-3 || Math.abs(sc - (1 + lift * 0.05)) > 1e-3) state.invalidate();
    }
  });

  const click = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (e.delta < 8) onSelect?.(item.id);
  };

  return (
    <group ref={pivot}>
      {wireGeoms.map((g, i) => (
        <mesh key={i} geometry={g}>
          <meshStandardMaterial color={palette.ivory3} metalness={palette.metal} roughness={0.35} />
        </mesh>
      ))}
      <mesh
        ref={card}
        position={[0, -0.06 - CARD_H / 2 - 0.01, 0.002]}
        onClick={click}
        onPointerOver={(e) => {
          e.stopPropagation();
          setHover(true);
          document.body.style.cursor = "pointer";
        }}
        onPointerOut={() => {
          setHover(false);
          document.body.style.cursor = "";
        }}
      >
        <planeGeometry args={[CARD_W, CARD_H]} />
        <meshBasicMaterial map={texture} side={THREE.DoubleSide} toneMapped={false} />
      </mesh>
    </group>
  );
}

/** Keeps ~1.3 world units of height in view, widening on portrait screens so a card always fits. */
function RailCamera() {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const size = useThree((s) => s.size);
  useEffect(() => {
    const t = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const aspect = size.width / Math.max(1, size.height);
    const dist = Math.max(0.68 / t, 0.75 / (t * aspect));
    camera.position.set(0, -0.12, dist);
    camera.lookAt(0, -0.05, 0);
    camera.updateProjectionMatrix();
  }, [camera, size.width, size.height]);
  return null;
}

function RailRig({ count, motionRef, reduced }: { count: number; motionRef: MutableRefObject<Motion>; reduced: boolean }) {
  useFrame((state, delta) => {
    const m = motionRef.current;
    const max = Math.max(0, (count - 1) * GAP);
    if (!m.dragging) {
      if (m.target != null) {
        const d = m.target - m.x;
        m.vel = reduced ? d : d * (1 - Math.pow(0.001, Math.min(delta, 0.05)));
        if (Math.abs(d) < 1e-4) m.target = null;
      } else {
        m.vel *= Math.pow(0.02, Math.min(delta, 0.05)); // inertia
        // Snap to the nearest card once slow.
        if (Math.abs(m.vel) < 0.002) m.target = Math.round(THREE.MathUtils.clamp(m.x, 0, max) / GAP) * GAP;
      }
      m.x += m.vel;
      // Rubber-band at the ends.
      if (m.x < 0) m.x += (0 - m.x) * 0.2;
      if (m.x > max) m.x += (max - m.x) * 0.2;
    }
    if (Math.abs(m.vel) > 1e-4 || m.target != null || m.dragging) state.invalidate();
  });
  return null;
}

/** The rail canvas. Loaded client-only from ClothingRail. */
export default function RailCanvas({ items, onSelect, className, reduced, lowPower }: ClothingRailProps & { reduced: boolean; lowPower: boolean }) {
  const motion = useRef<Motion>({ x: 0, vel: 0, dragging: false, target: null });
  const last = useRef<number | null>(null);
  const [focus, setFocus] = useState(0);
  const wrap = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(true);
  const palette = usePalette();

  useEffect(() => {
    const el = wrap.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting));
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const goTo = (i: number) => {
    const n = THREE.MathUtils.clamp(i, 0, items.length - 1);
    setFocus(n);
    motion.current.target = n * GAP;
  };

  return (
    <div
      ref={wrap}
      className={className ?? "relative h-full w-full"}
      style={{ touchAction: "pan-y", cursor: "grab" }}
      tabIndex={0}
      role="listbox"
      aria-label="Clothing rail. Use the arrow keys to browse and Enter to open a piece."
      aria-activedescendant={items[focus] ? `rail-${items[focus].id}` : undefined}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight") { e.preventDefault(); goTo(focus + 1); }
        if (e.key === "ArrowLeft") { e.preventDefault(); goTo(focus - 1); }
        if (e.key === "Enter" && items[focus]) onSelect?.(items[focus].id);
      }}
      onPointerDown={(e) => {
        last.current = e.clientX;
        motion.current.dragging = true;
        motion.current.target = null;
        motion.current.vel = 0;
      }}
      onPointerMove={(e) => {
        if (last.current == null) return;
        const dx = e.clientX - last.current;
        last.current = e.clientX;
        const units = (-dx / Math.max(1, e.currentTarget.clientWidth)) * 3.2;
        motion.current.x += units;
        motion.current.vel = units;
      }}
      onPointerUp={() => {
        last.current = null;
        motion.current.dragging = false;
        setFocus(Math.round(THREE.MathUtils.clamp(motion.current.x + motion.current.vel * 8, 0, (items.length - 1) * GAP) / GAP));
      }}
      onPointerLeave={() => {
        last.current = null;
        motion.current.dragging = false;
      }}
      onPointerCancel={() => {
        last.current = null;
        motion.current.dragging = false;
      }}
      onWheel={(e) => {
        if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return; // never hijack vertical page scroll
        motion.current.target = null;
        motion.current.vel = e.deltaX * 0.0015;
      }}
    >
      <Canvas
        frameloop={visible ? "demand" : "never"}
        dpr={lowPower ? [0.8, 1] : [1, 1.75]}
        gl={{ antialias: !lowPower, toneMapping: THREE.NeutralToneMapping }}
        camera={{ fov: 32, position: [0, -0.18, 1.85] }}
        style={{ position: "absolute", inset: 0 }}
      >
        <color attach="background" args={[palette.room]} />
        <RailCamera />
        <hemisphereLight args={[palette.light, palette.room, 0.55]} />
        <directionalLight position={[0, 3, 2]} intensity={1.9} color={palette.light} />
        <group position={[0, 0.34, 0]}>
          {/* The rail. */}
          <mesh rotation={[0, 0, Math.PI / 2]} position={[0, 0.12, -0.02]}>
            <cylinderGeometry args={[0.012, 0.012, 40, 12]} />
            <meshStandardMaterial color={palette.rod} metalness={palette.metal * 0.82} roughness={0.4} />
          </mesh>
          <RailRig count={items.length} motionRef={motion} reduced={reduced} />
          {items.map((item, i) => (
            <Hanger key={item.id} index={i} item={item} motionRef={motion} focused={i === focus} onSelect={onSelect} palette={palette} />
          ))}
        </group>
      </Canvas>
      <ul className="sr-only">
        {items.map((item, i) => (
          <li key={item.id} id={`rail-${item.id}`} role="option" aria-selected={i === focus}>
            <button type="button" onClick={() => onSelect?.(item.id)}>
              {item.name || "Untitled item"}
              {item.laundry && item.laundry !== "clean" ? ` (${item.laundry})` : ""}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
