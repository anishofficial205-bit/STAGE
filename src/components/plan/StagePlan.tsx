/**
 * Plan first: the stage drawn from above, filling the stage area, with the 3D
 * view small in the corner. It reads the same scene as the 3D view, so anything
 * moved here moves there at once. Set pieces drag in Set mode, performers in
 * Performers mode (that sets where they start the scene); everything else shows
 * faintly. Drag the background to pan, scroll to zoom.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useProjectStore } from '../../store/useProjectStore';
import { currentStage, moveSelection, placedAll, addObjectAt } from '../../objects/actions';
import { GROUP_TYPE } from '../../objects/types';
import { leafIds, topAncestor, inherited } from '../../objects/groups';
import { OBJECT_DRAG_TYPE, useObjectUI } from '../../objects/ui';
import { usePlacing } from '../../objects/placing';
import { blockingActions, currentScene, entranceMap, actingCentre, posesAt } from '../../blocking/actions';
import { sceneTracks } from '../../blocking/motion';
import { useBlockingUI } from '../../blocking/ui';
import { emptyBlocking, initials, type Pt } from '../../blocking/types';
import { useShell } from '../shell';
import { planBridge } from './bridge';

interface View {
  cx: number;
  cz: number;
  /** Pixels per metre. */
  k: number;
}

type Drag =
  | { kind: 'pan'; at: [number, number]; view: View }
  | { kind: 'piece'; id: string; at: Pt; off: Pt; starts: Record<string, { x: number; z: number }> }
  | { kind: 'perf'; at: Pt; key: string; orig: Record<string, Pt> };

const snapQ = (v: number) => Math.round(v / 0.25) * 0.25;

