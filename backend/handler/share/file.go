package share

import (
	"io/fs"
	"mime"
	"net"
	"net/http"
	"net/url"
	"os"
	"path"
	"strings"

	"github.com/gorilla/securecookie"
	"github.com/labstack/echo/v4"

	"github.com/chaitin/panda-wiki/domain"
)

const fileCookie = "manual_file_auth"

// File sessions are short lived and local to this single process. Never send
// a reusable admin bearer token in plaintext as a browser cookie.
var fileCodec = securecookie.New(securecookie.GenerateRandomKey(64), securecookie.GenerateRandomKey(32)).MaxAge(900)

func (h *ShareNodeHandler) registerFiles() {
	h.Router.GET("/static-file/*", h.file)
	h.Router.HEAD("/static-file/*", h.file)
	h.Router.GET("/internal/admin-host", h.adminHost)
	if !h.ManualMode() {
		return
	}
	// Browser image requests cannot set Authorization. Mirror only an already
	// authenticated admin JWT, never an API token or a reader credential.
	h.Router.Use(func(next echo.HandlerFunc) echo.HandlerFunc {
		return func(c echo.Context) error {
			token, ok := strings.CutPrefix(c.Request().Header.Get("Authorization"), "Bearer ")
			if ok && strings.HasPrefix(c.Path(), "/api/v1/") {
				c.Response().Before(func() {
					auth := domain.GetAuthInfoFromCtx(c.Request().Context())
					if auth != nil && !auth.IsToken && auth.UserId != "" && c.Response().Status == http.StatusOK {
						value, err := fileCodec.Encode(fileCookie, token)
						if err != nil {
							h.logger.Error("encode file session", "error", err)
							return
						}
						setFileCookie(c, value, 900)
					}
				})
			}
			return next(c)
		}
	})
	h.Router.DELETE("/api/v1/file/session", func(c echo.Context) error {
		setFileCookie(c, "", -1)
		return c.NoContent(http.StatusNoContent)
	})
}

func setFileCookie(c echo.Context, token string, age int) {
	c.SetCookie(&http.Cookie{
		Name: fileCookie, Value: token, Path: "/static-file/", MaxAge: age,
		Secure:   c.Request().TLS != nil || c.Request().Header.Get("X-Forwarded-Proto") == "https",
		HttpOnly: true, SameSite: http.SameSiteStrictMode,
	})
}

func matchesAdminHost(host string) bool {
	if name, _, err := net.SplitHostPort(host); err == nil {
		host = name
	}
	expected := strings.TrimSpace(os.Getenv("ADMIN_HOST"))
	if expected == "" {
		expected = "localhost"
	}
	return strings.EqualFold(host, expected)
}

func (h *ShareNodeHandler) adminHost(c echo.Context) error {
	if h.ManualMode() {
		raw, _, _ := strings.Cut(c.Request().Header.Get("X-Original-Path"), "?")
		original, err := url.PathUnescape(raw)
		if err != nil || !matchesAdminHost(c.Request().Host) || strings.HasPrefix(path.Clean(original), "/share") {
			return c.NoContent(http.StatusForbidden)
		}
	}
	return c.NoContent(http.StatusNoContent)
}

func (h *ShareNodeHandler) file(c echo.Context) error {
	r := c.Request()
	key := strings.TrimPrefix(r.URL.Path, "/static-file/")
	if !fs.ValidPath(key) || key == "." || strings.ContainsAny(key, "\\\x00\r\n") {
		return echo.ErrNotFound
	}
	if !h.ManualMode() {
		return h.streamFile(c, key)
	}
	c.Response().Header().Set("Cache-Control", "private, no-store")
	switch r.Header.Get("X-File-Scope") {
	case "admin":
		if r.Header.Get("Authorization") == "" {
			if cookie, err := c.Cookie(fileCookie); err == nil {
				var token string
				if err := fileCodec.Decode(fileCookie, cookie.Value, &token); err != nil {
					return echo.ErrUnauthorized
				}
				r.Header.Set("Authorization", "Bearer "+token)
			}
		}
		return h.V1Auth.Authorize(func(c echo.Context) error {
			ok, err := h.usecase.EditableFile(c.Request().Context(), key)
			return h.checkedFile(c, key, ok, err)
		})(c)
	case "reader":
		kbID := r.Header.Get("X-KB-ID")
		return h.ShareAuthMiddleware.CheckForbidden(func(c echo.Context) error {
			ok, err := h.usecase.FileBelongsToSite(r.Context(), kbID, key)
			if err != nil || !ok {
				return h.checkedFile(c, key, false, err)
			}
			brand, err := h.usecase.PublicBrandFile(r.Context(), kbID, key)
			if err != nil || brand {
				return h.checkedFile(c, key, brand, err)
			}
			return h.ShareAuthMiddleware.Authorize(func(c echo.Context) error {
				ok, err := h.usecase.ReadableFile(c.Request().Context(), kbID, key, domain.GetAuthID(c))
				return h.checkedFile(c, key, ok, err)
			})(c)
		})(c)
	default:
		return echo.ErrForbidden
	}
}

func (h *ShareNodeHandler) checkedFile(c echo.Context, key string, allowed bool, err error) error {
	if err != nil {
		h.logger.Error("authorize file", "error", err)
		return echo.ErrInternalServerError
	}
	if !allowed {
		return echo.ErrNotFound
	}
	return h.streamFile(c, key)
}

func (h *ShareNodeHandler) streamFile(c echo.Context, key string) error {
	obj, err := h.usecase.OpenFile(c.Request().Context(), key)
	if err != nil {
		h.logger.Error("open file", "error", err)
		return echo.ErrNotFound
	}
	defer obj.Close()
	info, err := obj.Stat()
	if err != nil {
		h.logger.Error("stat file", "error", err)
		return echo.ErrNotFound
	}
	header := c.Response().Header()
	header.Set("X-Content-Type-Options", "nosniff")
	header.Set("Content-Security-Policy", "default-src 'none'; sandbox")
	ext := strings.ToLower(path.Ext(key))
	switch ext {
	case ".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".avif", ".ico", ".pdf", ".mp3", ".mp4", ".webm", ".wav":
		header.Set("Content-Type", mime.TypeByExtension(ext))
	default:
		header.Set("Content-Type", "application/octet-stream")
		header.Set("Content-Disposition", "attachment")
	}
	http.ServeContent(c.Response(), c.Request(), path.Base(key), info.LastModified, obj)
	return nil
}
