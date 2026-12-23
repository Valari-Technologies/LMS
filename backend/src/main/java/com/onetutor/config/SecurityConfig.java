package com.onetutor.config;

import com.onetutor.auth.service.JwtAuthenticationFilter;
import com.onetutor.users.entity.User;
import com.onetutor.users.entity.UserRole;
import com.onetutor.users.service.UserService;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.dao.DaoAuthenticationProvider;
import org.springframework.security.authorization.AuthorizationDecision;
import org.springframework.security.config.annotation.authentication.configuration.AuthenticationConfiguration;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;

/**
 * Stateless JWT security. This is the SINGLE source of truth for
 * authorization (SRS section 46) — the frontend route guards are a
 * UX convenience only, never a substitute for this.
 */
@Configuration
@EnableWebSecurity
@EnableMethodSecurity
public class SecurityConfig {

    private final JwtAuthenticationFilter jwtAuthenticationFilter;
    private final UserDetailsService userDetailsService;

    public SecurityConfig(JwtAuthenticationFilter jwtAuthenticationFilter,
                           UserDetailsService userDetailsService) {
        this.jwtAuthenticationFilter = jwtAuthenticationFilter;
        this.userDetailsService = userDetailsService;
    }

    @Bean
    public PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder();
    }

    @Bean
    public DaoAuthenticationProvider authenticationProvider() {
        DaoAuthenticationProvider provider = new DaoAuthenticationProvider();
        provider.setUserDetailsService(userDetailsService);
        provider.setPasswordEncoder(passwordEncoder());
        return provider;
    }

    @Bean
    public AuthenticationManager authenticationManager(AuthenticationConfiguration config) throws Exception {
        return config.getAuthenticationManager();
    }

    @Bean
    public SecurityFilterChain filterChain(HttpSecurity http,
                                           org.springframework.web.cors.CorsConfigurationSource corsConfigurationSource,
                                           com.fasterxml.jackson.databind.ObjectMapper objectMapper) throws Exception {
        http
            .cors(cors -> cors.configurationSource(corsConfigurationSource))
            // Auth now rides on httpOnly cookies (see AuthCookieService), but CSRF
            // tokens are still skipped: the cookies are SameSite=Lax, which browsers
            // never attach to a cross-site POST/PUT/DELETE, and every mutating
            // endpoint here requires a JSON body, which a cross-site HTML <form>
            // cannot forge (forms can only send x-www-form-urlencoded/multipart/
            // text-plain). That combination is the actual CSRF defense.
            .csrf(csrf -> csrf.disable())
            .headers(headers -> headers
                .frameOptions(fo -> fo.deny())
                .httpStrictTransportSecurity(hsts -> hsts
                    .includeSubDomains(true)
                    .maxAgeInSeconds(31536000))
                .contentSecurityPolicy(csp -> csp
                    .policyDirectives("default-src 'self'; frame-ancestors 'none'"))
                .referrerPolicy(rp -> rp
                    .policy(org.springframework.security.web.header.writers.ReferrerPolicyHeaderWriter.ReferrerPolicy.NO_REFERRER))
                .permissionsPolicy(pp -> pp
                    .policy("geolocation=(), microphone=(), camera=()"))
            )
            .sessionManagement(sm -> sm.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
            .exceptionHandling(ex -> ex
                .authenticationEntryPoint((request, response, authException) -> {
                    response.setStatus(jakarta.servlet.http.HttpServletResponse.SC_UNAUTHORIZED);
                    response.setCharacterEncoding(java.nio.charset.StandardCharsets.UTF_8.name());
                    response.setContentType("application/json;charset=UTF-8");
                    objectMapper.writeValue(response.getWriter(),
                            com.onetutor.common.ApiError.of("UNAUTHORIZED", "Authentication required or session expired"));
                })
                .accessDeniedHandler((request, response, accessDeniedException) -> {
                    response.setStatus(jakarta.servlet.http.HttpServletResponse.SC_FORBIDDEN);
                    response.setCharacterEncoding(java.nio.charset.StandardCharsets.UTF_8.name());
                    response.setContentType("application/json;charset=UTF-8");
                    objectMapper.writeValue(response.getWriter(),
                            com.onetutor.common.ApiError.of("FORBIDDEN", "You do not have permission to perform this action"));
                })
            )
            .authorizeHttpRequests(auth -> auth
                // Allow all CORS preflight OPTIONS requests unconditionally
                .requestMatchers(org.springframework.http.HttpMethod.OPTIONS, "/**").permitAll()
                // Internal error & forward dispatches must be permitted in Spring Security 6
                .dispatcherTypeMatchers(jakarta.servlet.DispatcherType.ERROR, jakarta.servlet.DispatcherType.FORWARD).permitAll()
                .requestMatchers("/error").permitAll()
                // Public endpoints
                .requestMatchers(
                        "/api/v1/auth/**",
                        "/api/v1/contact",
                        "/api/v1/contact/**",
                        "/api/v1/payments/razorpay/config",
                        "/api/v1/payments/razorpay/webhook",
                        "/api/v1/zoom/webhook",
                        "/api/v1/health",
                        "/api-docs/**",
                        "/swagger-ui/**",
                        "/swagger-ui.html",
                        "/actuator/health"
                ).permitAll()
                // Coupon validation is called from the checkout page before login (no
                // code/discount data is exposed); the coupon *list* is not public — it
                // leaks active codes, usage limits and the creating admin's name, so it
                // now falls through to the authenticated default below.
                .requestMatchers(org.springframework.http.HttpMethod.POST, "/api/v1/coupons/validate").permitAll()
                // Public catalog browsing & media file streaming
                .requestMatchers(org.springframework.http.HttpMethod.GET, "/api/v1/courses/**").permitAll()
                // Course curriculum preview (section -> lesson list) for anonymous visitors;
                // ContentController already strips media/resource fields via withoutMedia()
                // for callers without an active enrollment, so this is safe to expose.
                .requestMatchers(org.springframework.http.HttpMethod.GET, "/api/v1/sections/*/contents").permitAll()
                .requestMatchers(org.springframework.http.HttpMethod.GET, "/api/v1/categories/**").permitAll()
                .requestMatchers("/api/v1/media/files/**", "/api/v1/media/file", "/api/v1/media/file/**").permitAll()
                .requestMatchers(org.springframework.http.HttpMethod.GET, "/api/v1/banners/**").permitAll()
                // Student enrollment & progress & subtitles
                .requestMatchers(org.springframework.http.HttpMethod.POST, "/api/v1/courses/*/enroll").authenticated()
                .requestMatchers(org.springframework.http.HttpMethod.POST, "/api/v1/contents/*/session").authenticated()
                .requestMatchers(org.springframework.http.HttpMethod.PUT, "/api/v1/contents/*/progress").authenticated()
                .requestMatchers(org.springframework.http.HttpMethod.POST, "/api/v1/contents/*/complete").authenticated()
                .requestMatchers(org.springframework.http.HttpMethod.POST, "/api/v1/contents/*/auto-subtitles").permitAll()
                .requestMatchers(org.springframework.http.HttpMethod.GET, "/api/v1/contents/**").permitAll()
                // Student video notes (authenticated users can manage their own notes)
                .requestMatchers("/api/v1/contents/*/notes", "/api/v1/contents/*/notes/**").authenticated()
                .requestMatchers("/api/v1/courses/*/notes", "/api/v1/courses/*/notes/**").authenticated()
                .requestMatchers("/api/v1/notes", "/api/v1/notes/**").authenticated()
                // Student course ratings & reviews
                .requestMatchers("/api/v1/courses/*/reviews", "/api/v1/courses/*/reviews/**").authenticated()
                // Super Admin-only course publish / unpublish & administrative routes
                .requestMatchers(org.springframework.http.HttpMethod.POST, "/api/v1/courses/*/publish").hasRole("SUPER_ADMIN")
                .requestMatchers(org.springframework.http.HttpMethod.POST, "/api/v1/courses/*/unpublish").hasRole("SUPER_ADMIN")
                .requestMatchers("/api/v1/admin/audit-logs/**").hasAnyRole("ADMIN", "SUPER_ADMIN", "READONLY_ADMIN")
                .requestMatchers(org.springframework.http.HttpMethod.GET, "/api/v1/admin/admins/**").access((authSupplier, ctx) -> {
                    var authentication = authSupplier.get();
                    Object principal = authentication != null ? authentication.getPrincipal() : null;
                    boolean allowed = principal instanceof User actor && UserService.hasStaffDirectoryAccess(actor, objectMapper);
                    return new AuthorizationDecision(allowed);
                })
                .requestMatchers("/api/v1/admin/admins/**", "/api/v1/admin/users/**").access((authSupplier, ctx) -> {
                    var authentication = authSupplier.get();
                    Object principal = authentication != null ? authentication.getPrincipal() : null;
                    boolean allowed = principal instanceof User actor
                            && actor.getRole() != UserRole.readonly_admin
                            && UserService.hasStaffDirectoryAccess(actor, objectMapper);
                    return new AuthorizationDecision(allowed);
                })
                .requestMatchers(org.springframework.http.HttpMethod.POST, "/api/v1/admin/students/**").hasAnyRole("ADMIN", "SUPER_ADMIN")
                .requestMatchers("/api/v1/admin/**").hasAnyRole("ADMIN", "SUPER_ADMIN", "CONTENT_CREATOR", "READONLY_ADMIN", "TRAINER")
                .requestMatchers(org.springframework.http.HttpMethod.POST, "/api/v1/courses/*/sections", "/api/v1/courses/*/sections/**").hasAnyRole("ADMIN", "SUPER_ADMIN", "CONTENT_CREATOR", "TRAINER")
                .requestMatchers(org.springframework.http.HttpMethod.POST, "/api/v1/courses/**").hasAnyRole("ADMIN", "SUPER_ADMIN", "CONTENT_CREATOR")
                .requestMatchers(org.springframework.http.HttpMethod.PUT, "/api/v1/courses/**").hasAnyRole("ADMIN", "SUPER_ADMIN", "CONTENT_CREATOR")
                .requestMatchers(org.springframework.http.HttpMethod.DELETE, "/api/v1/courses/**").hasAnyRole("ADMIN", "SUPER_ADMIN", "CONTENT_CREATOR")
                .requestMatchers(org.springframework.http.HttpMethod.POST, "/api/v1/sections/**").hasAnyRole("ADMIN", "SUPER_ADMIN", "CONTENT_CREATOR", "TRAINER")
                .requestMatchers(org.springframework.http.HttpMethod.PUT, "/api/v1/sections/**").hasAnyRole("ADMIN", "SUPER_ADMIN", "CONTENT_CREATOR", "TRAINER")
                .requestMatchers(org.springframework.http.HttpMethod.DELETE, "/api/v1/sections/**").hasAnyRole("ADMIN", "SUPER_ADMIN", "CONTENT_CREATOR", "TRAINER")
                .requestMatchers(org.springframework.http.HttpMethod.POST, "/api/v1/contents/**").hasAnyRole("ADMIN", "SUPER_ADMIN", "CONTENT_CREATOR", "TRAINER")
                .requestMatchers(org.springframework.http.HttpMethod.PUT, "/api/v1/contents/**").hasAnyRole("ADMIN", "SUPER_ADMIN", "CONTENT_CREATOR", "TRAINER")
                .requestMatchers(org.springframework.http.HttpMethod.DELETE, "/api/v1/contents/**").hasAnyRole("ADMIN", "SUPER_ADMIN", "CONTENT_CREATOR", "TRAINER")
                .requestMatchers(org.springframework.http.HttpMethod.POST, "/api/v1/categories/**").hasAnyRole("ADMIN", "SUPER_ADMIN", "CONTENT_CREATOR")
                .requestMatchers(org.springframework.http.HttpMethod.PUT, "/api/v1/categories/**").hasAnyRole("ADMIN", "SUPER_ADMIN", "CONTENT_CREATOR")
                .requestMatchers(org.springframework.http.HttpMethod.DELETE, "/api/v1/categories/**").hasAnyRole("ADMIN", "SUPER_ADMIN", "CONTENT_CREATOR")
                // Student live classes, notifications, secure video playback
                .requestMatchers("/api/v1/videos/stream/**").permitAll()
                .requestMatchers("/api/v1/videos/**").authenticated()
                .requestMatchers("/api/v1/live-sessions/**").authenticated()
                .requestMatchers("/api/v1/notifications/**").authenticated()
                .requestMatchers("/api/v1/users/**").authenticated()
                // Community chat (enrollment check enforced in service)
                .requestMatchers("/api/v1/community", "/api/v1/community/**").authenticated()
                // Dedicated 1-on-1 Doubt Clearance Desk
                .requestMatchers("/api/v1/doubts", "/api/v1/doubts/**").authenticated()
                // Student media upload for community attachments
                .requestMatchers(org.springframework.http.HttpMethod.POST, "/api/v1/media/upload").authenticated()
                // Everything else requires authentication
                .anyRequest().authenticated()
            )
            .addFilterBefore(jwtAuthenticationFilter, UsernamePasswordAuthenticationFilter.class);

        return http.build();
    }
}
