use hickory_resolver::Resolver;

pub fn resolve_a(domain: &str) -> Result<Vec<String>, String> {
    let resolver = Resolver::from_system_conf()
        .map_err(|e| format!("resolver config: {e}"))?;
    let response = resolver.lookup_ip(domain)
        .map_err(|e| format!("DNS A lookup failed for {domain}: {e}"))?;
    let ips: Vec<String> = response.iter().map(|ip| ip.to_string()).collect();
    Ok(ips)
}

pub fn resolve_ns(domain: &str) -> Result<Vec<String>, String> {
    let resolver = Resolver::from_system_conf()
        .map_err(|e| format!("resolver config: {e}"))?;
    let response = resolver.ns_lookup(domain)
        .map_err(|e| format!("DNS NS lookup failed for {domain}: {e}"))?;
    let nss: Vec<String> = response.iter().map(|ns| ns.to_string()).collect();
    Ok(nss)
}

pub fn resolve_mx(domain: &str) -> Result<Vec<String>, String> {
    let resolver = Resolver::from_system_conf()
        .map_err(|e| format!("resolver config: {e}"))?;
    let response = resolver.mx_lookup(domain)
        .map_err(|e| format!("DNS MX lookup failed for {domain}: {e}"))?;
    let mxs: Vec<String> = response.iter().map(|mx| mx.exchange().to_string()).collect();
    Ok(mxs)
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
