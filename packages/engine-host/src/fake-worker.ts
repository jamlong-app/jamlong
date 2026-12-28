/** Stands in for a worker in tests. */
export class FakeWorker<To, From> {
  onmessage: ((event: { data: From }) => void) | null = null;
  onerror: ((event: { message: string }) => void) | null = null;
  onmessageerror: (() => void) | null = null;
  readonly got: To[] = [];
  isOpen = true;

  postMessage(message: To) {
    this.got.push(message);
  }

  terminate() {
    this.isOpen = false;
  }

  say(data: From) {
    this.onmessage?.({ data });
  }
}

/** Opens workers, and keeps all of them. */
export function fakes<To, From>() {
  const all: FakeWorker<To, From>[] = [];
  const open = () => {
    const worker = new FakeWorker<To, From>();
    all.push(worker);
    return worker as unknown as Worker;
  };
  return { all, open };
}
