package usecase

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"fmt"

	"github.com/google/uuid"

	"github.com/chaitin/panda-wiki/domain"
)

func (u *KnowledgeBaseUsecase) ListAPITokens(ctx context.Context, kbID string) ([]domain.APITokenListItem, error) {
	return u.repo.ListAPITokens(ctx, kbID)
}

func (u *KnowledgeBaseUsecase) CreateAPIToken(ctx context.Context, kbID string, req domain.CreateAPITokenReq) (string, error) {
	auth := domain.GetAuthInfoFromCtx(ctx)
	if auth == nil || auth.IsToken || auth.UserId == "" {
		return "", fmt.Errorf("invalid API token issuer")
	}
	if _, err := u.repo.GetKnowledgeBaseByID(ctx, kbID); err != nil {
		return "", fmt.Errorf("get token knowledge base: %w", err)
	}
	var secret [32]byte
	if _, err := rand.Read(secret[:]); err != nil {
		return "", fmt.Errorf("generate API token: %w", err)
	}
	token := domain.APIToken{
		ID:         uuid.NewString(),
		UserID:     auth.UserId,
		KbId:       kbID,
		Name:       req.Name,
		Permission: req.Permission,
		Token:      base64.RawURLEncoding.EncodeToString(secret[:]),
	}
	if err := u.repo.CreateAPIToken(ctx, token); err != nil {
		return "", fmt.Errorf("create API token: %w", err)
	}
	return token.Token, nil
}

func (u *KnowledgeBaseUsecase) UpdateAPIToken(ctx context.Context, kbID string, req domain.UpdateAPITokenReq) error {
	return u.repo.UpdateAPIToken(ctx, kbID, req.ID, req.Permission)
}

func (u *KnowledgeBaseUsecase) DeleteAPIToken(ctx context.Context, kbID, id string) error {
	return u.repo.DeleteAPIToken(ctx, kbID, id)
}
