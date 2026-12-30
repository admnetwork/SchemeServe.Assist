import { ACT_STREAM_TYPE, actResultLine } from "../src/domain/act-stream";

// A reply of the act route that stays open, as the Worker sends it (slice 11 Task 38). The test sends each line, and then the
// envelope. The page reads it with its real transport.
export type OpenAct = { response: Response; send(line: string): void; end(body: unknown, status?: number): void };

export function openAct(...lines: string[]): OpenAct {
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const stream = new ReadableStream<Uint8Array>({ start: (given) => void (controller = given) });
  const send = (line: string) => controller.enqueue(new TextEncoder().encode(line));
  lines.forEach(send);
  return {
    response: new Response(stream, { headers: { "content-type": ACT_STREAM_TYPE } }),
    send,
    end(body, status = 200) {
      send(actResultLine({ status, body }));
    },
  };
}
