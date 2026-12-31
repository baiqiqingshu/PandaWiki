package pg

import (
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"strings"

	"gorm.io/gorm"

	"github.com/chaitin/panda-wiki/consts"
	"github.com/chaitin/panda-wiki/domain"
	"github.com/chaitin/panda-wiki/log"
	"github.com/chaitin/panda-wiki/store/cache"
	"github.com/chaitin/panda-wiki/store/pg"
)

type APITokenRepo struct {
	db *pg.DB
}

func NewAPITokenRepo(db *pg.DB, _ *log.Logger, _ *cache.Cache) *APITokenRepo {
	return &APITokenRepo{db: db}
}

func tokenDigest(token string) string {
	return fmt.Sprintf("sha256:%x", sha256.Sum256([]byte(token)))
}

// 每次鉴权读取当前权限，避免撤销或降权后仍命中旧缓存。
func (r *APITokenRepo) GetByToken(ctx context.Context, token string) (*domain.APIToken, error) {
	if token == "" || strings.HasPrefix(token, "sha256:") {
		return nil, nil
	}

	// 兼容旧明文令牌，但不允许直接使用存储的摘要认证。
	var apiToken domain.APIToken
	db := r.db.WithContext(ctx)
	if err := db.Select("user_id", "kb_id", "permission").
		Where("token IN ?", []string{tokenDigest(token), token}).
		Where("kb_id IN (?)", db.Model(&domain.KnowledgeBase{}).Select("id")).
		First(&apiToken).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, nil
		}
		return nil, fmt.Errorf("get api token by token failed: %w", err)
	}

	return &apiToken, nil
}

func (r *KnowledgeBaseRepository) ListAPITokens(ctx context.Context, kbID string) ([]domain.APITokenListItem, error) {
	var items []domain.APITokenListItem
	err := r.db.WithContext(ctx).Model(&domain.APIToken{}).
		Select("id", "name", "permission", "created_at", "updated_at").
		Where("kb_id = ?", kbID).Order("created_at DESC").Find(&items).Error
	return items, err
}

func (r *KnowledgeBaseRepository) CreateAPIToken(ctx context.Context, token domain.APIToken) error {
	token.Token = tokenDigest(token.Token)
	return r.db.WithContext(ctx).Create(&token).Error
}

func (r *KnowledgeBaseRepository) UpdateAPIToken(ctx context.Context, kbID, id string, perm consts.UserKBPermission) error {
	result := r.db.WithContext(ctx).Model(&domain.APIToken{}).
		Where("kb_id = ? AND id = ?", kbID, id).Update("permission", perm)
	if result.Error == nil && result.RowsAffected == 0 {
		return gorm.ErrRecordNotFound
	}
	return result.Error
}

func (r *KnowledgeBaseRepository) DeleteAPIToken(ctx context.Context, kbID, id string) error {
	result := r.db.WithContext(ctx).Where("kb_id = ? AND id = ?", kbID, id).Delete(&domain.APIToken{})
	if result.Error == nil && result.RowsAffected == 0 {
		return gorm.ErrRecordNotFound
	}
	return result.Error
}
