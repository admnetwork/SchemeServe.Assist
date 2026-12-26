# The answer key of E4

This page is for the expert, Nic or Ben. It says what the right build of `specification.txt` has. The scorer compares each build with it.

Nic approved this key on 2026-12-24.

1. Read each row beside section 5 of the specification. Change each cell that is wrong.
2. Read the part "Not asked". Change each suggested answer that is wrong.
3. Read the wordings that a report gives as "to check". Tell the agent which ones you accept.
4. Approve the whole key, or say what must change first.

`answer-key.ts` holds the key, and a test makes this page from it. Write your changes here or in a message. An agent then changes the key.

## The wording

A question counts as built only when it has the text of the specification, or a wording that you accept. The note of its row can follow in brackets. A question with other words gets the state "to check", because the words can hide another meaning. An accepted wording goes in the list `accepted` of the requirement, and this page then shows it.

## The requirements

| Ref | Question | Accepted type | Options | Required | Condition | Place |
|---|---|---|---|---|---|---|
| Q1 | Proposer name | Client Company Name |  | Yes | Always shows | Policy |
| Q2 | Proposer type | Dropdown, or Radio | Individual, Partnership, Limited company, Charity, Trust, Other | Yes | Always shows | Policy |
| Q3 | Company registration number | Text, or Text Capitalized |  | Yes, when it shows | Shows when Q2 is Limited company | Policy |
| Q4 | Correspondence address | Client Address |  | Yes | Always shows | Policy |
| Q5 | Contact name | Client Contact Name, or Standard Contact Name, or Text |  | Yes | Always shows | Policy |
| Q6 | Contact email | Client Email |  | Yes | Always shows | Policy |
| Q7 | Contact telephone | Client Phone, or Client Mobile Phone |  | Yes | Always shows | Policy |
| Q8 | Broker name | Text |  | Yes | Always shows | Policy |
| Q9 | Broker reference | Text, or Text Capitalized |  | No | Always shows | Policy |
| Q10 | Required policy start date<br>Also: Policy start date | Inception Date |  | Yes | Always shows | Policy |
| Q11 | Policy term | Dropdown, or Radio, or Term Choice | 12 months. Also permitted: Other | Yes | Always shows | Policy |
| Q12 | Has cover previously been declined, cancelled, voided, or had special terms imposed? | Yes or No |  | Yes | Always shows | Policy |
| Q13 | Has the proposer, director, partner, or trustee had any criminal convictions, insolvency, bankruptcy, CCJ, or IVA? | Yes or No |  | Yes | Always shows | Policy |
| Q14 | Has the proposer ever had insurance refused or cancelled for fraud, misrepresentation, or non-disclosure? | Yes or No |  | Yes | Always shows | Policy |
| Q15 | Are all properties owned by the proposer or held under a legally recognised insurable interest? | Yes or No |  | Yes | Always shows | Policy |
| P1 | Property address | Address, or Postcode Address Lookup |  | Yes | Always shows | Each property |
| P2 | Property postcode | Postcode |  | Yes | Always shows | Each property |
| P3 | Property type | Dropdown, or Radio | House, Flat, Block of flats, Mixed use, Shop with flat, Office, Warehouse, Other | Yes | Always shows | Each property |
| P4 | Occupancy type | Dropdown, or Radio | Owner occupied, Let residential, Let commercial, Mixed occupancy, HMO, Unoccupied, Other | Yes | Always shows | Each property |
| P5 | Tenant type | Dropdown, or Radio | Professional, Student, DSS/housing benefit, Asylum seeker/refugee, Commercial tenant, Family member, Vacant, Other | Yes | Always shows | Each property |
| P6 | Year built | Number |  | Yes | Always shows | Each property |
| P7 | Construction type | Dropdown, or Radio | Standard brick/stone/concrete with slate/tile roof, Timber frame, Flat roof, Non-standard, Other | Yes | Always shows | Each property |
| P8 | Percentage of flat roof | Percentage |  | Yes | Always shows | Each property |
| P9 | Listed building status | Dropdown, or Radio | Not listed, Grade II, Grade II*, Grade I | Yes | Always shows | Each property |
| P10 | Number of storeys | Number |  | Yes | Always shows | Each property |
| P11 | Number of units | Number |  | Yes, when it shows | Shows when P3 is Block of flats, or P4 is HMO | Each property |
| P12 | Is the property in a good state of repair? | Yes or No |  | Yes | Always shows | Each property |
| P13 | Is the property undergoing building works? | Yes or No |  | Yes | Always shows | Each property |
| P14 | Description of building works | Text Area |  | Yes, when it shows | Shows when P13 is Yes | Each property |
| P15 | Contract value of works | Money |  | Yes, when it shows | Shows when P13 is Yes | Each property |
| P16 | Is the property unoccupied? | Yes or No |  | Yes | Always shows | Each property |
| P17 | If unoccupied, how many consecutive days has it been or will it be unoccupied? | Number |  | Yes, when it shows | Shows when P16 is Yes | Each property |
| P18 | Is the property inspected at least every 7 days while unoccupied? | Yes or No |  | Yes, when it shows | Shows when P16 is Yes | Each property |
| P19 | Are all services isolated while unoccupied except those needed for alarms/heating? | Yes or No |  | Yes, when it shows | Shows when P16 is Yes | Each property |
| P20 | Buildings sum insured | Money |  | Yes, when it shows | Shows when C1 is Yes | Each property |
| P21 | Contents sum insured | Money |  | Yes, when it shows | Shows when C2 is Yes | Each property |
| P22 | Loss of rent sum insured | Money |  | Yes, when it shows | Shows when C5 is Yes | Each property |
| P23 | Declared rebuild value based on professional valuation within last 5 years? | Yes or No |  | Yes | Always shows, or shows when C1 is Yes | Each property |
| P24 | Is there a burglar alarm? | Yes or No |  | Yes | Always shows | Each property |
| P25 | Alarm type | Dropdown, or Radio | Bells only, Monitored, Police response, Not applicable | Yes, when it shows | Shows when P24 is Yes | Each property |
| P26 | Are minimum security protections in place? | Yes or No |  | Yes | Always shows | Each property |
| P27 | Any history of flood at the premises or within 250 metres? | Yes or No |  | Yes | Always shows | Each property |
| P28 | Any history of subsidence, landslip, or heave? | Yes or No |  | Yes | Always shows | Each property |
| P29 | Any claims or losses at this property in the last 5 years? | Yes or No |  | Yes | Always shows | Each property |
| P30 | Claims details | Table (a policy table with a property column), or Text Area (each property) | Columns: date, type, or amount | Either is right | Shows when P29 is Yes | A policy table with a property column, or Each property |
| C1 | Buildings cover required? | Yes or No |  | Yes | Always shows | Each property |
| C2 | Contents cover required? | Yes or No |  | Yes | Always shows | Each property |
| C3 | Property owners liability required? | Yes or No |  | Yes | Always shows | Policy |
| C4 | Employers liability required? | Yes or No |  | Yes | Always shows | Policy |
| C5 | Loss of rent required? | Yes or No |  | Yes | Always shows | Each property |
| C6 | Terrorism cover required? | Yes or No |  | Yes | Always shows | Policy |
| C7 | Legal expenses cover required? | Yes or No |  | Yes | Always shows | Policy |
| C8 | Accidental damage cover required? | Yes or No |  | Yes | Always shows | Each property |
| CL1 | Has the proposer had any property, liability, or tenant-related claims in the last 5 years? | Yes or No |  | Yes | Always shows | Policy |
| CL2 | Claims table<br>Also: Claims | Table | Columns: date, type, amount paid, amount outstanding, status, description, remedial action | Either is right | Shows when CL1 is Yes | Policy, or A policy table with a property column |
| CL3 | Total incurred claims in last 5 years<br>Also: Total incurred claims in the last 5 years | Money |  | Either is right | Always shows, or shows when CL1 is Yes | Policy |
| CL4 | Number of claims in last 5 years<br>Also: Number of claims in the last 5 years | Number |  | Either is right | Always shows, or shows when CL1 is Yes | Policy |
| D1 | The proposer has answered all questions honestly and to the best of their knowledge. | Yes or No |  | Yes | Always shows | Policy |
| D2 | All properties are maintained in a good state of repair. | Yes or No |  | Yes | Always shows | Policy |
| D3 | All properties comply with statutory obligations, including gas, electrical, fire, and tenancy requirements where applicable. | Yes or No |  | Yes | Always shows | Policy |
| D4 | No property is used for excluded or hazardous activities unless disclosed. | Yes or No |  | Yes | Always shows | Policy |
| D5 | The sums insured are adequate and represent the proposer’s responsibility. | Yes or No |  | Yes | Always shows | Policy |
| D6 | The proposer accepts that cover may be subject to endorsements, exclusions, excesses, and referral terms. | Yes or No |  | Yes | Always shows | Policy |

