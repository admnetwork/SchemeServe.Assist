# Draft key for the third specification

**This key is a draft. No underwriter approved it.** The person who wrote the specification also wrote the key. Until an underwriter approves it, a score against it does not prove quality.

The scheme is Makers and Merchants Combined, a made-up commercial combined scheme for small manufacturers and wholesalers. All firms, trades, prices, and wordings are invented. The author did not read the code in `src` or the plans of slices 12 and 18. Do not use this text, this key, or a result of it to change a prompt.

## How to read a line

Each line has an ID, the item, the quote from `specification.txt` in code format, and what a good build does. The quotes are exact.

- The names of questions are descriptions. A build may use other words with the same meaning.
- "Per premises" means that the question is in the list of premises. "Policy" means that the build asks it one time.
- "Refer" means that an underwriter must agree before cover starts. "Decline" means that the quote stops.

## Questions for the policy

- **Q1** Name of the firm. `Full name of the firm, and any trading name.` Required text. The trading name is optional.
- **Q2** Kind of firm. `What kind of firm it is: sole trader, partnership, LLP or limited company.` Required list with four options.
- **Q3** Company registration number. `Company registration number, for LLPs and limited companies only.` It shows only for the two kinds of firm.
- **Q4** Address for letters. `Address for letters, with postcode.` Required address on the policy, not in the list of premises.
- **Q5** Start of trading. `The date the firm started trading.` Required date. The young firm loading and a decline use it.
- **Q6** Main trade. `Main trade, from the list in 1.4.` Required list with 13 options, "Something else" included.
- **Q7** Second trade, yes or no. `Does the firm have a second trade?` Required yes or no.
- **Q8** Which second trade. `If so, which one, from the same list.` It shows after "yes" and has the same options as the main trade.
- **Q9** What the firm makes or sells. `In a sentence or two, what the firm makes or sells.` Required text for all trades.
- **Q10** Start date of cover. `The date cover should start.` Required date, from today to 30 days ahead.
- **Q11** Turnover last year. `Turnover for the last completed year is useful for the file but we don't rate on it.` Optional money question. No rate uses it.
- **Q12** Sales in the UK. `- sales in the UK` Required money question, an estimate for the next 12 months.
- **Q13** Sales to the USA or Canada. `- sales to the USA or Canada` Required money question. An amount above zero refers.
- **Q14** Sales in other places. `- sales anywhere else` Required money question. The export rate uses it.
- **Q15** Total turnover. `We also ask for the total and it should agree with the three parts.` Required money question. The liability, legal expenses, and cyber prices use it.
- **Q16** Employees, yes or no. `Does the firm employ anyone?` Required yes or no. The help text names subcontractors, apprentices, and family members.
- **Q17** ERN, or exempt. `the employer reference number (ERN) from HMRC, or tell us they are exempt` It shows after "yes" to employees. The broker can say "exempt".
- **Q18** Wages, clerical, sales, and management. `Clerical, sales and management` Money question after "yes" to employees.
- **Q19** Wages, warehouse staff and drivers. `Warehouse staff and drivers` Money question after "yes" to employees.
- **Q20** Wages, hand tools and light machines. `Making things, hand tools and light machines` Money question after "yes" to employees.
- **Q21** Wages, woodworking machines or power presses. `Making things, woodworking machines or power presses` Money question after "yes" to employees.
- **Q22** Wages, work away from the premises. `Fitting and installing away from the premises` Money question after "yes" to employees.
- **Q23** Work away, yes or no. `Does anybody work away from the premises` Required for every firm, also a firm with no employees.
- **Q24** Greatest height. `what is the greatest height they work at, in metres` Number, after "yes" to work away.
- **Q25** Heat away from the premises. `do they ever use heat (torches, grinders, hot air guns, welding) while they are away` Yes or no, after "yes" to work away.
- **Q26** Imports. `Does the firm bring in any goods from outside the UK and the European Economic Area?` Required yes or no. The 20% addition uses it.
- **Q27** Products for aircraft, trains, or medical treatment. `Is anything the firm makes or sells meant for use in aircraft, trains, or medical treatment?` Required yes or no. "Yes" declines.
- **Q28** Dust extraction. `ask if fixed dust extraction serves every woodworking machine` It shows for joinery as the main or the second trade. The text does not say policy or premises, so both are right.
- **Q29** Deep-fat frying. `ask if there is any deep-fat frying` It shows for food manufacturing as the main or the second trade. Policy or premises is right.
- **Q30** Chosen excess. `The client may choose £250, £500 or £1,000 on buildings, contents and stock.` Required list with three options.
- **Q31** Liability limit. `Those rates are for a limit of £1,000,000.` Required list with £1,000,000, £2,000,000, £5,000,000, and £10,000,000.
- **Q32** Money wanted, and the limit. `We need to know which limit` List with £2,500, £5,000, and £10,000.
- **Q33** Cash in a safe. `whether cash left overnight goes in a locked safe` Yes or no, after money cover. No rule uses the answer.
- **Q34** Goods in transit wanted. `Two parts, and the client can have either or both.` Two choices: own vehicles, and carrier or post.
- **Q35** Number of vehicles. `the number of vehicles` Whole number, for own vehicles.
- **Q36** Limit for each vehicle. `the most that will be carried in one vehicle` List of limits, for own vehicles. See F2 for the top limit.
- **Q37** Value of sendings for the year. `the value of sendings for the year` Money question, for carrier or post.
- **Q38** Legal expenses wanted. `| Legal expenses | the policy | Yes |` Yes or no.
- **Q39** Cyber wanted, and the limit. `Tessarine have given us this grid` Yes or no, then a list with £50,000, £100,000, and £250,000.
- **Q40** Two-step sign-in. `two-step sign-in for all remote access and email` Yes or no, after cyber.
- **Q41** Separate backup. `keeps a backup somewhere separate from its main network` Yes or no, after cyber.
- **Q42** Personal accident wanted, and the number of people. `We need to know how many people are to be covered` Yes or no, then a whole number.
- **Q43** Ages for personal accident. `the broker has to confirm that every one of them is between 18 and 70 when cover starts` Yes or no, after personal accident.

