"""The Brimble settings file says what the code needs, and holds nothing secret."""

import tomllib
from pathlib import Path

ROOT = Path(__file__).parents[2]
TEXT = (ROOT / "brimble.toml").read_text()


def test_the_worker_image_is_the_servers_with_a_browser_and_starts_the_worker() -> None:
    plain = (ROOT / "backend/Dockerfile").read_text()
    browser = (ROOT / "backend/Dockerfile.browser").read_text()
    wanted = plain.replace("ARG WITH_BROWSER=0", "ARG WITH_BROWSER=1").split("EXPOSE")[0]
    assert "ARG WITH_BROWSER=1" in wanted and wanted in browser
    # Brimble runs an image it built by its own command, whatever brimble.toml says
    assert browser.splitlines()[-1] == 'CMD ["python", "-m", "app.workers.main"]'


def test_there_is_one_worker_with_a_browser_and_the_servers_settings() -> None:
    services = tomllib.loads(TEXT)["services"]
    assert set(services) == {"rolequiver-api", "rolequiver-web", "rolequiver-worker"}
    worker = services["rolequiver-worker"]
    assert worker["type"] == "worker" and worker["scale"] == {"replicas": 1}
    assert worker["deploy"]["start"] == "python -m app.workers.main"
    assert (ROOT / worker["root"] / worker["build"]["dockerfile"]).exists()
    for name in services["rolequiver-api"]["secrets"]["required"]:
        assert worker["env"][name] == "{{@rolequiver-api." + name + "}}"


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
