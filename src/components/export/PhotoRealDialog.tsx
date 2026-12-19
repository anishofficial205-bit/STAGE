import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { Modal } from '../Modal';
import { viewportBridge } from '../../objects/ui';
import { startPhotoRender, type PhotoRender } from '../../export/photoreal';
import { useExportState } from '../../export/state';
import { exportName } from '../../export/exports';
import { download } from '../../graphics/specSheet';

const SIZES = { draft: { label: 'Quick, 1280 wide', width: 1280, passes: 150 }, full: { label: 'Full, 1920 wide', width: 1920, passes: 400 } } as const;
type Size = keyof typeof SIZES;

/**
 * A photo-real picture of the current view: light traced as it really travels,
 * so screens light the room, floors reflect and shadows go soft. It builds up
 * pass by pass in this window; download it whenever it looks right.
 */
export function PhotoRealDialog({ onClose }: { onClose: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const job = useRef<PhotoRender | null>(null);
  const [size, setSize] = useState<Size>('draft');
  const [passes, setPasses] = useState(0);
  const [state, setState] = useState<'idle' | 'preparing' | 'running' | 'done' | 'stopped' | 'failed'>('idle');
  const [exposure, setExposure] = useState(1.2);
  const three = viewportBridge.three;
  const aspect = three ? three.size.width / three.size.height : 16 / 9;
  const { width, passes: target } = SIZES[size];
  const height = Math.round(width / aspect);

  const start = async () => {
    if (!three || !canvas.current) return;
    job.current?.dispose();
    setPasses(0);
    setState('preparing');
    // Let the window paint "Preparing" before the scene is copied.
    await new Promise((r) => setTimeout(r, 50));
    try {
      job.current = await startPhotoRender(canvas.current, three.scene, three.camera as THREE.PerspectiveCamera, {
        target,
        onPass: (n) => setPasses(Math.floor(n)),
        onDone: () => setState('done'),
        onFail: () => setState('failed'),
      });
      job.current.setExposure(exposure);
      setState('running');
    } catch (e) {
      console.error(e);
      setState('failed');
    }
  };

  useEffect(() => () => job.current?.dispose(), []);

  const save = () => canvas.current?.toBlob((b) => b && download(b, exportName('photo.png')), 'image/png');
  const pct = Math.min(100, Math.round((passes / target) * 100));
  const busy = state === 'preparing' || state === 'running';
  useEffect(() => {
    useExportState.getState().set({ tracing: busy });
    return () => useExportState.getState().set({ tracing: false });
  }, [busy]);

  return (
    <Modal title="Photo-real picture" wide onClose={onClose}>
      <div className="photoreal">
        <div className="photoreal__frame" style={{ aspectRatio: `${width} / ${height}` }}>
          <canvas ref={canvas} width={width} height={height} className="photoreal__canvas" />
          {state === 'idle' && <p className="photoreal__hint">The current view, with light traced the way it really travels. It sharpens pass by pass; a quick picture takes a few minutes.</p>}
          {state === 'preparing' && <p className="photoreal__hint">Preparing the scene…</p>}
          {state === 'failed' && <p className="photoreal__hint">This computer couldn't make the picture. Try the quick size, or close other tabs and try again.</p>}
        </div>
        <div className="photoreal__bar">
          <div className="segmented">
            {(Object.keys(SIZES) as Size[]).map((k) => (
              <button key={k} className={size === k ? 'is-active' : ''} disabled={busy} onClick={() => setSize(k)}>
                {SIZES[k].label}
              </button>
            ))}
          </div>
          <label className="photoreal__exposure">
            Brightness
            <input
              type="range"
              min={0.5}
              max={2.5}
              step={0.05}
              value={exposure}
              disabled={state === 'idle' || state === 'preparing'}
              onChange={(e) => {
                const v = Number(e.target.value);
                setExposure(v);
                job.current?.setExposure(v);
              }}
            />
          </label>
          <span className="photoreal__progress" aria-live="polite">
            {state === 'running' && `${pct}% · pass ${passes} of ${target}`}
            {state === 'done' && 'Finished'}
            {state === 'stopped' && `Stopped at pass ${passes}`}
          </span>
          <span className="photoreal__actions">
            {state === 'running' ? (
              <button
                className="btn"
                onClick={() => {
                  job.current?.stop();
                  setState('stopped');
                }}
              >
                Stop here
              </button>
            ) : (
              <button className="btn" disabled={state === 'preparing'} onClick={() => void start()}>
                {state === 'idle' || state === 'failed' ? 'Make the picture' : 'Start again'}
              </button>
            )}
            <button className="btn btn--primary" disabled={passes < 1} onClick={save}>
              Download
            </button>
          </span>
        </div>
      </div>
    </Modal>
  );
}