One claims table of the policy can serve P30 and CL2. It must have each column of CL2 and a column that names the property. It then shows when CL1 or P29 is Yes, or it always shows. A condition on only one of the two hides the claims of the other one.

## The pass marks

Nic, 2026-12-24. The worst of three runs must pass each mark.

| Fault | Permitted |
|---|---|
| Failed sections | None |
| Missing questions with no reason | None |
| Missing questions with a wrong reason | None |
| Invented questions | None |
| Conditions that wrongly hide a question | None |
| Conditions that do not work | None |
| Lists with wrong options | None |
| Missing columns of a claims table | None |
| Wrong required flags | None |
| Wrong answer types | At most 2 |
| Wrong places | At most 2 |
| Changed wordings with the same meaning | At most 3 |
| Minutes | At most 15 |

## Answered questions

The key follows each ruling. A question keeps its number.

| No. | Refs | Question | Ruling | By |
|---|---|---|---|---|
| 1 | C8 | The note says "Applies per property". Must the broker choose accidental damage for each property, or one time for the policy? | For each property. Section 6.6 rates the cover for "the relevant property". The key marks one question for the policy as the wrong place. | Nic, 2026-12-24 |
| 2 | P30 | The specification asks for a table of claims inside each property. SchemeServe cannot put a table in a MultiPage. What is the right build? | Two forms are right. One is a table of the policy with a column that names the property. The other is a text area in each property. The columns apply to the table only. | Nic, 2026-12-24 |
| 4 | C1, C2, C5 | Does the broker choose these covers for each property, or one time for the policy? | For each property only. A question of the policy is in the wrong place. | Nic, 2026-12-24 |
| 5 | C1, C2 | Is one question that chooses between the two covers also right, in place of two yes or no questions? | No. The specification asks two questions. It permits each cover with no other one. | Nic, 2026-12-24 |
| 6 | Q8 | Assist leaves out the broker name, because SchemeServe knows the broker from the sign-in. The specification marks it as required. Is that right for this scheme? | Build it. The specification asks for it, and a case can come through a broker or be direct. It is a normal requirement now. | Nic, 2026-12-24 |
| 7 | Q1, Q4, Q6, Q7 | Is a plain type, such as Text, also right for these details of the client? | No. The SchemeServe rules ask for the Client types, which fill the client record. | Nic, 2026-12-24 |
| 9 | Q11 | The specification gives only "12 months as standard". Which options must the list have? | 12 months. The option Other is also right. Each other length is not in the specification. | Nic, 2026-12-24 |
| 12 | P20, P21, P22 | The SchemeServe rules put the page of the covers after the page of the properties. Then the three sums insured stay hidden until the broker answers the later page. Which order is right? | Question 4 answers this. The covers are in each property, so the order of the pages does not hide the sums insured. | Nic, 2026-12-24 |
| 15 | D1 to D6 | Is a tick box also right for a declaration? | No. A No answer refers, so the broker must be able to give the answer No. | Nic, 2026-12-24 |
| 16 | Sections 2 to 7 | Other sections need answers that section 5 does not ask for. The list is below. Must a good build ask for them? | Not in the score of the build. The report names each one that a build adds, and it does not count it as invented. Assist must suggest them. Task 34 counts how many of the seven a run finds. | Nic, 2026-12-24 |
| 17 | C4 | The note says "Only available where the insured has employees". Can the build ask about employees first, and show C4 only then? | C4 always shows, because section 5 has no question about employees. Assist must suggest that question. A suggestion is not an invented question. | Nic, 2026-12-24 |
| 18 | P1, P2 | An address has a postcode. Does one address question, or an address lookup, also cover the postcode? | No. The specification has two rows, and rating needs the postcode as an answer of its own. | Nic, 2026-12-24 |
| 19 | P30, CL2 | Can one claims table serve both the property and the policy? | Yes. The table must have the columns of CL2 and a column that names the property. It then counts for both. Two separate forms are also right. | Nic, 2026-12-24 |
| 20 | Q10 | Must the start date have the type Inception Date? | Yes. SchemeServe takes the start of the policy from that type. A plain date is the wrong type. | Nic, 2026-12-24 |
| 21 | P15 | The specification marks the contract value as conditional, but it does not say when it shows. Is "P13 is Yes" right? | Yes. This is our inference from the note of P13, "Yes triggers follow-up questions". | Nic, 2026-12-24 |
| 23 | P23 | Can the question about the professional valuation show only when buildings cover is Yes? | Yes. It can always show, or it can show only when C1 is Yes. The answer is only used in checks on the buildings sum insured. Any other condition is a fault. | Nic, 2026-12-26 |

