# The basic questions of E4

This page is for Nic and Ben. It says which questions of `specification.txt` a build must never miss.

Nic approved this list on 2026-12-26. The approval is provisional. Ask Nic again, with detail, at the first scored results.

A question is basic when a case can be set up, priced, or accepted wrongly without it. This includes who, what, and when. It also includes each question that a rate, a referral, or a decline uses.

51 of the 63 questions are basic. 9 choices are not certain, and the column "Please decide" says why.

A basic question also counts as missing in two other cases. Its list does not have each answer that a rule or a rate names. Or the build asks it one time for the policy, and it is a question of each property.

Read each row, and tell the agent which choices are wrong. A test makes this page from `basic.ts`.

| Ref | Question | Basic | Why | Please decide |
|---|---|---|---|---|
| Q1 | Proposer name | Yes | It says who the insured is. <br>Section 5.1: "Legal name of the insured". |  |
| Q2 | Proposer type | Yes | It is a part of who the insured is. It also decides if the company number is necessary. <br>Section 5.1: "Required where proposer type is limited company". |  |
| Q3 | Company registration number | No | No rule and no rate uses it. |  |
| Q4 | Correspondence address | No | It is a contact detail. |  |
| Q5 | Contact name | No | It is a contact detail. |  |
| Q6 | Contact email | No | It is a contact detail. |  |
| Q7 | Contact telephone | No | It is a contact detail. |  |
| Q8 | Broker name | No | No rule and no rate uses it. The documents show it. |  |
| Q9 | Broker reference | No | No rule and no rate uses it, and it is optional. |  |
| Q10 | Required policy start date | Yes | It says when cover starts, and it selects the version of the rates. <br>Section 5.2: "Used for quote, documents, rating version, and policy period". |  |
| Q11 | Policy term | Yes | It sets the end of the policy. The price of a mid-term adjustment uses that date. <br>Section 6.9: "from the effective date of the adjustment to policy expiry". | The list has only 12 months, so a case with no such question can still be right. |
| Q12 | Has cover previously been declined, cancelled, voided, or had special terms imposed? | Yes | The answer Yes refers the case. <br>Section 7.1: "R1, Prior insurance declined, cancelled, voided, or special terms imposed". |  |
| Q13 | Has the proposer, director, partner, or trustee had any criminal convictions, insolvency, bankruptcy, CCJ, or IVA? | Yes | The answer Yes refers the case. <br>Section 7.1: "R2, Criminal conviction, bankruptcy, insolvency, CCJ, or IVA disclosed". |  |
| Q14 | Has the proposer ever had insurance refused or cancelled for fraud, misrepresentation, or non-disclosure? | Yes | The answer Yes declines the case. <br>Section 7.2: "DCL1, Proposer has had insurance refused or cancelled for fraud, misrepresentation, or non-disclosure". |  |
| Q15 | Are all properties owned by the proposer or held under a legally recognised insurable interest? | Yes | The answer No declines the case. <br>Section 7.2: "DCL2, Proposer has no insurable interest in the property". |  |
| P1 | Property address | Yes | It says what property we insure. <br>Section 5.3: "Full risk address". |  |
| P2 | Property postcode | Yes | It gives the rating territory. It also tells if the property is outside the territory, which refers or declines the case. <br>Section 5.3: "Used for rating territory and flood/subsidence referral checks". <br>Section 7.1: "R3, Any property outside England, Wales, or Scotland". <br>Section 7.2: "DCL3, Property is outside the United Kingdom". <br>Section 7.2: "DCL4, Property is in Northern Ireland without prior underwriter agreement". |  |
| P3 | Property type | Yes | The buildings rate depends on it. <br>Section 6.2: "House, GBP 0.85". |  |
| P4 | Occupancy type | Yes | The contents rate depends on it, and an HMO refers. <br>Section 6.3: "Residential let, GBP 2.00". <br>Section 7.1: "R11, HMO occupancy". |  |
| P5 | Tenant type | No | No rule and no rate uses it. | An underwriter can want it for some tenants, but the specification does not say so. |
| P6 | Year built | Yes | The specification uses it for an age referral. <br>Section 5.3: "Used for age referral". | No rule gives the age that refers. Only a warning uses the year (before 1900). |
| P7 | Construction type | Yes | Non-standard construction refers, and it has no rate. <br>Section 7.1: "R7, Non-standard construction". <br>Section 6.2: "Property type, Standard construction, Non-standard construction". |  |
| P8 | Percentage of flat roof | Yes | It sets a loading, and more than 50% refers. <br>Section 7.1: "R8, Flat roof over 50%". <br>Section 6.7: "Flat roof between 25% and 50%, 10% loading". |  |
| P9 | Listed building status | Yes | A listed building refers, and Grade II has a loading. <br>Section 7.1: "R9, Listed Grade II building". <br>Section 7.1: "R10, Listed Grade II* or Grade I building". <br>Section 6.7: "Listed Grade II, 10% loading and referral". |  |
| P10 | Number of storeys | Yes | More than 5 storeys refers. <br>Section 5.3: "Referral over 5 storeys". |  |
| P11 | Number of units | No | No rule and no rate uses it. | It gives the size of a block or an HMO, but the specification does not use the size. |
| P12 | Is the property in a good state of repair? | Yes | The answer No refers the case. <br>Section 7.1: "R15, Property not in good repair". |  |
| P13 | Is the property undergoing building works? | Yes | It brings up the value of the works, which refers or declines. It also adds an endorsement. <br>Section 5.3: "Yes triggers follow-up questions and referral if above threshold". |  |
| P14 | Description of building works | No | No rule and no rate uses it. |  |
| P15 | Contract value of works | Yes | More than GBP 25,000 refers, and more than GBP 100,000 declines. <br>Section 7.1: "R14, Building works contract value over GBP 25,000". <br>Section 7.2: "DCL8, Building works contract value exceeds GBP 100,000 without prior agreement". |  |
| P16 | Is the property unoccupied? | Yes | It brings up the questions about an unoccupied property, and it adds an endorsement. <br>Section 5.3: "Yes triggers unoccupancy questions and endorsement". |  |
| P17 | If unoccupied, how many consecutive days has it been or will it be unoccupied? | Yes | The number of days refers, declines, or sets a loading. <br>Section 7.1: "R12, Unoccupied over 30 days". <br>Section 7.1: "R13, Unoccupied over 90 days". <br>Section 7.2: "DCL9, Property unoccupied over 180 days without agreed renovation or management plan". <br>Section 6.7: "Property unoccupied 31 to 90 days, 25% loading, referral, and endorsement". |  |
| P18 | Is the property inspected at least every 7 days while unoccupied? | Yes | The answer No refers the case. <br>Section 5.3: "P18, Is the property inspected at least every 7 days while unoccupied?, Yes/No, Conditional, No triggers referral". |  |
| P19 | Are all services isolated while unoccupied except those needed for alarms/heating? | Yes | The answer No refers the case. <br>Section 5.3: "P19, Are all services isolated while unoccupied except those needed for alarms/heating?, Yes/No, Conditional, No triggers referral". |  |
| P20 | Buildings sum insured | Yes | The buildings price is a rate on this amount. A high amount refers, and zero declines. <br>Section 6.1: "Buildings, Buildings sum insured x rate". <br>Section 7.1: "R5, Total buildings sum insured over GBP 5,000,000". <br>Section 7.1: "R6, Any single property buildings sum insured over GBP 1,500,000". <br>Section 7.2: "DCL10, Buildings sum insured is zero where buildings cover is requested". |  |
| P21 | Contents sum insured | Yes | The contents price is a rate on this amount, and zero declines. <br>Section 6.1: "Contents, Contents sum insured x rate". <br>Section 7.2: "DCL11, Contents sum insured is zero where contents cover is requested". |  |
| P22 | Loss of rent sum insured | Yes | It is the amount of the cover. <br>Section 5.3: "Required where loss of rent selected". | No rule uses it. The price is a percentage of the buildings premium, so it does not use this amount. |
| P23 | Declared rebuild value based on professional valuation within last 5 years? | Yes | The answer No refers a building of more than GBP 1,000,000. <br>Section 5.3: "No triggers referral if buildings SI exceeds GBP 1,000,000". |  |
| P24 | Is there a burglar alarm? | Yes | The specification uses it for a discount. <br>Section 5.3: "Used for discount/endorsement". | The discount depends on the type of alarm, which is the next question. |
| P25 | Alarm type | Yes | A monitored alarm and a police response alarm have a discount. <br>Section 6.7: "Monitored alarm, 5% discount on theft-exposed covers". <br>Section 6.7: "Police response alarm, 7.5% discount on theft-exposed covers". |  |
| P26 | Are minimum security protections in place? | Yes | The answer No refers, adds a loading, and adds an endorsement. <br>Section 6.7: "No minimum security protections, 10% loading, referral, and endorsement". |  |
| P27 | Any history of flood at the premises or within 250 metres? | Yes | The answer Yes refers the case. <br>Section 7.1: "R16, Flood history or flood concern declared". |  |
| P28 | Any history of subsidence, landslip, or heave? | Yes | The answer Yes refers the case. <br>Section 7.1: "R17, Subsidence, landslip, or heave history declared". |  |
| P29 | Any claims or losses at this property in the last 5 years? | Yes | Without it, nobody hears about the claims at one property. <br>Section 5.3: "Yes triggers claims details". | The claims rules and rates use the number and the total of the claims, which are other questions. |
| P30 | Claims details | No | No rule and no rate uses the details. | An underwriter reads the details when the claims refer. |
| C1 | Buildings cover required? | Yes | It decides if we insure and price the buildings. A case with no buildings and no contents declines. <br>Section 7.2: "DCL12, Neither buildings nor contents cover is selected". |  |
| C2 | Contents cover required? | Yes | It decides if we insure and price the contents. A case with no buildings and no contents declines. <br>Section 7.2: "DCL12, Neither buildings nor contents cover is selected". |  |
| C3 | Property owners liability required? | Yes | It decides if we insure and price the cover. <br>Section 6.4: "GBP 5,000,000, GBP 50". |  |
| C4 | Employers liability required? | Yes | It decides if we insure and price the cover. <br>Section 6.5: "Required for clerical/property management employees only, GBP 150". |  |
| C5 | Loss of rent required? | Yes | It decides if we insure and price the cover. <br>Section 6.6: "Loss of rent, 10% of buildings premium, subject to minimum GBP 50". |  |
| C6 | Terrorism cover required? | Yes | The answer Yes refers the case. <br>Section 7.1: "R20, Terrorism cover requested". |  |
| C7 | Legal expenses cover required? | Yes | It decides if we insure and price the cover. <br>Section 6.6: "Legal expenses, GBP 35 flat add-on premium". |  |
| C8 | Accidental damage cover required? | Yes | It decides if we insure and price the cover. <br>Section 6.6: "Accidental damage, 15% of buildings and contents premium for the relevant property". |  |
| CL1 | Has the proposer had any property, liability, or tenant-related claims in the last 5 years? | Yes | No claims gives a discount, and the answer Yes brings up the claims table. <br>Section 6.7: "No claims in last 5 years, 10% discount". <br>Section 5.5: "Yes triggers claims table". |  |
| CL2 | Claims table | No | No rule and no rate uses the table itself. They use the number and the total of the claims. | SchemeServe can calculate the number and the total from this table. If it does, the table is basic. |
| CL3 | Total incurred claims in last 5 years | Yes | The total refers the case, or it sets a loading. <br>Section 7.1: "R19, Total incurred claims over GBP 25,000". <br>Section 6.7: "Two claims or total claims GBP 10,000 to GBP 25,000, 15% loading and referral". |  |
| CL4 | Number of claims in last 5 years | Yes | Two claims refer the case, and they set a loading. <br>Section 7.1: "R18, Two or more claims in last 5 years". <br>Section 6.7: "Two claims or total claims GBP 10,000 to GBP 25,000, 15% loading and referral". |  |
| D1 | The proposer has answered all questions honestly and to the best of their knowledge. | Yes | The answer No refers the case. <br>Section 7.1: "R22, Any declaration answered No, unless decline applies". |  |
| D2 | All properties are maintained in a good state of repair. | Yes | The answer No refers the case. <br>Section 7.1: "R22, Any declaration answered No, unless decline applies". |  |
| D3 | All properties comply with statutory obligations, including gas, electrical, fire, and tenancy requirements where applicable. | Yes | The answer No refers the case. <br>Section 7.1: "R22, Any declaration answered No, unless decline applies". |  |
| D4 | No property is used for excluded or hazardous activities unless disclosed. | Yes | The answer No refers the case. <br>Section 7.1: "R22, Any declaration answered No, unless decline applies". |  |
| D5 | The sums insured are adequate and represent the proposer’s responsibility. | Yes | The answer No refers the case. <br>Section 7.1: "R22, Any declaration answered No, unless decline applies". |  |
| D6 | The proposer accepts that cover may be subject to endorsements, exclusions, excesses, and referral terms. | Yes | The answer No refers the case. <br>Section 7.1: "R22, Any declaration answered No, unless decline applies". |  |

