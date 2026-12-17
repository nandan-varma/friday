import { DurableObject } from "cloudflare:workers";

// How long a finished stream keeps its replay buffer before the alarm clears it.
const DONE_RETENTION_MS = 60_000;

interface StreamState {
  streamId: string;
  chunks: string[];
  done: boolean;
  finishedAt: number | null;
  subscribers: Set<ReadableStreamDefaultController<Uint8Array>>;
}

const encoder = new TextEncoder();

/**
 * One Durable Object per chat id. Owns the in-flight SSE stream buffer so a
 * reconnecting client can replay from the start and then follow live chunks.
 */
export class ChatStream extends DurableObject {
  private streams = new Map<string, StreamState>();

  private ensureStream(streamId: string): StreamState {
    let state = this.streams.get(streamId);
    if (!state) {
      state = {
        streamId,
        chunks: [],
        done: false,
        finishedAt: null,
        subscribers: new Set(),
      };
      this.streams.set(streamId, state);
    }
    return state;
  }

  private appendChunk(state: StreamState, chunk: string): void {
    if (!chunk) return;
    state.chunks.push(chunk);
    const bytes = encoder.encode(chunk);
    for (const subscriber of state.subscribers) {
      try {
        subscriber.enqueue(bytes);
      } catch {
        state.subscribers.delete(subscriber);
      }
    }
  }

  private finishStream(state: StreamState): void {
    if (state.done) return;
    state.done = true;
    state.finishedAt = Date.now();
    for (const subscriber of state.subscribers) {
      try {
        subscriber.close();
      } catch {
        // Already closed by the consumer.
      }
    }
    state.subscribers.clear();
    this.ctx.storage.setAlarm(state.finishedAt + DONE_RETENTION_MS);
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const streamId = url.searchParams.get("streamId");
    if (!streamId) {
      return new Response("Missing streamId", { status: 400 });
    }

    if (url.pathname === "/ingest") {
      return this.handleIngest(streamId, request);
    }
    if (url.pathname === "/subscribe") {
      return this.handleSubscribe(streamId);
    }
    return new Response("Not found", { status: 404 });
  }

  private async handleIngest(
    streamId: string,
    request: Request,
  ): Promise<Response> {
    if (!request.body) {
      return new Response("Missing stream body", { status: 400 });
    }

    const state = this.ensureStream(streamId);
    const reader = request.body.getReader();
    const decoder = new TextDecoder();

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value || value.byteLength === 0) continue;
        this.appendChunk(state, decoder.decode(value, { stream: true }));
      }
      this.appendChunk(state, decoder.decode());
      this.finishStream(state);
      return new Response(null, { status: 204 });
    } catch (error) {
      this.finishStream(state);
      return new Response(
        `Ingest failed: ${error instanceof Error ? error.message : String(error)}`,
        { status: 500 },
      );
    }
  }

  private handleSubscribe(streamId: string): Response {
    const state = this.streams.get(streamId);
    if (!state) {
      return new Response(null, { status: 204 });
    }

    let controllerRef: ReadableStreamDefaultController<Uint8Array> | undefined;

    const body = new ReadableStream<Uint8Array>({
      start: (controller) => {
        controllerRef = controller;
        for (const chunk of state.chunks) {
          controller.enqueue(encoder.encode(chunk));
        }
        if (state.done) {
          controller.close();
          return;
        }
        state.subscribers.add(controller);
      },
      cancel: () => {
        if (controllerRef) {
          state.subscribers.delete(controllerRef);
        }
      },
    });

    return new Response(body, {
      headers: { "content-type": "text/event-stream; charset=utf-8" },
    });
  }

  async alarm(): Promise<void> {
    const now = Date.now();
    for (const [streamId, state] of this.streams) {
      if (state.done && state.finishedAt !== null) {
        this.streams.delete(streamId);
      }
    }
    if (this.streams.size > 0) {
      const hasActive = [...this.streams.values()].some((s) => !s.done);
      if (hasActive) {
        this.ctx.storage.setAlarm(now + DONE_RETENTION_MS);
      }
    }
  }
}
