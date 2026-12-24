// The words of trades, covers, perils, property types, and insurance texts (slice 13 Task 12). A firm name can hold one, such as
// "Zebworth Marine Ltd", and the scheme then has the same word as an option or a cover. So such a word is no value on its own.
// Each word also stands for its plural. A word that is missing here gets a label where the text writes it with a capital
// letter. A word that is also a common last name, such as "Baker", is in common-words.ts.
const WORDS =
  // Trades and activities.
  "bakers barbers butchers carpenters control dyers exhaust hot lets pool surgeon tree works tailor tanners thatchers tilers weavers accountancy accountant acoustic acupuncture advertising advisory agricultural agriculture aircon alteration animal antique aquatic arboriculture arborist arcade architect architectural architecture art artist asbestos " +
  "assembly auction auctioneer audio audit automation automotive aviation awning bake bakery barbering barrister bathroom beauty bedding bespoke betting beverage bicycle bike blacksmith blind boarding boiler bookkeeping bookmaker " +
  "bookseller boutique bowling brewery brewing bricklayer bricklaying broadcasting builder butchery cab cabinet cabling cafe camping canteen canvas car caravan care carer caretaker caretaking cargo carpentry carpet " +
  "carriage carrier casino catering caterer cattery ceiling ceramic charity charter chauffeur chemical chemist childcare childminder childminding chimney chiropodist chiropody chiropractic chiropractor cinema cladding cleaner cleaning " +
  "climbing clinic clothing coaching coating coffee coldstore collectable collection commerce commercial communication computer computing concrete concreting confectioner confectionery conference conservatory conservation consultancy " +
  "consultant consulting contracting contractor conversion conveyancing cookery cosmetic counselling courier craft cranage crane creche creative cremation cryptocurrency curtain cycle dairy damp dampproofing dance dancing data " +
  "decking decorating decoration decorator delicatessen deli delivery demolition dental dentist dentistry designer detailing dietitian digging digital display distillery distribution distributor diving domestic drain drainage " +
  "drapery draughting dredging dressmaking driver driller drilling driveway driving dryer drying drylining dyeing education educational electric electrical electrician electronic elevator embroidery employment energy engineer engineering " +
  "engraving entertainer entertainment environmental equestrian equine equipment erector estate event excavating excavation excavator exhibition export exporter fabric fabrication fabricator facade facility fairground farming " +
  "fashion fencing festival film financial finance fireplace firework fishery fishing fishmonger fitness fitted fitter fitting flooring floorer floristry florist food footwear forestry forge forwarding foundation foundry framing " +
  "franchise freight freighting fuel funeral furnishing furniture gallery gaming garage gardening garment gas gift gilding glazier glazing golf goods graphic greengrocer grocer grocery groundwork groundsman grooming guarding guesthouse " +
  "gutter guttering gym gymnasium haberdashery hairdresser hairdressing handyman hardware haulage haulier healthcare heating herbalist hiring holistic horticultural horticulture hospital hospitality hostel hotelier housekeeping " +
  "housing hygiene hypnotherapy import importer inflatable information injection installation installer instruction instructor insulation interior inspection internet interpreter investigation investment ironmonger irrigation " +
  "janitorial jeweller jewellery joiner joinery karate kennel kiosk kitchens knitwear laboratory labour ladder landscape landscaper landscaping laser laundering launderette laundry leasing leather leisure letting library lift " +
  "lifting lighting linen livery locksmith logistic lorry machine machinery machining maintenance makeup management manager manufacture manufacturer manufacturing marine market marketing marquee massage masonry material mechanic mechanical medical " +
  "merchant metal metalwork midwifery milling mining minibus mobility model modelling mortgage motor motorcycle motoring museum music musical musician nail network newsagent nightclub nursery nursing nutrition nutritionist " +
  "nutritional office oil online optical optician osteopath osteopathy outdoor outsourcing packaging packing painting panel paper parcel park parking pasta patio pattern paving pawnbroker payroll personnel pest petrol pharmacy " +
  "pharmaceutical photographer photographic photography physiotherapist physiotherapy piano picture piling pipe pipework pizza pizzeria planning plant plaster plasterer plastering plastic playgroup plumber plumbing podiatry pointing " +
  "polish polishing polytunnel pottery poultry precast printer printing process processing procurement product production productions promotion promotional property psychology psychotherapy pub publican publication publisher publishing " +
  "quarry quarrying racing radio rail railway reclaim reclamation recording recovery recruitment recycling refinishing refrigeration refurbishment refuse reiki religious removal render renderer rendering renovation rental " +
  "repair replacement reproduction rescue research residential resin restaurant restoration retail retailer retirement rigging roofer roofing sailing salon salvage sandwich sanitation sash satellite scaffold scaffolder scaffolding " +
  "scrap screeding screen screening sculpture seafood seating secretarial security sewing shed sheeting shelving shipping shooting shopfitting shopfitter showroom shuttering sign signage skate skip skydiving snooker software solar " +
  "solicitor soundproofing spa sport sportswear spray spraying staff staffing stage stall stationery steelwork stonemason stonemasonry storage structural studio supermarket supplier supply surfacing surgery surveying surveyor " +
  "sweep swimming tailoring takeaway tanning tarmac tattoo tattooing tattooist taxi tea teaching technical technician technology telecom telecommunication telephone television tennis textile theatre theatrical therapist therapy " +
  "ticket tile tiling timber tool toolmaking tour tourism toy tractor trade trader trading trailer training translation transport transportation travel treatment trophy truck trucking tuition tutor tutoring tyre underpinning " +
  "underfloor uniform upholsterer upholstery valet valeting valuation valuer vending ventilation venue veterinary vet video vintage vineyard warehouse warehousing waste watch waterproofing waxing web website wedding welder welding " +
  "wellbeing wellness wholesale wholesaler windscreen window wine wiring woodwork woodworking workshop yacht yoga zoo " +
  // Property types, parts of a building, and materials.
  "abattoir accommodation agency airport allotment annexe apartment asphalt attic balcony barn basement bedsit block boathouse brick brickwork bungalow campsite cellar chalet church cladded college commune composite concert " +
  "converted corrugated cottage crypt derelict detached door dormitory dwelling empty extension exterior factory fence ferry flat floor frame framed garden gate glass granite grade greenhouse hall hangar heritage hmo hotel house " +
  "household hut listed loft lock mansion maisonette marina masonry mezzanine mid mill mobile monument mosque multi non occupancy occupied occupier outbuilding outhouse pavilion penthouse period pitched plot porch portacabin prefab " +
  "prefabricated premises purpose built roof room school semi semidetached shop silo site skylight slate slated slating staircase stairs steel stone storey student summerhouse synagogue temporary temple tenancy tenanted tenement " +
  "terraced thatch thatched thatching timbered townhouse under unfurnished furnished unoccupied unoccupancy unused vacant villa wall warden weatherproof windmill wood wooden yard " +
  // Covers, perils, and causes of a loss.
  "accident accidental aircraft alarm all arson attack avalanche bodily breakage breakdown burglary burst business cancellation catastrophe collapse collision combined consequential contamination contingency contract crime criminal cyber " +
  "damage damaged death defamation defective defence deterioration disability disaster disease dishonesty dismissal earthquake electrocution employee employer environment error escape escalator explosion explosive exposure extortion " +
  "failure fatal fidelity fire flood flooding forgery fracture fraud freezer freezing frozen fungus fusion glass goods gradual ground hail hazard hazardous heave height hijack hold impact indemnity injury interruption jewelry key kidnap " +
  "landslide landslip leak leakage legal liability libel licence lightning litigation loot loss machinery malfunction malicious malpractice medical mischief misuse money mould negligence negligent nuclear obstruction occupational " +
  "omission overturning perishable peril personal pollution portable pressure prosecution protection public ransom refrigerated reinstatement rent riot robbery rot sabotage settlement slander smoke spillage spoilage sprinkler stock " +
  "storm strike subsidence sue tax tempest tenant terrorism terrorist theft thief transit trespass tribunal undeclared valuables vandal vandalism vehicle vibration war water weather wear wind windstorm workmen " +
  // Words of an insurance text and of a question set.
  "account activity actuarial additional address adjuster adjustment administration advice age agent aggregate agreement amount annual answer appeal applicant application appointed approval approved assessment asset assurance assured " +
  "authorised authority average bank bankrupt bankruptcy basic basis beneficiary benefit binder bond bordereau broker brokerage broking build calculation cancel cancelled capital case cash certificate certified change charge claim claimant " +
  "class classification clause clerical client commission commissioning compliance compulsory condition confirm construct construction contact content continuation contribution conviction coverage covered covering covering credit " +
  "criteria currency customer cost date debit debt decision declaration declare declined decline deductible default delegate delegated deposit depth description detail device direct director discount discretionary disclosure discounted " +
  "document due duration duty earning effective eligibility eligible employed endorse endorsement endorsed enquiry estimate estimated evidence excess exclusion excluded exempt existing expense expired expiry exposed facultative " +
  "fee field fixed form foreign franchise freehold frequency fund gross group guarantee guaranteed guidance hazard history holiday horse inception income increase indemnify indicator individual inflation information inspected instalment " +
  "insurance insured insurer interest intermediary introducer invoice item job judgment landlord lead leasehold length level licensed life limit limited list loading loan local location lapse main mandatory manual manufacturer margin " +
  "maximum medium member method mileage minimum minor monthly name nationality net nominated note notice notification number occupation offence offshore onsite operation operational operator option optional order overseas owner ownership " +
  "partial participant partner party passenger password pay payee payment penalty pension percentage permanent permit person pet policy policyholder portfolio postcode practice premium previous principal prior private product profession " +
  "professional profit programme prohibited project proof proposal proposer provider provision purchase qualification qualified quantity quarterly question questionnaire quotation quote rate rating reason receipt record reduction reference " +
  "referral referred refer refund region registered registration regulation regulated reinsurance reinsurer reject related relationship renewal renew repair report request required requirement reserve response retention retroactive " +
  "return revenue review rider risk rule salary scale schedule scheme scope score section security selection self seasonal service session settle severity share shareholder short signature single size solution special specialist " +
  "specification specified standard start state statement status statutory strategy sub subcontractor subject subscription sum summary surcharge survey suspension system table target temporary term termination territorial territory third " +
  "title total transaction transfer turnover type underwriter underwriting underwritten uninsured unit unlimited unspecified update usage use valid validity value variation volume volunteer voluntary void wage wageroll waiver warranty " +
  "warranted weekly weight weighting worker worldwide yearly " +
  // Animals, vehicles, and leisure of schemes.
  "aeroplane agility amusement archery arena attraction bird boat boating bouncy bus canoe castle cat catamaran cattle circus coach cruise cricket dinghy dog drone electrics exotic fair farm fete fish football fun glider hen " +
  "hiker horsebox hovercraft jet kart kayak livestock lorries motorhome motorsport narrowboat paintball party pig plane pony quad rally recreation riding rugby scooter sheep ship show ski stable sailing trampoline tram trike van vessel " +
  // General words of a firm name.
  "advanced alliance artisan associated best bright central choice city classic clean complete concept county custom dynamic eco economic elite enterprise essential exclusive expert express family fast finest first fresh friendly future " +
  "global green handmade heritage home ideal independent industry innovation innovative integrated international leading living local luxury master modern national natural nationwide new northern now one online original perfect " +
  "platinum plus premier premium prestige prime pro professional progressive pure quality quick rapid real regional reliable resource royal safe safety select signature smart southern space strategic style success superior support " +
  "sustainable team tech tested total traditional ultimate united universal urban valley village vision western wide world";

const TRADES = new Set(WORDS.split(" "));

// word is in small letters with no accents.
export function isTradeWord(word: string): boolean {
  if (TRADES.has(word)) return true;
  if (!word.endsWith("s")) return false;
  return TRADES.has(word.slice(0, -1)) || TRADES.has(word.replace(/es$/, "")) || TRADES.has(word.replace(/ies$/, "y"));
}
