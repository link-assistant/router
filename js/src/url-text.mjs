// Scan only the trailing run. An unanchored /\/+$/ retries from every slash
// when a long run has a non-slash suffix, making normalization quadratic.
export function stripTrailingSlashes(value) {
  let end = value.length;
  while (end > 0 && value[end - 1] === '/') end--;
  return value.slice(0, end);
}
