import {
  readFileSync,
  writeFileSync,
  mkdirSync,
} from "node:fs";

import { dirname } from "node:path";

import {
  importOsm,
} from "../src/infrastructure/osm/importer.js";

import type {
  OsmDataset,
  OsmImportConfig,
} from "../src/infrastructure/osm/types.js";

const [
  inputPath,
  configPath,
  outputPath,
] = process.argv.slice(2);

if (
  !inputPath ||
  !configPath ||
  !outputPath
) {
  console.error(
    "Usage: import-osm <input.json> <config.json> <output.json>",
  );

  process.exit(1);
}

const diagnosticsPath =
  `${outputPath}.diagnostics.json`;

try {
  const dataset = JSON.parse(
    readFileSync(inputPath, "utf-8"),
  ) as OsmDataset;

  const config = JSON.parse(
    readFileSync(configPath, "utf-8"),
  ) as OsmImportConfig;

  const result = importOsm(
    dataset,
    config,
  );

  mkdirSync(dirname(outputPath), {
    recursive: true,
  });

  writeFileSync(
    diagnosticsPath,

    JSON.stringify(
      result.diagnostics,
      null,
      2,
    ),
  );

  for (const diagnostic of result.diagnostics) {
    const line = diagnostic.lineId
      ? ` [${diagnostic.lineId}]`
      : "";

    console.log(
      `[${diagnostic.level.toUpperCase()}]` +
      `${line} ` +
      `${diagnostic.code}: ` +
      diagnostic.message,
    );
  }

  const hasErrors = result.diagnostics.some(
    (diagnostic) =>
      diagnostic.level === "error",
  );

  /**
   * エラーが存在する場合は、
   * 変換できた部分だけをpartialとして保存する。
   */
  const destination = hasErrors
    ? `${outputPath}.partial.json`
    : outputPath;

  writeFileSync(
    destination,

    JSON.stringify(
      result.state,
      null,
      2,
    ),
  );

  console.log("\n===== Import summary =====");

  console.table({
    nodes: result.state.network.nodes.length,

    segments:
      result.state.network.segments.length,

    lines: result.state.network.lines.length,

    stations: result.state.stations.length,

    warnings: result.diagnostics.filter(
      (entry) => entry.level === "warning",
    ).length,

    errors: result.diagnostics.filter(
      (entry) => entry.level === "error",
    ).length,
  });

  console.log(`Output: ${destination}`);

  console.log(
    `Diagnostics: ${diagnosticsPath}`,
  );

  if (hasErrors) {
    console.error(
      "Import is incomplete. Final output was not updated.",
    );

    process.exitCode = 1;
  }
} catch (error) {
  const message = error instanceof Error
    ? error.message
    : String(error);

  mkdirSync(dirname(outputPath), {
    recursive: true,
  });

  writeFileSync(
    diagnosticsPath,

    JSON.stringify(
      [
        {
          level: "error",
          code: "IMPORT_FAILED",
          message,
        },
      ],
      null,
      2,
    ),
  );

  console.error(message);

  process.exitCode = 1;
}