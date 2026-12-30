import type { QuestionUnit } from "./units";

// The place of each source unit in the parts of the workbook (slice 11 Tasks 10 and 11): its section, and the repeated part
// that holds it. The build and the choice groups use it. Plan:
// docs/specs/doing/slice-11-build-from-specification-plan.md.
//
// A part is a run of rows. When the rows leave a part and come back to a part of the same name, that is a second part.
// So the two Money parts of Commercial Combined are two sections. Nothing here compares the question text.

// One part of the workbook.
export type PartRun = {
  // The names from the top part to this part.
  path: string[];
  // The first unit of the part, or of a part below it. It identifies the part, because a path can occur again.
  firstUnitId: string;
  // PART_MAX_INSTANCES. Null when no row of the part gives it.
  max: number | null;
};

export type Placement = {
  // The index of the section in PlacedUnits.sections.
  section: number;
  // The outermost part with a repeat limit above 1, or null.
  repeated: PartRun | null;
  // The parts of the unit inside the repeated part, outermost first. Empty when repeated is null.
  nested: PartRun[];
  // True when a part above the unit has no row of its own, so its repeat limit is unknown. When repeated is null, that
  // part can be the outermost repeated part. When repeated is a part, the unknown part is one of nested.
  unknown: boolean;
};

// The parts of nested with a repeat limit above 1.
export function nestedRepeats(place: Placement): PartRun[] {
  return place.nested.filter((part) => part.max !== null && part.max > 1);
}

export type Section = {
  // The path of the section: the top part alone for the questions of the top part itself.
  path: string[];
  unitIds: string[];
};

export type PlacedUnits = {
  // The questions of the top part first, then each part one level below the top part, in sheet order.
  sections: Section[];
  byUnit: ReadonlyMap<string, Placement>;
};

export function placeUnits(units: readonly QuestionUnit[]): PlacedUnits {
  // The parts of each unit. A part gets its limit from any of its rows, so the limits are read after the walk.
  const walked: { unit: QuestionUnit; parts: PartRun[] }[] = [];
  let open: PartRun[] = [];
  for (const unit of units) {
    let same = 0;
    while (same < open.length && same < unit.partPath.length && open[same].path[same] === unit.partPath[same]) same += 1;
    open = open.slice(0, same);
    for (let depth = same; depth < unit.partPath.length; depth += 1) {
      open.push({ path: unit.partPath.slice(0, depth + 1), firstUnitId: unit.id, max: null });
    }
    const own = open[open.length - 1];
    own.max = Math.max(own.max ?? 1, unit.repeat.max);
    walked.push({ unit, parts: open });
  }

  const top: Section[] = [];
  const below = new Map<string, Section>();
  const sectionOf = ({ unit, parts }: (typeof walked)[number]): Section => {
    if (parts.length === 1) {
      if (top.length === 0) top.push({ path: parts[0].path, unitIds: [] });
      return top[0];
    }
    const key = parts[1].firstUnitId;
    const found = below.get(key) ?? { path: unit.partPath.slice(0, 2), unitIds: [] };
    below.set(key, found);
    return found;
  };
  const homes = walked.map((item) => {
    const section = sectionOf(item);
    section.unitIds.push(item.unit.id);
    return section;
  });

  const sections = [...top, ...below.values()];
  const position = new Map(sections.map((section, index) => [section, index]));
  const byUnit = new Map<string, Placement>();
  walked.forEach(({ unit, parts }, index) => {
    // The top part is the product. The read takes it as one part when it has no row of its own.
    const first = parts.findIndex((part, depth) => (part.max === null ? depth > 0 : part.max > 1));
    const part = first < 0 ? null : parts[first];
    const repeated = part !== null && part.max !== null ? part : null;
    const nested = repeated === null ? [] : parts.slice(first + 1);
    byUnit.set(unit.id, {
      section: position.get(homes[index]) ?? 0,
      repeated,
      nested,
      unknown: (part !== null && part.max === null) || nested.some((item) => item.max === null),
    });
  });
  return { sections, byUnit };
}