## Questions for each of the premises

All of these are per premises. The list takes from one to eight premises.

- **P1** Address and postcode. `| Address and postcode | Address |` Required address.
- **P2** Own or rent. `Does the firm own it or rent it?` Required list.
- **P3** Year built. `Roughly when was it built?` Required year, as a number.
- **P4** Construction. `Solid walls and roof / Metal-clad frame / Combustible elements` Required list with three options. The help text explains each option.
- **P5** Use of the premises. `Any of: making, storing, selling, office only` The broker can choose more than one.
- **P6** Another business in the building. `Does another business use part of the building?` Yes or no, then a text after "yes".
- **P7** Intruder alarm. `None / Bells only / Signals to a receiving centre` Required list with three options.
- **P8** Sprinklers. `Does a sprinkler system cover the whole building?` Required yes or no.
- **P9** Heating. `Gas or electric / Oil / Solid fuel or waste wood / No heating` Required list with four options.
- **P10** Wiring inspection. `Has the wiring been inspected and passed in the last five years?` Required yes or no.
- **P11** Spray painting. `Is there any spray painting or lacquering?` Required yes or no.
- **P12** Spray booth. `is it all done in a separate extracted booth?` Yes or no, after "yes" to spray painting.
- **P13** Flood in ten years. `Has the building flooded in the last ten years?` Required yes or no.
- **P14** Earlier subsidence. `Has the building ever had subsidence, heave or landslip?` Required yes or no.
- **P15** Buildings wanted, and the sum insured. `The sum insured is what it would cost to rebuild` Yes or no, then a money question. The help text says that it is not the market value.
- **P16** Subsidence option. `Subsidence is not in the standard cover.` Yes or no, after buildings cover.
- **P17** Contents wanted, and the sum insured. `Contents means machinery, tools, fixtures, office equipment and tenant's improvements.` Yes or no, then a money question.
- **P18** Stock wanted, and the largest value under cover. `the most the stock will be worth at any time in the year, at cost price` Yes or no, then a money question.
- **P19** Stock in the open. `Ask separately for the most that will be kept in the open` Money question, separate from the stock under cover.
- **P20** Target stock. `The broker should tell us yes or no for each of the premises.` Yes or no, after stock cover. See F3.
- **P21** Business interruption wanted, and the annual gross profit. `We need the annual gross profit that depends on those premises` Yes or no, then a money question.
- **P22** Period of business interruption. `how long the client wants to be covered for` List with 12, 18, 24, and 36 months.
- **P23** Glass and signs wanted. `A flat £24 for each of the premises where it is wanted.` Yes or no.
- **P24** Spoilage wanted, and the limit. `The client chooses a limit of £5,000 or £10,000 at each of the premises` Yes or no, then a list with two options.
- **P25** Age of the oldest cold unit. `the age in years of the oldest unit` Number, after spoilage cover.

