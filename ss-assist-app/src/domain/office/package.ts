import { strToU8, zipSync, type Zippable } from "fflate";
import { XML_DECLARATION, xmlText } from "./xml";

// The zip of an Office file (slice 13 Tasks 31 and 45): its parts, the content type of each part, and the relations.
// The rules are in ECMA-376 Part 2, Open Packaging Conventions.

export type OfficePart = {
  // The path in the zip, with no first slash, such as "word/document.xml".
  path: string;
  contentType: string;
  // The XML of the part, with no XML declaration.
  xml: string;
  // The one relation to this part. from is the path of the part that names it, or "" for the package.
  // The ids are rId1, rId2, and so on, in the order of the parts with the same from.
  relationship: { from: string; type: string };
};

const PACKAGE = "http://schemas.openxmlformats.org/package/2006";

// The time of each entry, fixed so that the same parts give the same bytes. fflate writes the local time, and this Date
// is in local time, so the bytes are the same in each time zone.
const ZIP_TIME = new Date(2000, 0, 1);

function contentTypes(parts: readonly OfficePart[]): string {
  const overrides = parts.map((part) => `<Override PartName="/${xmlText(part.path)}" ContentType="${xmlText(part.contentType)}"/>`);
  return (
    `<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
    `<Default Extension="xml" ContentType="application/xml"/>${overrides.join("")}</Types>`
  );
}

// The relations that one part names. A target in the folder of that part is relative, as Office writes it.
function relationships(from: string, parts: readonly OfficePart[]): { path: string; xml: string } {
  const folder = from.slice(0, from.lastIndexOf("/") + 1);
  const items = parts.map(({ path, relationship }, index) => {
    const target = path.startsWith(folder) ? path.slice(folder.length) : `/${path}`;
    return `<Relationship Id="rId${index + 1}" Type="${xmlText(relationship.type)}" Target="${xmlText(target)}"/>`;
  });
  return { path: `${folder}_rels/${from.slice(folder.length)}.rels`, xml: `<Relationships xmlns="${PACKAGE}/relationships">${items.join("")}</Relationships>` };
}

export function officePackage(parts: readonly OfficePart[]): Uint8Array<ArrayBuffer> {
  const sources = [...new Set(parts.map((part) => part.relationship.from))];
  const files = [
    { path: "[Content_Types].xml", xml: contentTypes(parts) },
    ...sources.map((from) => relationships(from, parts.filter((part) => part.relationship.from === from))),
    ...parts,
  ];
  const entries: Zippable = {};
  for (const { path, xml } of files) entries[path] = strToU8(XML_DECLARATION + xml);
  return zipSync(entries, { mtime: ZIP_TIME });
}
