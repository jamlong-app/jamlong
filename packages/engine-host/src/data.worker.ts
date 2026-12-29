// Opens databases and files, and copies tables out of them.
import initSqlJs from "sql.js";
import wasm from "sql.js/dist/sql-wasm-browser.wasm?url";
import { DataError, type DataProblem, OpenData } from "./data";
import type { FromData, ToData } from "./data-reader";

const reply = (message: FromData) => self.postMessage(message);
const engine = initSqlJs({ locateFile: () => wasm });
const open = new Map<string, OpenData>();
/** More would not fit in the memory of a browser together with its copies. */
const MOST_BYTES = 512 * 1024 * 1024;

self.onmessage = async ({ data }: MessageEvent<ToData>) => {
  const { id } = data;
  try {
    if (data.do === "open") {
      const large = data.files.find((it) => it.size > MOST_BYTES);
      if (large) throw new DataError({ is: "tooLarge", file: large.name });
      const files = await Promise.all(
        data.files.map(async (it) => ({
          name: it.name,
          bytes: new Uint8Array(await it.arrayBuffer()),
        })),
      );
      const made = new OpenData(await engine, data.system, files);
      open.get(data.key)?.close();
      open.set(data.key, made);
      reply({ id, gives: made.outside });
    } else if (data.do === "copy") {
      const found = open.get(data.key);
      if (!found) throw new DataError({ is: "closed" });
      reply({ id, gives: found.copy(data.table, data.where) });
    } else {
      open.get(data.key)?.close();
      open.delete(data.key);
      reply({ id, gives: null });
    }
  } catch (error) {
    reply({ id, problem: problemOf(error) });
  }
};

function problemOf(error: unknown): DataProblem {
  if (error instanceof DataError) return error.problem;
  // The browser gives a file only as it was when somebody chose it.
  if (error instanceof DOMException) return { is: "gone" };
  return { is: "failed", says: String(error) };
}
