import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';

const betaNotice = '[main] WARN  o.o.codegen.DefaultCodegen - OpenAPI 3.1 support is still in beta. To report an issue related to 3.1 spec, please kindly open an issue in the Github repo: https://github.com/openAPITools/openapi-generator.';
const regression = /Type mixed not handled properly in setParameterExampleValue|Failed to get the schema name: null|string \(reserved word\) cannot be used as model name/;

export function isGeneratorFailure(line) {
  const text = line.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '').trim();
  return regression.test(text) ||
    (/^\[[^\]]+\]\s+(?:WARN|ERROR)\b/.test(text) && text !== betaNotice);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const lines = createInterface({ input: createReadStream(process.argv[2]), crlfDelay: Infinity });
  let number = 0;
  for await (const line of lines) {
    number += 1;
    if (isGeneratorFailure(line)) {
      console.error(`OpenAPI generator diagnostic on captured line ${number}: ${JSON.stringify(line)}`);
      process.exitCode = 1;
    }
  }
}
