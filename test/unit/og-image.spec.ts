import { describe, expect, it } from 'vitest'
import { giftIdOfOgImage } from '../../server/utils/og-image'

const ID = '07f719621079d2d589bb'
const SIGNED = `c_Gift%2Cid_${ID}%2Cp_Ii9naWZ0LzA3ZjcxOTYyMTA3OWQyZDU4OWJiIg%2Cw_1200%2Ch_630%2Cs_QBCJnrgRA5--3rir`

describe('giftIdOfOgImage', () => {
  it('reads the gift ID from a signed gift image URL', () => {
    expect(giftIdOfOgImage(`/_og/d/${SIGNED}.png`)).toBe(ID)
    expect(giftIdOfOgImage(`/_og/s/${SIGNED}.png`)).toBe(ID)
    expect(giftIdOfOgImage(`/_og/d/c_Gift,id_${ID}.png`)).toBe(ID)
    expect(giftIdOfOgImage(`/_og/d/c_Gift%2cid_${ID}.png`)).toBe(ID)
  })

  it('marks a gift image without a valid ID', () => {
    expect(giftIdOfOgImage('/_og/d/c_Gift.png')).toBeNull()
    expect(giftIdOfOgImage('/_og/d/c_Gift,id_nope.png')).toBeNull()
    expect(giftIdOfOgImage(`/_og/d/c_Gift,id_${ID.toUpperCase()}.png`)).toBeNull()
    expect(giftIdOfOgImage('/_og/d/c_Gift,id_%E0%A4%A.png')).toBeNull()
  })

  it.each([
    ['no extension', `/_og/d/${SIGNED}`],
    ['a trailing slash', `/_og/d/${SIGNED}.png/`],
    ['a trailing slash and no extension', `/_og/s/${SIGNED}/`],
    ['another image type', `/_og/s/${SIGNED}.jpeg`],
    ['an upper case extension', `/_og/d/${SIGNED}.PNG`],
    ['a doubled extension', `/_og/d/${SIGNED}.png.png`],
    ['the HTML render', `/_og/d/${SIGNED}.html`],
    ['the JSON render', `/_og/d/${SIGNED}.json`],
    ['a second segment', `/_og/d/x/${SIGNED}.png`],
    ['an empty segment', '/_og/d/.png'],
    ['a hash-mode image with no extension', '/_og/s/o_9bd96bcaa7ace731'],
    ['a hash-mode image with a trailing slash', '/_og/s/o_9bd96bcaa7ace731.png/'],
    ['a dynamic hash-mode image', '/_og/d/o_9bd96bcaa7ace731.png'],
  ])('refuses a gift image URL with %s', (_, path) => {
    expect(giftIdOfOgImage(path)).toBeNull()
  })

  it('refuses any component other than the gift and the home image', () => {
    expect(giftIdOfOgImage(`/_og/d/c_Other,id_${ID}.png`)).toBeNull()
    expect(giftIdOfOgImage(`/_og/d/c_GiftCard,id_${ID}.png`)).toBeNull()
    expect(giftIdOfOgImage(`/_og/d/id_${ID}.png`)).toBeNull()
  })

  it('refuses a segment it could read differently from the image module', () => {
    expect(giftIdOfOgImage(`/_og/d/c_Home,component_Gift,id_${ID}.png`)).toBeNull()
    expect(giftIdOfOgImage(`/_og/d/c_Gift,id_${ID},id_${ID}.png`)).toBeNull()
    expect(giftIdOfOgImage(`/_og/d/c_Gift,id_${ID},props_eyJpZCI6IngifQ.png`)).toBeNull()
    expect(giftIdOfOgImage(`/_og/d/c_Home,component__Gift,id_${ID}.png`)).toBeNull()
  })

  it('refuses every other route under /_og/', () => {
    expect(giftIdOfOgImage(`/_og/r/gift/${ID}`)).toBeNull()
    expect(giftIdOfOgImage(`/_og/r/gift/${ID}.png`)).toBeNull()
    expect(giftIdOfOgImage('/_og/r.png')).toBeNull()
    expect(giftIdOfOgImage('/_og/debug.json')).toBeNull()
  })

  it('leaves the home image alone, carrying the text of whichever page shares it', () => {
    expect(giftIdOfOgImage('/_og/s/c_Home.png')).toBeUndefined()
    expect(giftIdOfOgImage('/_og/s/o_9bd96bcaa7ace731.png')).toBeUndefined()
    expect(giftIdOfOgImage('/_og/d/c_Home%2Cw_1200%2Ch_630%2Cs_abc.png')).toBeUndefined()
    expect(giftIdOfOgImage('/_og/d/c_Home,title_Who+do+you+depend+on%3F,description_Find+the+people+behind+your+dependencies,p_Ii9kaXNjb3ZlciI.png')).toBeUndefined()
    expect(giftIdOfOgImage(`/gift/${ID}`)).toBeUndefined()
    expect(giftIdOfOgImage('/_ogx/d/c_Gift.png')).toBeUndefined()
  })
})
