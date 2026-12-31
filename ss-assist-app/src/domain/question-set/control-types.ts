// The control types that Core accepts, and the facts about them that the checks use.
// Source: ../SchemeServe.Core at 247c7db46. QCT is
// SchemeServe.QuestionSetsApi/Models/SchemeServeObjects/QuestionControlTypes.cs.

// The Value of each type in QuestionControlType.All, in the order of the source. QCT:519-590.
// Core sorts the list by display text, so the order has no meaning.
// "Label", "TableLoad", and "TableDiscount" are not in All, so Parse gives null for them.
export const CONTROL_TYPES = [
  "DatePicker",
  "DropDown",
  "FileLookup",
  "ePostcode_Address_Lookup",
  "ExpiryDate",
  "Hidden",
  "Title",
  "SmallTitle",
  "InceptionDate",
  "Kilometre",
  "Metre",
  "Mile",
  "Money",
  "Number",
  "Percentage",
  "PercentageOfCover",
  "Postcode",
  "Radio",
  "Spacer",
  "Table",
  "TableControl",
  "TermChoice",
  "Text",
  "TextArea",
  "TextCapitalized",
  "CheckBox",
  "Total",
  "TotalDiscount",
  "TotalLoad",
  "YesNo",
  "YesNoDropDown",
  "Client.CompanyName",
  "Client.BusinessDescription",
  "Client.Address",
  "Client.ContactName",
  "Client.Phone",
  "Client.MobilePhone",
  "Client.EmailAndPassword",
  "Client.Email",
  "Address",
  "EmployersReferenceNumber",
  "DvlaLookup",
  "Client.AddressNoPostCode",
  "AddressNoPostCode",
  "InitialPaymentAmount",
  "FreeTrialMonths",
  "TextValidationFromLookup",
  "FileUpload",
  "PaymentOption",
  "MultiPage",
  "DataLookupCascade",
  "PostcodePerilsData",
  "DownloadDocument",
  "PrivacyTermsConditions",
  "Standard.ContactName",
  "Client.DOB",
  "ApiCallback",
] as const;

export type ControlType = (typeof CONTROL_TYPES)[number];

// The types with IsMultiRow = true. QCT:330-335 (TableControl), QCT:376-382 (MultiPage).
// Core checks the columns of a question only when its type is multi-row. QuestionSetsService.cs:415.
export const MULTI_ROW_TYPES: readonly ControlType[] = ["TableControl", "MultiPage"];

// IsDateQuestion (QuestionControlTypes.cs:450-453). Core checks the date and its limits for these types (VD:321-323).
export const DATE_QUESTION_TYPES: readonly ControlType[] = ["DatePicker", "ExpiryDate", "InceptionDate"];

// Each type whose answer is a date. Core has no date check for Client.DOB.
export const DATE_TYPES: readonly ControlType[] = [...DATE_QUESTION_TYPES, "Client.DOB"];

// The number types that a quote body sends as a plain number: IsNumeric, except Total, which Core computes
// (QuestionControlTypes.cs:297-311). VD:310-311 adds a number check.
export const NUMBER_QUESTION_TYPES: readonly ControlType[] = ["Kilometre", "Metre", "Mile", "Money", "Number", "Percentage", "PercentageOfCover"];

// The CompositeQuestionNames of each composite type, in Core's order. QCT:163-290.
// Core generates the name "<form name>_<suffix>" for each suffix. QuestionSetsService.cs:403-413, :446-456.
export const COMPOSITE_SUFFIXES: Readonly<Partial<Record<ControlType, readonly string[]>>> = {
  DvlaLookup: [
    "Registration",
    "Make",
    "Model",
    "BodyStyle",
    "Year",
    "EngineCC",
    "Transmission",
    "FuelType",
    "NumberOfSeats",
    "NumberOfDoors",
    "ColourCurrent",
    "DateFirstRegistered",
    "ABICode",
    "ABIGroup20",
    "ABIGroup50",
    "ABISecurity",
  ],
  EmployersReferenceNumber: ["taxOfficeNumber", "employersReferenceNumber"],
  Address: ["AddressLine1", "AddressLine2", "TownCity", "County", "Postcode"],
  "Client.Email": ["Email", "ConfirmEmail"],
  "Client.Address": ["AddressLine1", "AddressLine2", "TownCity", "County", "Postcode"],
  AddressNoPostCode: ["AddressLine1", "AddressLine2", "TownCity", "County"],
  "Client.AddressNoPostCode": ["AddressLine1", "AddressLine2", "TownCity", "County"],
  "Client.ContactName": ["Title", "Firstname", "Surname"],
  "Standard.ContactName": ["Title", "Firstname", "Surname"],
};

