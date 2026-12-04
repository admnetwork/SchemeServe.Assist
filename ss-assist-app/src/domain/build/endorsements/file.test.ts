import { describe, expect, it } from "vitest";
import {
  ANY_INSURER,
  checkIdentifier,
  checkTitle,
  parseType,
  READ_TEXT,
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
      { ok: true, line: 1, identifier: "A1", title: "First", type: "Conditions", insurerName: "Synth Mutual", body: "<p>Some <strong>bold</strong> text.</p><p>A second paragraph.</p>", unusualHtml: [] },
      { ok: true, line: 8, identifier: "A2", title: "Second", type: "Memorandum", insurerName: null, body: "<ul><li>one</li><li>two</li></ul>", unusualHtml: [] },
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
    ["no wording", "## T7: No wording\n\n- Type: Memorandum\n- Insurer: Any insurer\n\n", "wording"],
    ["wording of only U+0085", "## T9: Next line\n\n- Type: Memorandum\n- Insurer: Any insurer\n\n\u0085\n\n", "wording"],
    ["wording of only spaces", "## T8: Spaces\n\n- Type: Memorandum\n- Insurer: Any insurer\n\n   \n\n", "wording"],
  ])("gives a failed section for %s, and reads the other sections", (_name, bad, reason) => {
    const file = readEndorsementFile(`# Endorsements\n\n${GOOD}${bad}${GOOD.replace("OK1", "OK2")}`);
    expect(okSections(file.sections).map((section) => section.identifier)).toEqual(["OK1", "OK2"]);
    const failed = failedSections(file.sections);
    expect(failed).toHaveLength(1);
    expect(failed[0].reason).toContain(reason);
    expect(file.sections.map((section) => section.ok)).toEqual([true, false, true]);
  });

  it("gives a failed section for a section with no heading, fails the section above it, and reads the other sections", () => {
    const file = readEndorsementFile(`${GOOD}- Type: Memorandum\n- Insurer: Any insurer\n\nOrphan wording\n\n${GOOD.replace("OK1", "OK2")}`);
    expect(file.sections.map((section) => section.ok)).toEqual([false, false, true]);
    const [above, headless] = failedSections(file.sections);
    expect(above).toMatchObject({ identifier: "OK1", reason: READ_TEXT.cut });
    expect(headless.reason).toBe(READ_TEXT.noHeading);
    expect(okSections(file.sections)[0].identifier).toBe("OK2");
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

describe("review findings", () => {
  function roundTrip(endorsements: Endorsement[]) {
    return readEndorsementFile(writeEndorsementFile(endorsements, INSURER_NAMES, {}).text).sections;
  }

  it("keeps list wording that looks like the fields in its section", () => {
    const body = "<p>Cover:</p><ul><li>Type: Property</li><li>Insurer: ABC Ltd</li></ul>";
    const sections = roundTrip([{ identifier: "A1", title: "Fields in wording", type: "Memorandum", insurerId: 0, body }, LIBRARY[0]]);
    expect(sections).toHaveLength(2);
    expect(sections[0]).toMatchObject({ ok: true, identifier: "A1", body });
    expect(sections[1]).toMatchObject({ ok: true, identifier: "LEI001A" });
  });

  it("fails the section above a section whose heading was deleted", () => {
    const file = readEndorsementFile(
      "## A: One\n\n- Type: Memorandum\n- Insurer: Any insurer\n\nWording of A\n\n- Type: Memorandum\n- Insurer: Any insurer\n\nWording of B\n",
    );
    expect(file.sections).toMatchObject([
      { ok: false, identifier: "A", reason: READ_TEXT.cut },
      { ok: false, reason: READ_TEXT.noHeading },
    ]);
  });

  it("starts a new section at a heading with a typo", () => {
    const file = readEndorsementFile(
      "# Endorsements\n\n## A: One\n\n- Type: Memorandum\n- Insurer: Any insurer\n\nWording of A\n\n##B: Two\n\n- Type: Memorandum\n- Insurer: Any insurer\n\nWording of B\n\n### C: Three\n\n- Type: Memorandum\n- Insurer: Any insurer\n\nWording of C\n",
    );
    expect(file.sections).toHaveLength(3);
    expect(file.sections[0]).toMatchObject({ ok: true, identifier: "A", body: "Wording of A" });
    expect(file.sections[1]).toMatchObject({ ok: false, line: 10, reason: READ_TEXT.badHeading });
    expect(file.sections[2]).toMatchObject({ ok: false, line: 17, reason: READ_TEXT.badHeading });
  });

  it("keeps a colon and a backslash in an identifier", () => {
    const sections = roundTrip([
      { identifier: "A:1", title: "T", type: "Conditions", insurerId: 0, body: "x" },
      { identifier: "B\\:2", title: "U: V", type: "Conditions", insurerId: 0, body: "y" },
    ]);
    expect(sections).toMatchObject([
      { ok: true, identifier: "A:1", title: "T" },
      { ok: true, identifier: "B\\:2", title: "U: V" },
    ]);
  });

  it.each([
    ["a script element", "A <script>alert(1)</script> B", "script"],
    ["an iframe", '<iframe src="https://example.invalid"></iframe>', "iframe"],
    ["an object", '<object data="x"></object>', "object"],
    ["an embed", '<embed src="x">', "embed"],
    ["a style element", "<style>p { color: red }</style>Text", "style"],
    ["an on* attribute", '<img src="x" onerror="alert(1)">', "onerror"],
    ["an on* attribute on a usual tag", '<span onclick="go()">Text</span>', "onclick"],
    ["a javascript: URL", '<a href="javascript:alert(1)">Link</a>', "javascript:"],
    ["a javascript: URL with character references", '<a href="jav&#x61;script&#58;alert(1)">Link</a>', "javascript:"],
    ["a script in a comment", "<!--><script>alert(1)</script>-->", "script"],
    ["an attribute right after a closing quote", '<img src="x"onerror=alert(1)>', "onerror"],
    ["a quoted > before an attribute", '<img title="a>b" onerror=alert(1)>', "onerror"],
    ["a single-quoted > before an attribute", "<img title='a>b' onerror=alert(1)>", "onerror"],
    ["a tag with no closing >", "Text <img src=x onerror=alert(1) ", "no closing >"],
    ["an end tag with no closing >", "Text </span", "no closing >"],
    ["a comment with no end", "Text <!-- open", "no closing >"],
    ["a meta element", '<meta http-equiv="refresh" content="0">', "meta"],
    ["a base element", '<base href="https://example.invalid/">', "base"],
    ["a link element", '<link rel="stylesheet" href="x.css">', "link"],
    ["a form element", "<form><input></form>", "form"],
    ["an svg element", "<svg><a>x</a></svg>", "svg"],
    ["a math element", "<math><mi>x</mi></math>", "math"],
    ["a data: URL", '<a href="data:text/html,x">Link</a>', "data:"],
    ["a vbscript: URL", '<img src="vbscript:x">', "vbscript:"],
    ["a data: URL with character references", '<a href="d&#97;ta&colon;text/html,x">Link</a>', "data:"],
    ["a frame", '<frame src="x">', "frame"],
    ["a frameset", "<frameset></frameset>", "frameset"],
    ["a portal", '<portal src="x"></portal>', "portal"],
    ["an applet", "<applet></applet>", "applet"],
    ["a plaintext element", "<plaintext>x", "plaintext"],
    ["a srcset with a bad scheme", '<img srcset="data:image/png,x 1x">', "data:"],
    ["a ping with a bad scheme", '<a href="/x" ping="vbscript:x">Link</a>', "vbscript:"],
  ])("fails a section whose wording holds %s", (_name, body, found) => {
    const [section] = roundTrip([{ identifier: "X1", title: "T", type: "Memorandum", insurerId: 0, body }]);
    expect(section.ok).toBe(false);
    if (!section.ok) expect(section.reason).toContain(found);
  });

  it.each([
    ["a reference above U+10FFFF", '<a href="&#99999999;">x</a>'],
    ["the reference 0x110000", '<a href="&#1114112;">x</a>'],
    ["a hex reference above U+10FFFF", '<a href="&#x110000;">x</a>'],
    ["a surrogate", '<a href="&#xD800;">x</a>'],
    ["the reference 0", '<span style="&#0;">x</span>'],
  ])("reads a section with %s, and the other sections", (_name, body) => {
    const sections = roundTrip([LIBRARY[0], { identifier: "X1", title: "T", type: "Memorandum", insurerId: 0, body }, LIBRARY[1]]);
    expect(sections).toHaveLength(3);
    expect(sections[0]).toMatchObject({ ok: true, identifier: "LEI001A" });
    expect(sections[1]).toMatchObject({ ok: true, identifier: "X1", body });
    expect(sections[2]).toMatchObject({ ok: true, identifier: "SUB002M" });
  });

  it("warns of url( and position:fixed in a style", () => {
    const body = '<span style="background: URL (x)">a</span><div style="Position : Fixed">b</div>';
    const [section] = roundTrip([{ identifier: "X1", title: "T", type: "Memorandum", insurerId: 0, body }]);
    expect(section).toMatchObject({ ok: true });
    if (section.ok) expect(section.unusualHtml).toEqual(["url( in a style", "position:fixed in a style"]);
  });

  it("keeps http, https, mailto, and relative URLs, and the dir attribute", () => {
    const body = '<a href="https://example.invalid">a</a><a href="http://example.invalid">b</a><a href="mailto:x@example.invalid">c</a><a href="/path">d</a><span dir="rtl" data-x="1">e</span>';
    const [section] = roundTrip([{ identifier: "X1", title: "T", type: "Memorandum", insurerId: 0, body }]);
    expect(section).toMatchObject({ ok: true });
    if (section.ok) expect(section.unusualHtml).toEqual(["the tag a", "the attribute href", "the attribute data-x"]);
  });

  it("names the tags and attributes that the real bodies do not use", () => {
    const [section] = roundTrip([{ identifier: "X1", title: "T", type: "Memorandum", insurerId: 0, body: '<table class="t"><tr><td>a</td></tr></table><span style="x">b</span>' }]);
    expect(section).toMatchObject({ ok: true });
    if (section.ok) expect(section.unusualHtml).toEqual(["the tag table", "the attribute class", "the tag tr", "the tag td"]);
    const [usual] = roundTrip([LIBRARY[2]]);
    if (usual.ok) expect(usual.unusualHtml).toEqual([]);
  });

  it("exports the checks for the load review", () => {
    expect(checkIdentifier("LEI001A")).toBeUndefined();
    expect(checkIdentifier("X".repeat(26))).toContain("25");
    expect(checkIdentifier(" ")).toBe(READ_TEXT.noIdentifier);
    expect(checkTitle("Title")).toBeUndefined();
    expect(checkTitle("t".repeat(4001))).toContain("4000");
    expect(checkTitle("")).toBe(READ_TEXT.noTitle);
    expect(checkTitle("\u0085")).toBe(READ_TEXT.noTitle);
    expect(checkIdentifier("\u0085")).toBe(READ_TEXT.noIdentifier);
    expect(parseType("memorandum")).toBe("Memorandum");
    expect(parseType("Memo")).toBeUndefined();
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
