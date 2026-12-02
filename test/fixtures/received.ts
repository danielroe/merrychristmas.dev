import type { ReceivedGifts } from '../../shared/utils/account/types'

const to = { login: 'maintainer-one', type: 'User' as const, avatarUrl: 'https://avatars.githubusercontent.com/u/2001?v=4' }

export const anonymousGiftsAfterDelay: ReceivedGifts = {
  summary: { presents: 1, ornaments: 1 },
  gifts: [
    { id: '1ec803e88977df843d2b', kind: 'present', anonymous: true, placedAt: '2026-12-01T00:00:00.000Z', to },
    { id: '70f660db633bdf625d72', kind: 'ornament', anonymous: true, placedAt: '2026-12-01T00:00:00.000Z', to, message: 'unstuck' },
  ],
  optedOut: false,
}
