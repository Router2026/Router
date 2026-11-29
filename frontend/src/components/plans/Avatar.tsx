// Member avatars for the group plan screens.

import type { PlanMember } from '../../api';
import { C } from './ui';

export function Avatar({ member, size = 30, ring = '#fff' }: Readonly<{ member: Pick<PlanMember, 'name' | 'avatar_url' | 'role' | 'is_guest'>; size?: number; ring?: string }>) {
  const bg = member.role === 'owner' ? C.accent : member.role === 'co' ? C.deep : member.is_guest ? C.faint : C.purple;
  return (
    <span title={member.name} aria-hidden="true"
      style={{
        width: size, height: size, borderRadius: '50%', border: `2px solid ${ring}`, flexShrink: 0,
        background: member.avatar_url ? `center/cover url(${JSON.stringify(member.avatar_url)})` : bg,
        color: '#fff', fontSize: size * 0.42, fontWeight: 900, display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
      }}>
      {member.avatar_url ? '' : member.name.trim().slice(0, 1)}
    </span>
  );
}

export function AvatarStack({ members, max = 5, size = 26 }: Readonly<{ members: PlanMember[]; max?: number; size?: number }>) {
  if (!members.length) return null;
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center' }}>
      {members.slice(0, max).map((m, i) => (
        <span key={m.id} style={{ marginInlineStart: i ? -8 : 0 }}><Avatar member={m} size={size} /></span>
      ))}
      {members.length > max && <span style={{ fontSize: 12, color: C.muted, fontWeight: 700, marginInlineStart: 4 }}>+{members.length - max}</span>}
    </span>
  );
}
