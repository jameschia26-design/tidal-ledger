package main

import (
	"net/http"
	"path"
	"strings"
)

const csp = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; " +
	"manifest-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; object-src 'none'"

// secure sets browser defenses on every response, including errors and the API.
func secure(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("Content-Security-Policy", csp)
		h.Set("Strict-Transport-Security", "max-age=63072000; includeSubDomains")
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("X-Frame-Options", "DENY")
		h.Set("Referrer-Policy", "no-referrer")
		h.Set("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()")
		h.Set("Cross-Origin-Opener-Policy", "same-origin")
		h.Set("Cross-Origin-Resource-Policy", "same-origin")
		next.ServeHTTP(w, r)
	})
}

// newMux routes /healthz, the auth API, and the built frontend. Anything under /api/ that the API does
// not know is a 404, never the SPA shell.
func newMux(api http.Handler, staticDir string) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Content-Type", "text/plain; charset=utf-8")
		_, _ = w.Write([]byte("ok\n"))
	})
	mux.Handle("/api/", api)
	mux.Handle("/", spa(http.Dir(staticDir)))
	return secure(mux)
}

// spa serves files from root and falls back to index.html for extensionless paths (client routes).
// It never lists directories and never serves dotfiles.
func spa(root http.FileSystem) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			w.Header().Set("Allow", "GET, HEAD")
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		p := path.Clean("/" + r.URL.Path)
		for _, seg := range strings.Split(p, "/") {
			if strings.HasPrefix(seg, ".") {
				http.NotFound(w, r)
				return
			}
		}
		if f, err := root.Open(p); err == nil {
			defer f.Close()
			if st, err := f.Stat(); err == nil && !st.IsDir() {
				cache(w, p)
				http.ServeContent(w, r, st.Name(), st.ModTime(), f)
				return
			}
		}
		if path.Ext(p) != "" || p == "/assets" || strings.HasPrefix(p, "/assets/") {
			http.NotFound(w, r)
			return
		}
		idx, err := root.Open("/index.html")
		if err != nil {
			http.NotFound(w, r)
			return
		}
		defer idx.Close()
		st, err := idx.Stat()
		if err != nil {
			http.NotFound(w, r)
			return
		}
		cache(w, "/index.html")
		http.ServeContent(w, r, "index.html", st.ModTime(), idx)
	})
}

// Hashed bundles are immutable; the shell must always revalidate.
func cache(w http.ResponseWriter, name string) {
	if strings.HasPrefix(name, "/assets/") {
		w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	} else {
		w.Header().Set("Cache-Control", "no-cache")
	}
}