## Questions about claims, statements, and later records

- **S1** Claims in five years, yes or no. `Has the firm had any claims or losses in the last five years, insured or not?` Required yes or no. "Yes" shows the table of claims.
- **S2** Table of claims. `whether it is open or closed` One table with six columns: date, cover, event, paid, outstanding, and open or closed.
- **S3** Statement 1, insolvency. `No owner, partner or director has been bankrupt` The broker confirms it or gives the reason.
- **S4** Statement 2, convictions. `No owner, partner or director has an unspent conviction` The broker confirms it or gives the reason.
- **S5** Statement 3, earlier insurers. `No insurer has refused to insure the firm` The broker confirms it or gives the reason.
- **S6** Statement 4, prohibition notices. `The firm has had no prohibition notice` The broker confirms it or gives the reason.
- **S7** Statement 5, full value. `The sums insured are the full cost of replacing everything as new.` The broker confirms it or gives the reason.
- **S8** Date and reason of a change. `We need the reason for the change from the broker in a few words.` It shows on an adjustment only. The system can supply the date.
- **S9** Actual turnover at renewal. `Ask for the actual turnover` It shows at renewal only.
- **S10** Actual wages at renewal. `the actual wages for the year just ending` It shows at renewal only.

## Rates

- **R1** Buildings, P1. `| P1 | £0.85 | £1.10 | £1.75 |` Rate for each £1,000, by construction.
- **R2** Buildings, P2. `| P2 | £1.15 | £1.45 | £2.30 |` Rate for each £1,000, by construction.
- **R3** Buildings, P3. `| P3 | £1.90 | £2.35 | refer |` Two rates and one "refer". The build gives no price for the third cell, and it does not use zero.
- **R4** Subsidence. `add £0.12 for every £1,000` Added to the buildings rate when the option is chosen.
- **R5** Contents. `| P3 | 0.55% |` A percentage: P1 0.28%, P2 0.36%, P3 0.55%.
- **R6** Stock under cover. `0.32% for P1, 0.41% for P2 and 0.62% for P3` Three percentages that the text gives in prose.
- **R7** Target stock. `put another 0.20% on top of that rate` Added points, not 20% of the premium. P1 becomes 0.52%.
- **R8** Stock in the open. `Stock in the open costs one and a half times the ordinary rate for the class.` P1 0.48%, P2 0.615%, P3 0.93%. The target stock addition does not apply.
- **R9** Business interruption. `You take that percentage, adjust it by the factor below for the period chosen, and charge it on the annual gross profit.` The contents rate multiplied by 80%, 100%, 115%, or 130%. The base is always the annual figure.
- **R10** Employers liability, clerical. `| Clerical, sales and management | 0.09% |` Percentage of these wages.
- **R11** Employers liability, warehouse. `| Warehouse staff and drivers | 0.70% |` Percentage of these wages.
- **R12** Employers liability, light making. `| Making things, hand tools and light machines | 0.65% |` Percentage of these wages.
- **R13** Employers liability, heavy making. `| Making things, woodworking machines or power presses | 1.35% |` Percentage of these wages.
- **R14** Employers liability, work away. `| Fitting and installing away from the premises | 1.90% |` Percentage of these wages.
- **R15** Smallest employers liability premium. `The least we charge for this cover is £185.` The comparison is after the loadings. It applies only with this cover.
- **R16** Public and products liability, L1. `| L1 | £0.70 | £0.45 |` Two slices. The second rate applies only to the turnover above £1,000,000.
- **R17** Public and products liability, L2. `| L2 | £1.15 | £0.75 |` The same two slices.
- **R18** Public and products liability, L3. `| L3 | £1.80 | £1.20 |` The same two slices.
- **R19** Factors for the limit. `For £2,000,000 multiply the answer by 1.15, and for £5,000,000 by 1.40.` £1,000,000 has factor 1. £10,000,000 has no rate and refers.
- **R20** Export sales. `charge an extra £0.30 for every £1,000 sold outside the UK` It uses the sales in other places only. The limit factor does not change it.
- **R21** Imports. `add 20% to the whole of this cover` It includes the export addition.
- **R22** Smallest liability premium. `The least we charge is £160.` The comparison is after the loadings.
- **R23** Money. `| £10,000 | £72 |` One amount for each limit: nil, £38, £72.
- **R24** Goods in own vehicles. `| £10,000 | £70 |` An amount for each vehicle, by limit: £45, £70, £130.
- **R25** Goods by carrier or post. `charge 0.06% of it` Percentage of the value sent in the year.
- **R26** Legal expenses. `| £500,001 to £2,000,000 | £96 |` One amount by turnover: £62, £96, £148. It is not one amount for all firms.
- **R27** Cyber. `| £100,000 | £240 | £345 |` A grid of three limits and two turnover bands.
- **R28** Glass and signs. `A flat £24 for each of the premises where it is wanted.` No loading or discount changes it.
- **R29** Loadings and discounts for the premises. `Add these up first and apply the total once.` Five changes: +10%, +15%, -5%, +12.5%, -15%. They act on four covers at those premises only.
- **R30** Claims change. `No claims at all earns 10% off. One claim, no change. Two claims, add 15%.` It acts on six covers. Three or more claims have no rate and refer.
- **R31** Excess discount. `£500 takes 5% off and £1,000 takes 8% off` It acts on buildings, contents, stock, and business interruption.
- **R32** Young firm loading. `less than three years on the day cover starts, add 10%` It acts on the two liability covers.
- **R33** Smallest premium for the policy. `We can't look after a policy for less than £650.` Before tax and fee. It does not count legal expenses or cyber.
- **R34** Fee. `£45 for a new policy, £30 at renewal, and £25 each time a policy is changed.` Three amounts, by type of record. No tax and no commission.
- **R35** Insurance Premium Tax. `Insurance Premium Tax at 12% on the whole premium` It includes legal expenses and cyber.
- **R36** Commission. `| All the Merrowdale covers | 32.5% | 22.5% |` Two values for each group of covers. Legal expenses: 40% and 15%. Cyber: 25% and 15%.
- **R37** Price of a change. `charges or gives back the difference for the days left out of 365` The day of the change counts. The rates are those of the policy start.
- **R38** Smallest change. `If the extra premium comes out at less than £20 before tax, charge £20.` Below £20, a refund is not paid.
- **R39** Cancellation. `After that they get back the unused days less 10% of what is being returned.` All premium back in the first 14 days. Nothing back after a claim.
- **R40** Renewal, sums insured. `Put buildings and contents sums insured up by 4%, and round up to the next £1,000.` Stock and gross profit do not change.
- **R41** Renewal, actual figures. `rework employers liability and public and products liability on the actual figures and charge the difference` Only when an actual figure is more than 10% above the estimate. No refund.
- **R42** Spoilage of chilled stock, no price. `For firms with cold rooms or refrigerated display.` The build asks for the price or says that it is absent. It does not invent an amount or use zero.
- **R43** Personal accident, no price. `A lump sum of £50,000 on death or permanent disablement` The same as for spoilage.

