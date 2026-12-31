package v1

import (
	"net/http"
	"strings"

	"github.com/labstack/echo/v4"

	"github.com/chaitin/panda-wiki/domain"
	"github.com/chaitin/panda-wiki/middleware"
)

func (h *KnowledgeBaseHandler) requireTokenManager(next echo.HandlerFunc) echo.HandlerFunc {
	return func(c echo.Context) error {
		auth := domain.GetAuthInfoFromCtx(c.Request().Context())
		if auth == nil || auth.IsToken || auth.UserId == "" {
			return c.JSON(http.StatusForbidden, domain.PWResponse{Message: "仅登录用户可管理令牌"})
		}
		// 使用与 ValidateKBUserPerm 相同的取值方式，禁止绑定请求体覆盖已授权的库。
		kbID, err := middleware.GetKbID(c)
		if err != nil || strings.TrimSpace(kbID) == "" {
			return h.NewResponseWithError(c, "缺少知识库 ID", err)
		}
		c.Set("tokenKBID", kbID)
		return next(c)
	}
}

func (h *KnowledgeBaseHandler) listAPITokens(c echo.Context) error {
	items, err := h.usecase.ListAPITokens(c.Request().Context(), c.Get("tokenKBID").(string))
	if err != nil {
		return h.NewResponseWithError(c, "获取令牌列表失败", err)
	}
	return h.NewResponseWithData(c, items)
}

func (h *KnowledgeBaseHandler) createAPIToken(c echo.Context) error {
	var req domain.CreateAPITokenReq
	if err := c.Bind(&req); err != nil {
		return h.NewResponseWithError(c, "请求参数无效", err)
	}
	req.Name = strings.TrimSpace(req.Name)
	if err := c.Validate(&req); err != nil {
		return h.NewResponseWithError(c, "请填写 1 至 100 个字符的备注并选择有效权限", err)
	}
	token, err := h.usecase.CreateAPIToken(c.Request().Context(), c.Get("tokenKBID").(string), req)
	if err != nil {
		return h.NewResponseWithError(c, "创建令牌失败", err)
	}
	c.Response().Header().Set("Cache-Control", "no-store")
	return h.NewResponseWithData(c, map[string]string{"token": token})
}

func (h *KnowledgeBaseHandler) updateAPIToken(c echo.Context) error {
	var req domain.UpdateAPITokenReq
	if err := c.Bind(&req); err != nil {
		return h.NewResponseWithError(c, "请求参数无效", err)
	}
	if err := c.Validate(&req); err != nil {
		return h.NewResponseWithError(c, "令牌 ID 或权限无效", err)
	}
	if err := h.usecase.UpdateAPIToken(c.Request().Context(), c.Get("tokenKBID").(string), req); err != nil {
		return h.NewResponseWithError(c, "更新令牌权限失败", err)
	}
	return h.NewResponseWithData(c, nil)
}

func (h *KnowledgeBaseHandler) deleteAPIToken(c echo.Context) error {
	id := c.QueryParam("id")
	if id == "" {
		return h.NewResponseWithError(c, "缺少令牌 ID", nil)
	}
	if err := h.usecase.DeleteAPIToken(c.Request().Context(), c.Get("tokenKBID").(string), id); err != nil {
		return h.NewResponseWithError(c, "撤销令牌失败", err)
	}
	return h.NewResponseWithData(c, nil)
}
