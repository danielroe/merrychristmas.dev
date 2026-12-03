import type { Gift, GiftKind } from '#shared/types/gift'
import { ORNAMENT_MESSAGES } from '#shared/utils/ornament-messages'
import type { OrnamentMessageKey } from '#shared/utils/ornament-messages'

/** Wording for gifts, shared by the canvas tags, the list and the gift page. */
export function useGiftText() {
  function kindName(kind: GiftKind): string {
    return kind === 'present' ? 'Present' : 'Ornament'
  }

  /** Who a gift is from: the sender's login, or Santa for an anonymous gift. */
  function sender(gift: Gift): string {
    return gift.anonymous ? 'Santa' : gift.from.login
  }

  /** An ornament's message: its sender's own when shown, or the preset. */
  function message(gift: { message: OrnamentMessageKey, customMessage?: string | null }): string {
    return gift.customMessage || ORNAMENT_MESSAGES[gift.message]
  }

  /** One sentence that carries everything a tag shows. */
  function summary(gift: Gift): string {
    if (gift.kind === 'present') {
      const since = gift.anonymous ? '' : `, sponsoring since ${gift.since}${gift.isNew ? ', new this Christmas' : ''}`
      return `Present for ${gift.to.login} from ${sender(gift)}${since}.`
    }
    return `Ornament for ${gift.to.login} from ${sender(gift)}: “${message(gift)}”`
  }

  /** The line under a gift tag's names. Nothing an anonymous gift withholds. */
  function tagLine(gift: Gift): string {
    if (gift.kind === 'ornament') return `“${message(gift)}”`
    if (gift.anonymous) return 'A sponsorship'
    return gift.isNew ? `Sponsoring since ${gift.since}, new this Christmas` : `Sponsoring since ${gift.since}`
  }

  function title(gift: Gift): string {
    return `${kindName(gift.kind)} for ${gift.to.login}`
  }

  /** Short enough for a document title with the site name, even for a 39-character login. */
  function pageTitle(gift: Gift): string {
    return `${gift.to.login}’s ${gift.kind}`
  }

  function placedOn(placedAt: string): string {
    return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(placedAt))
  }

  /** The month and day alone, as on a gift's ribbon. */
  function placedDay(placedAt: string): string {
    return new Intl.DateTimeFormat('en-US', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(placedAt))
  }

  /** Counts of presents and ornaments, such as "2 presents and 1 ornament". */
  function counts({ presents, ornaments }: { presents: number, ornaments: number }): string {
    const parts = [
      presents > 0 ? `${presents} ${presents === 1 ? 'present' : 'presents'}` : '',
      ornaments > 0 ? `${ornaments} ${ornaments === 1 ? 'ornament' : 'ornaments'}` : '',
    ].filter(Boolean)
    return parts.length > 0 ? parts.join(' and ') : 'No gifts'
  }

  return { kindName, sender, message, summary, tagLine, title, pageTitle, placedOn, placedDay, counts }
}