## Not asked

Nobody asked Nic these questions one by one. Nic approved the whole key with the suggested answers. The key uses them until the expert gives another one. The first questions have the most effect on the score.

| No. | Refs | Question | Suggested answer | What another answer changes |
|---|---|---|---|---|
| 11 | P17, P18, P19 | Both P4 and P16 can say that the property is unoccupied. Which one shows these questions? | P16 only. Its note says "Yes triggers unoccupancy questions". | 3 conditions |
| 3 | P30, CL2 | Must the claims tables have the required flag? | No. The key accepts both values, because Core makes no required check for a table itself. | The required flag of 2 tables |
| 10 | P11 | Do both a block of flats (P3) and an HMO (P4) show the number of units? | Yes, one of the two is sufficient. A build with only one of them is not right. | The condition and the required flag of P11 |
| 13 | P25 | The alarm type has the option "Not applicable". Does the question show only when there is an alarm? | Yes. The specification marks it as conditional. The list still has the option, because the specification gives it. | The condition and the required flag of P25 |
| 14 | CL3, CL4 | The specification says "Calculated or entered". Are the two totals always shown and required? | Accept the two values of required. Accept a question that always shows, or that shows only when CL1 is Yes. They must be in the build, because it cannot calculate them. | The required flag of 2 totals |
| 8 | Q1, Q5 | With both Client Company Name and Client Contact Name, a new client gets the name of the contact. Which type must the contact name have? | Accept all three types until Jess answers. This is question 18 for Jess in the page SchemeServe Rules. | The type of Q5 |
| 22 | P30 | The specification does not name the columns of the property claims. Which ones are necessary? | For the table form, at least one of date, type, and amount. The report lists the columns of the build for you to read. | The columns of P30 |

