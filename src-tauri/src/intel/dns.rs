use hickory_resolver::Resolver;
use std::net::ToSocketAddrs;

pub fn resolve_a(domain: &str) -> Result<Vec<String>, String> {
    let addrs = format!("{domain}:80")
        .to_socket_addrs()
        .map_err(|e| format!("DNS A lookup failed for {domain}: {e}"))?;
    let mut ips = Vec::new();
    for addr in addrs {
        let ip = addr.ip().to_string();
        if !ips.contains(&ip) {
            ips.push(ip);
        }
    }
    Ok(ips)
}

pub fn resolve_ns(domain: &str) -> Result<Vec<String>, String> {
    let domain = domain.to_string();
    std::thread::spawn(move || {
        let resolver =
            Resolver::from_system_conf().map_err(|e| format!("resolver config: {e}"))?;
        let response = resolver
            .ns_lookup(domain.as_str())
            .map_err(|e| format!("DNS NS lookup failed for {domain}: {e}"))?;
        let nss: Vec<String> = response.iter().map(|ns| ns.to_string()).collect();
        Ok(nss)
    })
    .join()
    .map_err(|_| "DNS NS lookup thread panicked".to_string())?
}

pub fn resolve_mx(domain: &str) -> Result<Vec<String>, String> {
    let domain = domain.to_string();
    std::thread::spawn(move || {
        let resolver =
            Resolver::from_system_conf().map_err(|e| format!("resolver config: {e}"))?;
        let response = resolver
            .mx_lookup(domain.as_str())
            .map_err(|e| format!("DNS MX lookup failed for {domain}: {e}"))?;
        let mxs: Vec<String> = response
            .iter()
            .map(|mx| mx.exchange().to_string())
            .collect();
        Ok(mxs)
    })
    .join()
    .map_err(|_| "DNS MX lookup thread panicked".to_string())?
}

pub fn resolve_a_sync(domain: &str) -> Result<Vec<String>, String> {
    resolve_a(domain)
}

pub fn resolve_ns_sync(domain: &str) -> Result<Vec<String>, String> {
    resolve_ns(domain)
}

pub fn resolve_mx_sync(domain: &str) -> Result<Vec<String>, String> {
    resolve_mx(domain)
}

pub fn is_private_or_loopback(ip: &str) -> bool {
    let parsed: std::net::IpAddr = match ip.parse() {
        Ok(p) => p,
        Err(_) => return true,
    };
    match parsed {
        std::net::IpAddr::V4(v4) => {
            v4.is_loopback()
                || v4.is_private()
                || v4.is_link_local()
                || matches!(v4.octets(), [100, 64..=127, _, _]) // CGNAT
        }
        std::net::IpAddr::V6(v6) => {
            v6.is_loopback()
                || v6.is_unique_local()
                || v6.is_unicast_link_local()
                || v6.is_multicast()
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn resolve_a_does_not_panic_inside_tokio_runtime() {
        let res = resolve_a_sync("localhost");
        assert!(res.is_ok(), "expected localhost resolution to succeed: {res:?}");
        let joined = tokio::task::spawn_blocking(|| resolve_a_sync("localhost"))
            .await
            .expect("spawn_blocking should not panic");
        assert!(joined.is_ok());
    }
}
