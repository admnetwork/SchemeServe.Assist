import { isTradeWord } from "./trade-words";

// Names that are also words of a scheme or of plain English (slice 13 Task 12). Code hides such a name only where the text
// writes it as a name. So "you may add a baker" stays for a client Rose May or Tom Baker, and "Mr May" does not.
// A name that is missing here is hidden in each letter case, which is the safe side.
const NAMES =
  // Months and their short forms.
  "january february march april may june july august september october november december jan feb mar apr jun jul aug sep sept oct nov dec " +
  // First names.
  "amber art basil bill bob carol chase clay cliff daisy dale dawn dean drew earnest eve faith fern flora frank gene glen grace grant guy hazel heath heather holly hope hunter iris " +
  "ivy jack jasmine jay jean jewel joy lance laurel lily mark max melody mercy mike miles misty norm olive pat patience pearl penny pierce pip poppy ray reed rich rob robin rod rose " +
  "ruby sandy skip sky stone summer sue tab terry tiffany trinity victor violet ward will willow win " +
  // Last names.
  "abbey archer ash bacon bailey baker ball bank banks barber barker barn barrow bass battle beach beam bean bell bird bishop black blue bond book booth bowl bowler bridge bridges brook brooks brown bull burns " +
  "bush butcher butler case cash castle chambers chance chapel child church clark clerk close coach coal cole cook cooper corner cotton court cross crown curry day dear dove driver drum duke early east " +
  "english farmer farr field fields finch fish fisher flood flower flowers ford forest fork foster fox freeman french frost fuller gale gardener gates gill glass glover gold golden good goose gray green grey " +
  "grove hall ham hand hands hardy hare hart hawk hay head hill hills hire holder holiday holmes home hood hook horn house hull hunt iron joiner judge keen key king kitchen knight lake lamb lane large " +
  "law lawn leaf lee little lock lodge long love low major manor marsh marshal marshall mason masters meadow mill miller mills money moon moor moore moss mould nail new noble north nurse oak page paint " +
  "painter palmer park parks parsons peace peel pepper perry piper pitt plant plumber pole pond pool pope porter post potter pound powder power price priest prince print proud quick rain read reader " +
  "reading redman rice ridge ring rivers road roof roper row sale sales salt sand saddler savage sawyer school sea self sellers shade sharp shepherd ship shoe short shop silver singer skinner slate slater small " +
  "smart smith snow south spark sparks speed spring stable steel sterling stock stocks storm street strong swan swift tanner taylor teller temple thatcher thorn tiler townsend trade tree turner underwood " +
  "vale vine wade walker wall waller wallis walls warden warner water waters weaver webb weeks wells west wheel wheeler white wild winter wise wolf wood woods wright yard york young " +
  "best bright carpenter carrier champion crane cruise dance dame farmer ferry gross lady lord master minor prime prior professor purchase render reverend rider rule sir storey tutor";

const WORDS =
  // Words of an address or a company.
  "an and the of at by in on to for or do so no any all avenue bay bath block britain british building buildings business care centre city civil class club company construction cottage county cover crescent direct " +
  "drive engineering estate estates european express farm first flat floor gardens general global group high hotel independent industrial inn insurance international land limited london lower main market motor " +
  "national number office old place plan policy premier premises property quality risk room royal scheme second service services site southern square station store stores super terrace total town " +
  "trading transport travel unit united upper village villa way western world northern eastern " +
  // Words of a trade or of an insurance text. A client name can hold one, such as "Zebworth Roofing".
  "bakery cafe catering claim claims cleaning consulting contents cover design electrical excess fire foods hair health home joinery landlord liability media motors plumbing premium print public rate rating " +
  "repairs restaurant roofing safety security solutions systems tenant test theft tools vehicle vehicles";

const NAME_WORDS = new Set(NAMES.split(" "));
const COMMON = new Set(WORDS.split(" "));

// word is in small letters with no accents.
export function isCommonWord(word: string): boolean {
  return word.length <= 2 || NAME_WORDS.has(word) || COMMON.has(word) || isTradeWord(word);
}

// A common word that is also the first name or the last name of many people, such as "Rose" or "Flood".
export function isNameWord(word: string): boolean {
  return NAME_WORDS.has(word);
}
