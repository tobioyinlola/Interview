"""The Brimble settings file says what the code needs, and holds nothing secret."""

import re
import tomllib
from pathlib import Path

ROOT = Path(__file__).parents[2]
TEXT = (ROOT / "brimble.toml").read_text()


def test_the_browser_image_is_the_usual_one_with_a_browser() -> None:
    plain = (ROOT / "backend/Dockerfile").read_text()
    browser = (ROOT / "backend/Dockerfile.browser").read_text()
    wanted = plain.replace("ARG WITH_BROWSER=0", "ARG WITH_BROWSER=1")
    assert wanted != plain and browser.endswith(wanted)


def test_the_worker_stays_off_until_the_switch_and_would_be_valid() -> None:
    services = tomllib.loads(TEXT)["services"]
    assert set(services) == {"rolequiver-api", "rolequiver-web"}
    on = tomllib.loads(
        re.sub(
            r"(?m)^# ?(?=[\[\]\w\s#\"]*[\[\]=\",])",
            "",
            TEXT.split("the worker\n")[1].split("is stopped.\n")[1],
        )
    )["services"]["rolequiver-worker"]
    assert on["deploy"]["start"] == "python -m app.workers.main" and on["type"] == "worker"
    assert (ROOT / on["root"] / on["build"]["dockerfile"]).exists()


def test_no_secret_is_written_in_the_file() -> None:
    for name, service in tomllib.loads(TEXT)["services"].items():
        needed = service.get("secrets", {}).get("required", [])
        assert not set(needed) & set(service["env"]), name


def test_the_website_does_not_wait_for_ipv6_on_brimble_but_railway_keeps_it() -> None:
    web = tomllib.loads(TEXT)["services"]["rolequiver-web"]
    assert web["env"]["DNS_RESOLVER"] == "auto"
    assert "DNS_IPV6=off" in (ROOT / "frontend/resolver.envsh").read_text()
    assert "DNS_IPV6=on" in (ROOT / "frontend/Dockerfile").read_text()
    assert "ipv6=${DNS_IPV6};" in (ROOT / "frontend/nginx.conf.template").read_text()
