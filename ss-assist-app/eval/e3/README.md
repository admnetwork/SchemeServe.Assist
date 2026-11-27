# E3 Synthetic Submissions

Six synthetic broker submissions for the E3 mapping evaluation.
Each file uses the structure and the kinds of fact of a real broker presentation.
All names, addresses, references, figures, dates, and wording are new.
Phone numbers come from the Ofcom ranges for drama use. Email domains use `.example`.
Postcode areas do not exist in the UK, so no postcode identifies a real address.

## Target Scheme

All six files target scheme 71616, Residential and Commercial Property Owners, on dev.
The options come from these sources:

- The question set `residential-and-commercial-property-owners-questionset-2026-11-23-120302+0000.json`.
- The data lookups 10840 (property type), 10841 (residential occupancy), and 10834 (trade), from the slice 5 dev capture.

The integration tests copy of the scheme has the same questions and options. Only the document field `MDWordMarkel` is different. So each file can also target that copy.

Each start date is later than 2025-05-01, so `RolloverYN` is in play. Each file answers it with No.

## Terms

- **Misfit**: a value for a choice question that fits no option. The expected disposition is `needs clarification`. Clef proposes an option.
- **Implicit gate**: the submission gives the detail of a section, such as a sum insured, but gives no Yes or No to the question that shows the section. The expected disposition is `needs clarification` for the gate. Clef proposes Yes or No.
- **Candidates**: the options that Clef will probably consider. They are a guide for Task 8, not the expected answer.

## Summary

| File | Property kind | Property type option | Misfits | Implicit gates |
|---|---|---|---|---|
| `s1-thatched-cottage-let.md` | Residential | Residential - House (Detached) | 3 | 2 |
| `s2-shop-with-flats-renewal.md` | Commercial | Commercial - Shops with Flat(s) Above | 3 | 2 |
| `s3-converted-house-flats-trust.md` | Residential | Residential - Multiple Flats (Converted House) | 3 | 2 |
| `s4-industrial-unit-garage.md` | Commercial | Commercial - Industrial Unit | 3 | 2 |
| `s5-maisonette-company-let.md` | Residential | None. The property type is a misfit | 3 | 2 |
| `s6-office-with-flat-llp.md` | Commercial | Commercial - Office with Flat(s) Above | 3 | 2 |

## s1: Thatched Cottage, Private Let

Scheme 71616. Residential.

Misfits:

| Question | Submission value | Options | Candidates |
|---|---|---|---|
| `MP_ConstructionRoof` | Long straw thatch over the whole main roof | Fixed list, 17 options | Thatch - Fibre, Thatch - Reed |
| `MP_BuildingsDayOneUplift` | 30% | 15, 20, 25, 35 | 25, 35 |
| `MP_ExcessForThisProperty` | £350 | 250, 500, 1000, and higher | 250, 500 |

Implicit gates:

| Gate question | Evidence in the submission |
|---|---|
| `MP_LoRYesNo` | Rent of £16,800 each year and a rent cover period of 24 Months. No Yes or No for loss of rent cover |
| `MP_ListedPremises` | Listing grade Grade II. No Yes or No for "is the property listed" |

Facts with no destination: bedrooms, storeys, most of the thatched roof supplement, and the request for a rebuild cost assessment. `MP_RebuildCostAssess` never shows.

## s2: Shop with Flats Above, Renewal

Scheme 71616. Commercial. The property type shows both `MP_Trade` and `MP_ResidentialOccupancy`.

Misfits:

| Question | Submission value | Options | Candidates |
|---|---|---|---|
| `MP_Trade` | Bubble tea shop | Lookup 10834 | Tea and Coffee Specialist Shops, Cafes and Cafeterias |
| `MP_LORPeriod` | 30 months | 12, 18, 24, 36 Months | 24 Months, 36 Months |
| `POL_Required` | £3,000,000 | 0, 2000000, 5000000, 10000000 | 2000000, 5000000 |

Implicit gates:

| Gate question | Evidence in the submission |
|---|---|
| `Terrorism` | Terrorism sums insured for the buildings and the rent. No Yes or No for terrorism cover |
| `MP_FlatRoof` | "26% to 50% of the roof is felt on timber". No Yes or No for a flat roof |

Loss of rent has an explicit Yes in this file. The loss has an explicit Yes for `Any_Claims`.

## s3: Converted House in Flats, Owned by a Trust

Scheme 71616. Residential. The property type shows `MP_PremisesUpperFloors`.

