package com.onetutor.common.email;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

import javax.naming.NameNotFoundException;
import javax.naming.NamingException;
import javax.naming.directory.Attribute;
import javax.naming.directory.Attributes;
import javax.naming.directory.DirContext;
import javax.naming.directory.InitialDirContext;
import java.util.Hashtable;
import java.util.Set;

/**
 * Best-effort check that a signup email's domain can actually receive mail: an
 * MX-record lookup (catches non-existent domains and domains with no mail server at
 * all) plus a small blocklist of well-known disposable-inbox providers.
 *
 * mailinator.com is deliberately left off that blocklist: it has real MX records and
 * is this team's own QA process's go-to test inbox, so treating it as undeliverable
 * would both be wrong and break testing.
 */
@Component
public class EmailDeliverabilityChecker {

    private static final Logger log = LoggerFactory.getLogger(EmailDeliverabilityChecker.class);

    private static final Set<String> DISPOSABLE_DOMAINS = Set.of(
            "10minutemail.com", "10minutemail.net", "guerrillamail.com", "guerrillamail.info",
            "guerrillamail.biz", "guerrillamail.de", "guerrillamail.net", "guerrillamail.org",
            "sharklasers.com", "tempmail.com", "temp-mail.org", "temp-mail.io",
            "throwawaymail.com", "yopmail.com", "yopmail.fr", "yopmail.net",
            "trashmail.com", "getnada.com", "dispostable.com", "fakeinbox.com",
            "mintemail.com", "mohmal.com", "emailondeck.com", "maildrop.cc", "moakt.cc",
            "discard.email", "mailnesia.com", "mailcatch.com", "spam4.me", "33mail.com",
            "harakirimail.com", "mailinator.net", "mailinator.org", "spamgourmet.com"
    );

    public boolean isDisposableDomain(String domain) {
        return domain != null && DISPOSABLE_DOMAINS.contains(domain.toLowerCase());
    }

    /**
     * True if the domain has at least one DNS MX record. Fails open (returns true) on
     * transient DNS errors so a resolver hiccup never blocks a real signup; only an
     * explicit "no such domain / no such record" result is treated as undeliverable.
     */
    public boolean hasMailExchanger(String domain) {
        if (domain == null || domain.isBlank()) {
            return false;
        }
        try {
            Hashtable<String, String> env = new Hashtable<>();
            env.put("java.naming.factory.initial", "com.sun.jndi.dns.DnsContextFactory");
            env.put("com.sun.jndi.dns.timeout.initial", "2000");
            env.put("com.sun.jndi.dns.timeout.retries", "1");
            DirContext ctx = new InitialDirContext(env);
            try {
                Attributes attrs = ctx.getAttributes(domain, new String[]{"MX"});
                Attribute mx = attrs.get("MX");
                return mx != null && mx.size() > 0;
            } finally {
                ctx.close();
            }
        } catch (NameNotFoundException e) {
            return false;
        } catch (NamingException e) {
            log.warn("MX lookup failed for domain '{}', treating as deliverable: {}", domain, e.getMessage());
            return true;
        } catch (RuntimeException e) {
            log.warn("Unexpected error during MX lookup for domain '{}', treating as deliverable: {}", domain, e.getMessage());
            return true;
        }
    }
}
