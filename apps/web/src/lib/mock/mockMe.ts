// Demo-mode role switcher (spec 37): demo mode signs in as a super admin, so none of the business views could be seen.
// Open any admin page with a switch in the URL and the choice sticks in the `mock_me` cookie (middleware.ts sets it):
//   ?mock_role=studio_admin&mock_studio=studio-1                   a business admin of Harbour Café
//   ?mock_role=studio_staff&mock_studio=studio-1&mock_perms=inbox,leads   staff with two grants (omit mock_perms: no limits)
//   ?mock_studio=studio-3  paused · studio-8 past due · studio-10 canceled (and paused) · add &mock_reset=1 for "Set your password"
//   ?mock_role=off         back to the super admin
//   add &mock_long=1 to any of them for a very long name and email (screen 50)
import { MOCK_ME, MOCK_STUDIOS } from './fixtures';
import type { Me } from '../types';

export const MOCK_ME_COOKIE = 'mock_me';
const LONG = { username: 'Maximiliana Alexandrina Featherstonehaugh-Montgomery', email: 'maximiliana.alexandrina.featherstonehaugh@an-unusually-long-company-domain-name.example.com' };

export function mockMeFrom(spec: string | undefined): Me {
  const q = new URLSearchParams(spec ?? '');
  const role = q.get('role');
  const mustResetPassword = q.get('reset') === '1';
  const long = q.get('long') === '1' ? LONG : {};
  if (role !== 'studio_admin' && role !== 'studio_staff') return { ...MOCK_ME, ...long, mustResetPassword } as Me;
  const st = MOCK_STUDIOS.find((s) => s.id === q.get('studio')) ?? MOCK_STUDIOS[0]!;
  return {
    ...MOCK_ME,
    role,
    username: role === 'studio_admin' ? 'isla' : 'marta',
    email: `${role === 'studio_admin' ? 'isla' : 'marta'}@${st.slug}.local`,
    studioId: st.id,
    studio: {
      slug: st.slug, name: st.name, brandColor: st.brandColor, logoUrl: st.logoUrl, active: st.active,
      socialPlannerEnabled: st.id === 'studio-1' || st.id === 'studio-2',
    },
    permissions: role === 'studio_staff' && q.has('perms') ? q.get('perms')!.split(',').filter(Boolean) : null,
    mustResetPassword,
    ...long,
  } as Me;
}

/** Demo only: the "Set your password" screen can finish, because the reset flag lives in this cookie. */
export function clearMockReset() {
  const m = document.cookie.match(new RegExp(`(?:^|; )${MOCK_ME_COOKIE}=([^;]*)`));
  if (!m) return;
  const q = new URLSearchParams(decodeURIComponent(m[1]!));
  q.delete('reset');
  document.cookie = `${MOCK_ME_COOKIE}=${encodeURIComponent(q.toString())}; path=/`;
}
