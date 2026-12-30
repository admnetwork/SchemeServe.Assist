import { memo, useMemo, useRef } from "react";
import { readFileInline } from "../parts/markdown-inline";
import { cellsOf, growBlocks, plainText, readBlocks, readInline, type Block, type Blocks, type Inline, type ListBlock } from "./markdown-blocks";

// The Markdown of a chat reply (slice 13 Task 10). The text is from a model. It becomes React text and a fixed list of
// elements, and never HTML, an address, or an attribute. So a link, an image, and raw HTML show as plain text (spec, "The
// injection boundary", point 4).
// While the reply comes in, only the last block and the last row change. Each other one keeps its props, so memo keeps
// its element.
// MarkdownFile shows a file with the same elements (slice 19 Task 25). It also has real headings, quotes, italic text, and
// the marks of markdown-inline.ts. isFile is true there. A change for a file must not change a chat reply.

// The text of a chat reply can have the private characters of literalText. The text of a file stays as it is.
function inlineNodes(parts: readonly Inline[], isFile: boolean): React.ReactNode[] {
  const words = (text: string) => (isFile ? text : plainText(text));
  return parts.map((part, index) => {
    if (typeof part === "string") return words(part);
    if ("code" in part) return <code key={index}>{words(part.code)}</code>;
    if ("italic" in part) return <em key={index}>{inlineNodes(part.italic, isFile)}</em>;
    return <strong key={index}>{inlineNodes(part.bold, isFile)}</strong>;
  });
}

const InlineText = memo(function InlineText({ text, isFile = false }: { text: string; isFile?: boolean }) {
  return <>{inlineNodes(isFile ? readFileInline(text) : readInline(text), isFile)}</>;
});

// A cell of a Markdown table has no other sign for a new line, and the specification for the build uses it. It gives a line
// end, and no element.
const CELL_BREAK = /<br\s*\/?>/gi;

const TableRow = memo(function TableRow({ line, isFile }: { line: string; isFile?: boolean }) {
  return (
    <tr>
      {cellsOf(line).map((cell, index) => (
        <td key={index}>
          <InlineText text={isFile ? cell.replace(CELL_BREAK, "\n") : cell} isFile={isFile} />
        </td>
      ))}
    </tr>
  );
});

function List({ list, isFile }: { list: ListBlock; isFile?: boolean }) {
  const items = list.items.map(({ parts }, index) => (
    <li key={index}>{parts.map((part, at) => (typeof part === "string" ? <InlineText key={at} text={part} isFile={isFile} /> : <List key={at} list={part} isFile={isFile} />))}</li>
  ));
  return list.ordered ? <ol start={list.from}>{items}</ol> : <ul>{items}</ul>;
}

const BlockView = memo(function BlockView({ block, isFile = false }: { block: Block; isFile?: boolean }) {
  switch (block.kind) {
    case "paragraph":
      return (
        <p>
          <InlineText text={block.text} isFile={isFile} />
        </p>
      );
    case "heading": {
      if (isFile) {
        const Heading = `h${block.level}` as "h1";
        return (
          <Heading>
            <InlineText text={block.text} isFile />
          </Heading>
        );
      }
      return (
        <p>
          <strong>
            <InlineText text={block.text} isFile={isFile} />
          </strong>
        </p>
      );
    }
    case "code":
      return (
        <pre>
          <code>{isFile ? block.text : plainText(block.text)}</code>
        </pre>
      );
    case "table":
      return (
        <div className="chat-markdown__table">
          <table>
            <thead>
              <tr>
                {block.head.map((cell, index) => (
                  <th key={index}>
                    <InlineText text={cell} isFile={isFile} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((line, index) => (
                <TableRow key={index} line={line} isFile={isFile} />
              ))}
            </tbody>
          </table>
        </div>
      );
    case "quote":
      return (
        <blockquote>
          {block.blocks.map((inner, index) => (
            <BlockView key={index} block={inner} isFile={isFile} />
          ))}
        </blockquote>
      );
    case "rule":
      return <hr />;
    case "list":
      return <List list={block} isFile={isFile} />;
  }
});

// open is true while more text can come.
export function Markdown({ text, open }: { text: string; open: boolean }) {
  // The blocks of the last render. A block depends on the text only, so a render that React drops does no harm.
  const last = useRef<Blocks | undefined>(undefined);
  last.current = growBlocks(last.current, text, open);
  return (
    <div className="chat-markdown">
      {last.current.blocks.map((block, index) => (
        <BlockView key={index} block={block} />
      ))}
    </div>
  );
}

// The formatted text of a file. It never makes HTML, a link, or an image, as the chat does not.
export function MarkdownFile({ text }: { text: string }) {
  const blocks = useMemo(() => readBlocks(text, false, true), [text]);
  return (
    <div className="file-markdown">
      {blocks.map((block, index) => (
        <BlockView key={index} block={block} isFile />
      ))}
    </div>
  );
}
