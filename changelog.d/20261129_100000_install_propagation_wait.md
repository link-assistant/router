---
bump: patch
---

### Fixed

- Retry the ordinary exact-version install for up to five minutes: v1.26.3 metadata was already on PyPI, but `pip install link-assistant-router==1.26.3` still failed because the simple index had not caught up.