export function StagePlan() {
  const mode = useProjectStore((s) => s.mode);
  const templateId = useProjectStore((s) => s.templateId);
  // Redraw whenever the scene changes.
  useProjectStore((s) => s.objectsByTemplate[s.templateId]);
  useProjectStore((s) => s.paramsByTemplate[s.templateId]);
  useProjectStore((s) => s.dataByTemplate[s.templateId]);
  const b = useProjectStore((s) => s.blockingByTemplate[s.templateId]) ?? emptyBlocking();
  const selectedIds = useProjectStore((s) => s.selectedIds);
  const time = useBlockingUI((s) => s.time);
  const perfSel = useBlockingUI((s) => s.selected);
  const placing = usePlacing((s) => s.typeId);

  const wrap = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 800, h: 600 });
  const [view, setView] = useState<View | null>(null);
  const drag = useRef<Drag | null>(null);
  /** The scale that fits the stage: 100% on the zoom readout. */
  const fitK = useRef(40);

  const { info } = currentStage();
  const pieces = placedAll().filter((p) => p.obj.type !== GROUP_TYPE && !p.obj.hidden);
  const ents = useMemo(() => entranceMap(b), [b]);
  const tracks = useMemo(() => sceneTracks(currentScene(b), b.performers, ents, actingCentre()), [b, ents]);
  const poses = posesAt(time, b);

  // The whole stage, with a margin.
  const bounds = useMemo(() => {
    const pts = info.floors.flatMap((f) => f.outline);
    if (!pts.length) return { x0: -8, x1: 8, z0: -6, z1: 6 };
    const xs = pts.map((p) => p[0]);
    const zs = pts.map((p) => p[1]);
    return { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [templateId, info.floors.length, JSON.stringify(info.floors.map((f) => f.outline))]);

  const fit = useCallback(() => {
    const m = 1.6;
    const w = bounds.x1 - bounds.x0 + m * 2;
    const h = bounds.z1 - bounds.z0 + m * 2;
    const k = Math.min(size.w / w, size.h / h);
    setView({ cx: (bounds.x0 + bounds.x1) / 2, cz: (bounds.z0 + bounds.z1) / 2 + 0.4, k });
  }, [bounds, size.w, size.h]);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // Fit when the stage changes or the plan first gets its size.
  useEffect(fit, [templateId, bounds, size.w > 0 && size.h > 0]); // eslint-disable-line react-hooks/exhaustive-deps

  const v = view ?? { cx: 0, cz: 0, k: 40 };
  // The scale that fits the stage right now (100% on the readout).
  fitK.current = Math.min(size.w / (bounds.x1 - bounds.x0 + 3.2), size.h / (bounds.z1 - bounds.z0 + 3.2)) || 40;
  const toWorld = (clientX: number, clientY: number): Pt => {
    const r = wrap.current!.getBoundingClientRect();
    return [v.cx + (clientX - r.left - size.w / 2) / v.k, v.cz + (clientY - r.top - size.h / 2) / v.k];
  };

  // The quick bar sits over the picked piece on the plan.
  const live = useRef({ v, size });
  live.current = { v, size };
  useEffect(() => {
    planBridge.toScreen = (x, z) => {
      const el = wrap.current;
      if (!el) return { x: 0, y: 0 };
      const r = el.getBoundingClientRect();
      const { v: cur, size: sz } = live.current;
      return { x: r.left + sz.w / 2 + (x - cur.cx) * cur.k, y: r.top + sz.h / 2 + (z - cur.cz) * cur.k };
    };
    return () => {
      planBridge.toScreen = null;
    };
  }, []);

  const setMode = mode === 'set';
  const perfMode = mode === 'blocking';

  const onPieceDown = (e: React.PointerEvent, id: string) => {
    if (!setMode || placing) return;
    e.stopPropagation();
    const store = useProjectStore.getState();
    const list = store.objectsByTemplate[store.templateId] ?? [];
    const unit = leafIds(topAncestor(id, list), list);
    if (e.shiftKey) {
      const all = unit.every((x) => store.selectedIds.includes(x));
      store.select(all ? store.selectedIds.filter((x) => !unit.includes(x)) : [...new Set([...store.selectedIds, ...unit])]);
      return;
    }
    if (!store.selectedIds.includes(id)) store.select(unit);
    const ids = useProjectStore.getState().selectedIds;
    const starts = Object.fromEntries(list.filter((o) => ids.includes(o.id) && !inherited(o, list, 'locked')).map((o) => [o.id, { x: o.x, z: o.z }]));
    if (!starts[id]) return;
    const p = pieces.find((x) => x.obj.id === id)!;
    const at = toWorld(e.clientX, e.clientY);
    drag.current = { kind: 'piece', id, at, off: [p.wx - at[0], p.wz - at[1]], starts };
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
  };

  const onPerfDown = (e: React.PointerEvent, id: string) => {
    if (!perfMode) return;
    e.stopPropagation();
    const ui = useBlockingUI.getState();
    if (e.shiftKey) return ui.select({ kind: 'performer', ids: [id] }, true);
    const sel = ui.selected?.kind === 'performer' && ui.selected.ids.includes(id) ? ui.selected.ids : [id];
    ui.select({ kind: 'performer', ids: sel });
    if (sel.some((x) => b.performers.find((p) => p.id === x)?.locked)) return;
    // Dragging sets where they start the scene, so show the start.
    ui.setTime(0);
    ui.setPlaying(false);
    const start = posesAt(0);
    drag.current = { kind: 'perf', at: toWorld(e.clientX, e.clientY), key: `perf-move:${Date.now()}`, orig: Object.fromEntries(sel.map((x) => [x, [start.get(x)?.x ?? 0, start.get(x)?.z ?? 0] as Pt])) };
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
  };

  const onBgDown = (e: React.PointerEvent) => {
    drag.current = { kind: 'pan', at: [e.clientX, e.clientY], view: v };
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
  };

  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    if (d.kind === 'pan') {
      setView({ ...d.view, cx: d.view.cx - (e.clientX - d.at[0]) / d.view.k, cz: d.view.cz - (e.clientY - d.at[1]) / d.view.k });
      return;
    }
    const at = toWorld(e.clientX, e.clientY);
    if (d.kind === 'piece') {
      // Hold ⌘/Ctrl to place freely without snapping.
      moveSelection(d.id, [at[0] + d.off[0], at[1] + d.off[1]], d.starts, { snap: !(e.metaKey || e.ctrlKey) });
    } else {
      const sn = (x: number) => (e.metaKey || e.ctrlKey ? x : snapQ(x));
      const dx = sn(at[0] - d.at[0]);
      const dz = sn(at[1] - d.at[1]);
      blockingActions.setStart(Object.keys(d.orig), (_s, id) => ({ x: d.orig[id][0] + dx, z: d.orig[id][1] + dz, onStage: true, entrance: undefined }), d.key);
    }
  };

  const onUp = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (d?.kind === 'piece') useObjectUI.getState().setGuides([]);
    // A click on the empty plan: place the piece being placed, or let go of the selection.
    if (d?.kind === 'pan' && Math.hypot(e.clientX - d.at[0], e.clientY - d.at[1]) < 4) {
      const typeId = usePlacing.getState().typeId;
      if (typeId && setMode) {
        const init = usePlacing.getState().init;
        usePlacing.getState().cancel();
        addObjectAt(typeId, toWorld(e.clientX, e.clientY), init);
        return;
      }
      if (setMode) useProjectStore.getState().select([]);
      if (perfMode && !useBlockingUI.getState().tool) useBlockingUI.getState().select(null);
    }
  };

  /** Zoom by `factor` about a point on screen (px, pz from the plan's centre); the point under it stays put. */
  const zoomBy = useCallback((factor: number, px = 0, pz = 0) => {
    setView((cur) => {
      const c = cur ?? { cx: 0, cz: 0, k: 40 };
      const k = Math.min(fitK.current * 12, Math.max(fitK.current * 0.25, c.k * factor));
      const wx = c.cx + px / c.k;
      const wz = c.cz + pz / c.k;
      return { k, cx: wx - px / k, cz: wz - pz / k };
    });
  }, []);

  // Scroll or pinch to zoom at the cursor. Not a React handler: it has to stop the page itself zooming on a pinch.
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      // A pinch arrives as small wheel steps with Ctrl held: make it as quick as a scroll.
      zoomBy(Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.0015)), e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomBy]);

  // + and − zoom, 0 fits the stage again.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === '+' || e.key === '=') zoomBy(1.25);
      else if (e.key === '-' || e.key === '_') zoomBy(0.8);
      else if (e.key === '0') fit();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [zoomBy, fit]);

  const onDrop = (e: React.DragEvent) => {
    const typeId = e.dataTransfer.getData(OBJECT_DRAG_TYPE);
    if (!typeId || !setMode) return;
    e.preventDefault();
    addObjectAt(typeId, toWorld(e.clientX, e.clientY));
  };

  // Grid lines every metre across what's on screen.
  const gx0 = Math.floor(v.cx - size.w / 2 / v.k);
  const gx1 = Math.ceil(v.cx + size.w / 2 / v.k);
  const gz0 = Math.floor(v.cz - size.h / 2 / v.k);
  const gz1 = Math.ceil(v.cz + size.h / 2 / v.k);
  const grid: JSX.Element[] = [];
  if (v.k > 9) {
    for (let x = gx0; x <= gx1; x++) grid.push(<line key={`x${x}`} className={`splan__grid ${x % 5 === 0 ? 'is-major' : ''}`} x1={x} y1={gz0} x2={x} y2={gz1} />);
    for (let z = gz0; z <= gz1; z++) grid.push(<line key={`z${z}`} className={`splan__grid ${z % 5 === 0 ? 'is-major' : ''}`} x1={gx0} y1={z} x2={gx1} y2={z} />);
  }

  const fs = 12 / v.k; // 12px text, in metres
  const selPerf = perfSel?.kind === 'performer' ? perfSel.ids : [];
  const pts = (a: Pt[]) => a.map((p) => `${p[0]},${p[1]}`).join(' ');

  return (
    <div
      ref={wrap}
      className={`splan splan--${mode} ${placing && setMode ? 'is-placing' : ''}`}
      onDragOver={(e) => {
        if (setMode && e.dataTransfer.types.includes(OBJECT_DRAG_TYPE)) {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
        }
      }}
      onDrop={onDrop}
    >
      <svg className="splan__svg" width={size.w} height={size.h} onPointerDown={onBgDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
        <g transform={`translate(${size.w / 2 - v.cx * v.k} ${size.h / 2 - v.cz * v.k}) scale(${v.k})`}>
          {grid}
          {[...info.floors]
            .sort((a, z) => a.height - z.height)
            .map((f, i) => (
              <polygon key={i} className="splan__floor" points={pts(f.outline)} />
            ))}
          {info.opening && <line className="splan__arch" x1={info.centre[0] - info.opening.width / 2} y1={info.opening.z} x2={info.centre[0] + info.opening.width / 2} y2={info.opening.z} />}
          {(info.rigging ?? []).map(([a, c], i) => (
            <line key={i} className="splan__bar" x1={a[0]} y1={a[2]} x2={c[0]} y2={c[2]} />
          ))}
          <text className="splan__aud" x={(bounds.x0 + bounds.x1) / 2} y={bounds.z1 + 0.5 + fs} fontSize={fs}>
            Audience
          </text>
          <g className={`splan__pieces ${setMode ? '' : 'is-faint'}`}>
            {pieces.map((p) => {
              const sel = selectedIds.includes(p.obj.id);
              const w = Math.max(0.05, p.size.width);
              const d = Math.max(0.05, p.size.depth);
              return (
                <g key={p.obj.id} transform={`translate(${p.wx} ${p.wz}) rotate(${-p.obj.rotation})`} className={`splan__piece ${sel ? 'is-sel' : ''} ${p.obj.locked ? 'is-locked' : ''}`} onPointerDown={(e) => onPieceDown(e, p.obj.id)}>
                  <rect x={-w / 2} y={-d / 2} width={w} height={d} rx={Math.min(w, d) * 0.08} />
                  {w * v.k > 46 && d * v.k > 16 && (
                    <text className="splan__label" y={fs * 0.35} fontSize={fs * 0.9} transform={`rotate(${p.obj.rotation})`}>
                      {p.obj.name}
                    </text>
                  )}
                </g>
              );
            })}
          </g>
          <g className={`splan__cast ${perfMode ? '' : 'is-faint'}`}>
            {perfMode &&
              b.performers
                .filter((p) => !p.hidden)
                .flatMap((p) =>
                  (tracks.get(p.id)?.tracks ?? []).map((t, i) =>
                    t.samples.length > 1 ? <polyline key={`${p.id}${i}`} className="splan__path" points={pts(t.samples)} stroke={p.color} /> : null,
                  ),
                )}
            {b.performers
              .filter((p) => !p.hidden)
              .map((p) => {
                const pose = poses.get(p.id);
                if (!pose?.onStage) return null;
                const r = Math.max(0.28, 11 / v.k);
                const f = (pose.facing * Math.PI) / 180;
                return (
                  <g key={p.id} className={`splan__perf ${selPerf.includes(p.id) ? 'is-sel' : ''}`} onPointerDown={(e) => onPerfDown(e, p.id)}>
                    <line className="splan__facing" x1={pose.x} y1={pose.z} x2={pose.x + Math.sin(f) * r * 1.7} y2={pose.z + Math.cos(f) * r * 1.7} stroke={p.color} />
                    <circle cx={pose.x} cy={pose.z} r={r} fill={p.color} />
                    <text className="splan__initials" x={pose.x} y={pose.z + r * 0.36} fontSize={r * 0.95}>
                      {initials(p.name)}
                    </text>
                  </g>
                );
              })}
          </g>
        </g>
      </svg>
      <div className="splan__bar-top">
        <span className="splan__title">Plan</span>
        <span className="splan__hint">{setMode ? (placing ? 'Click to place it' : 'Drag pieces to move them') : perfMode ? 'Drag performers to set where they start' : 'Switch to Set or Performers to move things here'}</span>
      </div>
      <div className="splan__zoom" role="group" aria-label="Zoom the plan">
        <button type="button" onClick={() => zoomBy(0.8)} title="Zoom out (−)" aria-label="Zoom out">
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
            <path d="M5 12h14" />
          </svg>
        </button>
        <button type="button" className="splan__pct" onClick={fit} title="Fit the stage (0)">
          {Math.round((v.k / fitK.current) * 100)}%
        </button>
        <button type="button" onClick={() => zoomBy(1.25)} title="Zoom in (+)" aria-label="Zoom in">
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
            <path d="M12 5v14M5 12h14" />
          </svg>
        </button>
        <button type="button" onClick={fit} title="Fit the stage (0)">
          Fit
        </button>
      </div>
    </div>
  );
}

/** The 3D view's corner window in plan-first: a label and a button to make the 3D big again. */
export function MiniViewBar() {
  return (
    <div className="mini3d__bar">
      <span>3D</span>
      <button type="button" onClick={() => useShell.getState().setPlan(false)} title="Make the 3D view big (P)">
        <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />
        </svg>
        Enlarge
      </button>
    </div>
  );
}
