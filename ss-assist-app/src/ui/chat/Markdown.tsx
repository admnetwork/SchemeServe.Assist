import { memo, useRef } from "react";
import { cellsOf, growBlocks, plainText, readInline, type Block, type Blocks, type Inline, type ListBlock } from "./markdown-blocks";

// The Markdown of a chat reply (slice 13 Task 10). The text is from a model. It becomes React text and a fixed list of
// elements, and never HTML, an address, or an attribute. So a link, an image, and raw HTML show as plain text (spec, "The
// injection boundary", point 4).
// While the reply comes in, only the last block and the last row change. Each other one keeps its props, so memo keeps
// its element.

function inlineNodes(parts: readonly Inline[]): React.ReactNode[] {
  return parts.map((part, index) => {
    if (typeof part === "string") return plainText(part);
    if ("code" in part) return <code key={index}>{plainText(part.code)}</code>;
    return <strong key={index}>{inlineNodes(part.bold)}</strong>;
  });
}

const InlineText = memo(function InlineText({ text }: { text: string }) {
  return <>{inlineNodes(readInline(text))}</>;
});

const TableRow = memo(function TableRow({ line }: { line: string }) {
  return (
    <tr>
      {cellsOf(line).map((cell, index) => (
        <td key={index}>
          <InlineText text={cell} />
        </td>
      ))}
    </tr>
  );
});

function List({ list }: { list: ListBlock }) {
  const items = list.items.map(({ parts }, index) => (
    <li key={index}>{parts.map((part, at) => (typeof part === "string" ? <InlineText key={at} text={part} /> : <List key={at} list={part} />))}</li>
  ));
  return list.ordered ? <ol start={list.from}>{items}</ol> : <ul>{items}</ul>;
}

const BlockView = memo(function BlockView({ block }: { block: Block }) {
  switch (block.kind) {
    case "paragraph":
      return (
        <p>
          <InlineText text={block.text} />
        </p>
      );
    case "heading":
      return (
        <p>
          <strong>
            <InlineText text={block.text} />
          </strong>
        </p>
      );
    case "code":
      return (
        <pre>
          <code>{plainText(block.text)}</code>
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
                    <InlineText text={cell} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((line, index) => (
                <TableRow key={index} line={line} />
              ))}
            </tbody>
          </table>
        </div>
      );
    case "rule":
      return <hr />;
    case "list":
      return <List list={block} />;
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
