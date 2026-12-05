### Fixed

- Prefer Docker Hub OIDC trusted publishing during release preflight, native
  image builds and manifest publication. Use a supplied fallback token only
  after proving push access to the exact image, and fail when neither
  credential works.
