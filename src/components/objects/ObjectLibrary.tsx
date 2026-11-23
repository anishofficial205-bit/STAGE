import { useMemo, useState } from 'react';
import { objectCategories, objectTypes } from '../../objects/registry';
import { addObjectAt } from '../../objects/actions';
import { OBJECT_DRAG_TYPE } from '../../objects/ui';
import { CurtainTools } from '../../objects/curtains/Tools';
import { CURTAINS } from '../../objects/curtains/mainCurtain';
import { Plain } from '../../glossary/Plain';
import { lookup } from '../../glossary/terms';
import { mostUsed, usePlacing, useUsage } from '../../objects/placing';
import { Modal } from '../Modal';
import { useProjectStore } from '../../store/useProjectStore';
import { STARTER_SETS } from '../../starters';
import type { SetObjectType } from '../../objects/types';
import { MyProps } from '../props/MyProps';
import { TILE, Tile as ActionTile } from '../ActionTile';

const CATEGORY_TOOLS: Record<string, () => JSX.Element> = { [CURTAINS]: CurtainTools };

/** Quick actions for a category (e.g. curtains), rendered as a component so its own state is kept. */
function CategoryTools({ cat }: { cat: string }) {
  const Tools = CATEGORY_TOOLS[cat];
  return Tools ? <Tools /> : null;
}

/** Every word a piece can be found by: its name, the plain and technical terms, its category. */
function searchText(t: SetObjectType) {
  const term = lookup(t.name);
  return [t.name, t.id.replace(/-/g, ' '), t.category, term?.plain, term?.tech].filter(Boolean).join(' ').toLowerCase();
}

function Tile({ t }: { t: SetObjectType }) {
  const placing = usePlacing((s) => s.typeId === t.id);
  return (
    <button
      className={`tile ${placing ? 'is-active' : ''}`}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData(OBJECT_DRAG_TYPE, t.id);
        e.dataTransfer.effectAllowed = 'copy';
      }}
      onClick={() => {
        // Pieces with a usual spot (e.g. a main curtain behind the arch) go straight there.
        if (t.autoPlace) return addObjectAt(t.id);
        const p = usePlacing.getState();
        if (p.typeId === t.id) p.cancel();
        else p.start(t.id);
      }}
      title={`${t.name} — click, then click on the stage to place it (or drag it into the view)`}
    >
      <span className="tile__icon">{t.icon}</span>
      <span className="tile__name">
        <Plain text={t.name} stacked />
      </span>
    </button>
  );
}

/** "Start from a ready-made set": a gallery of starter sets for this stage. */
function ReadyMadeSets() {
  const templateId = useProjectStore((s) => s.templateId);
  const count = useProjectStore((s) => (s.objectsByTemplate[s.templateId] ?? []).length);
  const [open, setOpen] = useState(false);
  const sets = STARTER_SETS[templateId] ?? [];
  if (!sets.length) return null;
  return (
    <>
      <ActionTile icon={TILE.sets} label="Ready-made sets" onClick={() => setOpen(true)} />
      {open && (
        <Modal title="Ready-made sets" onClose={() => setOpen(false)}>
          <p className="modal__text">{count ? 'Loading a set replaces the pieces on this stage. You can undo it.' : 'Pick one to start from, then change anything.'}</p>
          <div className="starters">
            {sets.map((s) => (
              <button
                key={s.id}
                className="starter"
                onClick={() => {
                  useProjectStore.getState().loadStarterSet(s);
                  setOpen(false);
                }}
              >
                <span className="starter__name">{s.name}</span>
                <span className="starter__desc">{s.description}</span>
              </button>
            ))}
          </div>
        </Modal>
      )}
    </>
  );
}

/** Short names for the side rail; the full name shows on hover and above the grid. */
const SHORT: Record<string, string> = { 'Walls & flats': 'Walls', 'Steps & ramps': 'Steps', Architecture: 'Building', 'Rigging & Screens': 'Rigging', [CURTAINS]: 'Curtains' };
const MOST = 'Most used';
const STAR = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" aria-hidden>
    <path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z" />
  </svg>
);
/** The category open in the rail, kept while the panel is closed and reopened. */
let lastCat = MOST;

/** Search across everything; otherwise a rail of categories down the side and the chosen one's pieces beside it. */
export function ObjectLibrary() {
  const [q, setQ] = useState('');
  const [cat, setCatState] = useState(lastCat);
  const setCat = (c: string) => {
    lastCat = c;
    setCatState(c);
  };
  const counts = useUsage((s) => s.counts);
  const query = q.trim().toLowerCase();
  const found = useMemo(() => (query ? objectTypes.filter((t) => t.library !== false && query.split(/\s+/).every((w) => searchText(t).includes(w.length > 3 ? w.replace(/(es|s)$/, '') : w))) : []), [query]);
  const top = mostUsed(counts)
    .map((id) => objectTypes.find((t) => t.id === id))
    .filter((t): t is SetObjectType => !!t);
  const cats = objectCategories();
  const current = cat === MOST || cats.includes(cat) ? cat : MOST;
  const pieces = current === MOST ? top : objectTypes.filter((t) => t.category === current && t.library !== false);
  return (
    <div className="library" data-tour="library">
      <MyProps lead={<ReadyMadeSets />} />
      <label className="library__search">
        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
          <path d="M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.3-4.3" />
        </svg>
        <input type="search" placeholder="Search pieces, e.g. wall, stairs, sofa" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search pieces" />
      </label>
      {query ? (
        found.length ? (
          <div className="library__grid">
            {found.map((t) => (
              <Tile key={t.id} t={t} />
            ))}
          </div>
        ) : (
          <p className="hint">Nothing called “{q}”. Try another word.</p>
        )
      ) : (
        <div className="lib-rail">
          <nav className="lib-rail__cats" aria-label="Kinds of pieces">
            {[MOST, ...cats].map((c) => {
              const first = c === MOST ? null : objectTypes.find((t) => t.category === c && t.library !== false);
              return (
                <button key={c} type="button" className={`lib-rail__cat ${c === current ? 'is-on' : ''}`} onClick={() => setCat(c)} title={c} aria-pressed={c === current}>
                  <span className="lib-rail__icon">{c === MOST ? STAR : first?.icon}</span>
                  <span className="lib-rail__name">{c === MOST ? 'Most used' : SHORT[c] ?? c}</span>
                </button>
              );
            })}
          </nav>
          <div className="lib-rail__body">
            <h3 className="lib-rail__title">{current}</h3>
            {CATEGORY_TOOLS[current] && <CategoryTools cat={current} />}
            <div className="library__grid">
              {pieces.map((t) => (
                <Tile key={t.id} t={t} />
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
