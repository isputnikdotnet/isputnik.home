import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FileUpload } from "../src/shared/FileUpload";

// A batch too big for one request through a proxy (a Cloudflare tunnel stops at
// 100 MB) goes in pieces: each file opened, sent as PUTs, then the batch filed by
// its ids. Driven here against a fake XMLHttpRequest that plays the server.

const MB = 1024 * 1024;

interface Sent {
  method: string;
  url: string;
  body: unknown;
}

type Answer = { status: number; body?: unknown } | "network";

let sent: Sent[] = [];
let answers: Answer[] = [];

class FakeXhr {
  status = 0;
  responseText = "";
  upload: { onprogress: ((event: ProgressEvent) => void) | null } = { onprogress: null };
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onabort: (() => void) | null = null;
  withCredentials = false;
  private method = "";
  private url = "";
  open(method: string, url: string) {
    this.method = method;
    this.url = url;
  }
  setRequestHeader() {}
  abort() {
    this.onabort?.();
  }
  send(body: unknown) {
    sent.push({ method: this.method, url: this.url, body });
    const answer = answers.shift();
    queueMicrotask(() => {
      if (!answer || answer === "network") return this.onerror?.();
      this.status = answer.status;
      this.responseText = JSON.stringify(answer.body ?? {});
      this.onload?.();
    });
  }
}

/** A file that says it is `size` bytes; its pieces are whatever slice gives. */
function bigFile(name: string, size: number): File {
  const file = new File(["x"], name, { type: "video/quicktime" });
  Object.defineProperty(file, "size", { value: size });
  return file;
}

beforeEach(() => {
  sent = [];
  answers = [];
  vi.stubGlobal("XMLHttpRequest", FakeXhr);
});
afterEach(() => vi.unstubAllGlobals());

function renderUpload(onUploaded: (response: unknown) => void) {
  const { container } = render(
    <FileUpload
      endpoint="/api/up"
      piecesEndpoint="/api/up/pieces"
      accept={["mov", "jpg"]}
      multiple
      onUploaded={onUploaded}
    />
  );
  return container.querySelector("input[type=file]") as HTMLInputElement;
}

describe("a batch too big for one request", () => {
  it("goes in pieces, retries a dropped piece, skips one the server holds, then files the batch", async () => {
    const size = 70 * MB;
    answers = [
      { status: 201, body: { id: "p1", pieceBytes: 32 * MB } },
      "network", // the first piece is lost on the way…
      { status: 200, body: { received: 32 * MB } }, // …and taken when sent again
      { status: 409, body: { received: 64 * MB } }, // the server already holds the second
      { status: 200, body: { received: size } },
      { status: 201, body: { uploaded: 1 } }
    ];
    const uploaded = vi.fn();
    await userEvent.upload(renderUpload(uploaded), bigFile("IMG_9935.MOV", size));

    await waitFor(() => expect(uploaded).toHaveBeenCalledWith({ uploaded: 1 }), { timeout: 4000 });
    expect(sent.map(({ method, url }) => `${method} ${url}`)).toEqual([
      "POST /api/up/pieces",
      "PUT /api/up/pieces/p1?offset=0",
      "PUT /api/up/pieces/p1?offset=0",
      `PUT /api/up/pieces/p1?offset=${32 * MB}`,
      `PUT /api/up/pieces/p1?offset=${64 * MB}`,
      "POST /api/up"
    ]);
    expect(JSON.parse(sent[0].body as string)).toEqual({ name: "IMG_9935.MOV", size });
    expect(JSON.parse(sent[5].body as string)).toEqual({ pieces: ["p1"] });
  });

  it("shows the server's refusal and files nothing", async () => {
    answers = [{ status: 413, body: { error: '"big.mov" is larger than the 1 MB limit.' } }];
    const uploaded = vi.fn();
    const input = renderUpload(uploaded);
    await userEvent.upload(input, bigFile("big.mov", 80 * MB));

    expect(await screen.findByText('"big.mov" is larger than the 1 MB limit.')).toBeInTheDocument();
    expect(uploaded).not.toHaveBeenCalled();
    expect(sent).toHaveLength(1);
  });
});

describe("a small batch", () => {
  it("is still one multipart request", async () => {
    answers = [{ status: 201, body: { uploaded: 2 } }];
    const uploaded = vi.fn();
    await userEvent.upload(renderUpload(uploaded), [bigFile("a.jpg", 3 * MB), bigFile("b.jpg", 4 * MB)]);

    await waitFor(() => expect(uploaded).toHaveBeenCalledWith({ uploaded: 2 }));
    expect(sent).toHaveLength(1);
    expect(sent[0].method).toBe("POST");
    expect(sent[0].url).toBe("/api/up");
    expect(sent[0].body).toBeInstanceOf(FormData);
  });
});
