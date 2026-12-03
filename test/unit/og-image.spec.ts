import { describe, expect, it } from 'vitest'
import { cardImageKey, ogImageSubject } from '../../server/utils/og-image'

const ID = '07f719621079d2d589bb'
const SIGNED = `c_Gift%2Cid_${ID}%2Cp_Ii9naWZ0LzA3ZjcxOTYyMTA3OWQyZDU4OWJiIg%2Cw_1200%2Ch_630%2Cs_QBCJnrgRA5--3rir`
const PERSON = `c_Person%2Clogin_reindeer-games%2Cw_1200%2Ch_630%2Cs_QBCJnrgRA5--3rir`

describe('ogImageSubject', () => {
  it('reads the gift ID from a signed gift image URL', () => {
    expect(ogImageSubject(`/_og/d/${SIGNED}.png`)).toEqual({ gift: ID })
    expect(ogImageSubject(`/_og/s/${SIGNED}.png`)).toEqual({ gift: ID })
    expect(ogImageSubject(`/_og/d/c_Gift,id_${ID}.png`)).toEqual({ gift: ID })
    expect(ogImageSubject(`/_og/d/c_Gift%2cid_${ID}.png`)).toEqual({ gift: ID })
  })

  it('reads the sender login from a presents image URL', () => {
    expect(ogImageSubject('/_og/d/c_Presents,login_mitten.png')).toEqual({ sender: 'mitten' })
    expect(ogImageSubject('/_og/s/c_Presents%2Clogin_a-b%2Cw_1200%2Ch_630%2Cs_QBCJnrgRA5--3rir.png')).toEqual({ sender: 'a-b' })
  })

  it('reads the login from a signed person image URL', () => {
    expect(ogImageSubject(`/_og/d/${PERSON}.png`)).toEqual({ person: 'reindeer-games' })
    expect(ogImageSubject(`/_og/s/${PERSON}.png`)).toEqual({ person: 'reindeer-games' })
    expect(ogImageSubject('/_og/d/c_Person,login_reindeer-games.png')).toEqual({ person: 'reindeer-games' })
    expect(ogImageSubject('/_og/d/c_Person%2Clogin_Reindeer-Games.png')).toEqual({ person: 'Reindeer-Games' })
  })

  it('marks a gift image without a valid ID', () => {
    expect(ogImageSubject('/_og/d/c_Gift.png')).toBeNull()
    expect(ogImageSubject('/_og/d/c_Gift,id_nope.png')).toBeNull()
    expect(ogImageSubject(`/_og/d/c_Gift,id_${ID.toUpperCase()}.png`)).toBeNull()
    expect(ogImageSubject('/_og/d/c_Gift,id_%E0%A4%A.png')).toBeNull()
  })

  it('marks a presents image without a valid login', () => {
    expect(ogImageSubject('/_og/d/c_Presents.png')).toBeNull()
    expect(ogImageSubject('/_og/d/c_Presents,login_.png')).toBeNull()
    expect(ogImageSubject('/_og/d/c_Presents,login_-mitten.png')).toBeNull()
    expect(ogImageSubject('/_og/d/c_Presents,login_a--b.png')).toBeNull()
    expect(ogImageSubject(`/_og/d/c_Presents,login_${'a'.repeat(40)}.png`)).toBeNull()
    expect(ogImageSubject('/_og/d/c_Presents,login_mitten,login_mitten.png')).toBeNull()
    expect(ogImageSubject(`/_og/d/c_Presents,id_${ID}.png`)).toBeNull()
  })

  it('marks a person image without a valid login, or with a direction it does not draw', () => {
    expect(ogImageSubject('/_og/d/c_Person.png')).toBeNull()
    expect(ogImageSubject('/_og/d/c_Person,login_.png')).toBeNull()
    expect(ogImageSubject(`/_og/d/c_Person,login_${'a'.repeat(40)}.png`)).toBeNull()
    expect(ogImageSubject('/_og/d/c_Person,login_reindeer-games,direction_to.png')).toBeNull()
    expect(ogImageSubject('/_og/d/c_Person,login_reindeer-games,direction_from.png')).toBeNull()
    expect(ogImageSubject('/_og/d/c_Person,login_reindeer-games,login_other.png')).toBeNull()
    expect(ogImageSubject('/_og/d/c_Person,login_reindeer-games,props_eyJsb2dpbiI6IngifQ.png')).toBeNull()
  })

  it('reads a target whose plain-encoded alt ends in a period', () => {
    expect(ogImageSubject('/_og/d/c_Home,title_Merry+Christmas.,description_To+everyone.png')).toBeUndefined()
    expect(ogImageSubject(`/_og/d/c_Gift,id_${ID},a_A+present+under+the+tree..png`)).toEqual({ gift: ID })
    expect(ogImageSubject('/_og/d/c_Person,login_reindeer-games,a_Their+gifts+under+the+tree..png')).toEqual({ person: 'reindeer-games' })
  })

  it.each([
    ['no extension', `/_og/d/${SIGNED}`],
    ['a trailing slash', `/_og/d/${SIGNED}.png/`],
    ['a trailing slash and no extension', `/_og/s/${SIGNED}/`],
    ['another image type', `/_og/s/${SIGNED}.jpeg`],
    ['an upper case extension', `/_og/d/${SIGNED}.PNG`],
    ['the HTML render', `/_og/d/${SIGNED}.html`],
    ['the JSON render', `/_og/d/${SIGNED}.json`],
    ['a double JSON extension', `/_og/d/${SIGNED}.png.json`],
    ['a second segment', `/_og/d/x/${SIGNED}.png`],
    ['an empty segment', '/_og/d/.png'],
    ['a hash-mode image with no extension', '/_og/s/o_9bd96bcaa7ace731'],
    ['a hash-mode image with a trailing slash', '/_og/s/o_9bd96bcaa7ace731.png/'],
    ['a dynamic hash-mode image', '/_og/d/o_9bd96bcaa7ace731.png'],
  ])('refuses a gift image URL with %s', (_, path) => {
    expect(ogImageSubject(path)).toBeNull()
  })

  it('refuses any component other than the gift, presents, person and home images', () => {
    expect(ogImageSubject(`/_og/d/c_Other,id_${ID}.png`)).toBeNull()
    expect(ogImageSubject(`/_og/d/c_GiftCard,id_${ID}.png`)).toBeNull()
    expect(ogImageSubject('/_og/d/c_PresentsCard,login_mitten.png')).toBeNull()
    expect(ogImageSubject(`/_og/d/id_${ID}.png`)).toBeNull()
  })

  it('refuses a segment it could read differently from the image module', () => {
    expect(ogImageSubject(`/_og/d/c_Home,component_Gift,id_${ID}.png`)).toBeNull()
    expect(ogImageSubject(`/_og/d/c_Gift,id_${ID},id_${ID}.png`)).toBeNull()
    expect(ogImageSubject(`/_og/d/c_Gift,id_${ID},props_eyJpZCI6IngifQ.png`)).toBeNull()
    expect(ogImageSubject(`/_og/d/c_Home,component__Gift,id_${ID}.png`)).toBeNull()
    expect(ogImageSubject('/_og/d/c_Home,component_Presents,login_mitten.png')).toBeNull()
    expect(ogImageSubject(`/_og/d/c_Home,component_Person,login_reindeer-games.png`)).toBeNull()
    expect(ogImageSubject('/_og/d/c_Presents,login_mitten,props_eyJsb2dpbiI6IngifQ.png')).toBeNull()
  })

  it('refuses every other route under /_og/', () => {
    expect(ogImageSubject(`/_og/r/gift/${ID}`)).toBeNull()
    expect(ogImageSubject(`/_og/r/gift/${ID}.png`)).toBeNull()
    expect(ogImageSubject('/_og/r.png')).toBeNull()
    expect(ogImageSubject('/_og/debug.json')).toBeNull()
  })

  it('leaves the home image alone, carrying the text of whichever page shares it', () => {
    expect(ogImageSubject('/_og/s/c_Home.png')).toBeUndefined()
    expect(ogImageSubject('/_og/s/o_9bd96bcaa7ace731.png')).toBeUndefined()
    expect(ogImageSubject('/_og/d/c_Home%2Cw_1200%2Ch_630%2Cs_abc.png')).toBeUndefined()
    expect(ogImageSubject('/_og/d/c_Home,title_Who+do+you+depend+on%3F,description_Find+the+people+behind+your+dependencies,p_Ii9kaXNjb3ZlciI.png')).toBeUndefined()
    expect(ogImageSubject(`/gift/${ID}`)).toBeUndefined()
    expect(ogImageSubject('/from/mitten')).toBeUndefined()
    expect(ogImageSubject('/_ogx/d/c_Gift.png')).toBeUndefined()
  })
})