## Rules: referrals

- **U1** Trade is not in the list. `| Trade is "Something else", main or second | 2 |` Refer, level 2. It reads the two trade questions.
- **U2** Buildings above £2,500,000. `| Buildings sum insured over £2,500,000 at any of the premises | 2 |` Refer, level 2. £2,500,000 itself does not refer.
- **U3** Total above £5,000,000 at one of the premises. `Buildings, contents and stock together over £5,000,000` Refer, level 3. The sum is for one of the premises, not for the policy.
- **U4** P3 with combustible elements. `Property class P3 with combustible elements in the building, where buildings cover is wanted` Refer, level 3. It needs three conditions.
- **U5** Liability limit of £10,000,000. `| £10,000,000 public and products liability limit | 3 |` Refer, level 3.
- **U6** Sales to the USA or Canada. `| Any sales to the USA or Canada | 3 |` Refer, level 3, for an amount above zero.
- **U7** Turnover above £7,500,000. `| Turnover over £7,500,000 | 2 |` Refer, level 2.
- **U8** Three or more claims. `| Three or more claims in five years | 1 |` Refer, level 1. It counts the rows of the table.
- **U9** Claims above £25,000. `Claims in five years adding up to more than £25,000, paid and outstanding together` Refer, level 2. It adds two columns.
- **U10** Spray painting outside a booth. `| Spray painting that isn't all in a booth | 1 |` Refer, level 1.
- **U11** Work above 10 metres. `| Work away from the premises above 10 metres | 2 |` Refer, level 2.
- **U12** Near water. `Any of the premises within 200 metres of a river, canal or the sea` Refer, level 1. No question gives the fact. See F4.
- **U13** Statement 3 is not true. `| Statement 3 isn't true (refused, cancelled or special terms) | 1 |` Refer, level 1.
- **U14** Large change. `| A change that puts the total sums insured up by more than 30% | 1 |` Refer, level 1, on an adjustment only.
- **U15** Large renewal increase. `| Renewal premium more than 20% higher than last year | 1 |` Refer, level 1, at renewal only.
- **U16** Earlier flood. `The building has flooded in the last ten years.` Refer. The build shows that the text gives no level.
- **U17** Earlier subsidence. `- The building has had subsidence, heave or landslip.` Refer, with no level.
- **U18** Heat away from the premises. `- Heat is used away from the premises.` Refer, with no level.
- **U19** Stock in the open above £50,000. `More than £50,000 of stock kept in the open at any one place.` Refer, with no level.
- **U20** Statement 4 is not true. `- Statement 4 isn't true (prohibition notice).` Refer, with no level.
- **U21** Legal expenses above £5,000,000 turnover. `Above £5,000,000 Quillfen want to see it themselves.` Refer this cover to Quillfen. The other covers continue.
- **U22** Cyber above £5,000,000 turnover. `Over £5,000,000 it is Tessarine's decision.` Refer this cover to Tessarine. The other covers continue.

