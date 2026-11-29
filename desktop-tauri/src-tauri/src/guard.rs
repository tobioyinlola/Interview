//! What an employer's page may reach from the Auto-Apply workspace. Port of
//! `desktop/src/auto/guard.js`, with the same cases (see the tests): an https page on a real host
//! name, no sign-in details in the address, the standard port, and a name that really points at a
//! public address (a name that resolves to a private one is a rebinding trick and is refused).

use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, ToSocketAddrs};
use url::{Host, Url};

pub fn private_v4(ip: Ipv4Addr) -> bool {
    let [a, b, _, _] = ip.octets();
    a == 10
        || a == 127
        || a == 0
        || (a == 169 && b == 254)
        || (a == 172 && (16..=31).contains(&b))
        || (a == 192 && b == 168)
        || (a == 100 && (64..=127).contains(&b))
        || a >= 224
}

pub fn private_address(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => private_v4(v4),
        IpAddr::V6(v6) => private_v6(v6),
    }
}

fn private_v6(ip: Ipv6Addr) -> bool {
    if ip.is_loopback() || ip.is_unspecified() {
        return true;
    }
    let first = ip.segments()[0];
    if first & 0xffc0 == 0xfe80 || first & 0xfe00 == 0xfc00 {
        return true; // link-local, unique-local
    }
    match ip.to_ipv4_mapped() {
        Some(v4) => private_v4(v4),
        None => false,
    }
}

/// The address itself, before any lookup.
pub fn syntax_allowed(url: &Url) -> bool {
    if !url.username().is_empty() || url.password().is_some() {
        return false;
    }
    if url.scheme() != "https" {
        return false;
    }
    if let Some(port) = url.port() {
        if port != 443 {
            return false;
        }
    }
    match url.host() {
        Some(Host::Domain(h)) => {
            let h = h.to_ascii_lowercase();
            !(h.is_empty()
                || h == "localhost"
                || h.ends_with(".local")
                || h.ends_with(".internal")
                || h.ends_with(".localhost"))
        }
        _ => false, // an IP address, or no host
    }
}

/// Syntax, then what the name really points at.
pub fn allowed(url: &Url) -> bool {
    if !syntax_allowed(url) {
        return false;
    }
    let Some(host) = url.host_str() else {
        return false;
    };
    match (host, 443).to_socket_addrs() {
        Ok(addrs) => {
            let all: Vec<_> = addrs.collect();
            !all.is_empty() && all.iter().all(|a| !private_address(a.ip()))
        }
        Err(_) => false,
    }
}

/// The address the server may hand the desktop: it must be an https employer page.
pub fn job_url_allowed(raw: &str) -> bool {
    Url::parse(raw).map(|u| syntax_allowed(&u)).unwrap_or(false)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ok(s: &str) -> bool {
        Url::parse(s).map(|u| syntax_allowed(&u)).unwrap_or(false)
    }

    #[test]
    fn only_https_pages_on_real_names_pass() {
        assert!(ok("https://jobs.lever.co/acme/123"));
        assert!(ok("https://boards.greenhouse.io/acme/jobs/1?x=1"));
        assert!(!ok("http://jobs.lever.co/acme"));
        assert!(!ok("https://localhost/x"));
        assert!(!ok("https://printer.local/x"));
        assert!(!ok("https://db.internal/x"));
        assert!(!ok("https://a.localhost/x"));
        assert!(!ok("https://127.0.0.1/x"));
        assert!(!ok("https://[::1]/x"));
        assert!(!ok("https://user:pw@jobs.lever.co/x"));
        assert!(!ok("https://jobs.lever.co:8443/x"));
        assert!(ok("https://jobs.lever.co:443/x"));
        assert!(!ok("file:///etc/passwd"));
        assert!(!ok("about:blank"));
        assert!(!job_url_allowed("not a url"));
    }

    #[test]
    fn private_and_special_addresses_are_recognised() {
        for p in [
            "10.1.2.3", "127.0.0.1", "0.0.0.0", "169.254.1.1", "172.16.0.1", "172.31.255.255",
            "192.168.1.1", "100.64.0.1", "100.127.0.1", "224.0.0.1", "255.255.255.255",
            "::1", "::", "fe80::1", "fc00::1", "fd12::1", "::ffff:10.0.0.1",
        ] {
            assert!(private_address(p.parse().unwrap()), "{p} should be private");
        }
        for p in ["8.8.8.8", "172.15.0.1", "172.32.0.1", "100.63.0.1", "100.128.0.1",
                  "2606:4700::1111", "::ffff:8.8.8.8"] {
            assert!(!private_address(p.parse().unwrap()), "{p} should be public");
        }
    }
}
