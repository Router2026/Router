// Under the agents' progress: the user may leave, how they will hear about it, and "cancel".

import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, toast, type PlanJobDetail } from '../../api';

export default function PlanJobControls({ job, onCancel, canceling }: Readonly<{ job: PlanJobDetail | undefined; onCancel: () => void; canceling: boolean }>) {
  const [email, setEmail] = useState<boolean | null>(null);
  const wantsEmail = email ?? job?.notify_email ?? false;
  async function choose(on: boolean) {
    if (!job) return;
    setEmail(on);
    try { await api.planJobs.patch(job.id, { notify_email: on }); } catch { setEmail(!on); toast.error('הבחירה לא נשמרה. אפשר לנסות שוב.'); }
  }
  const btn: React.CSSProperties = { flex: 1, minHeight: 48, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', borderRadius: 14, fontSize: 14, fontWeight: 800, fontFamily: 'inherit', cursor: 'pointer', textDecoration: 'none', boxSizing: 'border-box', padding: '0 12px' };
  return (
    <div style={{ marginTop: 16, borderTop: '1px solid #e2e8f0', paddingTop: 14, direction: 'rtl' }}>
      <p style={{ margin: 0, fontSize: 14, lineHeight: 1.6, color: '#334155' }}>אפשר לצאת מהעמוד ואפילו לסגור את הדפדפן. התכנון ממשיך, וכשהוא מוכן תחכה לך התראה בפעמון.</p>
      {job?.can_email && (
        <label style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 44, fontSize: 14, fontWeight: 700, color: '#0f172a', cursor: 'pointer' }}>
          <input type="checkbox" checked={wantsEmail} onChange={(e) => void choose(e.target.checked)} style={{ width: 20, height: 20, accentColor: '#0d9e6e' }} />
          לשלוח לי גם מייל כשזה מוכן
        </label>
      )}
      <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
        <Link to="/MyTrips?tab=plans" style={{ ...btn, background: '#f0fdf8', color: '#047857', border: '1px solid #a7f3d0' }}>לכל התכנונים שלי</Link>
        <button type="button" onClick={onCancel} disabled={!job || canceling} style={{ ...btn, background: '#fff', color: '#b91c1c', border: '1px solid #e2e8f0' }}>{canceling ? 'מבטל…' : 'ביטול התכנון'}</button>
      </div>
    </div>
  );
}
