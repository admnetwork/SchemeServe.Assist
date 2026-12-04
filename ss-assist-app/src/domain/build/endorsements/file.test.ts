import { describe, expect, it } from "vitest";
import {
  ANY_INSURER,
  ENDORSEMENT_FILE_FORMAT,
  ENDORSEMENT_FILE_VERSION,
  endorsementOf,
  readEndorsementFile,
  writeEndorsementFile,
  type Endorsement,
  type ReadSection,
} from "./file";
import { normaliseHtml } from "./markdown";

// The endorsement file: write and read. Plan: docs/specs/doing/slice-11-build-from-specification-plan.md, Task 1.
// Synthetic library only. The ids are large and distinct, so that a test finds an id that reaches the file.

const SCHEME_ID = 914_207;
const INSURER_A = 731_551;
const INSURER_B = 731_552;
const INSURER_NAMES = new Map([
  [INSURER_A, "Synth Mutual"],
  [INSURER_B, "Example Re"],
]);

const LIBRARY: Endorsement[] = [
  {
    identifier: "LEI001A",
    title: "Legal expenses exclusion",
    type: "Memorandum",
    insurerId: 0,
    body: "<strong>Exclusion </strong><br /><br />It is agreed that <em>legal expenses</em> are not covered.",
  },
  {
    identifier: "SUB002M",
    title: "Subsidence: conditions apply",
    type: "Conditions",
    insurerId: INSURER_A,
    body: "The insured must:<ol><li>Keep the <strong>drains</strong> clear</li><li>Report cracks<br />within 14 days</li></ol>Failing which, no cover.",
  },
  {
    identifier: "FLD003",
    title: "Flood <b>excess</b> & limit",
    type: "Memorandum",
    insurerId: INSURER_B,
    body: '<p>First</p><ol type="a"><li>One</li></ol><p>Second <span style="color:red">red</span></p>',
  },
  {
    identifier: "DIV004",
    title: "Div body",
    type: "Conditions",
    insurerId: INSURER_A,
    body: '<div>Kept</div><ol start="2" type="i"><li>Two</li></ol>',
  },
];

function written(): string {
  const result = writeEndorsementFile(LIBRARY, INSURER_NAMES, { schemeName: "Synth Shop", environment: "labs" });
  expect(result.unnamedInsurer).toEqual([]);
  return result.text;
}

function okSections(sections: ReadSection[]) {
  return sections.flatMap((section) => (section.ok ? [section] : []));
}

function failedSections(sections: ReadSection[]) {
  return sections.flatMap((section) => (section.ok ? [] : [section]));
}

describe("writeEndorsementFile", () => {
  it("writes a header with the format, the version, the scheme, and the environment", () => {
    const text = written();
    expect(text.startsWith("# Endorsements\n")).toBe(true);
    expect(text).toContain(`- Format: ${ENDORSEMENT_FILE_FORMAT}\n`);
    expect(text).toContain(`- Version: ${ENDORSEMENT_FILE_VERSION}\n`);
    expect(text).toContain("- Scheme: Synth Shop\n");
    expect(text).toContain("- Environment: labs\n");
  });

  it("writes one section for each endorsement, with the identifier and the title in the heading", () => {
    const text = written();
    expect(text).toContain(
      "## SUB002M: Subsidence: conditions apply\n\n- Type: Conditions\n- Insurer: Synth Mutual\n\nThe insured must:\n1. Keep the **drains** clear\n2. Report cracks\\\n   within 14 days\nFailing which, no cover.\n",
    );
    expect(text).toContain(`## LEI001A: Legal expenses exclusion\n\n- Type: Memorandum\n- Insurer: ${ANY_INSURER}\n`);
  });

  it("holds no source id", () => {
    const text = written();
    for (const field of ["endorsementLibId", "schemeId", "insurerId"]) expect(text).not.toContain(field);
    for (const id of [SCHEME_ID, INSURER_A, INSURER_B]) expect(text).not.toContain(String(id));
  });

  it("lists each endorsement whose insurer has no name, and writes no id for it", () => {
    const result = writeEndorsementFile([{ ...LIBRARY[1], insurerId: 999_001 }], INSURER_NAMES, {});
    expect(result.unnamedInsurer).toEqual(["SUB002M"]);
    expect(result.text).not.toContain("999001");
    const [section] = readEndorsementFile(result.text).sections;
    expect(section).toMatchObject({ ok: false, identifier: "SUB002M" });
  });

  it("writes no scheme or environment line when the source is not known", () => {
    const text = writeEndorsementFile(LIBRARY, INSURER_NAMES, {}).text;
    expect(text).not.toContain("- Scheme:");
    expect(text).not.toContain("- Environment:");
  });
});