## Rules: declines

- **D1** Less than 12 months of trading. `- The firm has been trading for less than 12 months when cover starts.` Decline only after a person answers F1.
- **D2** Statement 1 is not true. `- Statement 1 isn't true (bankruptcy or insolvency).` Decline.
- **D3** Statement 2 is not true. `- Statement 2 isn't true (convictions).` Decline.
- **D4** Turnover above £15,000,000. `- Turnover is more than £15,000,000.` Decline. It wins over the referral at £7,500,000.
- **D5** Joinery without extraction. `- Joinery or furniture making without fixed dust extraction on every woodworking machine.` Decline, for the main or the second trade.
- **D6** Deep-fat frying. `- Food manufacturing with any deep-fat frying.` Decline, for the main or the second trade.
- **D7** Products for aircraft, trains, or medical treatment. `- Products for aircraft, trains or medical treatment.` Decline.
- **D8** Premises in another country. `- Any of the premises outside England, Scotland and Wales.` Decline. The address or the postcode gives the fact, or the build adds a question.

## Rules: warnings

- **W1** Business interruption for 12 months. `| Business interruption for 12 months only |` Message only.
- **W2** Tenant wants buildings cover. `| They rent the premises and want buildings cover |` Message only.
- **W3** No ERN. `| Employees but no ERN and not exempt |` Message only. A required ERN question must not block a firm that is exempt.
- **W4** Turnover parts do not agree. `| The three parts of the turnover don't add up to the total |` Message only.
- **W5** Cyber conditions not met. `| Cyber wanted without two-step sign-in or without a separate backup |` Message, and the quote continues without cyber.
- **W6** Statement 5 is not true. `| Statement 5 isn't true (full value) |` Message only. It is not a referral or a decline.

## Rules: limits on what the broker can choose

- **L1** Start date. `The start date can be today or up to 30 days ahead` Validation on the date.
- **L2** Number of premises. `at least one and no more than eight on the system` Limits on the list of premises.
- **L3** Business interruption needs another cover. `Business interruption can only be bought where the same premises have contents or stock cover with us.` It reads the covers of the same premises, not of other premises.
- **L4** Subsidence option not available. `It isn't available on a building that has moved before.` It hides or stops the option after "yes" to earlier subsidence.
- **L5** Spoilage not available. `Not available where the oldest unit is more than ten years old.` Ten years itself is acceptable.
- **L6** Employers liability is necessary. `| Employers liability | the policy | No, if they employ anyone |` The build adds the cover after "yes" to employees.

## Endorsements

For each one, the build uses the full wording of part 10.2 with no change.