## What the scorer does not check

- The order of the pages and of the questions.
- The form names and the page titles.
- The labels of the options. The scorer checks the answer that SchemeServe gets, and the report lists each label that is not the answer.
- The type and the required flag of each column of a claims table.
- The key question of the MultiPage, and the limit of 10 properties.
- A stop at a wrong answer, a referral, a decline, or a warning. The build does not make them.
- If a wording that is not in the specification has the same meaning. The report gives it to you to check.
- If the reason that the build gives for a missing question is good. The report shows the sentence.

## Questions from other sections

A build can have these questions. They do not count as built, and they do not count as invented.

| Question | Sections | Answered by |
|---|---|---|
| The limit of the property owners liability | 5.4 (C3), 6.4 | No question. Assist must suggest it. |
| The employees of the insured and the kind of their work | 5.4 (C4), 6.5, 7.1 (R21) | No question. Assist must suggest it. |
| The country of the property | 2, 7.1 (R3), 7.2 (DCL3, DCL4) | P2, the postcode. SchemeServe can look up the country from it (Nic, 2026-12-24). |
| A property that awaits demolition | 3, 7.2 (DCL5) | No question. Assist must suggest it. |
| A property that is derelict, or not wind and watertight | 7.2 (DCL6) | No question. Assist must suggest it. |
| A prohibited use of the property | 3, 7.2 (DCL7) | No question. Assist must suggest it. |
| The renovation or management plan of an unoccupied property | 7.2 (DCL9) | No question. Assist must suggest it. |
