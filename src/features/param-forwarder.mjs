/**
 * Reusable URL query parameter forwarder (e.g. UTM tags → outbound / CTA links).
 * Written without '&' and '--' operators so WordPress wptexturize cannot corrupt inline <script> blocks.
 */
export function createParamForwarderSource(scopeId) {
  return `// Built-in feature: URL query parameter forwarder (UTM-safe & CMS-safe)
function createParamForwarder() {
  return {
    init() {
      this.forwardAllLinks();
    },
    forwardLink(link) {
      if (!link) return;
      if (typeof window === 'undefined') return;
      if (!window.location.search) return;

      const rawHref = link.getAttribute('href');
      if (!rawHref) return;

      const trimmed = rawHref.trim();
      if (
        trimmed.startsWith('#') ||
        trimmed.startsWith('javascript:') ||
        trimmed.startsWith('mailto:') ||
        trimmed.startsWith('tel:')
      ) {
        return;
      }

      try {
        const currentParams = new URLSearchParams(window.location.search);
        let hasParams = false;
        for (const _ of currentParams.keys()) {
          hasParams = true;
          break;
        }
        if (!hasParams) return;

        const targetUrl = new URL(trimmed, window.location.href);
        if (targetUrl.origin === window.location.origin) {
          if (targetUrl.pathname === window.location.pathname) {
            return;
          }
        }

        currentParams.forEach((value, key) => {
          targetUrl.searchParams.set(key, value);
        });

        link.setAttribute('href', targetUrl.toString());
      } catch (_err) {
        // Ignore malformed URLs
      }
    },
    forwardAllLinks() {
      if (typeof window === 'undefined') return;
      if (!window.location.search) return;
      const root = (this ? this.$el : null) || document.getElementById(${JSON.stringify(scopeId)}) || document;
      const links = root.querySelectorAll('a[href]');
      for (let i = 0; i < links.length; i += 1) {
        this.forwardLink(links[i]);
      }
    },
    handleClick(event) {
      if (!event) return;
      const target = event.target;
      if (!target) return;
      const link = typeof target.closest === 'function' ? target.closest('a[href]') : null;
      if (link) {
        this.forwardLink(link);
      }
    }
  };
}

function registerParamForwarderAlpine() {
  if (typeof Alpine === 'undefined') return;
  if (typeof Alpine.data !== 'function') return;
  Alpine.data('paramForwarder', createParamForwarder);
}

document.addEventListener('alpine:init', registerParamForwarderAlpine);
if (typeof Alpine !== 'undefined') {
  registerParamForwarderAlpine();
}

(function initParamForwarderFallback() {
  const forwarder = createParamForwarder();
  const runForwardAll = function () {
    forwarder.forwardAllLinks();
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', runForwardAll);
  } else {
    runForwardAll();
  }

  document.addEventListener(
    'click',
    function (event) {
      forwarder.handleClick(event);
    },
    true
  );
})();
`;
}

/**
 * Dynamic fallback loader for Alpine.js (useful when a CMS strips <script> tags from HTML blocks).
 */
export function createAlpineDynamicFallbackSource(alpineConfig) {
  const urls = [...(alpineConfig.plugins || [])];
  if (alpineConfig.cdnUrl) {
    urls.push(alpineConfig.cdnUrl);
  }
  if (urls.length === 0) return '';

  return `// Built-in feature: Alpine.js dynamic fallback loader
(function ensureAlpineLoaded() {
  if (typeof Alpine !== 'undefined') return;
  if (document.querySelector('script[src*="alpinejs"]')) return;
  const urls = ${JSON.stringify(urls)};
  for (let i = 0; i < urls.length; i += 1) {
    const script = document.createElement('script');
    script.src = urls[i];
    script.defer = true;
    document.head.appendChild(script);
  }
})();
`;
}