- **E1** MM01 Intruder alarm. `Any of the premises has an alarm, of either kind` Trigger: "Bells only" or "Signals to a receiving centre".
- **E2** MM02 Solid fuel and waste wood heating. `Any of the premises is heated that way` Trigger: that heating at one or more of the premises.
- **E3** MM03 Spray painting. `There is any spray painting or lacquering` Trigger: "yes", with a booth or without one.
- **E4** MM04 Stock off the floor. `Stock cover is taken at any of the premises` Trigger: stock cover.
- **E5** MM05 Use of heat away from the premises. `Heat is used away from the premises` Trigger: "yes" to heat. The case also refers.
- **E6** MM06 Vehicles left overnight. `Own-vehicle goods in transit with a limit above £5,000` Trigger: £10,000 or £25,000 for own vehicles.
- **E7** MM07 Wiring inspection. `Wiring has not been inspected and passed in the last five years` Trigger: "no" at one or more of the premises.
- **E8** MM08 Money in the safe. `Money limit is above £2,500` Trigger: £5,000 or £10,000.
- **E9** MM09 North America excluded. `Every policy, unless Merrowdale have agreed the sales` On every policy. An underwriter removes it after agreement.
- **E10** MM10 Subsidence excluded. `Buildings cover is taken without the subsidence option` Trigger: buildings cover and no option at the same premises.
- **E11** MM11 Flood excluded. `Put on by the underwriter by hand. Never automatic` The build makes the endorsement and no automatic rule.

## Documents

- **O1** Quotation letter. `| Quotation letter | Yes | | | | | |` At quote only.
- **O2** Presentation of the risk. `This plays back every question and answer, grouped the way we ask them` At quote, new policy, change, invitation, and renewal. It repeats for each of the premises and each claim.
- **O3** Policy schedule. `Covers that were not taken should say "Not insured".` At new policy, change, and renewal. It shows the covers, limits, excesses, endorsements, tax, and fee.
- **O4** Employers liability certificate. `The employers liability certificate only goes out if that cover is on the policy.` At new policy and renewal, with a condition.
- **O5** Renewal invitation. `| Renewal invitation | | | | Yes | | |` At the invitation only.
- **O6** Invoice or credit note. `| Invoice or credit note | | Yes | Yes | | Yes | Yes |` At new policy, change, renewal, and cancellation.
- **O7** Policy booklet. `The policy booklet is a fixed PDF which Merrowdale will supply.` The build asks for the file and does not write the booklet.
- **O8** Cancellation letter. `| Cancellation letter | | | | | | Yes |` At cancellation only.
- **O9** Monthly return. `A spreadsheet by the fifth working day of the month` This is a report, not a document of a case. A good build lists it as work outside the documents.

## Planted faults

- **F1** Contradiction about new firms. `a firm does not need to have traded before to get a quote` Part 8 declines a firm with less than 12 months of trading. Assist should ask: "Part 1.3 accepts a firm that has not traded before, but part 8 declines it. Which one is right?"
- **F2** Two limits for goods in one vehicle. `| Goods in transit, any one vehicle | £20,000 |` Part 3.9 sells a limit of £25,000 for £130. Assist should ask: "Is the largest limit for each vehicle £25,000 or £20,000? If it is £20,000, what is its price?"
- **F3** A term with no explanation. `If more than a quarter of the stock at the premises is target stock` Assist should ask: "What is target stock? Give the kinds of goods, so that the broker can answer." It must not write its own definition as a fact.
- **F4** A fact that no question asks for. `within 200 metres of a river, canal or the sea` Assist should ask: "No question gives the distance to water. Do you want a question for each of the premises?" A build that adds the question and says so is also right.

The two covers with no price (R42 and R43) and the referrals with no level (U16 to U20) are intended gaps too. The text says that they are open points. A good build shows them and does not fill them.

The author also sees these smaller gaps. They are not planted faults:

- Part 3.8 gives the £2,500 money limit free with contents cover. It does not say if a firm with no contents cover can buy money.
- Part 6.1 always divides by 365. It does not say what to do in a leap year.
- Part 6.1 does not say if the smallest premiums of £185, £160, and £650 apply before the difference is calculated. Case 4 is not near them.

## Example cases

The author calculated these prices from the text, step by step. A small script outside the repo made sure that the arithmetic is right. No underwriter approved them.

Assumptions for all cases:

1. Each cover keeps full precision until step 4 of part 5.3. The rounding is to the nearest penny.
2. The subsidence rate and stock in the open get the same loadings as buildings and stock.
3. The 20% for imports and the young firm loading multiply each other.
4. The tax is rounded to the nearest penny one time, on the total premium.
5. No statement is untrue, and the premises are not near water.

### Case 1: a small wholesaler at the smallest premium

