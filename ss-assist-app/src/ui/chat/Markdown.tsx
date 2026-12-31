import { memo, useRef } from "react";
import { readFileInline } from "../parts/markdown-inline";
import { cellsOf, columnsOf, growBlocks, plainText, readInline, type Block, type Blocks, type Inline, type ListBlock } from "./markdown-blocks";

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

const InlineText = memo(function InlineText({ text, isFile = false, isCell }: { text: string; isFile?: boolean; isCell?: boolean }) {
  return <>{inlineNodes(isFile ? readFileInline(text, isCell) : readInline(text), isFile)}</>;
});

// columns is the most cells of the row. Only a table of a file has it.
const TableRow = memo(function TableRow({ line, isFile, columns }: { line: string; isFile?: boolean; columns?: number }) {
  return (
    <tr>
      {cellsOf(line).slice(0, columns).map((cell, index) => (
        <td key={index}>
          <InlineText text={cell} isFile={isFile} isCell />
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
    case "table": {
      const columns = isFile ? columnsOf(block.head) : undefined;
      return (
        <div className="chat-markdown__table">
          <table>
            <thead>
              <tr>
                {block.head.slice(0, columns).map((cell, index) => (
                  <th key={index}>
                    <InlineText text={cell} isFile={isFile} isCell />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((line, index) => (
                <TableRow key={index} line={line} isFile={isFile} columns={columns} />
              ))}
            </tbody>
          </table>
        </div>
      );
    }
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

// The formatted text of a file, from readBlocks. It never makes HTML, a link, or an image, as the chat does not.
export function MarkdownFile({ blocks }: { blocks: readonly Block[] }) {
  return (
    <div className="file-markdown">
      {blocks.map((block, index) => (
        <BlockView key={index} block={block} isFile />
      ))}
    </div>
  );
}