// The composite types whose own name holds the text that the request gives. Core stores that text beside the parts
// (SchemeServe.QuoteApi/BLL/CaseRecordCreationService.cs:495-541), and a rule can read it. Without it the answer is empty.
export const TEXT_COMPOSITES: readonly ControlType[] = ["Client.ContactName", "Standard.ContactName", "Address", "AddressNoPostCode", "Client.Address", "Client.AddressNoPostCode"];

// The column types that Core permits in each multi-row type, in Core's order: PermittedTableChildren (QCT:465-483) and
// PermittedMultiPageChildren (QCT:486-515). Core's save and its checks do not read these lists. Assist refuses a
// column type change to a type outside the list of the parent type (slice 2a Task 3, review R1). Each type in the
// TableControl list is also in the MultiPage list.
export const PERMITTED_TABLE_CHILDREN: readonly ControlType[] = [
  "DatePicker",
  "Kilometre",
  "Metre",
  "Mile",
  "Money",
  "Number",
  "Percentage",
  "Postcode",
  "Text",
  "TextArea",
  "TextCapitalized",
  "YesNo",
  "YesNoDropDown",
  "DvlaLookup",
  "DropDown",
  "ApiCallback",
  "EmployersReferenceNumber",
];
export const PERMITTED_MULTI_PAGE_CHILDREN: readonly ControlType[] = [
  "DatePicker",
  "Kilometre",
  "Metre",
  "Mile",
  "Money",
  "Number",
  "Percentage",
  "Postcode",
  "Text",
  "TextArea",
  "TextCapitalized",
  "YesNo",
  "YesNoDropDown",
  "Address",
  "ePostcode_Address_Lookup",
  "Title",
  "SmallTitle",
  "DropDown",
  "CheckBox",
  "Radio",
  "Spacer",
  "Hidden",
  "DvlaLookup",
  "DataLookupCascade",
  "PostcodePerilsData",
  "ApiCallback",
  "EmployersReferenceNumber",
];

// The column types that need more than a type change, so Assist refuses a column type change to them (slice 2a Task 4).
// Source: ../SchemeServe.Core at 96789ef9a. QCT is QSA/Models/SchemeServeObjects/QuestionControlTypes.cs.
// - Composite types: Core reserves the name "<column>_<suffix>" for each part, and its save check refuses another name
//   that is the same (QuestionSetsService.cs:446-456). DvlaLookup
//   (QCT:163-186), EmployersReferenceNumber (QCT:188-197), and Address (QCT:199-211).
// - Types that need a setting outside the question set. ePostcode_Address_Lookup (QCT:365) needs the address provider
//   setting of the scheme or the site (SchemeServe.DataRequestsApi/BLL/Addresses/AddressesService.cs:125-157).
//   PostcodePerilsData (QCT:352-357) needs the web service settings of the site
//   (SchemeServe.Libs/SchemeServe.Core.Common/Models/SiteSettngKeys.cs:114-116). ApiCallback (QCT:359-363) is a custom
//   control (IsAscxTemplate), and the question set holds none of its settings.
export const COLUMN_TYPES_NEED_SETUP: readonly ControlType[] = [
  "DvlaLookup",
  "EmployersReferenceNumber",
  "Address",
  "ePostcode_Address_Lookup",
  "ApiCallback",
  "PostcodePerilsData",
];

// The column types that the multi-row type permits, or undefined for a type that is not multi-row.
export function permittedChildren(parentType: string | null): readonly ControlType[] | undefined {
  const type = parseControlType(parentType);
  if (type === "TableControl") return PERMITTED_TABLE_CHILDREN;
  if (type === "MultiPage") return PERMITTED_MULTI_PAGE_CHILDREN;
  return undefined;
}

