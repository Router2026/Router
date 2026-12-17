// "Build a route from the plan": the trip agents take the chosen places (or the most liked when
// fewer than two were chosen), check the weather for the plan's day, order and schedule them, and
// write the day up from the group's notes. Once built, everyone sees the stops here.

import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, type PlanBuildResult, type PlanState } from '../../api';
import { C, btn, card, formatDay, primaryBtn, showError } from './ui';
import Glyph from '../Glyph';
import { askConfirm } from '../../utils/confirm';

const MAX_PLACES = 7;
const STEPS = ['בודקים מזג אוויר ובטיחות…', 'מסדרים את הסדר והשעות…', 'כותבים את ההסבר לקבוצה…'];

/** Mirrors the server's pick (lib/group-plans/build-route.ts) to say what will go in. */
function preview(state: PlanState) {
  const real = state.places.filter(p => p.location_id != null);
  const chosen = real.filter(p => p.status === 'chosen');
  const fromLikes = chosen.length < 2;
  const list = fromLikes ? [...chosen, ...real.filter(p => p.status === 'open').sort((a, b) => b.likes - a.likes)] : chosen;
  return { count: Math.min(list.length, MAX_PLACES), fromLikes };
}

export default function PlanRouteCard({ state, reload }: Readonly<{ state: PlanState; reload: () => Promise<void> }>) {
  const navigate = useNavigate();
  const { plan, me, route } = state;
  const organizer = me.role !== 'member' && !me.is_guest;
  const [building, setBuilding] = useState(false);
  const [step, setStep] = useState(0);
  const [result, setResult] = useState<PlanBuildResult | null>(null);

  // The agents don't stream to this page, so the steps advance on a timer while they work.
  useEffect(() => {
    if (!building) return;
    setStep(0);
    const t = setInterval(() => setStep(s => Math.min(s + 1, STEPS.length - 1)), 4000);
    return () => clearInterval(t);
  }, [building]);

  const build = async () => {
    if (route && !(await askConfirm({ title: 'לבנות מסלול חדש?', message: 'המסלול הקודם יישאר אצלכם בטיולים שלי.', confirmText: 'בנייה' }))) return;
    setBuilding(true);
    setResult(null);
    try {
      setResult(await api.plans.buildRoute(plan.id));
      await reload();
    } catch (err) {
      showError(err);
    } finally {
      setBuilding(false);
    }
  };

  const { count, fromLikes } = preview(state);
  if (!route && !organizer) return null;

  if (building) {
    return (
      <section style={{ ...card, background: 'linear-gradient(135deg, #f5f3ff, #f0fdf8)', textAlign: 'center', padding: '22px 18px' }} aria-live="polite">
        <div style={{ fontSize: 34 }} aria-hidden="true">🤖</div>
        <div style={{ fontSize: 16, fontWeight: 800, color: C.ink, marginTop: 6 }}>הסוכנים בונים את היום</div>
        <div style={{ fontSize: 13, color: C.muted, marginTop: 4 }}>{STEPS[step]}</div>
      </section>
    );
  }

  return (
    <section style={{ ...card, background: route ? '#fff' : 'linear-gradient(135deg, #f5f3ff, #f0fdf8)' }} aria-labelledby="plan-route-title">
      {route ? (
        <>
          <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 }}>
            <h3 id="plan-route-title" style={{ margin: 0, fontSize: 16, fontWeight: 800, color: C.ink }}><Glyph e="🗺️" /> {route.name}</h3>
            <span style={{ fontSize: 12, color: C.muted }}>
              {[route.stops.length ? `${route.stops.length} עצירות` : null,
                route.total_duration_hours ? `${route.total_duration_hours} שעות` : null,
                route.total_distance_km ? `${Math.round(route.total_distance_km)} ק״מ` : null].filter(Boolean).join(' · ')}
            </span>
          </div>
          <ol style={{ listStyle: 'none', padding: 0, margin: '10px 0 0' }}>
            {route.stops.map((s, i) => (
              <li key={`${i}-${s.name}`} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 0' }}>
                <span style={{ width: 24, height: 24, borderRadius: '50%', background: C.accent, color: '#fff', fontSize: 12, fontWeight: 800, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>{i + 1}</span>
                <span style={{ flex: 1, fontSize: 14, fontWeight: 700, color: C.ink }}>{s.name}</span>
                {s.arrival_time && <span style={{ fontSize: 12, color: C.muted, direction: 'ltr' }}>{s.arrival_time.slice(0, 5)}</span>}
              </li>
            ))}
          </ol>
          <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
            {!me.is_guest && <button type="button" style={primaryBtn} onClick={() => navigate(`/TripDetail?id=${route.id}`)}>פתיחת המסלול</button>}
            {organizer && <button type="button" style={btn} disabled={count < 2} onClick={build}>🤖 בנייה מחדש</button>}
          </div>
          {me.is_guest && <div style={{ fontSize: 12, color: C.faint, marginTop: 8 }}>עם חשבון אפשר לפתוח את המסלול במפה ולנווט.</div>}
        </>
      ) : (
        <>
          <h3 id="plan-route-title" style={{ margin: 0, fontSize: 16, fontWeight: 800, color: C.ink }}>🤖 לבנות מסלול מהתוכנית</h3>
          <p style={{ fontSize: 13, color: '#334155', lineHeight: 1.6, margin: '6px 0 10px' }}>
            {count >= 2
              ? <>הסוכנים ייקחו {count} מקומות {fromLikes ? 'הכי אהובים ברשימה' : 'שבחרתם'}, יבדקו מזג אוויר {plan.chosen_date ? `ל${formatDay(plan.chosen_date)}` : 'להיום'}, יסדרו סדר ושעות, ויכתבו הסבר לפי ההערות של הקבוצה.</>
              : 'צריך לפחות שני מקומות מהאפליקציה ברשימה (בחרו או עשו להם לייק). רעיונות חופשיים לא נכנסים כעצירות.'}
          </p>
          <button type="button" style={primaryBtn} disabled={count < 2} onClick={build}>לבנות את המסלול</button>
        </>
      )}

      {result && (result.warnings.length > 0 || result.ideas.length > 0) && (
        <div role="status" style={{ marginTop: 12, background: C.amberSoft, borderRadius: 12, padding: '8px 12px', fontSize: 12, color: C.amber, lineHeight: 1.6 }}>
          {result.warnings.map(w => <div key={w}><Glyph e="⚠️" /> {w}</div>)}
          {result.ideas.length > 0 && <div>רעיונות שלא נכנסו כעצירות: {result.ideas.join(', ')}</div>}
        </div>
      )}
    </section>
  );
}
