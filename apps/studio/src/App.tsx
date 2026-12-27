import { useEffect, useState } from "react";
import type { EngineReply } from "./engine.worker";

export function App() {
  const [status, setStatus] = useState("Loading the engine…");

  useEffect(() => {
    const worker = new Worker(new URL("./engine.worker.ts", import.meta.url), {
      type: "module",
    });
    worker.onmessage = ({ data }: MessageEvent<EngineReply>) =>
      setStatus(
        data.ok
          ? `Engine ready (self-check ${data.hash})`
          : `The engine failed to load: ${data.error}`,
      );
    worker.onerror = (event) =>
      setStatus(`The engine failed to load: ${event.message}`);
    return () => worker.terminate();
  }, []);

  return (
    <main>
      <h1>Jamlong</h1>
      <p role="status">{status}</p>
    </main>
  );
}
