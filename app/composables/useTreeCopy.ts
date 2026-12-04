/** Wording about the tree that appears in more than one place. */
export function useTreeCopy() {
  return {
    /** The first line of the home panel's heading. */
    greeting: 'Merry Christmas',
    /** The rest of the home panel's heading, read after `greeting` as one sentence. */
    forWhom: 'to everyone who makes open source',
    /** The home page's main action, a link to `/discover`. */
    makeGift: 'Make a gift',
    /** The action of the account page's empty state, a link to `/discover`. */
    findDev: 'Find a dev to sponsor',
    /** The home page's link to the list of every gift. */
    allGifts: 'See all gifts',
    /** What each stats icon stands for, for screen readers. */
    statTerms: { light: 'Lights', present: 'Presents', ornament: 'Ornaments', tree: 'Tree height' },
    /** Read before the login of the recipient the star shines for today. */
    starOfTheDay: 'Today the star shines for',
    /** Shown while the far view leaves some gifts out. */
    thinned: 'Zoom in to see more.',
  }
}
