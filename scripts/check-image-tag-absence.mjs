import { confirmImageTagAbsent } from './registry-access.mjs';

try {
  await confirmImageTagAbsent(process.argv[2]);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
