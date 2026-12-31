package share

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"slices"
	"strings"
	"time"

	"github.com/labstack/echo/v4"

	"github.com/chaitin/panda-wiki/domain"
	"github.com/chaitin/panda-wiki/usecase"
)

// Agent grants are independent of admin JWTs and browser sessions.
func (h *ShareNodeHandler) registerAgent() {
	raw := os.Getenv("PANDA_AGENT_GRANTS")
	if raw == "" {
		return
	}
	actions := []string{"libraries", "list", "search", "context", "image"}
	var grants []domain.AgentGrant
	if err := json.Unmarshal([]byte(raw), &grants); err != nil {
		h.logger.Error("invalid PANDA_AGENT_GRANTS; agent disabled")
		return
	}
	byHash := make(map[string]domain.AgentGrant)
	for _, g := range grants {
		_, err := hex.DecodeString(g.SHA256)
		if err != nil || len(g.SHA256) != 64 || g.ID == "" || g.AuthID == 0 || g.KBID == "" || len(g.Actions) == 0 ||
			g.ExpiresAt.IsZero() || byHash[g.SHA256].ID != "" {
			h.logger.Error("invalid agent grant; agent disabled")
			return
		}
		byHash[g.SHA256] = g
	}
	for _, action := range actions {
		h.Router.POST("/share/v1/agent/"+action, func(c echo.Context) error {
			c.Response().Header().Set("Cache-Control", "private, no-store")
			c.Response().Header().Set("X-Content-Type-Options", "nosniff")
			header := c.Request().Header
			token, ok := strings.CutPrefix(header.Get("Authorization"), "Bearer ")
			header.Del("Authorization")
			digest := sha256.Sum256([]byte(token))
			g := byHash[hex.EncodeToString(digest[:])]
			defer func() {
				h.logger.Info("agent read", "grant", g.ID, "kb_id", g.KBID,
					"auth_id", g.AuthID, "action", action, "status", c.Response().Status)
			}()
			if !ok || !strings.HasPrefix(token, "pwagent_") || len(token) < 40 ||
				g.ID == "" || !time.Now().Before(g.ExpiresAt) {
				return c.NoContent(http.StatusUnauthorized)
			}
			if !slices.Contains(g.Actions, action) || header.Get("X-KB-ID") != g.KBID {
				return c.NoContent(http.StatusForbidden)
			}
			var req domain.AgentReadReq
			body := http.MaxBytesReader(c.Response(), c.Request().Body, 8192)
			if err := json.NewDecoder(body).Decode(&req); err != nil {
				return c.NoContent(http.StatusBadRequest)
			}
			data, err := h.usecase.AgentRead(c.Request().Context(), g, action, req)
			switch {
			case errors.Is(err, usecase.ErrAgentDenied):
				return c.NoContent(http.StatusForbidden)
			case errors.Is(err, usecase.ErrAgentInput):
				return c.NoContent(http.StatusBadRequest)
			case errors.Is(err, usecase.ErrAgentStale):
				return c.JSON(http.StatusConflict, domain.PWResponse{Message: "版本或定位已变化，请重新搜索"})
			case err != nil:
				h.logger.Error("agent read failed", "error", err)
				return c.NoContent(http.StatusServiceUnavailable)
			}
			if image, ok := data.(usecase.AgentImage); ok {
				return c.Blob(http.StatusOK, image.MIME, image.Data)
			}
			return h.NewResponseWithData(c, data)
		})
	}
}