describe('scan card images', () => {
  const CARD = 'eyJwIjoyMTQsImsiOjg4LCJ0Ijo2fQ~MDEyMzQ1Njc4OWFiY2RlZg'

  it('reads the signed card from a scan result image URL', () => {
    expect(ogImageSubject(`/_og/d/c_Result,card_${CARD}.png`)).toEqual({ card: CARD })
    expect(ogImageSubject(`/_og/s/c_Result,card_${CARD}.png`)).toEqual({ card: CARD })
    expect(ogImageSubject(`/_og/d/c_Result%2Ccard_${CARD}.png`)).toEqual({ card: CARD })
    expect(ogImageSubject(`/_og/d/component_Result,card_${CARD}.png`)).toEqual({ card: CARD })
  })

  it('reads a card the image module escaped underscores in', () => {
    const escaped = 'ab_cd~MDEyMzQ1Njc4OWFiY2RlZg'
    expect(ogImageSubject(`/_og/d/c_Result,card_${escaped.replaceAll('_', '__')}.png`)).toEqual({ card: escaped })
  })

  it('marks a scan result image without a card, or with one that is not a token', () => {
    expect(ogImageSubject('/_og/d/c_Result.png')).toBeNull()
    expect(ogImageSubject('/_og/d/c_Result,card_nope.png')).toBeNull()
    expect(ogImageSubject(`/_og/d/c_Result,card_${CARD}x.png`)).toBeNull()
    expect(ogImageSubject(`/_og/d/c_Result,card_${CARD},card_${CARD}.png`)).toBeNull()
    expect(ogImageSubject(`/_og/d/c_Result,card_${CARD},props_eyJ9.png`)).toBeNull()
    expect(ogImageSubject(`/_og/d/c_Result,card_${CARD}`)).toBeNull()
    expect(ogImageSubject('/_og/d/c_Result,card_%E0%A4%A.png')).toBeNull()
    expect(ogImageSubject(`/_og/d/c_Result,id_${ID}.png`)).toBeNull()
  })
})

describe('cardImageKey', () => {
  const card = { people: 214, packages: 88, thanked: 2, login: 'alice', thankedLogins: ['helper', 'maintainer-one'], repo: 'alice/app' }

  it('changes when the people a card lists do, and not otherwise', () => {
    expect(cardImageKey(card)).toBe(cardImageKey({ ...card }))
    expect(cardImageKey(card)).not.toBe(cardImageKey({ ...card, thankedLogins: ['helper'] }))
    expect(cardImageKey(card)).not.toBe(cardImageKey({ ...card, thanked: 0, thankedLogins: [] }))
  })
})
