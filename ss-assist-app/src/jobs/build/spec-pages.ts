import { useCallback, useEffect, useRef, useState } from "react";
import type { FetchLike } from "../../client/auth";
import type { VisionPage } from "../../domain/ingest/page-vision";
import { unreadBlock, type UnreadPage } from "../../domain/ingest/pdf-layout";
import { characterCount, type Submission } from "../../domain/ingest/submission";
import { PAGE_LINES } from "../../domain/build/spec-quote";
import { openPageImages } from "../submission/page-render";
import { readUnreadPages, type PageRead, type VisionResult } from "../submission/page-vision-run";
import type { SpecReadResult } from "./spec-read";

// The pages of a PDF specification that code could not read, such as a scanned page (slice 11 Task 35, Part D). The reader of slice 5 reads
// them, with its checks (page-vision-run.ts). The images go to the model only after the person starts the step. A page with no text
// stays in unread, so the person always sees its number. The file, the images, and the text stay in memory only.

// pictures has the place in the text of each page that the model read from a picture.
export type PagesToRead = { file: File; text: string; unread: UnreadPage[]; pictures: VisionPage[] };

// The model read the page and gave no letter and no number.
export const NO_PAGE_TEXT = "no-page-text";

const hasLetters = (text: string) => /[\p{L}\p{N}]/u.test(text.replace(PAGE_LINES, ""));

// Undefined when no page needs a picture.
export function pagesToRead(file: File, read: SpecReadResult): PagesToRead | undefined {
  const unread = read.unread ?? [];
  if (unread.length === 0) return undefined;
  return { file, text: read.ok ? read.text : unread.map(unreadBlock).join("\n\n"), unread, pictures: [] };
}

// If the build has text without the pages not read.
export function hasOtherText({ text, unread }: PagesToRead): boolean {
  return hasLetters(unread.reduce((rest, page) => rest.replace(unreadBlock(page), ""), text));
}

export function submissionOf({ file, text, unread }: PagesToRead): Submission {
  return { name: file.name, kind: "pdf", text, characters: characterCount(text), original: file, unreadPages: unread };
}

const ROW = /^\s*\|.*(?<!\\)\|\s*$/;
const DIVIDER = /^[\s|:-]+$/;
const cellCount = (line: string) => line.trim().split(/(?<!\\)\|/).length - 2;

// The page reader writes a table as rows with "|" and no line under the header, and code needs that line to know a table (partsOf in
// spec-checklist.ts). Two or more rows with the same number of cells, one after the other, are a table.
export function withDividers(lines: readonly string[]): string[] {
  const isRow = (line: string | undefined): line is string => line !== undefined && ROW.test(line) && cellCount(line) > 1;
  return lines.flatMap((line, index) => {
    const [before, next] = [lines[index - 1], lines[index + 1]];
    const isFirst = isRow(line) && !isRow(before) && isRow(next) && cellCount(next) === cellCount(line) && !DIVIDER.test(next) && !DIVIDER.test(line);
    return isFirst ? [line, `|${" --- |".repeat(cellCount(line))}`] : [line];
  });
}

// The pages after a read. Each new page gets the line "Page N" of a PDF transcript in the place of the header of slice 5, because the build
// knows that line, and the header is not a statement of the specification.
export function joinPages(before: PagesToRead, { submission, reads }: VisionResult): { pages: PagesToRead; reads: PageRead[] } {
  const added: { page: VisionPage; growth: number }[] = [];
  const empty = new Set<number>();
  let text = "";
  let from = 0;
  for (const picture of [...(submission.visionPages ?? [])].sort((a, b) => a.start - b.start)) {
    const [, ...lines] = submission.text.slice(picture.start, picture.end).split("\n");
    const old = unreadBlock(before.unread.find(({ page }) => page === picture.page)!);
    const isEmpty = !hasLetters(lines.join("\n"));
    const block = isEmpty ? old : [`Page ${picture.page}`, ...withDividers(lines)].join("\n");
    text += submission.text.slice(from, picture.start);
    if (isEmpty) empty.add(picture.page);
    else added.push({ page: { ...picture, start: text.length, end: text.length + block.length }, growth: block.length - old.length });
    text += block;
    from = picture.end;
  }
  text += submission.text.slice(from);
  // The pages are in order in the text, so each new page before an older picture moves it.
  const moved = before.pictures.map((picture) => {
    const by = added.reduce((sum, { page, growth }) => (page.page < picture.page ? sum + growth : sum), 0);
    return { ...picture, start: picture.start + by, end: picture.end + by };
  });
  const pictures = [...moved, ...added.map(({ page }) => page)].sort((a, b) => a.start - b.start);
  const isRead = new Set(pictures.map(({ page }) => page));
  return {
    pages: { ...before, text, unread: before.unread.filter(({ page }) => !isRead.has(page)), pictures },
    reads: reads.map(({ unchecked, ...read }) => (empty.has(read.page) ? { ...read, status: "not-read", failure: NO_PAGE_TEXT } : { ...read, ...(unchecked === undefined ? {} : { unchecked }) })),
  };
}

// reads has the progress of the last read of the pages. It is absent before the first one.
export type SpecPagesState = { pages: PagesToRead; reads?: PageRead[]; busy: boolean };

type Open = { pages: PagesToRead; send: FetchLike; onDone: (pages: PagesToRead) => void; onClosed: () => void };

// One file at a time. onDone gets the pages when each one has text, or when the person goes on without the others. onClosed runs when the
// person or a new file ends the step before that.
export function useSpecPages(onSessionEnded: () => void) {
  const [state, setState] = useState<SpecPagesState>();
  const current = useRef<Open | undefined>(undefined);
  const stop = useRef<AbortController | undefined>(undefined);
  const skip = useRef<AbortController | undefined>(undefined);

  const end = useCallback(() => {
    const open = current.current;
    current.current = undefined;
    stop.current?.abort();
    setState(undefined);
    return open;
  }, []);
  const close = useCallback(() => end()?.onClosed(), [end]);
  useEffect(() => close, [close]);

  const open = useCallback((next: Open) => {
    current.current = next;
    setState({ pages: next.pages, busy: false });
  }, []);

  const goOn = useCallback(() => {
    const done = end();
    done?.onDone(done.pages);
  }, [end]);

  const read = useCallback(async () => {
    const own = current.current;
    if (own === undefined) return;
    const isOwn = () => current.current === own;
    const [stopped, skipped] = [new AbortController(), new AbortController()];
    [stop.current, skip.current] = [stopped, skipped];
    const before = own.pages;
    setState({ pages: before, busy: true });
    const result = await readUnreadPages({
      send: own.send,
      submission: submissionOf(before),
      document: "specification",
      open: (file) => openPageImages(file),
      signal: stopped.signal,
      skip: skipped.signal,
      current: isOwn,
      onProgress: (reads) => setState({ pages: before, reads, busy: true }),
      onSessionEnded,
    }).catch((): VisionResult => ({ submission: submissionOf(before), reads: before.unread.map(({ page, detail }) => ({ page, detail, status: "not-read", failure: "failed" })) }));
    if (result === null || !isOwn()) return;
    const { pages, reads } = joinPages(before, result);
    own.pages = pages;
    if (pages.unread.length === 0 || (skipped.signal.aborted && hasOtherText(pages))) return goOn();
    setState({ pages, reads, busy: false });
  }, [goOn, onSessionEnded]);

  return { state, open, close, read, skip: useCallback(() => skip.current?.abort(), []), goOn };
}