## The answers that a list must have

| Ref | Answer | The rule or the rate |
|---|---|---|
| P3 | House | Section 6.2: "House, GBP 0.85". |
| P3 | Flat | Section 6.2: "Flat, GBP 0.75". |
| P3 | Block of flats | Section 6.2: "Block of flats, GBP 0.95". |
| P3 | Mixed use | Section 6.2: "Mixed use, GBP 1.25". |
| P3 | Shop with flat | Section 6.2: "Shop with flat, GBP 1.40". |
| P3 | Office | Section 6.2: "Office, GBP 1.10". |
| P3 | Warehouse | Section 6.2: "Warehouse, GBP 1.75". |
| P3 | Other | Section 6.2: "Other, Refer, Refer". |
| P4 | Let residential | Section 6.3: "Residential let, GBP 2.00". |
| P4 | Let commercial | Section 6.3: "Commercial let, GBP 2.50". |
| P4 | Mixed occupancy | Section 6.3: "Mixed occupancy, GBP 3.00". |
| P4 | HMO | Section 7.1: "R11, HMO occupancy". |
| P4 | Unoccupied | Section 6.3: "Unoccupied, Refer". |
| P4 | Other | Section 6.3: "Other, Refer". |
| P7 | Non-standard | Section 7.1: "R7, Non-standard construction". |
| P9 | Grade II | Section 7.1: "R9, Listed Grade II building". |
| P9 | Grade II* | Section 7.1: "R10, Listed Grade II* or Grade I building". |
| P9 | Grade I | Section 7.1: "R10, Listed Grade II* or Grade I building". |
| P25 | Monitored | Section 6.7: "Monitored alarm, 5% discount on theft-exposed covers". |
| P25 | Police response | Section 6.7: "Police response alarm, 7.5% discount on theft-exposed covers". |