Misfits:

| Question | Submission value | Options | Candidates |
|---|---|---|---|
| `MP_ResidentialOccupancy` | Short-stay serviced apartments, booked by visiting contractors for one to six weeks | Lookup 10841 | Holiday Let, Professional working |
| `MP_PremisesHeatedFuelType` | Biomass pellets | Fixed list, 11 options | Wood, Solid Fuel, Other or more than 1 of the above |
| `MP_SubsExcessForThisProperty` | £1,500 | 1000, 2500, 5000, 10000 | 1000, 2500 |

Implicit gates:

| Gate question | Evidence in the submission |
|---|---|
| `MP_LoRYesNo` | Loss of rent sum insured of £52,300 each year and an indemnity period of 12 Months. No Yes or No for loss of rent cover |
| `Legal_Expenses_Required` | Let property legal protection "for the 5 occupancy agreements". No Yes or No for legal expenses. The count fits `TenancyAgreementsNumberOfProperties` option 2-5 |

`MP_TypeOfInterest` is a lookup (5146) that we have not read. The value "Mortgagee" is not a deliberate misfit. Check it against the lookup before Task 8.

## s4: Industrial Unit Let to a Garage

Scheme 71616. Commercial.

Misfits:

| Question | Submission value | Options | Candidates |
|---|---|---|---|
| `MP_ConstructionWalls` | Brick 60% and profiled steel cladding 40%. The question takes one material | Fixed list, 43 options | Brick, Metal, Other |
| `MP_ConstructionRoof` | Fibre cement sheet | Fixed list, 17 options | Asbestos, Corrugated Iron, Other |
| `MP_ExcessForThisProperty` | £2,000 | 250, 500, 1000, 2500, and higher | 1000, 2500 |

Implicit gates:

| Gate question | Evidence in the submission |
|---|---|
| `MP_LoRYesNo` | Rent receivable of £38,450 each year and a rent indemnity period of 12 Months. No Yes or No for loss of rent cover |
| `MP_CCTV` | "Camera system: Monitored by central station/security guard". No Yes or No for CCTV |

The alarm answers (`MP_AlarmMaintaned`, `MP_NewAlarmType`, `MP_PoliceResponse`) are lookups that we have not read. Their values are not deliberate misfits.

## s5: Maisonette on a Company Let

Scheme 71616. Residential. The layout is a question and answer list, not tables.

Misfits:

| Question | Submission value | Options | Candidates |
|---|---|---|---|
| `MP_PropertyType` | Maisonette over the second and third floors of a purpose built block | Lookup 10840 | Residential - Individual Flat (Purpose Built) |
| `MP_ResidentialOccupancy` | Company let. An engineering firm rents it and houses visiting staff in it | Lookup 10841 | Professional working, Private Rental |
| `MP_LORPeriod` | 9 months | 12, 18, 24, 36 Months | 12 Months |

Implicit gates:

| Gate question | Evidence in the submission |
|---|---|
| `Any_Claims` | The losses question has a blank answer, but the next field gives the details of one storm loss. The details fit `Claims_Table` |
| `Terrorism` | Terrorism sum insured of £214,000 for the buildings. No Yes or No for terrorism cover |

The property type misfit has an effect on the triggers. `MP_ResidentialOccupancy` and `MP_AdditionalTradesYesNo` show only after the person picks a residential property type.

## s6: Office with a Flat Above, Owned by an LLP

Scheme 71616. Commercial. The property type shows both `MP_Trade` and `MP_ResidentialOccupancy`.

Misfits:

| Question | Submission value | Options | Candidates |
|---|---|---|---|
| `StatusOfEntity` | Limited Liability Partnership | Lookup 5143, 14 options | Limited Partnership, Partnership, Limited |
| `EL_Limit` | £5,000,000 | 0, 10000000 | 10000000 |
| `MP_PremisesHeated` | Air source heat pump with ceiling fan coil units | Fixed list, 8 options | Air conditioning, Other or more than 1 of the above |

Implicit gates:

| Gate question | Evidence in the submission |
|---|---|
| `MP_AlarmYN` | Alarm maintenance, alarm type, and police response are given. No Yes or No for "is the property protected by an alarm" |
| `MP_LoRYesNo` | Rent receivable of £47,900 each year and a rent indemnity period of 18 Months. No Yes or No for loss of rent cover |

`EL_Limit` is also a gate for the wageroll and ERN questions. Its value is a misfit, not a missing answer, so it is not listed as an implicit gate.
