// The parts of the endorsement library and the document templates of a scheme that the rule checks read.
// Source: ../SchemeServe.Core at 247c7db46. Core sends camelCase keys, and each C# string can be null.
// Assist keeps no title, no body, and no file of an item.

// EndorsementsApi/Models/EndorsementLibs.cs:39-58 (insurerId, identifier) and :124-127 (endorsementLibId).
export type LibraryEndorsement = {
  endorsementLibId: number;
  identifier: string | null;
  insurerId: number;
};

// DocumentTemplatesApi/Models/DocumentTemplateListItem.cs:12-16.
export type DocumentTemplateItem = {
  documentTemplateId: number;
  name: string | null;
  insurerId: number;
};
