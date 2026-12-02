/** Wording about the tree that appears in more than one place. */
export function useTreeCopy() {
  return {
    /** The home page's heading, read with `forWhom` as one greeting. */
    greeting: 'Merry Christmas',
    /** The line under the home page's heading, saying who the tree is for. */
    forWhom: 'To everyone who makes open source',
    /** The home page's link to the list of every gift. */
    allGifts: 'See all gifts',
    /** What each stats icon stands for, for screen readers. */
    statTerms: { light: 'Lights', present: 'Presents', ornament: 'Ornaments', tree: 'Tree height' },
    /** Shown while the far view leaves some gifts out. */
    thinned: 'Zoom in to see more.',
  }
}
