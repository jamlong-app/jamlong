// Installs the pinned WASI SDK, the C++ compiler that builds Luau for the browser.
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, relative } from "node:path";
import { must, root } from "./lib.mjs";
import { toolsDir, wasiSdkVersion as version, wasiSdkDir } from "./tools.mjs";

// From the release page: https://github.com/WebAssembly/wasi-sdk/releases/tag/wasi-sdk-34
const sha256 = {
  "arm64-linux":
    "f7e243dff54d60bcc576e94d6166b69f410f2500ae4a9ceef34315be10e77971",
  "arm64-macos":
    "9c59398106b417f8f14913380fdf0097a8cc0ff4af9eb3ce0065a859e88d49e9",
  "arm64-windows":
    "45e1c71f3e965621e7b98ebe1d37b0e4b1f77f3e8072113ffb4534e67b1a4b7c",
  "x86_64-linux":
    "b761e3a0721dbae9c09a0059e5fdb2bf917d1b4a8a7b430fb3b5aafb0984b2c4",
  "x86_64-macos":
    "87d27fa8adc68dee59bfbf2e22a6d34ef717c34d6bf1d8af2a56fc929d9ce0eb",
  "x86_64-windows":
    "cccb5c323a9b34f0349a9b09e8804a0a7632c68c3310f4b5f437ed57d7e71d8f",
};

export async function fetchWasiSdk() {
  const os = { linux: "linux", darwin: "macos", win32: "windows" }[
    process.platform
  ];
  const arch = { x64: "x86_64", arm64: "arm64" }[process.arch];
  const platform = `${arch}-${os}`;
  const expected = sha256[platform];
  if (!expected) throw new Error(`No WASI SDK build for ${platform}`);

  if (existsSync(wasiSdkDir)) {
    console.log(`Already installed: ${wasiSdkDir}`);
  } else {
    const name = `wasi-sdk-${version}.0-${platform}`;
    const url = `https://github.com/WebAssembly/wasi-sdk/releases/download/wasi-sdk-${version}/${name}.tar.gz`;
    console.log(`Downloading ${url}`);
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Download failed: ${response.status}`);
    const data = Buffer.from(await response.arrayBuffer());
    const actual = createHash("sha256").update(data).digest("hex");
    if (actual !== expected) throw new Error(`Checksum mismatch: ${actual}`);

    const temp = join(toolsDir, "wasi-sdk-download");
    rmSync(temp, { recursive: true, force: true });
    mkdirSync(temp, { recursive: true });
    writeFileSync(join(temp, "sdk.tar.gz"), data);
    // Relative paths, because GNU tar on Windows reads "C:" as a host name.
    const dir = relative(root, temp).replaceAll("\\", "/");
    await must("tar", ["-xzf", `${dir}/sdk.tar.gz`, "-C", dir]);
    renameSync(join(temp, name), wasiSdkDir);
    rmSync(temp, { recursive: true, force: true });
    console.log(`Installed: ${wasiSdkDir}`);
  }
}
