"""Every app goes to the same server, by a name of our own that can be pointed anywhere."""

import re
from pathlib import Path

ROOT = Path(__file__).parents[2]


def test_the_four_apps_use_the_same_address() -> None:
    files = (
        "desktop/src/config.js",
        "desktop-tauri/src-tauri/src/policy.rs",
        "scripts/build-app-ui.js",
        "native/app.config.js",
    )
    found = {
        re.search(r'FALLBACK\w*(?:: &str)? = "(.*?)"', (ROOT / f).read_text())[1]  # type: ignore[index]
        for f in files
    }
    assert found == {"https://api.rolequiver.com"}


def test_no_app_is_published_while_its_server_does_not_answer() -> None:
    check = "|| 'https://api.rolequiver.com' }}/readyz"
    for name, jobs in {"mobile": 1, "desktop": 2, "desktop-tauri": 2, "native": 1}.items():
        text = (ROOT / f".github/workflows/{name}.yml").read_text()
        assert text.count(check) == jobs, name
        for job in re.split(r"(?m)^  (?=[a-z_-]+:$)", text):
            if "gh release upload" in job:
                assert -1 < job.index(check) < job.index("gh release upload"), name
