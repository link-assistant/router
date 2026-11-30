# Maven Central mirror omits Build Helper 3.9.0

## Reproduction

The generated HTTP-client job on Router's `e25e122e9d912ec8eae1b7e97dfef3f2b283926f` candidate reached Maven 3.10.2. Maven reported that it could not find `org.codehaus.mojo:build-helper-maven-plugin:3.9.0`. The job was using Google's endpoint as its only Maven Central mirror. [Generated HTTP job](https://github.com/link-assistant/router/actions/runs/46524529918/job/142229622906).

The mismatch can be checked without Maven or credentials.

```bash
artifact=org/codehaus/mojo/build-helper-maven-plugin/3.9.0/build-helper-maven-plugin-3.9.0
for endpoint in https://maven-central.storage-download.googleapis.com/maven2 \
  https://repo.maven.apache.org/maven2; do
  for extension in pom jar; do
    curl -sS -L -o /dev/null -w '%{http_code}\t%{url_effective}\n' \
      "$endpoint/$artifact.$extension"
  done
done
```

On 2026-11-30, both artifacts returned HTTP 404 from the Google endpoint and HTTP 200 from canonical Central. Both also returned HTTP 200 from `repo1.maven.org`.

## Workaround and upstream action

The Router workflow registers the Google endpoint as a release repository and plugin repository in an active Maven settings profile. Maven can then fall back to canonical Central. The mirror operator can reconcile the artifact and checksum objects for this coordinate against Central. [Maven repository ordering](https://maven.apache.org/guides/mini/guide-multiple-repositories.html#Repository_Order).

No matching upstream report was located. Google's listed Cloud Storage issue form redirects to Google sign-in, and this environment has no authenticated Google issue-tracker session. This reproduction is recorded here and has not been submitted to Google. [Cloud issue trackers](https://cloud.google.com/support/docs/issue-trackers), [Cloud Storage issue form](https://issuetracker.google.com/issues/new?component=187243&template=0).