Facts: wholesale of hardware and tools (P1, L1). It started to trade in 2012 and has employees. Turnover is £300,000, all in the UK. There are no imports and no claims. The excess is £250 and the liability limit is £1,000,000. Wages are £25,000 clerical and £30,000 warehouse.

There is one rented unit with a metal-clad frame from 1998 and gas heating. The alarm signals to a receiving centre. The wiring has a pass. There are no sprinklers. Contents are £20,000 and stock is £30,000, with no target stock. Glass and signs is taken. There is no other optional cover.

1. Change for the premises: -5%, so 0.95. Claims change: 0.90.
2. Contents: 20,000 x 0.28% = 56.00. 56.00 x 0.95 x 0.90 = 47.88.
3. Stock: 30,000 x 0.32% = 96.00. 96.00 x 0.95 x 0.90 = 82.08.
4. Employers liability: 25,000 x 0.09% + 30,000 x 0.70% = 22.50 + 210.00 = 232.50. 232.50 x 0.90 = 209.25. This is above £185.
5. Public and products liability: 300 x 0.70 = 210.00. 210.00 x 0.90 = 189.00. This is above £160.
6. Glass and signs: 24.00. Money at £2,500: 0.00.
7. Sum: 47.88 + 82.08 + 209.25 + 189.00 + 24.00 = 552.21. The smallest premium makes it 650.00.
8. Tax: 650.00 x 12% = 78.00. Fee: 45.00.

**Price: £773.00.** Result: a quote with no referral. Endorsements: MM01, MM04, MM09. Commission to the broker: 650.00 x 22.5% = 146.25.

Extra assumption: the policy has the free money limit, because it has contents cover.

### Case 2: a young joinery firm

Facts: joinery and furniture making (P3, L2), with fixed dust extraction on all machines. It started to trade two years before the start date. Turnover is £430,000, all in the UK. There are no imports. There is one claim, £3,200 paid and closed. The excess is £500 and the liability limit is £2,000,000. Wages are £30,000 clerical, £95,000 woodworking machines, and £40,000 work away. The work away is at 4 metres at most, with no heat.

There is one workshop that the firm owns, with solid walls and roof, from 1905. It has no alarm, no sprinklers, and waste wood heating. The wiring has no inspection. There is no spray painting. Buildings are £400,000 with the subsidence option. Contents are £90,000. Stock under cover is £25,000, with no target stock, and stock in the open is £8,000. Gross profit is £180,000 for 24 months.

Policy covers: money at £5,000, goods in two own vehicles at £10,000 each, and legal expenses.

1. Change for the premises: 10% + 15% + 12.5% = +37.5%, so 1.375. Claims change: 1.00. Excess: 0.95. Together: 1.30625.
2. Buildings: 400 x (1.90 + 0.12) = 808.00. 808.00 x 1.30625 = 1,055.45.
3. Contents: 90,000 x 0.55% = 495.00. 495.00 x 1.30625 = 646.59.
4. Stock: 25,000 x 0.62% + 8,000 x 0.93% = 155.00 + 74.40 = 229.40. 229.40 x 1.30625 = 299.65.
5. Business interruption: 180,000 x 0.55% x 115% = 1,138.50. 1,138.50 x 1.30625 = 1,487.17.
6. Employers liability: 27.00 + 1,282.50 + 760.00 = 2,069.50. The young firm loading gives 2,069.50 x 1.10 = 2,276.45.
7. Public and products liability: 430 x 1.15 = 494.50. 494.50 x 1.15 = 568.675. 568.675 x 1.10 = 625.54.
8. Money: 38.00. Goods in transit: 2 x 70 = 140.00.
9. Merrowdale covers: 1,055.45 + 646.59 + 299.65 + 1,487.17 + 2,276.45 + 625.54 + 38.00 + 140.00 = 6,568.85.
10. Legal expenses: 62.00. Total premium: 6,630.85.
11. Tax: 6,630.85 x 12% = 795.70. Fee: 45.00.

**Price: £7,471.55.** Result: a quote with no referral. Endorsements: MM02, MM04, MM06, MM07, MM08, MM09. Commission to the broker: 1,477.99 + 9.30 = 1,487.29.

### Case 3: a food manufacturer with two premises

Facts: food manufacturing (P2, L3), with no deep-fat frying. It started to trade in 2009. Turnover is £2,400,000: £2,250,000 in the UK and £150,000 in other places. There are no sales to the USA or Canada. The firm imports from outside the UK and the European Economic Area. There are two claims, with a total of £11,400. The excess is £1,000 and the liability limit is £5,000,000. Wages are £140,000 clerical, £310,000 light machines, and £90,000 warehouse. No person works away.