// The types that use options: their options are the choices of the person, or Core gives them options. A change to
// any other type clears the options (Nic, 2026-12-04). Core has no list of these types. Sources:
// - Radio and DropDown: the quote checks the answer against the options (SchemeServe.QuoteApi/DAL/ValidationData.cs:339-341).
// - YesNo and YesNoDropDown: the read gives each the options Yes and No (QSA/BLL/QuestionSetSerializerService.cs:589-603).
// - Client.ContactName and Standard.ContactName: the read gives the default titles as options (SER:605-617).
// - CheckBox: a tick box list. Nic named it an option type on 2026-12-04.
export const OPTION_TYPES: readonly ControlType[] = ["Radio", "DropDown", "CheckBox", "YesNo", "YesNoDropDown", "Client.ContactName", "Standard.ContactName"];

// True when the type uses options. An unknown type does not.
export function usesOptions(value: string | null): boolean {
  const type = parseControlType(value);
  return type !== null && OPTION_TYPES.includes(type);
}

// The types of IsLoadOrDiscount. QCT:150-156.
// TableLoad and TableDiscount are not in CONTROL_TYPES, because they are not in All.
export const LOAD_AND_DISCOUNT_TYPES = ["TotalDiscount", "TotalLoad", "TableDiscount", "TableLoad"] as const;

// Change A-Z to a-z only. String.toLowerCase also changes some letters outside ASCII to ASCII letters,
// for example the Kelvin sign to "k". An ordinal match does not do that.
function asciiLowerCase(value: string): string {
  return value.replace(/[A-Z]/g, (letter) => letter.toLowerCase());
}

const BY_LOWER_CASE: ReadonlyMap<string, ControlType> = new Map(CONTROL_TYPES.map((type) => [asciiLowerCase(type), type]));

// The type in All that matches the value, or null. The match ignores case, as QCT:628-637 does
// (StringComparison.OrdinalIgnoreCase). Each value in All is ASCII, so an ASCII case fold gives the same result
// for each ASCII input. Core may also match a few letters outside ASCII, such as U+0131, by its case table.
export function parseControlType(value: string | null): ControlType | null {
  if (value === null) return null;
  return BY_LOWER_CASE.get(asciiLowerCase(value)) ?? null;
}

// True when the type has IsMultiRow. An unknown type is not multi-row.
export function isMultiRow(value: string | null): boolean {
  const type = parseControlType(value);
  return type !== null && MULTI_ROW_TYPES.includes(type);
}

// The suffixes that Core adds for a composite type, or an empty list.
// IsCompositeQuestion is true only for more than one suffix. QCT:19.
export function compositeSuffixes(value: string | null): readonly string[] {
  const type = parseControlType(value);
  const suffixes = type === null ? undefined : COMPOSITE_SUFFIXES[type];
  return suffixes !== undefined && suffixes.length > 1 ? suffixes : [];
}

// The parts that Core stores for a question of a case. The question set gives no parts for Client.EmailAndPassword, so
// compositeSuffixes has none. The quote API adds these four before it stores the answers
// (SchemeServe.QuoteApi/BLL/CaseRecordCreationService.cs:537-600, :2752-2761).
export function storedParts(value: string | null): readonly string[] {
  return parseControlType(value) === "Client.EmailAndPassword" ? ["Email", "ConfirmEmail", "Password", "ConfirmPassword"] : compositeSuffixes(value);
}

// The load or discount type that the value names, as Core spells it, or null. IsLoadOrDiscount: QCT:150-156.
// The match ignores case, as QuestionControlType.Parse does for TotalLoad and TotalDiscount (QCT:628-637).
// TableLoad and TableDiscount are not in All, so Core's converter refuses them at save before a publish can occur.
export function loadOrDiscountType(value: string | null): (typeof LOAD_AND_DISCOUNT_TYPES)[number] | null {
  if (value === null) return null;
  const lower = asciiLowerCase(value);
  return LOAD_AND_DISCOUNT_TYPES.find((type) => asciiLowerCase(type) === lower) ?? null;
}
