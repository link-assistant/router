"""Select NuGet credentials; keep package authorization in preflight and push."""

import json
import os
import re
from pathlib import Path
from urllib.request import HTTPRedirectHandler, Request, build_opener


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def verification_request(url, key):
    request = Request(url, data=b"", method="POST", headers={"X-NuGet-ApiKey": key})
    with build_opener(NoRedirect()).open(request, timeout=20) as response:
        if response.status != 200:
            raise ValueError("Verification rejected")
        return json.load(response)


def resolve_credential(env, request=verification_request):
    trusted = env.get("NUGET_OIDC_KEY", "")
    if env.get("NUGET_OIDC_OUTCOME") == "success" and trusted and not re.search(r"[\r\n]", trusted):
        return trusted, "trusted publishing"
    key = env.get("NUGET_API_KEY", "")
    if not key or re.search(r"[\r\n]", key):
        raise ValueError("NuGet trusted exchange unavailable and no usable fallback supplied")
    package = env.get("NUGET_PACKAGE_ID", "")
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]*", package):
        raise ValueError("NuGet package identity is required to check fallback validity")
    try:
        payload = request("https://www.nuget.org/api/v2/package/create-verification-key/" + package, key)
        if not isinstance(payload.get("Key"), str) or not payload["Key"]:
            raise ValueError("Malformed verification response")
    except Exception:
        raise ValueError("NuGet fallback validity check failed; publication is blocked") from None
    # Return the original key, never the derived verification-only key.
    return key, "validated token fallback"


def main():
    try:
        key, method = resolve_credential(os.environ)
        output = os.environ.get("GITHUB_OUTPUT")
        if not output:
            raise ValueError("GitHub output file is required")
        print("::add-mask::" + key.replace("%", "%25"), flush=True)
        with Path(output).open("a", encoding="utf-8") as stream:
            stream.write(f"key={key}\nmethod={method}\n")
        print(f"NuGet: {method}; exact original-key package scope must still pass preflight or the fatal upload.")
        return 0
    except Exception:
        # Never print remote bodies, warning headers, filesystem paths or keys.
        print("::error::NuGet credential selection failed; publication is blocked")
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
