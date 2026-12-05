"""Source-writing transforms for non-Docker registry policy drafts."""

import re


def augment(language, upstream, projected, root, job, replace_once):
    workflow = projected[".github/workflows/release.yml"]
    preflight = projected["scripts/preflight-credentials.sh"]
    if language == "js":
        before = '''  printf 'npm:\\n'
  if [ -n "$oidc_url" ]; then
    check_npm_oidc "$oidc_url"
  elif [ -z "$token" ]; then
    unknown 'npm OIDC trusted publishing is not available (the job needs id-token: write)'
  fi

  if [ -z "$token" ]; then
    if [ -n "$oidc_url" ]; then
      printf '  SKIP: NPM_TOKEN is not set; OIDC trusted publishing is the publish path (NPM_TOKEN is the bootstrap fallback for a package npm does not have yet)\\n'
    else
      bad 'npm has no publish path: ACTIONS_ID_TOKEN_REQUEST_URL is not set and NPM_TOKEN is not set'
    fi
    return 0
  fi
'''
        after = '''  printf 'npm:\\n'
  local trusted_result
  if [ -n "$oidc_url" ] && [ -z "$token" ]; then
    # Keep the original no-fallback diagnostics and unknown verdicts.
    check_npm_oidc "$oidc_url"
    return 0
  fi
  if [ -n "$oidc_url" ]; then
    # Isolate a rejected exchange's counters so a valid fallback can recover.
    # A successful exchange wins even when an unused secret is invalid.
    if trusted_result=$(
      verified=0; n_fail=0; n_unknown=0
      check_npm_oidc "$oidc_url"
      [ "$verified" -gt 0 ] && [ "$n_fail" -eq 0 ] && [ "$n_unknown" -eq 0 ]
    ); then
      printf '%s\\n' "$trusted_result"
      ok 'npm trusted publishing selected; unused fallback was not probed'
      return 0
    fi
  fi
  if [ -z "$token" ]; then
    bad 'npm trusted exchange unavailable or rejected and no NPM_TOKEN fallback was supplied'
    return 0
  fi
  printf '  INFO: checking the supplied npm fallback; actual publication must enforce package scope\\n'
'''
        after = after.replace("checking the supplied npm fallback;", "checking the supplied npm fallback (including bootstrap);")
        preflight = replace_once(preflight, before, after)
        tests = upstream["tests/docker-publish.test.js"]
        tests = tests.replace("uses: docker/login-action@v4", "uses: docker/login-action@8aa5831fb8d48d8f76594c7ddde61ae58019f550")
        tests = tests.replace("password: ${{ inputs.token }}", "password: ${{ steps.dockerhub-auth.outputs.password }}")
        tests = tests.replace("DOCKERHUB_TOKEN is required when DOCKERHUB_IMAGE is set",
            "Configure DOCKERHUB_OIDC_CONNECTIONID or supply a valid DOCKERHUB_TOKEN when DOCKERHUB_IMAGE is set")
        tests = tests.replace("with DOCKERHUB_TOKEN authentication", "with trusted-first credential selection")
        projected["tests/docker-publish.test.js"] = tests
        tests = upstream["tests/release-preflight.test.js"]
        marker = "'fails in release mode when npm rejects the token'"
        start = tests.index(marker)
        end = tests.index("  itUnless(sandboxed)(", start)
        revised = tests[start:end].replace("makeFixtures({ whoamiStatus: 401 })",
            "makeFixtures({ whoamiStatus: 401, exchangeStatus: 401 })")
        projected["tests/release-preflight.test.js"] = tests[:start] + revised + tests[end:]
    elif language == "rust":
        start = preflight.index("check_crates_io() {\n")
        end = preflight.index("\n}\n", start) + len("\n}\n")
        preflight = preflight[:start] + '''check_crates_io() {
  local crate_name result probe_status
  printf 'crates.io:\\n'
  if ! crate_name=$(crate_name_from_manifest 2>/dev/null); then
    unknown 'crates.io publish probe cannot determine the selected crate name'
    return 0
  fi
  result=$(node "$(dirname "$0")/crates-credential.mjs" "$crate_name")
  probe_status=$?
  if [ "$probe_status" -eq 0 ]; then
    ok "$result"
  else
    bad 'No crates.io credential passed the publish probe'
  fi
  return 0
}
''' + preflight[end:]
        # Select after proving candidates; do not use partial action outputs.
        workflow = workflow.replace(
            "steps.crates_auth.outputs.token || secrets.CARGO_REGISTRY_TOKEN || secrets.CARGO_TOKEN",
            "steps.publish-auth.outputs.crates_token",
        )
        workflow = workflow.replace(
            "        if: vars.CRATES_IO_TRUSTED_PUBLISHING == 'true' && steps.check.outputs.should_release == 'true' && steps.check.outputs.crate_published != 'true'\n",
            "        continue-on-error: true\n"
            "        if: steps.check.outputs.should_release == 'true' && steps.check.outputs.crate_published != 'true'\n",
        )
        workflow = workflow.replace("        if: vars.CRATES_IO_TRUSTED_PUBLISHING == 'true'\n",
                                    "        continue-on-error: true\n")
        workflow = workflow.replace("          CRATES_IO_TRUSTED_PUBLISHING: ${{ vars.CRATES_IO_TRUSTED_PUBLISHING }}\n", "")
        workflow = workflow.replace("      - name: Verify selected publishing credential\n",
            "      - name: Verify selected publishing credential\n        id: publish-auth\n")
        workflow = workflow.replace("          CARGO_REGISTRY_TOKEN: ${{ steps.publish-auth.outputs.crates_token }}\n        run: |\n",
            "          CRATES_OIDC_OUTCOME: ${{ steps.crates_auth.outcome }}\n"
            "          CRATES_OIDC_TOKEN: ${{ steps.crates_auth.outputs.token }}\n"
            "          CARGO_REGISTRY_TOKEN: ${{ secrets.CARGO_REGISTRY_TOKEN || secrets.CARGO_TOKEN }}\n        run: |\n")
        workflow = workflow.replace('''        run: |
          if [[ ! "$CRATES_IO_TRUSTED_PUBLISHING" =~ ^[Tt][Rr][Uu][Ee]$ ]]; then
            echo '::notice::crates.io trusted publishing is disabled. Using the configured registry token.'
          fi
          bash scripts/preflight-credentials.sh
''', '        run: bash scripts/preflight-credentials.sh\n')
        def crates_preflight(body):
            exchange = '''      - name: Authenticate with crates.io before preflight
        id: crates_auth
        if: github.event_name != 'pull_request'
        continue-on-error: true
        uses: rust-lang/crates-io-auth-action@3268eb413133e2960fa4ae0e963ca76380c54cd9 # v1.0.6

'''
            body = replace_once(body, "      - name: Probe every release credential\n", exchange + "      - name: Probe every release credential\n")
            body = body.replace("          CRATES_PREFLIGHT_PHASE: availability\n", "")
            return body.replace("          CARGO_REGISTRY_TOKEN: ${{ secrets.CARGO_REGISTRY_TOKEN }}\n",
                "          CRATES_OIDC_OUTCOME: ${{ steps.crates_auth.outcome }}\n"
                "          CRATES_OIDC_TOKEN: ${{ steps.crates_auth.outputs.token }}\n"
                "          CARGO_REGISTRY_TOKEN: ${{ secrets.CARGO_REGISTRY_TOKEN }}\n")
        workflow = job(workflow, "release-preflight", crates_preflight)
        for name in ["scripts/crates-credential.mjs", "experiments/issue-848/crates-credential.test.mjs"]:
            projected[name] = (root / "experiments/issue-848/template-sources/rust" / name).read_text()
        projected["scripts/crates-publish-preflight.mjs"] = upstream["scripts/crates-publish-preflight.mjs"].replace(
            "      method: 'PUT',\n", "      method: 'PUT', redirect: 'error',\n")
    elif language == "python":
        start = preflight.index("check_pypi() {\n")
        end = preflight.index("\n}\n", start) + len("\n}\n")
        original = preflight[start:end].replace("check_pypi() {", "check_pypi_trusted() {", 1)
        preflight = preflight[:start] + original + '''
check_pypi() {
  local trusted_result
  if [ -z "${PYPI_API_TOKEN:-${TWINE_PASSWORD:-}}" ]; then
    check_pypi_trusted
    return 0
  fi
  if trusted_result=$(
    verified=0; n_fail=0; n_unknown=0
    check_pypi_trusted
    [ "$verified" -gt 0 ] && [ "$n_fail" -eq 0 ] && [ "$n_unknown" -eq 0 ]
  ); then
    printf '%s\\n' "$trusted_result"
    ok 'PyPI trusted exchange selected; unused fallback was not probed'
  else
    unknown 'PyPI fallback supplied; token validity and package scope remain unverified until the fatal real upload'
  fi
  return 0
}
''' + preflight[end:]
        workflow = job(workflow, "release-preflight", lambda body: replace_once(
            body, "          DOCKERHUB_IMAGE: ${{ vars.DOCKERHUB_IMAGE }}\n",
            "          PYPI_API_TOKEN: ${{ secrets.PYPI_API_TOKEN }}\n"
            "          DOCKERHUB_IMAGE: ${{ vars.DOCKERHUB_IMAGE }}\n"))
        def pypi_publish(body):
            marker = "      - name: Publish to PyPI\n"
            start = body.index(marker)
            end = body.index("      - name: Wait for PyPI\n", start)
            original = body[start:end]
            trusted = replace_once(original, marker,
                marker + "        id: pypi-trusted\n        continue-on-error: true\n")
            fallback = original.replace(marker, "      - name: Publish to PyPI with supplied fallback\n        id: pypi-fallback\n")
            fallback = replace_once(fallback,
                "        if: steps.version_check.outputs.should_release == 'true'\n",
                "        if: steps.version_check.outputs.should_release == 'true' && steps.pypi-trusted.outcome == 'failure' && steps.pypi-fallback-config.outputs.available == 'true'\n")
            fallback = replace_once(fallback, "        with:\n",
                "        with:\n          user: __token__\n          password: ${{ secrets.PYPI_API_TOKEN }}\n")
            config = '''      - name: Detect supplied PyPI fallback
        id: pypi-fallback-config
        if: steps.version_check.outputs.should_release == 'true'
        env:
          PYPI_API_TOKEN: ${{ secrets.PYPI_API_TOKEN }}
        run: |
          if [ -n "$PYPI_API_TOKEN" ]; then
            echo 'available=true' >> "$GITHUB_OUTPUT"
          else
            echo 'available=false' >> "$GITHUB_OUTPUT"
          fi

'''
            required = '''      - name: Require successful PyPI publication
        if: ${{ !cancelled() && steps.version_check.outputs.should_release == 'true' }}
        env:
          TRUSTED_OUTCOME: ${{ steps.pypi-trusted.outcome }}
          FALLBACK_OUTCOME: ${{ steps.pypi-fallback.outcome }}
        run: |
          if [ "$TRUSTED_OUTCOME" != 'success' ] && [ "$FALLBACK_OUTCOME" != 'success' ]; then
            echo '::error::PyPI publication failed; no trusted or supplied fallback credential succeeded'
            exit 1
          fi

'''
            return body[:start] + config + trusted + fallback + required + body[end:]
        for name in ["auto-release", "manual-release"]:
            workflow = job(workflow, name, pypi_publish)
        for name in ["scripts/pypi-auth.mjs", "experiments/issue-848/pypi-auth.test.mjs"]:
            projected[name] = (root / "experiments/issue-848/template-sources/python" / name).read_text()
        publisher = upstream["scripts/publish_to_pypi.py"]
        publisher = publisher.replace("    # Use twine upload with OIDC if in CI, otherwise use credentials\n"
                                      '    cmd = [sys.executable, "-m", "twine", "upload", "--skip-existing"]\n',
                                      "    # The selector attempts PyPI OIDC first, then the supplied fallback.\n"
                                      "    # Twine's real upload remains the token-validity/authorization proof.\n"
                                      '    cmd = ["node", str(Path(__file__).with_name("pypi-auth.mjs")), "--twine", sys.executable]\n')
        publisher = publisher.replace("import argparse\n", "import argparse\nimport os\n")
        publisher = publisher.replace('    cmd = ["node", str(Path(__file__).with_name("pypi-auth.mjs")), "--twine", sys.executable]\n',
            '    if os.environ.get("ACTIONS_ID_TOKEN_REQUEST_URL"):\n'
            '        cmd = ["node", str(Path(__file__).with_name("pypi-auth.mjs")), "--twine", sys.executable]\n'
            '    else:\n'
            '        token = os.environ.get("PYPI_API_TOKEN") or os.environ.get("TWINE_PASSWORD")\n'
            '        if not token:\n'
            '            raise ValueError("PyPI trusted identity unavailable and no fallback supplied")\n'
            '        os.environ["TWINE_USERNAME"] = "__token__"\n'
            '        os.environ["TWINE_PASSWORD"] = token\n'
            '        os.environ["TWINE_NON_INTERACTIVE"] = "1"\n'
            '        cmd = [sys.executable, "-m", "twine", "upload", "--skip-existing"]\n')
        publisher = publisher.replace("For local testing, use --dry-run or set TWINE_USERNAME/TWINE_PASSWORD.",
                                      "For local testing, use --dry-run or supply PYPI_API_TOKEN/TWINE_PASSWORD.\n"
                                      "      GitHub OIDC selection uses the runner's Node.js; local token upload remains Python-only.")
        projected["scripts/publish_to_pypi.py"] = publisher
    projected[".github/workflows/release.yml"] = workflow
    projected["scripts/preflight-credentials.sh"] = preflight
    return projected