describe("readEndorsementFile", () => {
  it("reads back the identifier, title, type, insurer name, and body of each endorsement", () => {
    const file = readEndorsementFile(written());
    expect(file.header).toEqual({ format: ENDORSEMENT_FILE_FORMAT, version: String(ENDORSEMENT_FILE_VERSION), schemeName: "Synth Shop", environment: "labs" });
    expect(file.problems).toEqual([]);
    const sections = okSections(file.sections);
    expect(sections).toHaveLength(LIBRARY.length);
    sections.forEach((section, index) => {
      const source = LIBRARY[index];
      expect(section.identifier).toBe(source.identifier);
      expect(section.title).toBe(source.title);
      expect(section.type).toBe(source.type);
      expect(section.insurerName).toBe(source.insurerId === 0 ? null : INSURER_NAMES.get(source.insurerId));
      expect(normaliseHtml(section.body)).toBe(normaliseHtml(source.body));
    });
  });

  it("keeps an ol with type or start, a span with style, and a div as the same HTML", () => {
    const sections = okSections(readEndorsementFile(written()).sections);
    expect(sections[2].body).toBe(LIBRARY[2].body);
    expect(sections[3].body).toBe(LIBRARY[3].body);
  });

  it("reads a file that a person wrote by hand", () => {
    const file = readEndorsementFile(
      "## A1: First\n- Type: conditions\n- Insurer: Synth Mutual\n\nSome **bold** text.\n\nA second paragraph.\n## A2: Second\n\n- Insurer: Any insurer\n- Type: Memorandum\n\n- one\n- two\n",
    );
    expect(file.sections).toEqual([
      { ok: true, line: 1, identifier: "A1", title: "First", type: "Conditions", insurerName: "Synth Mutual", body: "<p>Some <strong>bold</strong> text.</p><p>A second paragraph.</p>" },
      { ok: true, line: 8, identifier: "A2", title: "Second", type: "Memorandum", insurerName: null, body: "<ul><li>one</li><li>two</li></ul>" },
    ]);
  });

  const GOOD = "## OK1: Good one\n\n- Type: Memorandum\n- Insurer: Any insurer\n\nGood wording.\n\n";

  it.each([
    ["a heading with no identifier", "## : No identifier\n\n- Type: Memorandum\n- Insurer: Any insurer\n\nText\n\n", "identifier"],
    ["a heading with no colon", "## No identifier here\n\n- Type: Memorandum\n- Insurer: Any insurer\n\nText\n\n", "identifier"],
    ["a heading with no title", "## T1:\n\n- Type: Memorandum\n- Insurer: Any insurer\n\nText\n\n", "title"],
    ["a bad type", "## T2: Bad type\n\n- Type: Memo\n- Insurer: Any insurer\n\nText\n\n", "type"],
    ["no type", "## T3: No type\n\n- Insurer: Any insurer\n\nText\n\n", "type"],
    ["no insurer", "## T4: No insurer\n\n- Type: Memorandum\n\nText\n\n", "insurer"],
    ["an identifier over 25 characters", `## ${"X".repeat(26)}: Long identifier\n\n- Type: Memorandum\n- Insurer: Any insurer\n\nText\n\n`, "25"],
    ["a title over 4,000 characters", `## T5: ${"t".repeat(4001)}\n\n- Type: Memorandum\n- Insurer: Any insurer\n\nText\n\n`, "4000"],
    ["a field given twice", "## T6: Twice\n\n- Type: Memorandum\n- Type: Conditions\n- Insurer: Any insurer\n\nText\n\n", "Type"],
  ])("gives a failed section for %s, and reads the other sections", (_name, bad, reason) => {
    const file = readEndorsementFile(`# Endorsements\n\n${GOOD}${bad}${GOOD.replace("OK1", "OK2")}`);
    expect(okSections(file.sections).map((section) => section.identifier)).toEqual(["OK1", "OK2"]);
    const failed = failedSections(file.sections);
    expect(failed).toHaveLength(1);
    expect(failed[0].reason).toContain(reason);
    expect(file.sections.map((section) => section.ok)).toEqual([true, false, true]);
  });

  it("gives a failed section for a section with no heading, and reads the other sections", () => {
    const file = readEndorsementFile(`${GOOD}- Type: Memorandum\n- Insurer: Any insurer\n\nOrphan wording\n\n${GOOD.replace("OK1", "OK2")}`);
    expect(file.sections.map((section) => section.ok)).toEqual([true, false, true]);
    const [failed] = failedSections(file.sections);
    expect(failed.reason).toContain("heading");
    expect(okSections(file.sections)[0].body).toBe("Good wording.");
  });

  it("gives a failed section for text before the first heading that is not the header", () => {
    const file = readEndorsementFile(`# Endorsements\n\n- Format: ${ENDORSEMENT_FILE_FORMAT}\n\nStray wording\n\n${GOOD}`);
    expect(file.sections.map((section) => section.ok)).toEqual([false, true]);
    expect(failedSections(file.sections)[0].reason).toContain("heading");
  });

  it("reports a version that it does not read", () => {
    const file = readEndorsementFile(`# Endorsements\n\n- Format: ${ENDORSEMENT_FILE_FORMAT}\n- Version: 99\n\n${GOOD}`);
    expect(file.problems.length).toBe(1);
    expect(okSections(file.sections)).toHaveLength(1);
  });
});

describe("endorsementOf", () => {
  it("reads an item of the library list and a bundle record body", () => {
    const item = { endorsementLibId: 5, schemeId: SCHEME_ID, insurerId: INSURER_A, identifier: "X1", title: "T", type: "Conditions", body: "B", extra: 1 };
    expect(endorsementOf(item)).toEqual({ identifier: "X1", title: "T", type: "Conditions", insurerId: INSURER_A, body: "B" });
    expect(endorsementOf({ ...item, insurerId: "7" })).toBeUndefined();
    expect(endorsementOf(null)).toBeUndefined();
  });
});
