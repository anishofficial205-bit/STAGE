import { TopBar } from './components/TopBar';
import { StagePlan, MiniViewBar } from './components/plan/StagePlan';
import { Dock } from './components/Dock';
import { QuickBar } from './components/QuickBar';
import { CameraBar } from './components/CameraBar';
import { Viewport } from './components/Viewport';
import { ThumbnailRenderer } from './components/Thumbnails';
import { UndoToast } from './components/UndoToast';
import { Notices } from './components/Notices';
import { Tour } from './components/Tour';
import { Shortcuts } from './components/Shortcuts';
import { PdfPagePicker } from './components/graphics/PdfPagePicker';
import { ShortcutsSheet } from './components/ShortcutsSheet';
import { ModeBar } from './components/ModeBar';
import { useShell } from './components/shell';
import { LabelDeclutter } from './components/LabelDeclutter';
import { Home } from './components/Home';
import { NewProjectDialog } from './components/NewProjectDialog';
import { CrossModeToast } from './components/CrossModeToast';
import { Tips } from './components/Tips';
import { useEffect } from 'react';
import { recordWithPicture, startRecentSync } from './projects/library';
import { STARTER_SCENES, loadStarterScene } from './starters/scenes';
import { LightPlot } from './components/lights/LightPlot';
import { LightTable } from './components/lights/LightTable';
import { ImportLights } from './components/lights/ImportLights';
import { PlanView } from './components/venue/PlanView';
import { VenueViewBar } from './components/venue/VenuePanels';
import { useProjectStore } from './store/useProjectStore';
import { useVenueUI } from './venue/ui';
import { ItemMenu } from './components/layers/ItemMenu';
import { LayersPanel } from './components/layers/LayersPanel';
import { ImportModel } from './components/props/ImportModel';
import { useLightsMode } from './components/lights/LightsPanels';
import { useBlockingKeys } from './components/blocking/BlockingPanels';

/**
 * The 3D stage fills the window and everything else floats over it: the top bar
 * (project, the View menu, Download), one sidebar on the left (Add, Library,
 * Edit… as tabs, folding to a rail), Layers on the right (folding to a button), a quick bar over whatever is
 * picked, and the modes at the bottom.
 */
/** Each mode's keyboard shortcuts and setup, active whether or not its panels are open. */
function ModeEffects() {
  useLightsMode();
  useBlockingKeys();
  return null;
}

export default function App() {
  const mode = useProjectStore((s) => s.mode);
  const venue = mode === 'venue';
  const layout = useVenueUI((s) => s.layout);
  const panels = useShell((s) => s.panels);
  const dock = useShell((s) => s.dock);
  const layers = useShell((s) => s.layers);
  const importing = useShell((s) => s.importing);
  useEffect(() => startRecentSync(), []);
  // A landing page link like ?show=cabaret opens that show straight away.
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('show');
    if (!id || id === 'scratch' || !STARTER_SCENES.some((s) => s.id === id)) return;
    window.history.replaceState(null, '', window.location.pathname);
    void loadStarterScene(id).then(() => {
      useShell.getState().setHome(false);
      window.setTimeout(() => void recordWithPicture(), 2500);
    });
  }, []);
  const planFirst = useShell((s) => s.plan) && !venue;
  const show = venue ? layout : planFirst ? 'stageplan' : '3d';
  return (
    <div className={`app app--${mode} ${panels ? '' : 'is-clean'} ${dock ? 'has-dock' : ''} ${layers ? 'has-layers' : ''}`}>
      <main className={`viewport viewport--${show}`}>
        {planFirst && (
          <div className="viewport__plan">
            <StagePlan />
          </div>
        )}
        {venue && show !== '3d' && (
          <div className="viewport__plan">
            <PlanView />
            <VenueViewBar />
          </div>
        )}
        <div className="viewport__3d">
          <Viewport />
          {planFirst && <MiniViewBar />}
        </div>
        {venue && show === '3d' && <VenueViewBar />}
      </main>
      <ModeBar />
      <TopBar />
      <Dock />
      <LayersPanel />
      <QuickBar />
      <CameraBar />
      <LabelDeclutter />
      <CrossModeToast />
      <ItemMenu />
      <Tips />
      <UndoToast />
      <Notices />
      <Shortcuts />
      <ModeEffects />
      <PdfPagePicker />
      <ShortcutsSheet />
      <LightPlot />
      <LightTable />
      <ImportLights />
      <Tour />
      <ThumbnailRenderer />
      <Home />
      <NewProjectDialog />
      {importing && <ImportModel files={importing} onClose={() => useShell.getState().setImporting(null)} />}
    </div>
  );
}
