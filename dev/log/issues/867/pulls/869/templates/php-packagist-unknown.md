A Packagist read failure can start automatic same-version recovery even when the version already exists. The release selector uses an empty list for both HTTP 404 and unavailable evidence (including HTTP 429 or 503, connection failure, and malformed HTTP 200 JSON).

### Reproduce with the existing HTTP test seam

At `92d88ffdf474aee86f13783b8df8cdd5d9f65daa`, run this standalone fixture from the template root. It makes no network calls or publication attempts.

```php
<?php
require 'scripts/bootstrap.php';

use LinkFoundation\Template\Pipeline\Http;
use LinkFoundation\Template\Pipeline\Packagist;
use LinkFoundation\Template\Pipeline\ReleaseDecider;

foreach ([
    ['status' => 429, 'body' => ''],
    ['status' => 503, 'body' => ''],
    ['status' => 200, 'body' => '{'],
] as $response) {
    $packagist = new Packagist(new Http(static fn () => $response));
    $present = $packagist->hasVersion('example/project', '1.2.3');
    $decision = ReleaseDecider::decide(false, $present, true, false);
    var_dump($decision->shouldRelease, $decision->skipBump);
}
```

Source inspection predicts two `true` results for every response. The expected behavior is a failed or explicitly unknown read, with no automatic release outputs. A real 404 and a valid package response without the target version should still permit recovery.

Until this is fixed, verify the exact version from Packagist after the service recovers before attempting a same-version publication. Keep the existing tag and avoid manually bumping a version to work around an unknown read.

Please distinguish HTTP 404, a valid metadata response, a retryable transport or service error, and a permanent refusal in `Packagist::publishedVersions`. Retry network errors, HTTP 429 and 5xx within a bounded deadline. Reject malformed or wrong-package metadata and have the selector exit with the diagnostic before writing release outputs. Keep the separate availability timeout behavior tracked in #63.

[Packagist lookup](https://github.com/link-foundation/php-ai-driven-development-pipeline-template/blob/92d88ffdf474aee86f13783b8df8cdd5d9f65daa/scripts/src/Packagist.php#L34-L63) · [Automatic release decision](https://github.com/link-foundation/php-ai-driven-development-pipeline-template/blob/92d88ffdf474aee86f13783b8df8cdd5d9f65daa/scripts/src/ReleaseDecider.php#L21-L44) · [Related Router investigation](https://github.com/link-assistant/router/issues/867)
