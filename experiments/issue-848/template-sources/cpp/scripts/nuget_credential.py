"""Run preflight/publish with a NuGet credential held only in process memory."""

import json
import os
import re
import subprocess
import sys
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


def run_with_credential(env, command, *, preflight=False):
    child_env = dict(env)
    for name in ("NUGET_OIDC_KEY", "NUGET_OIDC_OUTCOME", "NUGET_AUTH_REQUIRED", "NUGET_API_KEY"):
        child_env.pop(name, None)
    required = env.get("NUGET_AUTH_REQUIRED", "true")
    if required not in ("true", "false"):
        raise ValueError("Invalid NuGet credential selection policy")
    failed = False
    if required == "true":
        try:
            key, _ = resolve_credential(env)
            child_env["NUGET_API_KEY"] = key
            print("NuGet: publishing credential selected; package authorization remains required.", flush=True)
        except Exception:
            if not preflight:
                raise
            # Collect every original registry probe, but never let selection
            # failure become a successful preflight or pass an unproved key.
            failed = True
            print("::error::NuGet credential selection failed; publication is blocked", flush=True)
    # Never put the key in argv, runner command files or log commands. GitHub
    # already masks its secret input and NuGet/login masks its OIDC output.
    result = subprocess.run(command, env=child_env, check=False)
    return 1 if failed else (result.returncode if result.returncode >= 0 else 128 - result.returncode)


def main(argv=None):
    try:
        args = list(sys.argv[1:] if argv is None else argv)
        preflight = bool(args and args[0] == "--preflight")
        if preflight:
            args.pop(0)
        if len(args) < 2 or args[0] != "--":
            raise ValueError("A child command after -- is required")
        return run_with_credential(os.environ, args[1:], preflight=preflight)
    except Exception:
        # Never print remote bodies, warning headers, filesystem paths or keys.
        print("::error::NuGet credential selection failed; publication is blocked")
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