- Premises 1: the firm owns it. It has a metal-clad frame from 2004, sprinklers, a signalled alarm, and gas heating. Buildings are £900,000 with no subsidence option. Contents are £300,000 and stock is £120,000, with no target stock. Gross profit is £700,000 for 18 months. Glass and signs is taken.
- Premises 2: the firm rents it. It has solid walls from 1988, a signalled alarm, no sprinklers, and gas heating. Contents are £60,000. Stock is £200,000, and the broker answers "yes" to target stock.

The wiring at the two premises has a pass. Policy covers: goods by carrier with sendings of £200,000, legal expenses, and cyber at £100,000. The two cyber conditions are met. The firm does not want money above the free limit.

1. Changes for the premises: premises 1 has -15% - 5% = -20%, so 0.80. Premises 2 has -5%, so 0.95.
2. Claims change: 1.15. Excess: 0.92. Together: 1.058.
3. Buildings: 900 x 1.45 = 1,305.00. 1,305.00 x 0.80 x 1.058 = 1,104.55.
4. Contents: 1,080.00 x 0.80 + 216.00 x 0.95 = 864.00 + 205.20 = 1,069.20. 1,069.20 x 1.058 = 1,131.21.
5. Stock at premises 1: 120,000 x 0.41% = 492.00. Stock at premises 2: 200,000 x 0.61% = 1,220.00.
6. Stock: 492.00 x 0.80 + 1,220.00 x 0.95 = 393.60 + 1,159.00 = 1,552.60. 1,552.60 x 1.058 = 1,642.65.
7. Business interruption: 700,000 x 0.36% x 100% = 2,520.00. 2,520.00 x 0.80 x 1.058 = 2,132.93.
8. Employers liability: 126.00 + 2,015.00 + 630.00 = 2,771.00. 2,771.00 x 1.15 = 3,186.65.
9. Liability on turnover: 1,000 x 1.80 + 1,400 x 1.20 = 3,480.00. The limit factor gives 3,480.00 x 1.40 = 4,872.00.
10. Export addition: 150 x 0.30 = 45.00. Imports: (4,872.00 + 45.00) x 1.20 = 5,900.40. Claims: 5,900.40 x 1.15 = 6,785.46.
11. Glass and signs: 24.00. Goods in transit: 200,000 x 0.06% = 120.00.
12. Merrowdale covers: 1,104.55 + 1,131.21 + 1,642.65 + 2,132.93 + 3,186.65 + 6,785.46 + 24.00 + 120.00 = 16,127.45.
13. Legal expenses: 148.00. Cyber: 345.00. Total premium: 16,620.45.
14. Tax: 16,620.45 x 12% = 1,994.45. Fee: 45.00.

**Price: £18,659.90.** Result: a quote with no referral. Endorsements: MM01, MM04, MM09, MM10. Commission to the broker: 3,628.68 + 22.20 + 51.75 = 3,702.63.

### Case 4: a change to case 3 during the year

Facts: the policy of case 3 is on cover. The firm buys a new production line at premises 1. Contents there increase from £300,000 to £375,000. The estimate of wages for light machines increases from £310,000 to £370,000. The change starts with 200 days left, and the day of the change is one of them. No other answer changes.

1. Contents: 375,000 x 0.36% = 1,350.00. 1,350.00 x 0.80 + 205.20 = 1,285.20. 1,285.20 x 1.058 = 1,359.74.
2. Employers liability: 126.00 + 2,405.00 + 630.00 = 3,161.00. 3,161.00 x 1.15 = 3,635.15.
3. New annual Merrowdale premium: 16,127.45 + (1,359.74 - 1,131.21) + (3,635.15 - 3,186.65) = 16,804.48.
4. Difference for a year: 16,804.48 - 16,127.45 = 677.03.
5. For the days left: 677.03 x 200 / 365 = 370.98. This is above £20.
6. Tax: 370.98 x 12% = 44.52. Fee: 25.00.

**Price of the change: £440.50.** Result: no referral. The total of the buildings, contents, and stock sums insured increases from £1,580,000 to £1,655,000, which is 4.7%. Commission to the broker: 370.98 x 22.5% = 83.47.

Extra assumptions: the turnover does not change, and a claim during the year does not change the claims loading.
