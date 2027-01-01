// One AI plan at a time: where the running one is.

import { Link } from 'react-router-dom';
import { usePlanJobs } from '../../hooks/usePlanJobs';
import { planPath } from '../../utils/planJobs';

export default function PlanRunningNotice() {
  const { data } = usePlanJobs();
  const running = data?.find((j) => j.status === 'running');
  return (
    <div role="alert" style={{ background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 14, padding: '14px 16px', direction: 'rtl', fontSize: 15, lineHeight: 1.6, color: '#78350f' }}>
      כבר יש תכנון אחד בעבודה. אפשר לחכות שיסתיים, או לבטל אותו ולהתחיל חדש.{' '}
      <Link to={running ? planPath(running) : '/MyTrips?tab=plans'} style={{ color: '#78350f', fontWeight: 800 }}>לתכנון שבעבודה</Link>
    </div>
  );
}
