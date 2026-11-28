import JSZip from "jszip";
import type { Program } from "./program";
import { deserializeProgram, serializeProgram } from "./programJson";

export interface ImportedProgramArchive {
  program: Program;
  assets: Map<string, Blob>;
}

function getAssetMimeType(fileName: string): string {
  switch (fileName.split(".").at(-1)?.toLowerCase()) {
    case "mp3":
      return "audio/mpeg";
    case "m4a":
      return "audio/mp4";
    case "aac":
      return "audio/aac";
    case "wav":
      return "audio/wav";
    case "ogg":
      return "audio/ogg";
    case "webm":
      return "audio/webm";
    case "lrc":
      return "text/plain";
    default:
      return "application/octet-stream";
  }
}

export async function readProgramArchive(
  file: Blob,
): Promise<ImportedProgramArchive> {
  const zip = await JSZip.loadAsync(file);
  const programEntry = zip.file("program.json");
  if (!programEntry || programEntry.dir) {
    throw new Error('ZIP archive must contain a root "program.json" file.');
  }

  const program = deserializeProgram(await programEntry.async("string"));
  const assets = new Map<string, Blob>();
  const assetNames = new Set(
    program.musicSegments.flatMap((segment) =>
      [segment.audioFile, segment.karaokeFile].filter(
        (name): name is string => name !== undefined,
      ),
    ),
  );

  for (const assetName of assetNames) {
    const entry = zip.file(`assets/${assetName}`);
    if (entry && !entry.dir) {
      assets.set(
        assetName,
        new Blob([await entry.async("arraybuffer")], {
          type: getAssetMimeType(assetName),
        }),
      );
    }
  }

  return { program, assets };
}

export async function createProgramArchive(
  program: Program,
  readAsset: (fileName: string) => Promise<Blob>,
): Promise<Blob> {
  const zip = new JSZip();
  zip.file("program.json", serializeProgram(program));

  const assetNames = new Set(
    program.musicSegments.flatMap((segment) =>
      [segment.audioFile, segment.karaokeFile].filter(
        (name): name is string => name !== undefined,
      ),
    ),
  );
  for (const assetName of assetNames) {
    const asset = await readAsset(assetName);
    zip.file(`assets/${assetName}`, asset);
  }

  return zip.generateAsync({ type: "blob", mimeType: "application/zip" });
}
