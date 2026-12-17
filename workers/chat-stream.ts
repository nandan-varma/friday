import { DurableObject } from "cloudflare:workers";

export class ChatStream extends DurableObject {
  async fetch(): Promise<Response> {
    return new Response("chat-stream-ok");
  }
}