def cpp_drafts(upstream, root, job, oidc_permissions, replace_once):
    workflow = upstream[".github/workflows/release.yml"]
    def credential_environment(condition):
        return ("          NUGET_AUTH_REQUIRED: ${{ " + condition + " }}\n"
                "          NUGET_OIDC_OUTCOME: ${{ steps.nuget-login.outcome }}\n"
                "          NUGET_OIDC_KEY: ${{ steps.nuget-login.outputs.NUGET_API_KEY }}\n"
                "          NUGET_API_KEY: ${{ secrets.NUGET_API_KEY }}\n")
    workflow = workflow.replace(
        "        uses: NuGet/login@8d196754b4036150537f80ac539e15c2f1028841 # v1.2.0\n",
        "        continue-on-error: true\n"
        "        uses: NuGet/login@8d196754b4036150537f80ac539e15c2f1028841 # v1.2.0\n")
    def preflight(body):
        body = oidc_permissions(body)
        exchange = '''      - name: Attempt NuGet trusted publishing
        id: nuget-login
        if: github.event_name != 'pull_request' && vars.NUGET_PUBLISH == 'true' && vars.NUGET_USER != ''
        continue-on-error: true
        uses: NuGet/login@8d196754b4036150537f80ac539e15c2f1028841 # v1.2.0
        with:
          user: ${{ vars.NUGET_USER }}

'''
        body = replace_once(body, "      - name: Probe every release credential\n",
            exchange + "      - name: Probe every release credential\n")
        body = body.replace("          NUGET_USER: ${{ vars.NUGET_USER }}\n", "          NUGET_USER: '' # Exchange already attempted; retain the original-key scope probe.\n")
        body = replace_once(body, "          NUGET_API_KEY: ${{ secrets.NUGET_API_KEY }}\n",
            credential_environment("github.event_name != 'pull_request' && vars.NUGET_PUBLISH == 'true'"))
        return replace_once(body, "        run: bash scripts/preflight-credentials.sh\n",
            "        run: python3 scripts/nuget_credential.py --preflight -- bash scripts/preflight-credentials.sh\n")
    workflow = job(workflow, "release-preflight", preflight)
    for name, condition in [
        ("auto-release", "steps.check.outputs.nuget_published != 'true' && vars.NUGET_PUBLISH == 'true'"),
        ("manual-release", "vars.NUGET_PUBLISH == 'true'"),
    ]:
        def publisher(body):
            body = replace_once(body,
                "          NUGET_API_KEY: ${{ steps.nuget-login.outputs.NUGET_API_KEY || secrets.NUGET_API_KEY }}\n",
                credential_environment(condition))
            return replace_once(body, "        run: bash scripts/publish-release.sh\n",
                "        run: python3 scripts/nuget_credential.py -- bash scripts/publish-release.sh\n")
        workflow = job(workflow, name, publisher)
    result = {".github/workflows/release.yml": workflow}
    for name in ["scripts/nuget_credential.py", "scripts/tests/test_nuget_credential.py"]:
        result[name] = (root / "experiments/issue-848/template-sources/cpp" / name).read_text()
    return result
