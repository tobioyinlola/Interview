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
